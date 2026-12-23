<?php

namespace App\Services;

use App\Jobs\CloseConnections;
use Illuminate\Broadcasting\Broadcasters\PusherBroadcaster;
use Illuminate\Support\Facades\Broadcast;
use Illuminate\Support\Facades\Cache;
use Pusher\Pusher;

/** Un seul canal par personne et par organisation : quitter un groupe suffit pour ne plus rien en recevoir. */
class Realtime
{
    private const PREFIX = 'presence-user.';

    /** Nom sans le préfixe « presence- », que Laravel ajoute. */
    public static function channel(string $userId, string $organizationId): string
    {
        return "user.$userId.$organizationId";
    }

    public static function server(): ?Pusher
    {
        $driver = Broadcast::connection();

        return $driver instanceof PusherBroadcaster ? $driver->getPusher() : null;
    }

    public static function disconnect(string $userId): void
    {
        CloseConnections::dispatch($userId);
    }

    /**
     * Personnes connectées en ce moment. Sans réponse du temps réel, personne n'apparaît en ligne.
     *
     * @return array<string, true>
     */
    public static function online(): array
    {
        return Cache::remember('realtime.online', 10, fn () => rescue(function () {
            $channels = self::server()?->getChannels(['filter_by_prefix' => self::PREFIX])->channels ?? [];

            return array_fill_keys(array_map(fn (string $name) => explode('.', $name)[1], array_keys($channels)), true);
        }, []));
    }
}
