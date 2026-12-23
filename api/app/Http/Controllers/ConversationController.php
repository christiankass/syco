<?php

namespace App\Http\Controllers;

use App\Services\Conversations;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;

class ConversationController extends Controller
{
    public function directory(Request $request, Conversations $conversations): JsonResponse
    {
        $like = '%'.addcslashes($request->validate(['q' => 'required|string|min:2|max:100'])['q'], '\\%_').'%';

        return response()->json($this->page(
            $conversations->directory()->where(DB::raw("concat_ws(' ', first_name, last_name, middle_name, first_name)"), 'ilike', $like),
            function (array $rows) use ($conversations) {
                $people = $conversations->people(array_column($rows, 'organization_id', 'id'));

                return array_map(fn ($row) => $people[$row->id], $rows);
            },
        ));
    }

    public function index(Conversations $conversations): JsonResponse
    {
        return response()->json($this->page($conversations->mine(), fn (array $rows) => $conversations->format($rows)));
    }

    public function store(Request $request, Conversations $conversations): JsonResponse
    {
        [$id, $created] = $conversations->create($request->validate([
            'id' => 'required|uuid', 'type' => 'required|in:direct,group', 'name' => 'required_if:type,group|string|max:150',
            'member_ids' => 'required|array|min:1|max:'.Conversations::MAX_MEMBERS, 'member_ids.*' => 'uuid',
        ]));

        return response()->json($conversations->one($id), $created ? 201 : 200);
    }

    public function show(string $id, Conversations $conversations): JsonResponse
    {
        return response()->json($conversations->one($id) + ['members' => $conversations->members($id)]);
    }

    public function rename(Request $request, string $id, Conversations $conversations): JsonResponse
    {
        $conversations->rename($id, $request->validate(['name' => 'required|string|max:150'])['name']);

        return response()->json($conversations->one($id));
    }

    public function putMember(Request $request, string $id, string $userId, Conversations $conversations): JsonResponse
    {
        $userId = strtolower($userId);
        $conversations->putMember($id, $userId, $request->validate(['role' => 'required|in:member,admin'])['role']);

        return response()->json(collect($conversations->members($id))->firstWhere('person.id', $userId));
    }

    public function removeMember(string $id, string $userId, Conversations $conversations): Response
    {
        $conversations->removeMember($id, strtolower($userId));

        return response()->noContent();
    }

    public function messages(Request $request, string $id, Conversations $conversations): JsonResponse
    {
        $filter = $request->validate(['before_seq' => 'integer|min:1|prohibits:after_seq', 'after_seq' => 'integer|min:0', 'q' => 'string|min:2|max:100', 'limit' => 'integer|min:1|max:100'],
            ['before_seq.prohibits' => __('validation.custom_messages.cursor')]);

        return response()->json($conversations->history($id, $filter, (int) ($filter['limit'] ?? 25)));
    }

    public function send(Request $request, string $id, Conversations $conversations): JsonResponse
    {
        [$message, $created] = $conversations->send($id, $request->validate([
            'id' => 'required|uuid', 'body' => 'string|max:4000', 'media_ids' => 'array|min:1|max:10', 'media_ids.*' => 'uuid',
            'priority' => 'in:normal,important,urgent,critical', 'reply_to_id' => 'nullable|uuid', 'client_sent_at' => 'date',
        ]));

        return response()->json($message, $created ? 201 : 200);
    }

    public function receipts(Request $request, string $id, Conversations $conversations): Response
    {
        $data = $request->validate(['last_delivered_seq' => 'required|integer|min:0', 'last_read_seq' => 'integer|min:0']);
        $conversations->receipts($id, (int) $data['last_delivered_seq'], isset($data['last_read_seq']) ? (int) $data['last_read_seq'] : null);

        return response()->noContent();
    }

    public function mute(Request $request, string $id, Conversations $conversations): Response
    {
        $conversations->mute($id, $request->validate(['muted_until' => 'present|nullable|date'])['muted_until']);

        return response()->noContent();
    }
}
