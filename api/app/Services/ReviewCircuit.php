<?php

namespace App\Services;

use App\Exceptions\ApiException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/** Étapes de validation d'un rapport, créées à chaque soumission à partir du circuit le plus précis. */
class ReviewCircuit
{
    /** Sans circuit configuré : le chef d'équipe, sinon le responsable du service, sinon tout responsable de service. */
    private const FALLBACK_ROLE = 'service_manager';

    public function __construct(private readonly AccessContext $context, private readonly ReportAccess $access) {}

    public function open(\stdClass $report): void
    {
        $approvers = $this->configured($report)
            ?: array_slice(array_filter([$this->teamLeader($report), $this->departmentManager($report)]), 0, 1)
            ?: [['approver_role_id' => $this->fallbackRole()]];
        $cycle = 1 + (int) DB::table('report_review_steps')->where('report_id', $report->id)->max('cycle');
        foreach ($approvers as $i => $approver) {
            DB::table('report_review_steps')->insert($approver + ['id' => (string) Str::uuid7(), 'organization_id' => $report->organization_id,
                'report_id' => $report->id, 'cycle' => $cycle, 'step_order' => $i + 1, 'status' => $i === 0 ? 'pending' : 'waiting']);
        }
    }

    /** @param 'start'|'approve'|'return'|'reject' $decision */
    public function decide(\stdClass $report, string $decision, ?string $comment): void
    {
        $me = $this->context->user->id;
        if ($report->author_id === $me) {
            throw new ApiException(403, 'REPORT_SELF_REVIEW');
        }
        $steps = DB::table('report_review_steps')->where('report_id', $report->id);
        $current = (clone $steps)->where('status', 'pending')->first(['id']);
        if (! in_array($report->status, ['submitted', 'in_review'], true) || ! $current) {
            throw new ApiException(409, 'REVIEW_FINAL');
        }
        if (! $this->access->awaitingMe(DB::table('daily_reports as r')->where('r.id', $report->id))->exists()) {
            throw ApiException::forbidden();
        }

        if ($decision === 'start') {
            $this->move($report, 'in_review', null);

            return;
        }
        (clone $steps)->where('id', $current->id)->update(['decided_by' => $me, 'decided_at' => now(), 'comments' => $comment,
            'status' => ['approve' => 'approved', 'return' => 'returned', 'reject' => 'rejected'][$decision]]);
        if ($decision === 'approve') {
            $next = (clone $steps)->where('status', 'waiting')->orderBy('step_order')->value('id');
            if ($next) {
                (clone $steps)->where('id', $next)->update(['status' => 'pending']);
            }
            $this->move($report, $next ? 'in_review' : 'validated', $comment);

            return;
        }
        (clone $steps)->where('status', 'waiting')->update(['status' => 'skipped']);
        $this->move($report, $decision === 'return' ? 'correction_requested' : 'rejected', $comment);
    }

    /** Écrit même sans changement de statut : la version augmente et avertit les autres écrans ouverts. */
    private function move(\stdClass $report, string $status, ?string $reason): void
    {
        DB::table('daily_reports')->where('id', $report->id)->update(['status' => $status, 'status_reason' => $reason]);
    }

    /** @return list<array<string, string>> */
    private function configured(\stdClass $report): array
    {
        // Équipe, puis service et services parents, puis organisation
        $workflow = DB::selectOne('WITH RECURSIVE up AS (SELECT id, parent_id, 1 AS far FROM departments WHERE id = ?
                UNION ALL SELECT d.id, d.parent_id, up.far + 1 FROM departments d JOIN up ON d.id = up.parent_id)
            SELECT w.id FROM review_workflows w LEFT JOIN up ON up.id = w.department_id
            WHERE w.is_active AND w.organization_id = ? AND (w.team_id = ? OR up.id IS NOT NULL OR (w.team_id IS NULL AND w.department_id IS NULL))
            ORDER BY w.team_id IS NULL, up.far NULLS LAST LIMIT 1', [$report->department_id, $report->organization_id, $report->team_id]);
        if (! $workflow) {
            return [];
        }
        $approvers = [];
        foreach (DB::table('review_workflow_steps')->where('workflow_id', $workflow->id)->orderBy('step_order')->get() as $step) {
            $approvers[] = match ($step->approver_type) {
                'team_leader' => $this->teamLeader($report),
                'department_manager' => $this->departmentManager($report),
                'role' => ['approver_role_id' => $step->role_id],
                default => $this->reviewer([$step->user_id], $report->author_id),
            };
        }

        // Une étape sans personne est passée, et la même personne ne valide pas deux fois
        return array_values(array_unique(array_filter($approvers), SORT_REGULAR));
    }

    /** @return array{approver_id: string}|null */
    private function teamLeader(\stdClass $report): ?array
    {
        return $this->reviewer([DB::table('teams')->where('id', $report->team_id)->value('leader_id')], $report->author_id);
    }

    /**
     * Le responsable le plus proche, en remontant les services.
     *
     * @return array{approver_id: string}|null
     */
    private function departmentManager(\stdClass $report): ?array
    {
        $managers = DB::select('WITH RECURSIVE up AS (SELECT id, parent_id, manager_id, 1 AS far FROM departments WHERE id = ?
            UNION ALL SELECT d.id, d.parent_id, d.manager_id, up.far + 1 FROM departments d JOIN up ON d.id = up.parent_id)
            SELECT manager_id FROM up ORDER BY far', [$report->department_id]);

        return $this->reviewer(array_column($managers, 'manager_id'), $report->author_id);
    }

    /**
     * Première personne de la liste qui peut valider ce rapport.
     *
     * @param  list<string|null>  $candidates
     * @return array{approver_id: string}|null
     */
    private function reviewer(array $candidates, string $authorId): ?array
    {
        $candidates = array_values(array_diff(array_filter($candidates), [$authorId]));
        $able = DB::table('organization_members as m')->join('users as u', 'u.id', '=', 'm.user_id')
            ->where('m.organization_id', $this->context->organization->id)->whereIn('m.user_id', $candidates)
            ->where('m.is_active', true)->where('u.is_active', true)
            ->whereExists(fn ($q) => $q->from('user_roles as ur')->join('role_permissions as rp', 'rp.role_id', '=', 'ur.role_id')
                ->whereColumn('ur.user_id', 'm.user_id')->whereColumn('ur.organization_id', 'm.organization_id')->where('rp.permission_code', 'reports.validate'))
            ->pluck('m.user_id')->all();
        foreach ($candidates as $candidate) {
            if (in_array($candidate, $able, true)) {
                return ['approver_id' => $candidate];
            }
        }

        return null;
    }

    private function fallbackRole(): string
    {
        return DB::table('roles')->whereNull('organization_id')->where('code', self::FALLBACK_ROLE)->firstOrFail(['id'])->id;
    }
}
