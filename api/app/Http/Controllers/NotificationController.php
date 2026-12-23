<?php

namespace App\Http\Controllers;

use App\Models\Department;
use App\Services\Notifications;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class NotificationController extends Controller
{
    public function index(Request $request, Notifications $notifications): JsonResponse
    {
        $filter = $request->validate(['unread' => 'in:true,false', 'category' => Rule::in(array_keys(Notifications::CATEGORIES))]);
        $query = $notifications->mine()->orderByDesc('created_at')->orderByDesc('id')
            ->when(($filter['unread'] ?? null) === 'true', fn ($q) => $q->whereNull('read_at'))
            ->when($filter['category'] ?? null, fn ($q, $category) => $q->whereIn('type', Notifications::CATEGORIES[$category]));

        return response()->json($this->page($query, $notifications->format(...)) + ['unread_count' => $notifications->unread()]);
    }

    public function markRead(Request $request, Notifications $notifications): Response
    {
        $data = $request->validate(['ids' => 'required_without_all:all,entity_id|prohibits:all,entity_id|array|min:1|max:200', 'ids.*' => 'uuid', 'all' => 'boolean|in:1|prohibits:entity_id', 'entity_id' => 'uuid']);
        isset($data['entity_id']) ? $notifications->markSeen($data['entity_id']) : $notifications->markRead($data['ids'] ?? null);

        return response()->noContent();
    }

    public function publish(Request $request, Notifications $notifications): JsonResponse
    {
        $home = $this->context->organization->id;
        $ids = fn (string $table, bool $own = true) => Rule::exists($table, 'id')->when($own, fn ($rule) => $rule->where('organization_id', $home));
        $data = $request->validate([
            'type' => 'required|in:instruction.new,alert.operational', 'priority' => 'in:normal,important,urgent,critical',
            'title' => 'required|string|max:150', 'body' => 'required|string|max:4000', 'audience' => 'required|array',
            'audience.organization_ids' => 'array|min:1|max:200', 'audience.organization_ids.*' => ['uuid', $ids('organizations', own: false)],
            'audience.department_ids' => 'array|max:200', 'audience.department_ids.*' => ['uuid', $ids('departments')],
            'audience.team_ids' => 'array|max:200', 'audience.team_ids.*' => ['uuid', $ids('teams')],
            'audience.zone_ids' => 'array|max:200', 'audience.zone_ids.*' => ['uuid', $ids('geographic_zones', own: false)],
        ]);
        $audience = $data['audience'];
        if (isset($audience['department_ids'])) {
            $audience['department_ids'] = array_values(array_unique(array_merge(...array_map(Department::withDescendants(...), $audience['department_ids']))));
        }
        $people = $notifications->audience($audience);
        if ($people === []) {
            throw self::invalid('audience', 'no_recipient');
        }
        $id = (string) Str::uuid7();
        $sender = $this->present::fullName($this->context->user).', '.$this->context->organization->name;
        $notifications->send($people, $data['type'], $data['priority'] ?? 'normal', $id, ['title' => $data['title'], 'body' => $data['body'], 'sender' => $sender]);
        $this->audit->record('alert.published', 'alert', $id, new: ['type' => $data['type'], 'priority' => $data['priority'] ?? 'normal', 'title' => $data['title'],
            'body' => $data['body'], 'audience' => $data['audience'], 'recipients' => count($people)]);

        return response()->json(['recipients' => count($people)], 202);
    }
}
