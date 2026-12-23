<?php

namespace App\Http\Controllers;

use App\Services\Dashboard;
use App\Services\Realtime;
use App\Services\ReportAccess;
use App\Services\ReportList;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class DashboardController extends Controller
{
    public function show(Request $request, Dashboard $dashboard): JsonResponse
    {
        return response()->json($dashboard->read(ReportList::checkPeriod($request->validate(ReportList::PLACES))));
    }

    public function missingReports(Request $request, ReportAccess $access): JsonResponse
    {
        $f = $request->validate(['date' => 'required|date_format:Y-m-d', 'organization_id' => 'uuid', 'team_id' => 'uuid', 'include_partners' => 'in:true,false']);
        if ($request->boolean('include_partners')) {
            $this->context->openPartnerReports();
        }
        $home = $this->context->organization->id;
        $agents = DB::query()->selectRaw('DISTINCT ON (u.last_name, u.first_name, u.id) u.last_name, u.first_name, u.id, u.availability, m.job_title,
                e.organization_id, o.name AS organization_name, a.team_id, t.name AS team_name')
            ->fromRaw('expected_reports(?, ?) AS e', [$f['date'], $f['date']])
            ->join('users as u', 'u.id', '=', 'e.user_id')->join('organizations as o', 'o.id', '=', 'e.organization_id')
            ->join('user_assignments as a', fn ($j) => $j->on('a.organization_id', '=', 'e.organization_id')->on('a.user_id', '=', 'e.user_id')
                ->whereRaw('a.starts_on <= e.report_date AND (a.ends_on IS NULL OR a.ends_on >= e.report_date)'))
            ->leftJoin('organization_members as m', fn ($j) => $j->on('m.organization_id', '=', 'e.organization_id')->on('m.user_id', '=', 'e.user_id'))
            ->leftJoin('teams as t', 't.id', '=', 'a.team_id')
            ->whereIn('e.status', ['missing', 'draft'])->where('u.is_active', true)
            // Le rattachement d'un agent partenaire n'est pas toujours visible
            ->whereRaw('COALESCE(m.is_active, e.organization_id <> ?)', [$home])
            ->where(fn (Builder $q) => $q->where('e.organization_id', '<>', $home)
                ->orWhere(fn (Builder $w) => $access->within($w, $this->context->scope('dashboard.view'), 'a.department_id', 'a.team_id')))
            ->when($f['organization_id'] ?? null, fn (Builder $q, string $id) => $q->where('e.organization_id', $id))
            ->when($f['team_id'] ?? null, fn (Builder $q, string $id) => $q->where('a.team_id', $id))
            ->orderBy('u.last_name')->orderBy('u.first_name')->orderBy('u.id');

        $online = Realtime::online();

        return response()->json($this->page(DB::query()->fromSub($agents, 'x')->orderBy('last_name')->orderBy('first_name')->orderBy('id'),
            fn (array $list) => array_map(fn (\stdClass $p) => [
                'id' => $p->id, 'name' => $this->present::fullName($p), 'job_title' => $p->job_title, 'availability' => $p->availability, 'is_online' => isset($online[$p->id]),
                'organization' => ['id' => $p->organization_id, 'name' => $p->organization_name],
                // Le nom des équipes d'un partenaire reste caché
                'team' => $p->team_name ? ['id' => $p->team_id, 'name' => $p->team_name] : null,
            ], $list)));
    }
}
