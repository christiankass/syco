<?php

namespace App\Services;

use App\Events\Signal;
use App\Exceptions\ApiException;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/** Conversations privées et groupes. La base ne montre que celles dont la personne est membre, dans son organisation active. */
class Conversations
{
    public const MAX_MEMBERS = 200;

    /** Au-delà, les accusés se lisent à l'ouverture : les annoncer à tous coûterait trop de messages. */
    private const LIVE_RECEIPTS = 30;

    private const SYNCED = 100;

    private const EXCERPT = 200;

    private const AGREEMENT = <<<'SQL'
        EXISTS (SELECT 1 FROM partnerships p WHERE p.allow_messaging AND p.starts_on <= current_date
          AND (p.ends_on IS NULL OR p.ends_on >= current_date)
          AND ((p.coordinator_organization_id = %1$s AND p.partner_organization_id = %2$s) OR (p.partner_organization_id = %1$s AND p.coordinator_organization_id = %2$s)))
        SQL;

    public function __construct(private readonly AccessContext $context, private readonly Notifications $notifications) {}

    // ── Annuaire

    /** Collègues, et membres des organisations liées par un accord de messagerie. Une personne n'apparaît qu'une fois. */
    public function directory(): Builder
    {
        return DB::query()->fromSub($this->reachable()->orderBy('m.user_id')->orderByRaw('(m.organization_id = ?) DESC', [$this->context->organization->id])->orderBy('m.organization_id')
            ->selectRaw('DISTINCT ON (m.user_id) m.user_id AS id, m.organization_id, u.first_name, u.last_name, u.middle_name'), 'd')
            ->where('id', '<>', $this->context->user->id)->orderBy('last_name')->orderBy('first_name')->orderBy('id');
    }

    /**
     * @param  array<string, string>  $organizations  personne => organisation au titre de laquelle elle est présentée
     * @return array<string, array<string, mixed>>
     */
    public function people(array $organizations): array
    {
        if ($organizations === []) {
            return [];
        }
        $online = Realtime::online();
        $names = DB::table('organizations')->whereIn('id', array_values($organizations))->pluck('name', 'id');
        $jobs = DB::table('organization_members')->whereIn('user_id', array_keys($organizations))->get(['user_id', 'organization_id', 'job_title'])->groupBy('user_id');

        return DB::table('users')->whereIn('id', array_keys($organizations))->get(['id', 'first_name', 'last_name', 'availability'])->mapWithKeys(fn ($u) => [$u->id => [
            'id' => $u->id, 'name' => Presenter::fullName($u), 'availability' => $u->availability, 'is_online' => isset($online[$u->id]),
            'job_title' => ($jobs[$u->id] ?? collect())->firstWhere('organization_id', $organizations[$u->id])?->job_title,
            'organization' => ['id' => $organizations[$u->id], 'name' => $names[$organizations[$u->id]] ?? ''],
        ]])->all();
    }

    // ── Lecture

    /** Les siennes, la plus active en premier. */
    public function mine(): Builder
    {
        return DB::query()->fromSub(DB::table('conversation_members as me')->join('conversations as c', 'c.id', '=', 'me.conversation_id')
            ->where('me.user_id', $this->context->user->id)->whereNull('me.left_at')
            ->select(['c.id', 'c.type', 'c.name', 'c.organization_id', 'c.last_message_seq', 'me.joined_at', 'me.role', 'me.last_read_seq', 'me.muted_until'])
            ->selectRaw('COALESCE(c.last_message_at, c.created_at) AS active_at'), 'c')->orderByDesc('active_at')->orderByDesc('id');
    }

    /**
     * Pour la synchronisation : tout, ou ce qui a bougé depuis une heure donnée.
     *
     * @return list<array<string, mixed>>
     */
    public function since(?string $at): array
    {
        return $this->format($this->mine()->when($at, fn (Builder $q) => $q->where(fn (Builder $w) => $w->where('active_at', '>=', $at)->orWhere('joined_at', '>=', $at)))
            ->limit(self::SYNCED)->get()->all());
    }

