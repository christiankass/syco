<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Durée de conservation : la tâche de nuit, et elle seule, peut effacer un rapport traité.
 * Il faut à la fois le compte des tâches et le paramètre app.purge, posé par Reports::purge().
 */
return new class extends Migration
{
    private const LOCKED = "IF OLD.status <> 'draft' THEN";

    private const UNLESS_PURGE = "IF OLD.status <> 'draft' AND NOT (app_is_system() AND current_setting('app.purge', true) = 'on') THEN";

    public function up(): void
    {
        $this->replace(self::LOCKED, self::UNLESS_PURGE);
    }

    public function down(): void
    {
        $this->replace(self::UNLESS_PURGE, self::LOCKED);
    }

    private function replace(string $old, string $new): void
    {
        $guard = DB::scalar("SELECT pg_get_functiondef('daily_reports_guard()'::regprocedure)");
        if (substr_count($guard, $old) !== 1) {
            throw new RuntimeException('daily_reports_guard() ne ressemble pas à la version attendue');
        }
        DB::unprepared(str_replace($old, $new, $guard));
    }
};
