<?php

use Illuminate\Support\Facades\Schedule;

// Les jetons expirés ne servent plus : on les efface chaque nuit
Schedule::command('sanctum:prune-expired --hours=24')->dailyAt('02:00');
