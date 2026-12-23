<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Department;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * Quels rapports une personne lit, et lesquels attendent sa décision.
 * La base isole les organisations et cache les brouillons ; la portée des rôles se contrôle ici.
 */
class ReportAccess
{
    /** Personne capable de valider maintenant : active, disponible, avec un rôle de validation. */
    private const AVAILABLE = "SELECT 1 FROM organization_members m JOIN users u ON u.id = m.user_id
        JOIN user_roles ur ON ur.organization_id = m.organization_id AND ur.user_id = m.user_id
        JOIN role_permissions rp ON rp.role_id = ur.role_id AND rp.permission_code = 'reports.validate'
        WHERE m.organization_id = r.organization_id AND m.is_active AND u.is_active AND u.availability = 'available'";

    public function __construct(private readonly AccessContext $context) {}

    /** Rapports lisibles, sous l'alias « r ». */
    public function readable(): Builder
    {
        $me = $this->context->user->id;
        $home = $this->context->organization->id;

        return DB::table('daily_reports as r')->where(fn (Builder $q) => $q
            // Une autre organisation n'apparaît que si openPartnerReports() l'a permis, et selon l'accord
            ->where('r.organization_id', '<>', $home)
            ->orWhere('r.author_id', $me)
            ->orWhere(fn (Builder $w) => $this->within($w, $this->context->scope('reports.view')))
            ->orWhere(fn (Builder $w) => $this->within($w, $this->context->scope('reports.validate')))
            ->orWhereExists(fn (Builder $s) => $s->from('report_review_steps as v')->whereColumn('v.report_id', 'r.id')->where('v.approver_id', $me)));
    }

    /**
     * Garde les rapports dont l'étape en cours attend la personne connectée : elle est désignée, elle a le rôle désigné,
     * ou bien la personne désignée est indisponible et elle peut valider dans cette équipe ou ce service.
     */
    public function awaitingMe(Builder $query): Builder
    {
        $me = $this->context->user->id;
        $myRoles = DB::table('user_roles')->where('organization_id', $this->context->organization->id)->where('user_id', $me)
            ->get(['role_id', 'department_id', 'team_id']);

        return $query->where('r.organization_id', $this->context->organization->id)->where('r.author_id', '<>', $me)
            ->whereIn('r.status', ['submitted', 'in_review'])
            ->whereExists(fn (Builder $s) => $s->from('report_review_steps as v')->whereColumn('v.report_id', 'r.id')->where('v.status', 'pending')
                ->where(function (Builder $w) use ($me, $myRoles) {
                    $w->where('v.approver_id', $me);
                    foreach ($myRoles as $role) {
                        $w->orWhere(fn (Builder $x) => $this->within($x->where('v.approver_role_id', $role->role_id), match (true) {
                            $role->team_id !== null => ['departments' => [], 'teams' => [$role->team_id]],
                            $role->department_id !== null => ['departments' => Department::withDescendants($role->department_id), 'teams' => []],
                            default => null,
                        }));
                    }
                    $w->orWhere(fn (Builder $x) => $this->within($x, $this->context->scope('reports.validate'))
                        ->whereRaw('NOT EXISTS ('.self::AVAILABLE.' AND m.user_id <> r.author_id
                            AND (m.user_id = v.approver_id OR ur.role_id = v.approver_role_id))'));
                }));
    }

    /**
     * Rapport lisible, ou 404. Un rapport de partenaire ouvre la lecture entre organisations.
     */
    public function find(string $id, bool $lock = false): \stdClass
    {
        $report = $this->readable()->where('r.id', $id)->when($lock, fn (Builder $q) => $q->lockForUpdate())->first(['r.*']);
        if (! $report && ! $lock && $this->context->can('reports.view_partners')) {
            $this->context->openPartnerReports();
            $report = $this->readable()->where('r.id', $id)->first(['r.*']);
        }

        return $report ?? throw ApiException::notFound();
    }

    /** @param array{departments: list<string>, teams: list<string>}|null $scope */
    public function within(Builder $query, ?array $scope, string $department = 'r.department_id', string $team = 'r.team_id'): Builder
    {
        return $scope === null
            ? $query->whereRaw('true')
            : $query->where(fn (Builder $q) => $q->whereIn($department, $scope['departments'])->orWhereIn($team, $scope['teams']));
    }
}