    /** @return array<string, mixed> */
    public function one(string $id): array
    {
        return $this->format([$this->find($id)])[0];
    }

    public function find(string $id): \stdClass
    {
        return $this->mine()->where('id', $id)->first() ?? throw ApiException::notFound();
    }

    /**
     * @param  list<\stdClass>  $rows
     * @return list<array<string, mixed>>
     */
    public function format(array $rows): array
    {
        $ids = array_column($rows, 'id');
        $last = $ids === [] ? collect() : collect($this->messages(DB::table('messages as m')->join('conversations as c', 'c.id', '=', 'm.conversation_id')
            ->whereIn('m.conversation_id', $ids)->whereColumn('m.seq', 'c.last_message_seq')))->keyBy('conversation_id');
        $members = DB::table('conversation_members')->whereIn('conversation_id', $ids)->whereNull('left_at')->get(['conversation_id', 'user_id', 'organization_id'])->groupBy('conversation_id');
        $others = [];
        foreach ($rows as $row) {
            if ($row->type === 'direct' && $other = $members[$row->id]->firstWhere('user_id', '<>', $this->context->user->id)) {
                $others[$row->id] = $other;
            }
        }
        $people = $this->people(array_column($others, 'organization_id', 'user_id'));

        return array_map(function (\stdClass $row) use ($last, $members, $others, $people) {
            $person = isset($others[$row->id]) ? $people[$others[$row->id]->user_id] : null;

            return [
                'id' => $row->id, 'type' => $row->type, 'name' => $row->name ?? $person['name'] ?? '', 'person' => $person, 'role' => $row->role,
                'can_write' => $this->refusal($row, $others[$row->id] ?? null) === null,
                'is_cross_organization' => $members[$row->id]->pluck('organization_id')->unique()->count() > 1,
                'last_message_seq' => $row->last_message_seq, 'last_message' => $last[$row->id] ?? null, 'last_read_seq' => $row->last_read_seq,
                'unread_count' => $row->last_message_seq - $row->last_read_seq, 'muted_until' => Presenter::time($row->muted_until),
            ];
        }, $rows);
    }

    /** @return list<array<string, mixed>> */
    public function members(string $id): array
    {
        $rows = DB::table('conversation_members')->where('conversation_id', $id)->whereNull('left_at')->get();
        $people = $this->people($rows->pluck('organization_id', 'user_id')->all());

        return $rows->map(fn ($m) => ['person' => $people[$m->user_id], 'role' => $m->role, 'last_delivered_seq' => $m->last_delivered_seq, 'last_read_seq' => $m->last_read_seq])
            ->sortBy('person.name', SORT_NATURAL | SORT_FLAG_CASE)->values()->all();
    }

    /**
     * @param  array{before_seq?: int, after_seq?: int, q?: string}  $filter
     * @return array{data: list<array<string, mixed>>, has_more: bool}
     */
    public function history(string $id, array $filter, int $limit): array
    {
        $this->find($id);
        $forward = isset($filter['after_seq']);
        $rows = $this->messages(DB::table('messages as m')->where('m.conversation_id', $id)
            ->when($forward, fn (Builder $q) => $q->where('m.seq', '>', $filter['after_seq'] ?? 0))
            ->when($filter['before_seq'] ?? null, fn (Builder $q, $seq) => $q->where('m.seq', '<', $seq))
            ->when($filter['q'] ?? null, fn (Builder $q, $text) => $q->where(fn (Builder $w) => $w->whereRaw("to_tsvector('french', m.body) @@ websearch_to_tsquery('french', ?)", [$text])
                ->orWhere('m.body', 'ilike', '%'.addcslashes($text, '\\%_').'%')))
            ->orderBy('m.seq', $forward ? 'asc' : 'desc')->limit($limit + 1));
        $more = count($rows) > $limit;
        $rows = array_slice($rows, 0, $limit);

        return ['data' => $forward ? $rows : array_reverse($rows), 'has_more' => $more];
    }

