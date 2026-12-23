<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(<<<'SQL'
            -- Fichiers PDF et Excel demandés, effacés après 24 heures
            CREATE TABLE exports (
              id              uuid PRIMARY KEY,
              organization_id uuid NOT NULL REFERENCES organizations(id),
              user_id         uuid NOT NULL REFERENCES users(id),
              kind            varchar(20) NOT NULL CHECK (kind IN ('report', 'report_list', 'statistics', 'audit_log')),
              format          varchar(4)  NOT NULL CHECK (format IN ('pdf', 'xlsx')),
              params          jsonb       NOT NULL DEFAULT '{}',
              status          varchar(10) NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'ready', 'failed')),
              file_name       varchar(200),
              storage_path    text,
              created_at      timestamptz NOT NULL DEFAULT now(),
              CHECK (status <> 'ready' OR (file_name IS NOT NULL AND storage_path IS NOT NULL))
            );
            CREATE INDEX exports_organization_idx ON exports (organization_id);
            CREATE INDEX exports_user_idx         ON exports (user_id);
            CREATE INDEX exports_created_idx      ON exports (created_at);
            ALTER TABLE exports ENABLE ROW LEVEL SECURITY;
            CREATE POLICY own_exports ON exports
              USING      (user_id = app_user_id() AND organization_id = app_organization_id())
              WITH CHECK (user_id = app_user_id() AND organization_id = app_organization_id());
            GRANT SELECT, INSERT, UPDATE ON exports TO syco_app;
            GRANT SELECT, INSERT, UPDATE, DELETE ON exports TO syco_worker;
            SQL);
    }

    public function down(): void
    {
        DB::unprepared('DROP TABLE exports');
    }
};
