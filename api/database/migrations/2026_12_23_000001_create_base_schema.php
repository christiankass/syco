<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Exécute le schéma SQL de référence (rôle syco_owner, après 00_roles.sql).
 * Après la première mise en production, ces fichiers sont figés : tout changement passe par une nouvelle migration.
 */
return new class extends Migration
{
    public $withinTransaction = false; // les fichiers ouvrent leur propre transaction

    public function up(): void
    {
        foreach (['01_schema.sql', '02_reference_data.sql'] as $file) {
            DB::unprepared((string) file_get_contents(config('syco.schema_path').'/'.$file));
        }
    }
};