    /** @return list<array<string, mixed>> */
    private function messages(Builder $query): array
    {
        $rows = $query->get(['m.id', 'm.conversation_id', 'm.seq', 'm.sender_id', 'm.body', 'm.priority', 'm.reply_to_id', 'm.created_at']);
        $quoted = DB::table('messages')->whereIn('id', $rows->pluck('reply_to_id')->filter())->get(['id', 'seq', 'sender_id', DB::raw('left(body, '.self::EXCERPT.') AS body')])->keyBy('id');
        $people = DB::table('users')->whereIn('id', $rows->pluck('sender_id')->merge($quoted->pluck('sender_id'))->unique())->get(['id', 'first_name', 'last_name'])
            ->mapWithKeys(fn ($u) => [$u->id => ['id' => $u->id, 'name' => Presenter::fullName($u)]]);
        $media = DB::table('message_attachments as a')->join('media_files as f', 'f.id', '=', 'a.media_file_id')->whereIn('a.message_id', $rows->pluck('id'))
            ->orderBy('a.position')->get(['a.message_id', 'f.*'])->groupBy('message_id');

        return $rows->map(function (\stdClass $m) use ($quoted, $people, $media) {
            $quote = $quoted[$m->reply_to_id] ?? null;

            return [
                'id' => $m->id, 'conversation_id' => $m->conversation_id, 'seq' => $m->seq, 'sender' => $people[$m->sender_id], 'body' => $m->body, 'priority' => $m->priority,
                'reply_to_id' => $m->reply_to_id, 'reply_to' => $quote ? ['seq' => $quote->seq, 'sender' => $people[$quote->sender_id], 'body' => $quote->body] : null,
                'media' => ($media[$m->id] ?? collect())->map(fn ($f) => Presenter::media($f->id, $f))->values()->all(), 'created_at' => Presenter::time($m->created_at),
            ];
        })->values()->all();
    }

    // ── Écriture

    /**
     * @param  array{id: string, type: string, name?: string, member_ids: list<string>}  $data
     * @return array{0: string, 1: bool} identifiant, et si la conversation vient d'être créée
     */
    public function create(array $data): array
    {
        $me = $this->context->user->id;
        $home = $this->context->organization->id;
        $direct = $data['type'] === 'direct';
        $ids = array_values(array_diff(array_unique(array_map(strtolower(...), $data['member_ids'])), [$me]));
        if ($direct && count($ids) !== 1) {
            throw new ApiException(409, 'DIRECT_TWO_MEMBERS');
        }
        if (count($ids) >= self::MAX_MEMBERS) {
            throw self::invalid('member_ids', 'group_size', ['max' => self::MAX_MEMBERS]);
        }
        $key = null;
        if ($direct) {
            $pair = [$me, $ids[0]];
            sort($pair);
            $key = implode(':', $pair);
            if ($known = DB::table('conversations')->where('direct_key', $key)->value('id')) {
                return [$known, false];
            }
        } elseif ($known = $this->mine()->where('id', $data['id'])->value('id')) {
            return [$known, false];   // demande répétée après une réponse perdue
        } else {
            $this->context->authorize('conversations.create_group');
        }
        $organizations = $this->organizationsOf($ids);
        if (! $direct && array_diff($organizations, [$home]) !== []) {
            $this->context->authorize('conversations.create_cross_group');
        }

        $id = strtolower($data['id']);
        // Deux personnes peuvent s'écrire au même instant : la clé unique tranche
        if (DB::table('conversations')->insertOrIgnore(['id' => $id, 'organization_id' => $home, 'type' => $data['type'], 'name' => $direct ? null : $data['name'] ?? '',
            'direct_key' => $key, 'created_by' => $me]) === 0) {
            $known = $direct ? DB::table('conversations')->where('direct_key', $key)->value('id') : null;

            return $known ? [$known, false] : throw new ApiException(409, 'ALREADY_EXISTS', $direct ? __('errors.detail.other_organization') : null);
        }
        DB::table('conversation_members')->insert(['conversation_id' => $id, 'user_id' => $me, 'organization_id' => $home, 'role' => $direct ? 'member' : 'admin']);
        DB::table('conversation_members')->insert(array_map(fn ($user) => ['conversation_id' => $id, 'user_id' => $user, 'organization_id' => $organizations[$user]], $ids));
        $this->announce($id);

        return [$id, true];
    }

