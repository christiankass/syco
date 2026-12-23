<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Organization;
use App\Models\User;
use App\Notifications\PasswordLink;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/** Comptes, rôles et affectations de l'organisation du contexte. */
class Accounts
{
    private const IDENTITY = ['first_name', 'middle_name', 'last_name', 'phone'];

    private const MEMBERSHIP = ['employee_number', 'job_title', 'is_active'];

    private const COORDINATOR_ROLES = ['cousp_admin', 'coordinator'];

    /** Ces rôles administrent ou coordonnent : ils portent toujours sur toute l'organisation. */
    private const WIDE_ROLES = ['cousp_admin', 'coordinator', 'partner_admin'];

    /** Empreinte d'un mot de passe que personne ne connaît, en attendant celui de la personne. Une seule par requête : son calcul est lent. */
    private ?string $unusable = null;

    public function __construct(private readonly AccessContext $context, private readonly Audit $audit, private readonly Presenter $present) {}

    /** @param array<string, mixed> $data */
    public function create(array $data): string
    {
        $organization = $this->context->organization;
        $email = Str::lower($data['email']);
        $user = User::query()->where(DB::raw('lower(email)'), $email)->first();

        if ($user !== null) {
            // Rattacher un compte existant révèle son identité : seul le COUSP le peut
            if (! $this->context->can('organizations.manage') || $this->membership($user->id) !== null) {
                throw new ApiException(409, 'ALREADY_EXISTS', $this->membership($user->id) ? null : __('errors.detail.existing_account'));
            }
        } else {
            $user = User::query()->create(array_intersect_key($data, array_flip(self::IDENTITY))
                + ['email' => $email, 'password' => $this->unusable ??= Hash::make(Str::random(64)), 'language' => $organization->default_language]);
        }
        DB::table('organization_members')->insert(['organization_id' => $organization->id, 'user_id' => $user->id,
            'employee_number' => $data['employee_number'] ?? null, 'job_title' => $data['job_title'] ?? null, 'is_active' => $data['is_active'] ?? true]);

        $this->audit->record('user.created', 'user', $user->id, null, ['email' => $email]);
        $this->setRoles($user->id, $data['roles']);
        if (isset($data['assignment'])) {
            $this->assign($user->id, $data['assignment']);
        }
        if ($user->activated_at === null) {
            $user->notify(PasswordLink::invitation($user, $organization->name));
        }

        return $user->id;
    }

    /** @param array<string, mixed> $data */
    public function update(string $userId, array $data): void
    {
        $user = $this->target($userId);
        $identity = array_intersect_key($data, array_flip(self::IDENTITY));
        $membership = array_intersect_key($data, array_flip(self::MEMBERSHIP));
        $before = $user->only(self::IDENTITY) + (array) $this->membership($userId);

        if (array_diff_assoc($identity, $user->only(self::IDENTITY)) !== []) {
            $this->ensureIdentityEditable($user);
            $user->fill($identity)->save();
        }
        if ($membership !== []) {
            DB::table('organization_members')->where('organization_id', $this->context->organization->id)->where('user_id', $userId)->update($membership);
        }
        if (($membership['is_active'] ?? true) === false) {
            $user->tokens()->where('organization_id', $this->context->organization->id)->delete();   // les sessions sont contrôlées à chaque appel
            Realtime::disconnect($userId);
        }
        $this->audit->changes('user.updated', 'user', $userId, $before, $data);
    }

    /** @param list<array{role: string, department_id?: string|null, team_id?: string|null}> $roles */
    public function replaceRoles(string $userId, array $roles): void
    {
        $this->target($userId);
        $this->setRoles($userId, $roles);
    }

    public function resetTwoFactor(string $userId): void
    {
        $user = $this->target($userId);
        $this->ensureIdentityEditable($user);
        $user->forceFill(['two_factor_secret' => null, 'two_factor_confirmed_at' => null])->save();
        $user->tokens()->delete();
        Realtime::disconnect($userId);
        $this->audit->record('two_factor.reset', 'user', $userId);
    }

