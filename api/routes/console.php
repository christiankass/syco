<?php

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schedule;

// Les jetons expirés ne servent plus : on les efface chaque nuit
Schedule::command('sanctum:prune-expired --hours=24')->dailyAt('02:00');

// Réponses gardées pour les envois répétés : elles contiennent le texte des rapports
Schedule::call(fn () => DB::table('sync_operations')->where('processed_at', '<', now()->subDays(30))->delete())
    ->name('syco:prune-sync-operations')->dailyAt('02:10')->onOneServer();
