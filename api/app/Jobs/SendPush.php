<?php

namespace App\Jobs;

use App\Services\AccessContext;
use App\Services\Push;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Contracts\Queue\ShouldQueueAfterCommit;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\DB;

/** Alerte les téléphones d'une personne. Avec plusieurs téléphones, chacun a sa tâche : un échec ne fait pas sonner les autres deux fois. */
class SendPush implements ShouldQueue, ShouldQueueAfterCommit
{
    use Queueable;

    public int $tries = 5;

    /** @var list<int> */
    public array $backoff = [60, 180, 600, 1800];

    public function __construct(private readonly string $id, private readonly string $userId, private readonly string $organizationId, private readonly ?string $deviceId = null) {}

    public function handle(Push $push): void
    {
        [$notification, $devices, $language] = $this->asRecipient(fn () => [
            DB::table('notifications')->where('id', $this->id)->whereNull('read_at')->first(),
            // Une personne déconnectée n'a plus de jeton d'accès : son téléphone ne sonne plus
            DB::table('devices as d')->where('d.user_id', $this->userId)->whereNotNull('d.push_token')->whereNull('d.revoked_at')
                ->when($this->deviceId, fn ($q, string $id) => $q->where('d.id', $id))
                ->whereExists(fn ($q) => $q->from('personal_access_tokens as t')->whereColumn('t.device_id', 'd.id')->whereColumn('t.tokenable_id', 'd.user_id')->where('t.expires_at', '>', now()))
                ->get(['d.id', 'd.platform', 'd.push_token'])->filter(fn (\stdClass $d) => $push->reaches($d->platform)),
            DB::table('users')->where('id', $this->userId)->value('language'),
        ]);
        if (! $notification) {
            return;
        }
        if ($devices->count() > 1) {
            $devices->each(fn (\stdClass $device) => self::dispatch($this->id, $this->userId, $this->organizationId, $device->id));

            return;
        }
        if (($device = $devices->first()) && ! $push->send($device->platform, $device->push_token, $notification, $language)) {
            $this->asRecipient(fn () => DB::table('devices')->where('id', $device->id)->where('push_token', $device->push_token)->update(['push_token' => null]));
        }
    }

    /**
     * @template T
     *
     * @param  callable(): T  $action
     * @return T
     */
    private function asRecipient(callable $action): mixed
    {
        return AccessContext::actingAs($this->userId, $this->organizationId, $action);
    }
}
