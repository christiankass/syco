<?php

namespace App\Http\Controllers;

use App\Services\AuditLog;
use App\Services\Presenter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class AuditLogController extends Controller
{
    public function index(Request $request, AuditLog $log): JsonResponse
    {
        $query = $log->query($request->validate(AuditLog::FILTERS));

        return response()->json($this->page($query, fn (array $rows) => array_map(fn ($r) => [
            'action' => $r->action, 'user' => $r->user_id ? ['id' => $r->user_id, 'name' => Presenter::fullName($r)] : null,
            'entity_type' => $r->entity_type, 'entity_id' => $r->entity_id, 'entity_name' => $r->entity_name,
            'old_values' => $r->old_values === null ? null : json_decode($r->old_values), 'new_values' => $r->new_values === null ? null : json_decode($r->new_values),
            'ip_address' => $r->ip_address, 'created_at' => Presenter::time($r->created_at),
        ], $rows)));
    }
}