    public function rename(string $id, string $name): void
    {
        $this->administer($id);
        DB::table('conversations')->where('id', $id)->update(['name' => $name]);
        $this->announce($id);
    }

    public function putMember(string $id, string $userId, string $role): void
    {
        $group = $this->administer($id);
        $member = DB::table('conversation_members')->where('conversation_id', $id)->where('user_id', $userId)->first();
        if ($member && $member->left_at === null) {
            if ($role === 'member') {
                $this->keepAnAdmin($id, $userId);
            }
            DB::table('conversation_members')->where('conversation_id', $id)->where('user_id', $userId)->update(['role' => $role]);
        } else {
            $organization = $this->organizationsOf([$userId], 'user_id')[$userId];
            if ($organization !== $group->organization_id) {
                $this->context->authorize('conversations.create_cross_group');
            }
            if (DB::table('conversation_members')->where('conversation_id', $id)->whereNull('left_at')->count() >= self::MAX_MEMBERS) {
                throw self::invalid('user_id', 'group_size', ['max' => self::MAX_MEMBERS]);
            }
            // Les anciens messages restent lisibles, mais ne comptent pas comme non lus
            $start = ['role' => $role, 'left_at' => null, 'joined_at' => now(), 'last_delivered_seq' => $group->last_message_seq, 'last_read_seq' => $group->last_message_seq];
            $member ? DB::table('conversation_members')->where('conversation_id', $id)->where('user_id', $userId)->update($start)
                : DB::table('conversation_members')->insert($start + ['conversation_id' => $id, 'user_id' => $userId, 'organization_id' => $organization]);
        }
        $this->announce($id);
    }

    public function removeMember(string $id, string $userId): void
    {
        $group = $userId === $this->context->user->id ? $this->find($id) : $this->administer($id);
        if ($group->type !== 'group') {
            throw ApiException::forbidden();
        }
        $people = $this->audience($id);
        in_array($userId, array_column($people, 0), true) || throw ApiException::notFound();
        $this->keepAnAdmin($id, $userId);
        DB::table('conversation_members')->where('conversation_id', $id)->where('user_id', $userId)->update(['left_at' => now(), 'role' => 'member']);
        Signal::dispatch($people, 'conversation.updated', ['conversation_id' => $id]);   // la personne retirée l'apprend aussi
    }

