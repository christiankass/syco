<?php

namespace App\Http\Controllers;

use App\Services\Presenter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class AuditLogController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $filter = $request->validate(['action' => 'string|max:100', 'user_id' => 'uuid', 'from' => 'date_format:Y-m-d', 'to' => 'date_format:Y-m-d']);
        $zone = $this->context->organization->timezone;
        $query = DB::table('audit_logs as l')->leftJoin('users as u', 'u.id', '=', 'l.user_id')->orderByDesc('l.id')
            ->when($filter['action'] ?? null, fn ($q, $v) => $q->where('l.action', $v))
            ->when($filter['user_id'] ?? null, fn ($q, $v) => $q->where('l.user_id', $v))
            ->when($filter['from'] ?? null, fn ($q, $v) => $q->where('l.created_at', '>=', Carbon::parse($v, $zone)->toIso8601String()))
            ->when($filter['to'] ?? null, fn ($q, $v) => $q->where('l.created_at', '<', Carbon::parse($v, $zone)->addDay()->toIso8601String()))
            ->select(['l.id', 'l.action', 'l.user_id', 'u.first_name', 'u.last_name', 'l.entity_type', 'l.entity_id', 'l.old_values', 'l.new_values', 'l.ip_address', 'l.created_at']);

        return response()->json($this->page($query, fn (array $rows) => array_map(fn ($r) => [
            'action' => $r->action, 'user' => $r->user_id ? ['id' => $r->user_id, 'name' => Presenter::fullName($r)] : null,
            'entity_type' => $r->entity_type, 'entity_id' => $r->entity_id,
            'old_values' => $r->old_values === null ? null : json_decode($r->old_values), 'new_values' => $r->new_values === null ? null : json_decode($r->new_values),
            'ip_address' => $r->ip_address, 'created_at' => Presenter::time($r->created_at),
        ], $rows)));
    }
}
