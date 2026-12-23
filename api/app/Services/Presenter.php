<?php

namespace App\Services;

use App\Models\Organization;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/** Formes JSON communes à plusieurs routes, telles que décrites dans docs/api/openapi.yaml. */
class Presenter
{
    /** @return array<string, mixed> */
    public function me(AccessContext $context): array
    {
        $user = $context->user;
        $member = DB::table('organization_members')->where('organization_id', $context->organization->id)->where('user_id', $user->id)->first();
        $organizations = DB::table('organization_members as m')->join('organizations as o', 'o.id', '=', 'm.organization_id')
            ->where('m.user_id', $user->id)->where('m.is_active', true)->where('o.is_active', true)
            ->orderBy('o.name')->get(['o.id', 'o.name'])->all();

        return [
            'id' => $user->id, 'email' => $user->email,
            'first_name' => $user->first_name, 'middle_name' => $user->middle_name, 'last_name' => $user->last_name,
            'phone' => $user->phone, 'employee_number' => $member?->employee_number, 'job_title' => $member?->job_title,
            'language' => $user->language, 'availability' => $user->availability,
            'two_factor_enabled' => $user->hasTwoFactor(), 'two_factor_required' => $context->mustEnableTwoFactor(),
            'active_organization' => $this->organization($context->organization),
            'organizations' => $organizations,
            'assignment' => $this->assignments($context->organization, [$user->id])[$user->id] ?? null,
            'permissions' => $context->permissionCodes(),
        ];
    }

    /** @return array<string, mixed> */
    public function organization(Organization $o): array
    {
        return $o->only(['id', 'kind', 'code', 'name', 'timezone', 'default_language', 'is_active']);
    }

    /**
     * Comptes d'une organisation, en trois requêtes quel que soit leur nombre.
     *
     * @param  list<string>  $ids
     * @return list<array<string, mixed>>
     */
    public function users(Organization $organization, array $ids): array
    {
        $users = DB::table('organization_members as m')->join('users as u', 'u.id', '=', 'm.user_id')
            ->where('m.organization_id', $organization->id)->whereIn('m.user_id', $ids)
            ->get(['u.id', 'u.email', 'u.first_name', 'u.middle_name', 'u.last_name', 'u.phone', 'm.employee_number', 'm.job_title',
                'u.last_seen_at', 'u.activated_at', DB::raw('(m.is_active AND u.is_active) AS is_active')])->keyBy('id');
        $assignments = $this->assignments($organization, $ids);
        $roles = $this->roles($organization, $ids);

        $result = [];
        foreach ($ids as $id) {
            if ($u = $users[$id] ?? null) {
                $result[] = [
                    'id' => $u->id, 'email' => $u->email, 'first_name' => $u->first_name, 'middle_name' => $u->middle_name,
                    'last_name' => $u->last_name, 'phone' => $u->phone, 'employee_number' => $u->employee_number, 'job_title' => $u->job_title,
                    'is_active' => $u->is_active, 'invitation_pending' => $u->activated_at === null,
                    'last_seen_at' => self::time($u->last_seen_at), 'organization' => ['id' => $organization->id, 'name' => $organization->name],
                    'assignment' => $assignments[$id] ?? null, 'roles' => $roles[$id] ?? [],
                ];
            }
        }

        return $result;
    }

    /**
     * L'affectation en cours, sinon la prochaine.
     *
     * @param  list<string>  $ids
     * @return array<string, array<string, mixed>>
     */
    public function assignments(Organization $organization, array $ids): array
    {
        $today = $organization->today();
        $rows = DB::table('user_assignments as a')->join('departments as d', 'd.id', '=', 'a.department_id')
            ->leftJoin('teams as t', 't.id', '=', 'a.team_id')->leftJoin('geographic_zones as z', 'z.id', '=', 'a.zone_id')
            ->where('a.organization_id', $organization->id)->whereIn('a.user_id', $ids)
            ->where(fn ($q) => $q->whereNull('a.ends_on')->orWhere('a.ends_on', '>=', $today))
            ->orderBy('a.starts_on')
            ->get(['a.user_id', 'a.department_id', 'd.name as department', 'a.team_id', 't.name as team', 'a.zone_id', 'z.name as zone',
                DB::raw('array_to_json(a.reporting_weekdays) AS weekdays'), 'a.starts_on', 'a.ends_on']);

        return $rows->groupBy('user_id')->map(function (Collection $list) use ($today) {
            $a = $list->last(fn ($row) => $row->starts_on <= $today) ?? $list->first();

            return [
                'department' => ['id' => $a->department_id, 'name' => $a->department],
                'team' => $a->team_id ? ['id' => $a->team_id, 'name' => $a->team] : null,
                'zone' => $a->zone_id ? ['id' => $a->zone_id, 'name' => $a->zone] : null,
                'reporting_weekdays' => json_decode($a->weekdays), 'starts_on' => $a->starts_on, 'ends_on' => $a->ends_on,
            ];
        })->all();
    }

    /**
     * @param  list<string>  $ids
     * @return array<string, list<array<string, mixed>>>
     */
    public function roles(Organization $organization, array $ids): array
    {
        return DB::table('user_roles as ur')->join('roles as r', 'r.id', '=', 'ur.role_id')
            ->where('ur.organization_id', $organization->id)->whereIn('ur.user_id', $ids)->orderBy('r.code')->orderBy('ur.id')
            ->get(['ur.user_id', 'r.code', 'ur.department_id', 'ur.team_id'])->groupBy('user_id')
            ->map(fn (Collection $list) => $list->map(fn ($r) => ['role' => $r->code, 'department_id' => $r->department_id, 'team_id' => $r->team_id])->values()->all())
            ->all();
    }

    /**
     * @param  array<int, string|null>  $ids
     * @return array<string, array{id: string, name: string}>
     */
    public function people(array $ids): array
    {
        return DB::table('users')->whereIn('id', array_filter($ids))->get(['id', 'first_name', 'last_name'])
            ->mapWithKeys(fn ($u) => [$u->id => ['id' => $u->id, 'name' => self::fullName($u)]])->all();
    }

    public static function fullName(User|\stdClass $u): string
    {
        return trim("$u->first_name $u->last_name");
    }

    /** @return array<string, mixed> */
    public static function media(string $id, \stdClass $f): array
    {
        return [
            'id' => $id, 'kind' => $f->kind, 'original_name' => $f->original_name, 'mime_type' => $f->mime_type, 'byte_size' => $f->byte_size,
            'sha256' => $f->sha256, 'duration_ms' => $f->duration_ms, 'captured_at' => self::time($f->captured_at),
            'received_bytes' => $f->received_bytes, 'upload_status' => $f->upload_status, 'has_thumbnail' => $f->thumbnail_path !== null,
        ];
    }

    public static function time(?string $value): ?string
    {
        return $value === null ? null : Carbon::parse($value)->utc()->toIso8601ZuluString();
    }
}
