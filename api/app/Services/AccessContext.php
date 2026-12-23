<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Department;
use App\Models\Organization;
use App\Models\User;
use Closure;
use Illuminate\Support\Facades\DB;

/**
 * Qui agit, et pour quelle organisation. Pose les paramètres lus par l'isolation de PostgreSQL :
 * ils ne valent que pour la transaction en cours, d'où l'obligation d'en ouvrir une avant start().
 */
class AccessContext
{
    /** Droits d'administration ou ouvrant sur d'autres organisations : ils se comparent avant toute attribution. */
    public const SENSITIVE = ['users.manage', 'roles.assign', 'structures.manage', 'workflows.manage', 'templates.manage',
        'organizations.manage', 'partnerships.manage', 'audit.view', 'reports.view_partners', 'alerts.publish',
        'conversations.create_cross_group'];

    public User $user;

    /** Organisation visée par les requêtes. Diffère de l'organisation active pendant within(). */
    public Organization $organization;

    /** @var array<string, bool> code de permission => porte sur toute l'organisation */
    private array $permissions = [];

    /** @var array<string, array{departments: list<string>, teams: list<string>}> portées limitées, sous-services compris */
    private array $scopes = [];

    /** @var list<string> */
    private array $roles = [];

    public function start(User $user, string $organizationId): void
    {
        $this->user = $user;
        $this->applyToDatabase($organizationId);

        $organization = Organization::query()->whereKey($organizationId)->where('is_active', true)
            ->whereExists(fn ($q) => $q->from('organization_members')->where('organization_id', $organizationId)
                ->where('user_id', $user->id)->where('is_active', true))->first();
        if (! $organization || ! $user->is_active) {
            throw new ApiException(401, 'ACCOUNT_SUSPENDED');
        }
        $this->organization = $organization;
        $this->loadPermissions();
        app()->setLocale($user->language);
    }

    /**
     * Exécute une action dans une autre organisation, avec les droits de l'organisation active.
     *
     * @template T
     *
     * @param  Closure(): T  $action
     * @return T
     */
    public function within(?string $organizationId, Closure $action): mixed
    {
        if ($organizationId === null || $organizationId === $this->organization->id) {
            return $action();
        }
        if (! $this->can('organizations.manage')) {
            throw ApiException::forbidden();
        }
        $home = $this->organization;
        $target = Organization::query()->find($organizationId) ?? throw ApiException::notFound();
        $this->organization = $target;
        $this->applyToDatabase($target->id);
        try {
            return $action();
        } finally {
            $this->organization = $home;
            // Après une erreur SQL la transaction est annulée de toute façon
            rescue(fn () => $this->applyToDatabase($home->id), report: false);
        }
    }

    /**
     * Pour une tâche : la base n'ouvre ces lignes qu'à cette personne, quel que soit le compte PostgreSQL.
     *
     * @template T
     *
     * @param  callable(): T  $action
     * @return T
     */
    public static function actingAs(string $userId, string $organizationId, callable $action): mixed
    {
        return DB::transaction(function () use ($userId, $organizationId, $action) {
            DB::select("SELECT set_config('app.user_id', ?, true), set_config('app.organization_id', ?, true)", [$userId, $organizationId]);

            return $action();
        });
    }

    /**
     * Pour une tâche qui lit à la place d'une personne : ses droits du moment, et l'isolation du site.
     * Le compte des tâches ignore l'isolation, d'où le changement de rôle.
     *
     * @template T
     *
     * @param  Closure(): T  $action
     * @return T
     */
    public function runAs(string $userId, string $organizationId, Closure $action): mixed
    {
        return DB::transaction(function () use ($userId, $organizationId, $action) {
            DB::statement('SET LOCAL ROLE syco_app');
            $this->start(User::query()->findOrFail($userId), $organizationId);

            return $action();
        });
    }

    /**
     * Une permission sensible ne vaut que si le rôle porte sur toute l'organisation.
     * Pour les autres, l'appelant doit encore contrôler la portée (équipe ou service).
     */
    public function can(string $permission): bool
    {
        if ($this->user->is_super_admin) {
            return true;
        }

        return in_array($permission, self::SENSITIVE, true)
            ? ($this->permissions[$permission] ?? false)
            : isset($this->permissions[$permission]);
    }

    /**
     * Portée d'une permission : null pour toute l'organisation, sinon les services et équipes autorisés.
     *
     * @return array{departments: list<string>, teams: list<string>}|null
     */
    public function scope(string $permission): ?array
    {
        return $this->user->is_super_admin || ($this->permissions[$permission] ?? false)
            ? null
            : $this->scopes[$permission] ?? ['departments' => [], 'teams' => []];
    }

    public function covers(string $permission, string $departmentId, ?string $teamId): bool
    {
        $scope = $this->scope($permission);

        return $scope === null || in_array($departmentId, $scope['departments'], true) || in_array($teamId, $scope['teams'], true);
    }

    /** Ouvre la lecture des rapports partagés par les partenaires, jusqu'à la fin de la requête. */
    public function openPartnerReports(): void
    {
        $this->authorize('reports.view_partners');
        DB::select("SELECT set_config('app.cross_read', 'on', true)");
    }

    public function authorize(string $permission): void
    {
        $this->can($permission) || throw ApiException::forbidden();
    }

    /** @return list<string> */
    public function permissionCodes(): array
    {
        $codes = DB::table('permissions')->orderBy('code')->pluck('code')->all();

        return array_values(array_filter($codes, $this->can(...)));
    }

    public function mustEnableTwoFactor(): bool
    {
        return ! $this->user->hasTwoFactor()
            && ($this->user->is_super_admin || array_intersect($this->roles, config('syco.two_factor_roles')) !== []);
    }

    private function applyToDatabase(string $organizationId): void
    {
        DB::select("SELECT set_config('app.user_id', ?, true), set_config('app.organization_id', ?, true), set_config('app.cross_read', '', true)",
            [$this->user->id, $organizationId]);
    }

    private function loadPermissions(): void
    {
        $this->permissions = $this->scopes = $this->roles = [];
        $rows = DB::table('user_roles as ur')->join('roles as r', 'r.id', '=', 'ur.role_id')
            ->join('role_permissions as rp', 'rp.role_id', '=', 'r.id')
            ->where('ur.organization_id', $this->organization->id)->where('ur.user_id', $this->user->id)
            ->get(['r.code', 'rp.permission_code', 'ur.department_id', 'ur.team_id']);
        $trees = [];
        foreach ($rows as $row) {
            $everywhere = $row->department_id === null && $row->team_id === null;
            $this->permissions[$row->permission_code] = $everywhere || ($this->permissions[$row->permission_code] ?? false);
            $this->roles[] = $row->code;
            if (! $everywhere) {
                $scope = &$this->scopes[$row->permission_code];
                $scope ??= ['departments' => [], 'teams' => []];
                if ($row->team_id !== null) {
                    $scope['teams'][] = $row->team_id;
                } else {
                    $scope['departments'] = [...$scope['departments'], ...$trees[$row->department_id] ??= Department::withDescendants($row->department_id)];
                }
                unset($scope);
            }
        }
    }
}
