<?php

namespace App\Services;

use App\Events\Signal;
use App\Jobs\SendPush;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Centre de notifications. Chaque personne ne lit que les siennes, dans son organisation active.
 * Le texte se compose à la lecture, dans sa langue. L'alerte du téléphone ne contient que le type et le niveau.
 */
class Notifications
{
    public const CATEGORIES = [
        'messages' => ['message.new'],
        'reports' => ['report.submitted', 'report.validated', 'report.returned', 'report.rejected', 'report.reminder'],
        'alerts' => ['instruction.new', 'alert.operational'],
    ];

    private const KEPT_DAYS = 90;

    /** Un rappel manqué pendant une panne n'est plus utile longtemps après. */
    private const LATEST_REMINDER = '2 hours';

    public function __construct(private readonly AccessContext $context, private readonly Push $push) {}

    // ── Lecture

    public function mine(): Builder
    {
        // La base accepte aussi l'écriture pour d'autres personnes : le filtre reste explicite
        return DB::table('notifications')->where('user_id', $this->context->user->id)->where('organization_id', $this->context->organization->id);
    }

    public function unread(): int
    {
        return $this->mine()->whereNull('read_at')->count();
    }

    /** @return list<array<string, mixed>> */
    public function since(string $at): array
    {
        return $this->format($this->mine()->where(fn (Builder $q) => $q->where('created_at', '>=', $at)->orWhere('read_at', '>=', $at))
            ->orderByDesc('created_at')->orderByDesc('id')->limit(100)->get()->all());
    }

    /**
     * @param  array<\stdClass>  $rows
     * @return list<array<string, mixed>>
     */
    public function format(array $rows): array
    {
        return array_values(array_map(function (\stdClass $n) {
            $data = json_decode($n->data, true);

            return ['id' => $n->id, 'type' => $n->type, 'priority' => $n->priority, 'entity_id' => $n->entity_id, 'title' => $data['title'] ?? self::title($n->type, $n->priority, isset($data['count'])),
                'body' => $data['body'] ?? $this->body($n->type, $data), 'sender' => $n->type === 'message.new' ? null : $data['sender'] ?? null,
                'read_at' => Presenter::time($n->read_at), 'created_at' => Presenter::time($n->created_at)];
        }, $rows));
    }

    /** Seul texte envoyé au téléphone. */
    public static function title(string $type, string $priority, bool $team = false, ?string $language = null): string
    {
        return __('notifications.title.'.str_replace('.', '_', match (true) {
            $type === 'message.new' && in_array($priority, ['urgent', 'critical'], true) => "$type.$priority",
            $type === 'report.reminder' && $team => 'report.missing',
            default => $type,
        }), locale: $language);
    }

    /** @param array<string, mixed> $data */
    private function body(string $type, array $data): ?string
    {
        $date = isset($data['date']) ? Carbon::parse($data['date'])->locale(app()->getLocale())->isoFormat(__('notifications.day')) : '';

        return match ($type) {
            'message.new' => isset($data['group']) ? "{$data['sender']}, {$data['group']}" : $data['sender'],
            'report.submitted' => __('notifications.body.review', ['author' => $data['author'], 'date' => $date]),
            'report.reminder' => isset($data['count'])
                ? trans_choice('notifications.body.missing', $data['count'], ['team' => $data['team'], 'date' => $date])
                : __('notifications.body.reminder', ['time' => Carbon::parse($data['deadline'])->isoFormat(__('notifications.time'))]),
            default => __('notifications.body.report', ['date' => $date]),
        };
    }

    // ── Lues

    /** @param list<string>|null $ids null pour toutes */
    public function markRead(?array $ids): void
    {
        $this->close($this->mine()->when($ids !== null, fn (Builder $q) => $q->whereIn('id', $ids ?? [])));
    }

    /** Ouvrir la conversation ou le rapport suffit : sa notification n'a plus d'objet. */
    public function markSeen(string $entityId): void
    {
        $this->close($this->mine()->where('entity_id', $entityId)->whereNotIn('type', self::CATEGORIES['alerts']));
    }

    private function close(Builder $notifications): void
    {
        if ($notifications->whereNull('read_at')->update(['read_at' => now()]) > 0) {
            Signal::dispatch([[$this->context->user->id, $this->context->organization->id]], 'notifications.updated', []);
        }
    }

    // ── Écriture

    /** Le signal du message prévient déjà les écrans ouverts. */
    public function message(string $messageId): void
    {
        $this->alert(DB::select('SELECT * FROM app_notify_message(?)', [$messageId]));
    }

    /**
     * @param  list<array{0: string, 1: string}>  $people  personne et organisation
     * @param  array<string, mixed>  $data
     */
    public function send(array $people, string $type, string $priority, ?string $entityId, array $data): void
    {
        $rows = array_map(fn (array $person) => ['id' => (string) Str::uuid7(), 'user_id' => $person[0], 'organization_id' => $person[1], 'type' => $type,
            'priority' => $priority, 'entity_id' => $entityId, 'data' => json_encode($data, JSON_THROW_ON_ERROR)], $people);
        foreach (array_chunk($rows, 1000) as $chunk) {
            DB::table('notifications')->insert($chunk);
        }
        $this->announce(array_map(fn (array $row) => (object) $row, $rows));
    }

