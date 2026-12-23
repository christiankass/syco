<?php

namespace App\Jobs;

use App\Services\Realtime;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Contracts\Queue\ShouldQueueAfterCommit;
use Illuminate\Foundation\Queue\Queueable;

/** Coupe le temps réel d'une personne dont un accès vient d'être retiré. Ses appareils encore admis se reconnectent seuls. */
class CloseConnections implements ShouldQueue, ShouldQueueAfterCommit
{
    use Queueable;

    public int $tries = 5;

    /** @var list<int> */
    public array $backoff = [5, 30, 60, 300];

    public function __construct(private readonly string $userId) {}

    public function handle(): void
    {
        Realtime::server()?->terminateUserConnections($this->userId);
    }
}