    /** @param array<string, mixed> $data */
    public function assign(string $userId, array $data): void
    {
        $organizationId = $this->context->organization->id;
        $rows = fn () => DB::table('user_assignments')->where('organization_id', $organizationId)->where('user_id', $userId);
        $start = $data['starts_on'];

        // Une affectation déjà commencée reste dans l'historique ; une affectation prévue plus tard est remplacée
        if ($rows()->where('starts_on', '>', $start)->where('starts_on', '<=', $this->context->organization->today())->exists()) {
            throw ValidationException::withMessages(['starts_on' => __('validation.custom_messages.assignment_order')]);
        }
        $rows()->where('starts_on', '>=', $start)->delete();
        $rows()->where(fn ($q) => $q->whereNull('ends_on')->orWhere('ends_on', '>=', $start))
            ->update(['ends_on' => now()->parse($start)->subDay()->toDateString()]);
        DB::table('user_assignments')->insert([
            'organization_id' => $organizationId, 'user_id' => $userId, 'department_id' => $data['department_id'],
            'team_id' => $data['team_id'] ?? null, 'zone_id' => $data['zone_id'] ?? null,
            'reporting_weekdays' => '{'.implode(',', $data['reporting_weekdays']).'}', 'starts_on' => $start, 'ends_on' => $data['ends_on'] ?? null,
        ]);
        $this->audit->record('user.assigned', 'user', $userId, null, $data);
    }

    public function exists(string $userId): bool
    {
        return $this->membership($userId) !== null;
    }

    /** @param list<array{role: string, department_id?: string|null, team_id?: string|null}> $roles */
    private function setRoles(string $userId, array $roles): void
    {
        $organization = $this->context->organization;
        $catalog = DB::table('roles')->whereNull('organization_id')->pluck('id', 'code');
        $rows = [];
        foreach ($roles as $i => $role) {
            $scope = ['department_id' => $role['department_id'] ?? null, 'team_id' => $role['team_id'] ?? null];
            if (! self::roleFits($role['role'], $organization)) {
                throw ValidationException::withMessages(["roles.$i.role" => __('validation.custom_messages.role_kind')]);
            }
            if (in_array($role['role'], self::WIDE_ROLES, true) && array_filter($scope) !== []) {
                throw ValidationException::withMessages(["roles.$i.role" => __('validation.custom_messages.role_scope')]);
            }
            $rows[implode('|', [$role['role'], ...$scope])] = $scope
                + ['organization_id' => $organization->id, 'user_id' => $userId, 'role_id' => $catalog[$role['role']]];
        }
        $this->ensureNotAbove(array_column($roles, 'role'));

        $before = $this->present->roles($organization, [$userId])[$userId] ?? [];
        DB::table('user_roles')->where('organization_id', $organization->id)->where('user_id', $userId)->delete();
        DB::table('user_roles')->insert(array_values($rows));
        $this->audit->record('user.roles_changed', 'user', $userId, ['roles' => $before],
            ['roles' => $this->present->roles($organization, [$userId])[$userId] ?? []]);
    }

    public static function roleFits(string $role, Organization $organization): bool
    {
        return $organization->isCoordinator() ? $role !== 'partner_admin' : ! in_array($role, self::COORDINATOR_ROLES, true);
    }

    /** Le compte visé : membre de l'organisation, pas soi-même, et sans droits supérieurs aux siens. */
    private function target(string $userId): User
    {
        $user = $this->exists($userId) ? User::query()->find($userId) : null;
        if ($user === null) {
            throw ApiException::notFound();
        }
        if ($userId === $this->context->user->id) {
            throw ApiException::forbidden(__('errors.detail.own_account'));
        }
        if ($user->is_super_admin && ! $this->context->user->is_super_admin) {
            throw ApiException::forbidden(__('errors.detail.higher_rights'));
        }
        $this->ensureNotAbove(array_column($this->present->roles($this->context->organization, [$userId])[$userId] ?? [], 'role'));

        return $user;
    }

    /** @param list<string> $roles */
    private function ensureNotAbove(array $roles): void
    {
        $permissions = DB::table('role_permissions as rp')->join('roles as r', 'r.id', '=', 'rp.role_id')
            ->whereIn('r.code', $roles)->whereIn('rp.permission_code', AccessContext::SENSITIVE)->distinct()->pluck('rp.permission_code');
        foreach ($permissions as $permission) {
            $this->context->can($permission) || throw ApiException::forbidden(__('errors.detail.higher_rights'));
        }
    }

    /** Nom, téléphone et second facteur sont communs à toutes les organisations d'une personne. */
    private function ensureIdentityEditable(User $user): void
    {
        if (! $this->context->can('organizations.manage')
            && DB::selectOne('SELECT app_belongs_elsewhere(?) AS elsewhere', [$user->id])->elsewhere) {
            throw ApiException::forbidden(__('errors.detail.shared_identity'));
        }
    }

    private function membership(string $userId): ?object
    {
        return DB::table('organization_members')->where('organization_id', $this->context->organization->id)
            ->where('user_id', $userId)->first(self::MEMBERSHIP);
    }
}
