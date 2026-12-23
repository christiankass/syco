<?php

namespace App\Services;

use Illuminate\Database\Query\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Indicateurs de la portée d'une personne. « Attendu » vient des affectations, « transmis » des rapports :
 * un rapport écrit un jour non attendu compte donc dans les transmis, jamais dans les attendus.
 */
class Dashboard
{
    private const COUNTS = "count(*) FILTER (WHERE r.status <> 'draft') AS submitted,
        count(*) FILTER (WHERE r.status IN ('submitted', 'in_review')) AS pending,
        count(*) FILTER (WHERE r.status = 'validated' OR r.status = 'archived' AND r.validated_at IS NOT NULL) AS validated,
        count(*) FILTER (WHERE r.status = 'correction_requested') AS correction_requested,
        count(*) FILTER (WHERE r.status = 'rejected' OR r.status = 'archived' AND r.validated_at IS NULL) AS rejected,
        count(*) FILTER (WHERE EXISTS (SELECT 1 FROM report_status_history h WHERE h.report_id = r.id AND h.new_status = 'correction_requested')) AS corrected,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(epoch FROM r.validated_at - r.submitted_at) / 3600) AS review_hours";

    /** Lignes montrées dans « à relancer » et « en attente ». */
    private const SHORT_LIST = 5;

    public function __construct(
        private readonly AccessContext $context,
        private readonly ReportAccess $access,
        private readonly ReportList $list,
        private readonly ReportPresenter $present,
    ) {}

    /**
     * @param  array<string, mixed>  $f  filtres déjà validés
     * @return array<string, mixed>
     */
    public function read(array $f): array
    {
        $today = $this->context->organization->today();
        $f['to'] = min($f['to'] ?? $today, $today);   // un jour à venir n'est pas en retard
        $f['from'] = min($f['from'] ?? $f['to'], $f['to']);
        $this->list->openPartners($f);

        $expected = $this->group($this->expected($f), 'e.', 'count(*) AS expected, count(*) FILTER (WHERE e.missing) AS missing, count(DISTINCT e.user_id) AS agents');
        $reports = $this->group($this->reports($f), 'r.', self::COUNTS, zone: true);
        $names = fn (string $table, Collection $ids) => DB::table($table)->whereIn('id', $ids->filter())->pluck('name', 'id');
        $keys = fn (string $by) => $expected->get($by, collect())->keys()->merge($reports->get($by, collect())->keys())->unique();
        $counts = fn (string $by, string $key) => $this->counts($expected[$by][$key] ?? null, $reports[$by][$key] ?? null);

        $organizations = $names('organizations', $keys('organization_id'));
        // Les services d'un partenaire restent cachés : la base ne donne que les nôtres
        $departments = $names('departments', $keys('department_id'));
        $zones = $names('geographic_zones', $keys('zone_id'));
        $agents = $this->expected($f)->distinct()->pluck('e.user_id')->all();
        $global = $this->context->organization->kind === 'coordinator' && $this->context->scope('dashboard.view') === null;

        return [
            'generated_at' => now()->utc()->toIso8601ZuluString(), 'from' => $f['from'], 'to' => $f['to'],
            'users' => $global ? DB::table('users')->where('is_active', true)->count() : null,
            'partner_organizations' => $global ? DB::table('organizations')->where('kind', 'partner')->where('is_active', true)->count() : null,
            'active_agents' => count($agents), 'online_agents' => count(array_intersect_key(array_flip($agents), Realtime::online())),
            'totals' => $counts('total', ''),
            'by_organization' => $organizations->sort(SORT_NATURAL | SORT_FLAG_CASE)->map(fn (string $name, string $id) => [
                'organization' => ['id' => $id, 'name' => $name], 'counts' => $counts('organization_id', $id),
                'corrected' => (int) ($reports['organization_id'][$id]->corrected ?? 0),
                'median_review_hours' => isset($reports['organization_id'][$id]->review_hours) ? round((float) $reports['organization_id'][$id]->review_hours, 1) : null,
            ])->values()->all(),
            'by_department' => $departments->sort(SORT_NATURAL | SORT_FLAG_CASE)->map(fn (string $name, string $id) => [
                'department' => ['id' => $id, 'name' => $name], 'counts' => $counts('department_id', $id)])->values()->all(),
            'by_zone' => $reports->get('zone_id', collect())->map(fn (\stdClass $row, string $id) => [
                'zone' => $id === '' ? null : ['id' => $id, 'name' => $zones[$id]], 'submitted' => $row->submitted])->sortByDesc('submitted')->values()->all(),
            'by_day' => $keys('report_date')->sort()->map(fn (string $day) => ['date' => $day, 'counts' => $counts('report_date', $day)])->values()->all(),
            'teams_to_remind' => $this->teamsToRemind($f),
            'oldest_pending' => $this->present->summaries($this->list->places($this->list->period($this->access->readable(), $f), $f)
                ->whereIn('r.status', ['submitted', 'in_review'])->orderBy('r.submitted_at')->orderBy('r.id')->limit(self::SHORT_LIST)->pluck('r.id')->all()),
        ];
    }

    /**
     * Une ligne par rapport attendu, sous l'alias « e ».
     *
     * @param  array<string, mixed>  $f
     */
    private function expected(array $f): Builder
    {
        $home = $this->context->organization->id;
        $rows = DB::query()->selectRaw("DISTINCT ON (x.organization_id, x.user_id, x.report_date) x.organization_id, x.user_id, x.report_date, x.status IN ('missing', 'draft') AS missing, a.department_id, a.team_id")
            ->fromRaw('expected_reports(?, ?) AS x', [$f['from'], $f['to']])->join('users as u', 'u.id', '=', 'x.user_id')
            ->join('user_assignments as a', fn ($j) => $j->on('a.organization_id', '=', 'x.organization_id')->on('a.user_id', '=', 'x.user_id')
                ->whereRaw('a.starts_on <= x.report_date AND (a.ends_on IS NULL OR a.ends_on >= x.report_date)'))
            ->leftJoin('organization_members as m', fn ($j) => $j->on('m.organization_id', '=', 'x.organization_id')->on('m.user_id', '=', 'x.user_id'))
            // Le rattachement d'un agent partenaire n'est pas toujours visible
            ->where('u.is_active', true)->whereRaw('COALESCE(m.is_active, x.organization_id <> ?)', [$home])
            ->where(fn (Builder $q) => $q->where('x.organization_id', '<>', $home)
                ->orWhere(fn (Builder $w) => $this->access->within($w, $this->context->scope('dashboard.view'), 'a.department_id', 'a.team_id')));

        return DB::query()->fromSub($this->list->places($rows, $f, 'a', 'user_id'), 'e');
    }

    /** @param array<string, mixed> $f */
    private function reports(array $f): Builder
    {
        return $this->list->places($this->list->period(DB::table('daily_reports as r'), $f), $f)->where('r.status', '<>', 'draft')
            ->where(fn (Builder $q) => $q->where('r.organization_id', '<>', $this->context->organization->id)
                ->orWhere(fn (Builder $w) => $this->access->within($w, $this->context->scope('dashboard.view'))));
    }

    /**
     * Total et répartitions en une seule lecture.
     *
     * @return Collection<string, Collection<string, \stdClass>> répartition => clé => nombres
     */
    private function group(Builder $rows, string $alias, string $counts, bool $zone = false): Collection
    {
        $columns = ['organization_id', 'department_id', 'report_date', ...($zone ? ['zone_id'] : [])];
        $list = implode(', ', array_map(fn (string $c) => $alias.$c, $columns));

        return $rows->selectRaw("GROUPING($list) AS level, $list, $counts")
            ->groupByRaw('GROUPING SETS ((), ('.str_replace(', ', '), (', $list).'))')->get()
            ->groupBy(function (\stdClass $row) use ($columns) {
                foreach (array_reverse($columns) as $bit => $column) {
                    if (($row->level & (1 << $bit)) === 0) {
                        return $column;
                    }
                }

                return 'total';
            })->map(fn (Collection $set, string $by) => $set->keyBy(fn (\stdClass $row) => $by === 'total' ? '' : (string) $row->$by));
    }

    /** @return array<string, int> */
    private function counts(?\stdClass $expected, ?\stdClass $reports): array
    {
        return ['expected' => $expected->expected ?? 0, 'submitted' => $reports->submitted ?? 0, 'pending' => $reports->pending ?? 0, 'validated' => $reports->validated ?? 0,
            'correction_requested' => $reports->correction_requested ?? 0, 'rejected' => $reports->rejected ?? 0, 'missing' => $expected->missing ?? 0];
    }

    /**
     * @param  array<string, mixed>  $f
     * @return list<array<string, mixed>>
     */
    private function teamsToRemind(array $f): array
    {
        $rows = $this->expected($f)->where('e.missing', true)->leftJoin('teams as t', 't.id', '=', 'e.team_id')->join('organizations as o', 'o.id', '=', 'e.organization_id')
            // Les équipes d'un partenaire n'ont pas de nom ici : elles se regroupent
            ->groupBy('o.id', 'o.name', 't.id', 't.name')->orderByRaw('count(*) DESC, o.name, t.name')->limit(self::SHORT_LIST)
            ->selectRaw('o.id AS organization_id, o.name AS organization_name, t.id AS team_id, t.name AS team_name, count(*) AS missing')->get();

        return $rows->map(fn (\stdClass $row) => [
            'team' => $row->team_id ? ['id' => $row->team_id, 'name' => $row->team_name] : null, 'organization' => ['id' => $row->organization_id, 'name' => $row->organization_name],
            'missing' => $row->missing,
            'last_submitted_at' => Presenter::time(DB::table('daily_reports')->where('organization_id', $row->organization_id)
                ->when($row->team_id, fn (Builder $q, string $id) => $q->where('team_id', $id))->max('submitted_at')),
        ])->all();
    }
}
