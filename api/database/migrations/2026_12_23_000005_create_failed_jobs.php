<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(<<<'SQL'
            -- Tâches abandonnées après leur dernière tentative : php artisan queue:failed. Le site n'y a pas accès.
            CREATE TABLE failed_jobs (
              id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              uuid       varchar(36) NOT NULL UNIQUE,
              connection text        NOT NULL,
              queue      text        NOT NULL,
              payload    text        NOT NULL,
              exception  text        NOT NULL,
              failed_at  timestamptz NOT NULL DEFAULT now()
            );
            ALTER TABLE failed_jobs ENABLE ROW LEVEL SECURITY;
            GRANT SELECT, INSERT, DELETE ON failed_jobs TO syco_worker;
            SQL);
    }

    public function down(): void
    {
        DB::unprepared('DROP TABLE failed_jobs');
    }
};
