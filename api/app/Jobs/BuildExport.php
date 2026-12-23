<?php

namespace App\Jobs;

use App\Services\AccessContext;
use App\Services\Exports;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\DB;

/** Écrit un fichier demandé. Une seconde tentative au plus : la personne attend devant l'écran. */
class BuildExport implements ShouldQueue
{
    use Queueable;

    public int $tries = 2;

    public int $timeout = 80;   // moins que retry_after, sinon une autre tâche recommence le même fichier

    public int $backoff = 5;

    public function __construct(private readonly string $id, private readonly string $userId, private readonly string $organizationId) {}

    public function handle(AccessContext $context): void
    {
        $this->mark('running');
        $context->runAs($this->userId, $this->organizationId, fn () => app(Exports::class)->build($this->id));
    }

    public function failed(): void
    {
        $this->mark('failed');
    }

    private function mark(string $status): void
    {
        AccessContext::actingAs($this->userId, $this->organizationId, fn () => DB::table('exports')->where('id', $this->id)->where('status', '<>', 'ready')->update(['status' => $status]));
    }
}
