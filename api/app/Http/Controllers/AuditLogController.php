<?php

namespace App\Http\Controllers;

use App\Services\Presenter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class AuditLogController extends Controller
{
    /** L'isolation de la base masque les structures et les accords des autres organisations. */
    private const ENTITY_NAME = "CASE l.entity_type
        WHEN 'user' THEN (SELECT concat_ws(' ', e.first_name, e.last_name) FROM users e WHERE e.id = l.entity_id)
        WHEN 'organization' THEN (SELECT e.name FROM organizations e WHERE e.id = l.entity_id)
        WHEN 'department' THEN (SELECT e.name FROM departments e WHERE e.id = l.entity_id)
        WHEN 'team' THEN (SELECT e.name FROM teams e WHERE e.id = l.entity_id)
        WHEN 'partnership' THEN (SELECT o.name FROM partnerships e JOIN organizations o ON o.id = e.partner_organization_id WHERE e.id = l.entity_id)
        END AS entity_name";

    public function index(Request $request): JsonResponse
    {
        $filter = $request->validate(['action' => 'string|max:100', 'user_id' => 'uuid', 'from' => 'date_format:Y-m-d', 'to' => 'date_format:Y-m-d']);
        $zone = $this->context->organization->timezone;
        $query = DB::table('audit_logs as l')->leftJoin('users as u', 'u.id', '=', 'l.user_id')->orderByDesc('l.id')
            ->when($filter['action'] ?? null, fn ($q, $v) => $q->where('l.action', $v))
            ->when($filter['user_id'] ?? null, fn ($q, $v) => $q->where('l.user_id', $v))
            ->when($filter['from'] ?? null, fn ($q, $v) => $q->where('l.created_at', '>=', Carbon::parse($v, $zone)->toIso8601String()))
            ->when($filter['to'] ?? null, fn ($q, $v) => $q->where('l.created_at', '<', Carbon::parse($v, $zone)->addDay()->toIso8601String()))
            ->select(['l.id', 'l.action', 'l.user_id', 'u.first_name', 'u.last_name', 'l.entity_type', 'l.entity_id', 'l.old_values', 'l.new_values', 'l.ip_address', 'l.created_at'])
            ->selectRaw(self::ENTITY_NAME);

        return response()->json($this->page($query, fn (array $rows) => array_map(fn ($r) => [
            'action' => $r->action, 'user' => $r->user_id ? ['id' => $r->user_id, 'name' => Presenter::fullName($r)] : null,
            'entity_type' => $r->entity_type, 'entity_id' => $r->entity_id, 'entity_name' => $r->entity_name,
            'old_values' => $r->old_values === null ? null : json_decode($r->old_values), 'new_values' => $r->new_values === null ? null : json_decode($r->new_values),
            'ip_address' => $r->ip_address, 'created_at' => Presenter::time($r->created_at),
        ], $rows)));
    }
}
