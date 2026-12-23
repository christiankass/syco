<?php

namespace App\Events;

use App\Services\Realtime;
use Illuminate\Broadcasting\PresenceChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcast;
use Illuminate\Contracts\Broadcasting\ShouldRescue;
use Illuminate\Contracts\Events\ShouldDispatchAfterCommit;
use Illuminate\Foundation\Events\Dispatchable;

/**
 * Prévient des personnes qu'une donnée a changé, sans la donner : chacun la relit par l'API, qui contrôle ses droits.
 * Une panne du temps réel n'empêche donc rien : l'application relit aussi à intervalles réguliers.
 */
class Signal implements ShouldBroadcast, ShouldDispatchAfterCommit, ShouldRescue
{
    use Dispatchable;

    public int $tries = 1;

    /**
     * @param  list<array{0: string, 1: string}>  $people  personne et organisation au titre de laquelle elle est prévenue
     * @param  array<string, mixed>  $data
     */
    public function __construct(public readonly array $people, public readonly string $name, public readonly array $data) {}

    /** @return list<PresenceChannel> */
    public function broadcastOn(): array
    {
        return array_map(fn (array $person) => new PresenceChannel(Realtime::channel(...$person)), $this->people);
    }

    public function broadcastAs(): string
    {
        return $this->name;
    }

    /** @return array<string, mixed> */
    public function broadcastWith(): array
    {
        return $this->data;
    }
}