    /**
     * @param  array<string, mixed>  $data
     * @return array{0: array<string, mixed>, 1: bool} le message, et s'il vient d'être enregistré
     */
    public function send(string $id, array $data): array
    {
        $conversation = $this->find($id);
        $messageId = strtolower($data['id']);
        $known = fn () => $this->messages(DB::table('messages as m')->where('m.id', $messageId)->where('m.conversation_id', $id)->where('m.sender_id', $this->context->user->id))[0] ?? null;
        if ($message = $known()) {
            return [$message, false];
        }
        $other = $conversation->type === 'direct' ? DB::table('conversation_members')->where('conversation_id', $id)->where('user_id', '<>', $this->context->user->id)->first() : null;
        if ($refusal = $this->refusal($conversation, $other)) {
            throw $refusal;
        }
        if (in_array($data['priority'] ?? 'normal', ['urgent', 'critical'], true)) {
            $this->context->authorize('messages.send_urgent');
        }
        $media = array_values(array_unique(array_map(strtolower(...), $data['media_ids'] ?? [])));
        $body = trim($data['body'] ?? '');
        if ($body === '' && $media === []) {
            throw self::invalid('body', 'message_empty');
        }
        $statuses = DB::table('media_files')->where('owner_id', $this->context->user->id)->whereIn('id', $media)->pluck('upload_status');
        if ($statuses->count() !== count($media)) {
            throw self::invalid('media_ids', 'message_media');
        }
        if ($statuses->contains(fn ($status) => $status !== 'ready')) {
            throw new ApiException(409, $statuses->contains('rejected') ? 'MEDIA_REJECTED' : 'MEDIA_NOT_READY');
        }
        if (isset($data['reply_to_id']) && DB::table('messages')->where('conversation_id', $id)->where('id', $data['reply_to_id'])->doesntExist()) {
            throw self::invalid('reply_to_id', 'message_reply');
        }

        // Le numéro est donné par la base, qui verrouille la conversation
        DB::table('messages')->insertOrIgnore(['id' => $messageId, 'conversation_id' => $id, 'seq' => 0, 'sender_id' => $this->context->user->id, 'body' => $body,
            'priority' => $data['priority'] ?? 'normal', 'reply_to_id' => $data['reply_to_id'] ?? null, 'client_sent_at' => $data['client_sent_at'] ?? null]);
        DB::table('message_attachments')->insert(array_map(fn ($file, $position) => ['message_id' => $messageId, 'media_file_id' => $file, 'sender_id' => $this->context->user->id, 'position' => $position],
            $media, array_keys($media)));
        $message = $known() ?? throw new ApiException(409, 'ALREADY_EXISTS');
        DB::table('conversation_members')->where('conversation_id', $id)->where('user_id', $this->context->user->id)->update(['last_delivered_seq' => $message['seq'], 'last_read_seq' => $message['seq']]);
        Signal::dispatch($this->audience($id), 'message.created', ['conversation_id' => $id, 'seq' => $message['seq']]);
        $this->notifications->message($messageId);

        return [$message, true];
    }

    public function receipts(string $id, int $delivered, ?int $read): void
    {
        $last = $this->find($id)->last_message_seq;
        $mine = DB::table('conversation_members')->where('conversation_id', $id)->where('user_id', $this->context->user->id);
        $before = $mine->clone()->lockForUpdate()->first();
        $read = max($before->last_read_seq, min($read ?? 0, $last));
        $delivered = max($before->last_delivered_seq, $read, min($delivered, $last));
        if ($read === $before->last_read_seq && $delivered === $before->last_delivered_seq) {
            return;
        }
        $mine->update(['last_delivered_seq' => $delivered, 'last_read_seq' => $read]);
        if ($read === $last) {
            $this->notifications->markSeen($id);
        }
        $people = $this->audience($id);
        Signal::dispatch(count($people) <= self::LIVE_RECEIPTS ? $people : [[$this->context->user->id, $this->context->organization->id]], 'receipts.updated',
            ['conversation_id' => $id, 'user_id' => $this->context->user->id, 'last_delivered_seq' => $delivered, 'last_read_seq' => $read]);
    }

    public function mute(string $id, ?string $until): void
    {
        $this->find($id);
        DB::table('conversation_members')->where('conversation_id', $id)->where('user_id', $this->context->user->id)->update(['muted_until' => $until]);
    }

    /** Lancé avec le compte des tâches, qui voit toutes les organisations. Une conversation privée reste lisible, sans nouveau message. */
    public function releaseFormerPartners(): void
    {
        DB::table('conversation_members as m')->join('conversations as c', 'c.id', '=', 'm.conversation_id')->where('c.type', 'group')->whereNull('m.left_at')
            ->whereColumn('m.organization_id', '<>', 'c.organization_id')->whereRaw('NOT '.sprintf(self::AGREEMENT, 'c.organization_id', 'm.organization_id'))
            ->get(['m.conversation_id', 'm.user_id'])->each(function (\stdClass $member): void {
                DB::transaction(function () use ($member) {
                    $this->keepAnAdmin($member->conversation_id, $member->user_id);
                    DB::table('conversation_members')->where('conversation_id', $member->conversation_id)->where('user_id', $member->user_id)->update(['left_at' => now(), 'role' => 'member']);
                });
            });
    }

