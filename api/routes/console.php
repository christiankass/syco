<?php

use App\Jobs\VerifyMedia;
use App\Services\Conversations;
use App\Services\Exports;
use App\Services\MediaFiles;
use App\Services\Notifications;
use App\Services\Reports;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schedule;

// Les jetons expirés ne servent plus : on les efface chaque nuit
Schedule::command('sanctum:prune-expired --hours=24')->dailyAt('02:00');

// Réponses gardées pour les envois répétés : elles contiennent le texte des rapports
Schedule::call(fn () => DB::table('sync_operations')->where('processed_at', '<', now()->subDays(30))->delete())
    ->name('syco:prune-sync-operations')->dailyAt('02:10')->onOneServer();

// Vérification perdue ou antivirus arrêté : on la relance
Schedule::call(fn () => DB::table('media_files')->where('upload_status', 'verifying')->get(['id', 'organization_id', 'owner_id'])
    ->each(fn ($file) => VerifyMedia::dispatch($file->id, $file->organization_id, $file->owner_id)))
    ->name('syco:retry-media')->everyFifteenMinutes()->onOneServer();

Schedule::call(fn (MediaFiles $files) => $files->prune())->name('syco:prune-media')->dailyAt('02:20')->onOneServer();

// À la fin d'un accord, les membres du partenaire quittent les groupes du COUSP
Schedule::call(fn (Conversations $conversations) => $conversations->releaseFormerPartners())->name('syco:release-former-partners')->hourly()->onOneServer();

// Chaque organisation a son heure de rappel et son heure limite
Schedule::call(fn (Notifications $notifications) => $notifications->remind())->name('syco:remind')->everyFiveMinutes()->onOneServer();

Schedule::call(fn (Notifications $notifications) => $notifications->prune())->name('syco:prune-notifications')->dailyAt('02:30')->onOneServer();

Schedule::call(fn (Exports $exports) => $exports->prune())->name('syco:prune-exports')->hourly()->onOneServer();

// Chaque organisation choisit après combien de jours un rapport traité passe aux archives
Schedule::call(fn (Reports $reports) => $reports->archive())->name('syco:archive-reports')->dailyAt('01:30')->onOneServer();

// Après l'archivage. Seulement pour les organisations qui ont choisi une durée de conservation
Schedule::call(fn (Reports $reports) => $reports->purge())->name('syco:purge-reports')->dailyAt('01:40')->onOneServer();

Schedule::command('queue:prune-failed --hours=336')->daily()->onOneServer();
