<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Services\Realtime;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class RealtimeController extends Controller
{
    /** Chacun n'écoute que son propre canal, dans l'organisation où il est connecté. */
    public function authorizeChannel(Request $request): JsonResponse
    {
        $data = $request->validate(['socket_id' => ['required', 'string', 'regex:/^\d+\.\d+$/D'], 'channel_name' => 'required|string|max:200']);
        $user = $this->context->user->id;
        $server = Realtime::server();
        if (! $server || $data['channel_name'] !== 'presence-'.Realtime::channel($user, $this->context->organization->id)) {
            throw ApiException::forbidden();
        }

        return response()->json(json_decode($server->authorizePresenceChannel($data['channel_name'], $data['socket_id'], $user)));
    }
}