    // ── Règles

    /** Pourquoi la personne ne peut pas écrire, ou null. */
    private function refusal(\stdClass $conversation, ?\stdClass $other): ?ApiException
    {
        $theirs = $conversation->type === 'direct' ? $other?->organization_id : $conversation->organization_id;
        $mine = $this->context->organization->id;
        if ($theirs !== null && $theirs !== $mine && ! DB::scalar('SELECT '.sprintf(self::AGREEMENT, '?::uuid', '?::uuid'), [$mine, $theirs, $mine, $theirs])) {
            return new ApiException(409, 'PARTNERSHIP_REQUIRED');
        }
        if ($conversation->type === 'direct' && (! $other || $this->reachable()->where('m.user_id', $other->user_id)->where('m.organization_id', $other->organization_id)->doesntExist())) {
            return new ApiException(403, 'FORBIDDEN', __('errors.detail.recipient_unavailable'));
        }

        return null;
    }

    private function reachable(): Builder
    {
        return DB::table('organization_members as m')->join('users as u', 'u.id', '=', 'm.user_id')->join('organizations as o', 'o.id', '=', 'm.organization_id')
            ->where('m.is_active', true)->where('u.is_active', true)->where('o.is_active', true)
            // La base montre aussi ses autres appartenances, qui n'ouvrent aucun droit ici
            ->where(fn (Builder $q) => $q->where('m.organization_id', $this->context->organization->id)
                ->orWhereRaw(sprintf(self::AGREEMENT, '?::uuid', 'm.organization_id'), array_fill(0, 2, $this->context->organization->id)));
    }

    /**
     * @param  list<string>  $ids
     * @return array<string, string> personne => organisation
     */
    private function organizationsOf(array $ids, string $field = 'member_ids'): array
    {
        $found = $this->directory()->whereIn('id', $ids)->pluck('organization_id', 'id')->all();

        return count($found) === count($ids) ? $found : throw self::invalid($field, 'person_unknown');
    }

    private function administer(string $id): \stdClass
    {
        $group = $this->find($id);

        return $group->type === 'group' && $group->role === 'admin' ? $group : throw ApiException::forbidden();
    }

    /** Un groupe garde toujours un administrateur : à défaut, son plus ancien membre. */
    private function keepAnAdmin(string $id, string $leaving): void
    {
        $others = DB::table('conversation_members')->where('conversation_id', $id)->whereNull('left_at')->where('user_id', '<>', $leaving);
        if ($others->clone()->where('role', 'admin')->doesntExist() && $next = $others->clone()->orderBy('joined_at')->orderBy('user_id')->value('user_id')) {
            DB::table('conversation_members')->where('conversation_id', $id)->where('user_id', $next)->update(['role' => 'admin']);
        }
    }

    /** @return list<array{0: string, 1: string}> */
    private function audience(string $id): array
    {
        /** @var Collection<int, \stdClass> $rows */
        $rows = DB::table('conversation_members')->where('conversation_id', $id)->whereNull('left_at')->get(['user_id', 'organization_id']);

        return array_values($rows->map(fn ($m) => [$m->user_id, $m->organization_id])->all());
    }

    private function announce(string $id): void
    {
        Signal::dispatch($this->audience($id), 'conversation.updated', ['conversation_id' => $id]);
    }

    /** @param array<string, string|int> $values */
    private static function invalid(string $field, string $message, array $values = []): ValidationException
    {
        return ValidationException::withMessages([$field => __("validation.custom_messages.$message", $values)]);
    }
}
