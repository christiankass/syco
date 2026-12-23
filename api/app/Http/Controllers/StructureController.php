<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Models\Department;
use App\Models\Team;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/** Directions, services, équipes et zones. L'isolation limite toutes les lectures à l'organisation active. */
class StructureController extends Controller
{
    private const DEPARTMENT = ['id', 'type', 'name', 'parent_id', 'manager_id', 'is_active'];

    private const TEAM = ['id', 'department_id', 'name', 'leader_id', 'is_active'];

    public function departments(): JsonResponse
    {
        return response()->json($this->page(Department::query()->orderBy('name')->orderBy('id'),
            $this->formatDepartments(...)));
    }

    public function storeDepartment(Request $request): JsonResponse
    {
        return $this->saveDepartment($request, new Department, 201);
    }

    public function updateDepartment(Request $request, string $id): JsonResponse
    {
        return $this->saveDepartment($request, Department::query()->find($id) ?? throw ApiException::notFound(), 200);
    }

    public function teams(Request $request): JsonResponse
    {
        $departmentId = $request->validate(['department_id' => 'uuid'])['department_id'] ?? null;
        $query = Team::query()->orderBy('name')->orderBy('id')
            ->when($departmentId, fn ($q) => $q->whereIn('department_id', $this->withDescendants((string) $departmentId)));

        return response()->json($this->page($query, $this->formatTeams(...)));
    }

    public function storeTeam(Request $request): JsonResponse
    {
        return $this->saveTeam($request, new Team, 201);
    }

    public function updateTeam(Request $request, string $id): JsonResponse
    {
        return $this->saveTeam($request, Team::query()->find($id) ?? throw ApiException::notFound(), 200);
    }

    public function zones(Request $request): JsonResponse
    {
        $parentId = $request->validate(['parent_id' => 'uuid'])['parent_id'] ?? null;
        $query = DB::table('geographic_zones')->where('is_active', true)->orderBy('name')->orderBy('id')
            ->when($parentId, fn ($q) => $q->where('parent_id', $parentId))->select(['id', 'parent_id', 'zone_type', 'code', 'name']);

        return response()->json($this->page($query, fn (array $list) => $list));
    }

    private function saveDepartment(Request $request, Department $department, int $status): JsonResponse
    {
        $data = $request->validate([
            'type' => 'required|in:direction,service', 'name' => 'required|string|max:200',
            'parent_id' => ['bail', 'nullable', 'uuid', Rule::exists('departments', 'id')],
            'manager_id' => ['bail', 'nullable', 'uuid', $this->activeMember()], 'is_active' => 'boolean',
        ]) + ['parent_id' => null, 'manager_id' => null, 'is_active' => true];

        if ($data['parent_id'] !== null) {
            if ($department->exists && in_array($data['parent_id'], $this->withDescendants($department->id), true)) {
                throw self::invalid('parent_id', 'parent_cycle');
            }
            if ($data['type'] === 'direction' && Department::query()->whereKey($data['parent_id'])->value('type') !== 'direction') {
                throw self::invalid('parent_id', 'direction_parent');
            }
        }

        return $this->save($department, 'department', $data, $status, fn () => $this->formatDepartments([$department])[0]);
    }

    private function saveTeam(Request $request, Team $team, int $status): JsonResponse
    {
        $data = $request->validate([
            'department_id' => ['bail', 'required', 'uuid', Rule::exists('departments', 'id')], 'name' => 'required|string|max:200',
            'leader_id' => ['bail', 'nullable', 'uuid', $this->activeMember()], 'is_active' => 'boolean',
        ]) + ['leader_id' => null, 'is_active' => true];

        return $this->save($team, 'team', $data, $status, fn () => $this->formatTeams([$team])[0]);
    }

    /**
     * @param  array<string, mixed>  $data
     * @param  \Closure(): array<string, mixed>  $format
     */
    private function save(Department|Team $model, string $type, array $data, int $status, \Closure $format): JsonResponse
    {
        $before = $model->only(array_keys($data));
        $created = ! $model->exists;
        $model->fill($data + ['organization_id' => $this->context->organization->id])->save();
        $created
            ? $this->audit->record("$type.created", $type, $model->id, null, $data)
            : $this->audit->changes("$type.updated", $type, $model->id, $before, $data);

        return response()->json($format(), $status);
    }

    /**
     * @param  list<Department>  $departments
     * @return list<array<string, mixed>>
     */
    private function formatDepartments(array $departments): array
    {
        $managers = $this->present->people(array_column($departments, 'manager_id'));

        return array_map(fn (Department $d) => $d->only(self::DEPARTMENT) + ['manager' => $managers[$d->manager_id ?? ''] ?? null], $departments);
    }

    /**
     * @param  list<Team>  $teams
     * @return list<array<string, mixed>>
     */
    private function formatTeams(array $teams): array
    {
        $today = $this->context->organization->today();
        $counts = DB::table('user_assignments as a')
            ->join('organization_members as m', fn ($j) => $j->on('m.user_id', '=', 'a.user_id')->on('m.organization_id', '=', 'a.organization_id'))
            ->where('m.is_active', true)->whereIn('a.team_id', array_column($teams, 'id'))->where('a.starts_on', '<=', $today)
            ->where(fn ($q) => $q->whereNull('a.ends_on')->orWhere('a.ends_on', '>=', $today))
            ->groupBy('a.team_id')->selectRaw('a.team_id, count(DISTINCT a.user_id) AS agents')->pluck('agents', 'team_id');

        $leaders = $this->present->people(array_column($teams, 'leader_id'));

        return array_map(fn (Team $t) => $t->only(self::TEAM)
            + ['agent_count' => (int) ($counts[$t->id] ?? 0), 'leader' => $leaders[$t->leader_id ?? ''] ?? null], $teams);
    }

    /** @return list<string> */
    private function withDescendants(string $departmentId): array
    {
        return array_column(DB::select('WITH RECURSIVE tree AS (SELECT id FROM departments WHERE id = ?
            UNION SELECT d.id FROM departments d JOIN tree ON d.parent_id = tree.id) SELECT id FROM tree', [$departmentId]), 'id');
    }
}
