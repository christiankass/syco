<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Services\Accounts;
use App\Services\UserImport;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class AccountController extends Controller
{
    private const ROLES = 'cousp_admin,coordinator,partner_admin,service_manager,team_leader,field_agent,observer';

    public function index(Request $request): JsonResponse
    {
        $request->merge($request->has('is_active') ? ['is_active' => filter_var($request->query('is_active'), FILTER_VALIDATE_BOOL, FILTER_NULL_ON_FAILURE)] : []);
        $filter = $request->validate(['q' => 'string|min:2|max:100', 'role' => 'in:'.self::ROLES, 'is_active' => 'boolean', 'organization_id' => 'uuid']);

        return response()->json($this->context->within($filter['organization_id'] ?? null, function () use ($filter) {
            $organization = $this->context->organization;
            $query = DB::table('organization_members as m')->join('users as u', 'u.id', '=', 'm.user_id')
                ->where('m.organization_id', $organization->id)->orderBy('u.last_name')->orderBy('u.first_name')->orderBy('u.id')
                ->select(['u.id', 'u.last_name', 'u.first_name'])
                ->when($filter['q'] ?? null, function ($query, $text) {
                    $like = '%'.addcslashes($text, '\\%_').'%';
                    $query->where(fn ($q) => $q->where(DB::raw("concat_ws(' ', u.first_name, u.last_name, u.middle_name, u.first_name)"), 'ilike', $like)
                        ->orWhere('u.phone', 'ilike', $like)->orWhere('m.employee_number', 'ilike', $like));
                })
                ->when(isset($filter['is_active']), fn ($q) => $q->where(DB::raw('(m.is_active AND u.is_active)'), $filter['is_active']))
                ->when($filter['role'] ?? null, fn ($q, $role) => $q->whereExists(fn ($r) => $r->from('user_roles as ur')
                    ->join('roles as r', 'r.id', '=', 'ur.role_id')->whereColumn('ur.user_id', 'm.user_id')
                    ->where('ur.organization_id', $organization->id)->where('r.code', $role)));

            return $this->page($query, fn (array $rows) => $this->present->users($organization, array_column($rows, 'id')));
        }));
    }

    public function store(Request $request, Accounts $accounts): JsonResponse
    {
        $organizationId = $request->validate(['organization_id' => 'uuid'])['organization_id'] ?? null;
        $user = $this->context->within($organizationId, function () use ($request, $accounts) {
            $data = $request->validate([
                'email' => 'required|string|email|max:190', 'first_name' => 'required|string|max:80', 'last_name' => 'required|string|max:80',
                'assignment' => 'nullable|array', 'roles' => 'required|array|min:1',
            ] + $this->profileRules() + $this->roleRules() + $this->assignmentRules('assignment.', 'required_with:assignment'));

            return $this->one($accounts->create($data));
        });

        return response()->json($user, 201);
    }

    /** Une liste enregistrée en CSV. `dry_run` la contrôle sans rien créer. */
    public function import(Request $request, UserImport $import): JsonResponse
    {
        $data = $request->validate(['content' => 'required|string|max:1000000', 'dry_run' => 'required|boolean', 'organization_id' => 'uuid']);

        return response()->json($this->context->within($data['organization_id'] ?? null, fn () => $import->run($data['content'], $data['dry_run'])));
    }

    public function show(string $id): JsonResponse
    {
        return response()->json($this->one($id));
    }

    public function update(Request $request, Accounts $accounts, string $id): JsonResponse
    {
        $data = $request->validate(['first_name' => 'string|min:1|max:80', 'last_name' => 'string|min:1|max:80'] + $this->profileRules());
        $accounts->update($id, $data);

        return $this->show($id);
    }

    public function setRoles(Request $request, Accounts $accounts, string $id): JsonResponse
    {
        $accounts->replaceRoles($id, $request->validate(['roles' => 'present|array'] + $this->roleRules())['roles']);

        return $this->show($id);
    }

    public function assign(Request $request, Accounts $accounts, string $id): JsonResponse
    {
        $accounts->exists($id) || throw ApiException::notFound();
        $accounts->assign($id, $request->validate($this->assignmentRules('', 'required')));

        return response()->json($this->one($id), 201);
    }

    public function resetTwoFactor(Accounts $accounts, string $id): Response
    {
        $accounts->resetTwoFactor($id);

        return response()->noContent();
    }

    public function roles(): JsonResponse
    {
        $query = DB::table('roles as r')->whereNull('organization_id')->orderBy('code')->select(['r.code', 'r.name'])
            ->selectRaw('(SELECT json_agg(permission_code ORDER BY permission_code) FROM role_permissions WHERE role_id = r.id) AS permissions')
            ->whereNotIn('code', $this->context->organization->isCoordinator() ? ['partner_admin'] : ['cousp_admin', 'coordinator']);

        return response()->json($this->page($query, fn (array $rows) => array_map(
            fn ($r) => ['code' => $r->code, 'name' => $r->name, 'permissions' => json_decode($r->permissions ?? '[]')], $rows)));
    }

    /** @return array<string, mixed> */
    private function one(string $id): array
    {
        return $this->present->users($this->context->organization, [$id])[0] ?? throw ApiException::notFound();
    }

    /** @return array<string, string> */
    private function profileRules(): array
    {
        return ['middle_name' => 'nullable|string|max:80', 'phone' => 'nullable|string|max:30', 'employee_number' => 'nullable|string|max:50',
            'job_title' => 'nullable|string|max:150', 'is_active' => 'boolean'];
    }

    /** @return array<string, mixed> */
    private function roleRules(): array
    {
        return [
            'roles.*' => 'array', 'roles.*.role' => 'required|in:'.self::ROLES,
            'roles.*.department_id' => ['bail', 'nullable', 'uuid', 'prohibits:roles.*.team_id', Rule::exists('departments', 'id')],
            'roles.*.team_id' => ['bail', 'nullable', 'uuid', Rule::exists('teams', 'id')],
        ];
    }

    /** @return array<string, mixed> */
    private function assignmentRules(string $prefix, string $required): array
    {
        $team = Rule::exists('teams', 'id')->where('department_id', (string) request()->string("{$prefix}department_id"));

        return [
            "{$prefix}department_id" => ['bail', $required, 'uuid', Rule::exists('departments', 'id')],
            "{$prefix}team_id" => ['bail', 'nullable', 'uuid', $team],
            "{$prefix}zone_id" => ['bail', 'nullable', 'uuid', Rule::exists('geographic_zones', 'id')],
            "{$prefix}reporting_weekdays" => [$prefix === '' ? 'present' : 'present_with:assignment', 'array', 'max:7'],
            "{$prefix}reporting_weekdays.*" => 'integer|min:1|max:7|distinct',
            "{$prefix}starts_on" => [$required, 'date_format:Y-m-d'],
            "{$prefix}ends_on" => ['nullable', 'date_format:Y-m-d', "after_or_equal:{$prefix}starts_on"],
        ];
    }
}
