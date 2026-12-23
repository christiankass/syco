<?php

namespace App\Services;

use Illuminate\Database\Query\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/** Lecture du journal d'audit, pour l'écran et pour les exports. */
class AuditLog
{
    public const FILTERS = ['action' => 'string|max:100', 'user_id' => 'uuid', 'from' => 'date_format:Y-m-d', 'to' => 'date_format:Y-m-d'];

    /** L'isolation de la base masque les structures et les accords des autres organisations. */
    private const ENTITY_NAME = "CASE l.entity_type
        WHEN 'user' THEN (SELECT concat_ws(' ', e.first_name, e.last_name) FROM users e WHERE e.id = l.entity_id)
        WHEN 'organization' THEN (SELECT e.name FROM organizations e WHERE e.id = l.entity_id)
        WHEN 'department' THEN (SELECT e.name FROM departments e WHERE e.id = l.entity_id)
        WHEN 'team' THEN (SELECT e.name FROM teams e WHERE e.id = l.entity_id)
        WHEN 'partnership' THEN (SELECT o.name FROM partnerships e JOIN organizations o ON o.id = e.partner_organization_id WHERE e.id = l.entity_id)
        END AS entity_name";

    public function __construct(private readonly AccessContext $context) {}

    /** @param array<string, mixed> $filter filtres déjà validés */
    public function query(array $filter): Builder
    {
        $zone = $this->context->organization->timezone;

        return DB::table('audit_logs as l')->leftJoin('users as u', 'u.id', '=', 'l.user_id')->orderByDesc('l.id')
            ->when($filter['action'] ?? null, fn ($q, $v) => $q->where('l.action', $v))
            ->when($filter['user_id'] ?? null, fn ($q, $v) => $q->where('l.user_id', $v))
            ->when($filter['from'] ?? null, fn ($q, $v) => $q->where('l.created_at', '>=', Carbon::parse($v, $zone)->toIso8601String()))
            ->when($filter['to'] ?? null, fn ($q, $v) => $q->where('l.created_at', '<', Carbon::parse($v, $zone)->addDay()->toIso8601String()))
            ->select(['l.id', 'l.action', 'l.user_id', 'u.first_name', 'u.last_name', 'l.entity_type', 'l.entity_id', 'l.old_values', 'l.new_values', 'l.ip_address', 'l.created_at'])
            ->selectRaw(self::ENTITY_NAME);
    }
}