    /**
     * @param  array{organization_ids?: list<string>, department_ids?: list<string>, team_ids?: list<string>, zone_ids?: list<string>}  $audience
     * @return list<array{0: string, 1: string}>
     */
    public function audience(array $audience): array
    {
        $list = fn (array $ids) => '{'.implode(',', $ids).'}';   // identifiants déjà validés
        $rows = DB::select('SELECT * FROM app_alert_audience(?, ?, ?, ?)', [$list($audience['organization_ids'] ?? [$this->context->organization->id]),
            $list($audience['department_ids'] ?? []), $list($audience['team_ids'] ?? []), $list($audience['zone_ids'] ?? [])]);

        return array_map(fn (\stdClass $row) => [$row->user_id, $row->organization_id], $rows);
    }

    // ── Tâches planifiées, avec le compte qui voit toutes les organisations

    /** Rappelle leur rapport aux agents à l'heure choisie, puis signale les absents au chef d'équipe à l'heure limite. Une fois par jour. */
    public function remind(): void
    {
        $settings = config('syco.settings');
        $clock = "SELECT o.id, (now() AT TIME ZONE o.timezone)::date AS day, (now() AT TIME ZONE o.timezone)::time AS clock,
                COALESCE(o.settings->>'reminder_time', ?)::time AS reminder, COALESCE(o.settings->>'report_deadline', ?)::time AS deadline
            FROM organizations o WHERE o.is_active";
        $new = "INSERT INTO notifications (organization_id, user_id, type, entity_id, data)
            SELECT organization_id, user_id, 'report.reminder', entity_id, data FROM due
            WHERE NOT EXISTS (SELECT 1 FROM notifications n WHERE n.organization_id = due.organization_id AND n.user_id = due.user_id AND n.type = 'report.reminder'
                AND n.data->>'date' = due.data->>'date' AND n.entity_id IS NOT DISTINCT FROM due.entity_id)
            RETURNING id, user_id, organization_id";
        $within = fn (string $time) => "c.clock >= c.$time AND c.clock - c.$time < interval '".self::LATEST_REMINDER."'";

        $agents = DB::select("WITH clocks AS ($clock), due AS (
                SELECT e.organization_id, e.user_id, NULL::uuid AS entity_id, jsonb_build_object('date', c.day, 'deadline', to_char(c.deadline, 'HH24:MI')) AS data
                FROM clocks c CROSS JOIN LATERAL expected_reports(c.day, c.day) e
                JOIN organization_members m ON m.organization_id = e.organization_id AND m.user_id = e.user_id AND m.is_active
                JOIN users u ON u.id = e.user_id AND u.is_active AND u.availability = 'available'
                WHERE e.organization_id = c.id AND e.status IN ('missing', 'draft') AND {$within('reminder')}) $new", [$settings['reminder_time'], $settings['report_deadline']]);
        $leaders = DB::select("WITH clocks AS ($clock), due AS (
                SELECT t.organization_id, t.leader_id AS user_id, t.id AS entity_id, jsonb_build_object('date', c.day, 'team', t.name, 'count', count(DISTINCT e.user_id)) AS data
                FROM clocks c CROSS JOIN LATERAL expected_reports(c.day, c.day) e
                JOIN organization_members m ON m.organization_id = e.organization_id AND m.user_id = e.user_id AND m.is_active
                JOIN users u ON u.id = e.user_id AND u.is_active
                JOIN user_assignments a ON a.organization_id = e.organization_id AND a.user_id = e.user_id AND a.starts_on <= c.day AND (a.ends_on IS NULL OR a.ends_on >= c.day)
                JOIN teams t ON t.organization_id = a.organization_id AND t.id = a.team_id AND t.is_active AND t.leader_id <> e.user_id
                WHERE e.organization_id = c.id AND e.status IN ('missing', 'draft') AND {$within('deadline')}
                GROUP BY t.organization_id, t.leader_id, t.id, t.name, c.day) $new", [$settings['reminder_time'], $settings['report_deadline']]);
        $this->announce([...$agents, ...$leaders]);
    }

    public function prune(): void
    {
        DB::table('notifications')->where('created_at', '<', now()->subDays(self::KEPT_DAYS))->delete();
    }

    /** @param list<\stdClass> $notifications */
    private function announce(array $notifications): void
    {
        if ($notifications !== []) {
            Signal::dispatch(array_map(fn (\stdClass $n) => [$n->user_id, $n->organization_id], $notifications), 'notifications.updated', []);
            $this->alert($notifications);
        }
    }

    /** @param list<\stdClass> $notifications */
    private function alert(array $notifications): void
    {
        if ($this->push->isConfigured()) {
            foreach ($notifications as $n) {
                SendPush::dispatch($n->id, $n->user_id, $n->organization_id);
            }
        }
    }
}
