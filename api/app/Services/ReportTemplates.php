<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;

/** Modèle de rapport : celui de l'organisation, sinon le modèle commun. */
class ReportTemplates
{
    public function currentId(): string
    {
        return DB::table('report_templates')->where('is_active', true)
            ->orderByRaw('organization_id IS NULL')->orderByDesc('version')->orderByDesc('created_at')->firstOrFail(['id'])->id;
    }

    /** @return array<string, mixed> */
    public function show(string $id): array
    {
        $template = DB::table('report_templates')->where('id', $id)->first(['id', 'name', 'version']);

        return (array) $template + ['sections' => DB::table('report_template_sections')->where('template_id', $id)->orderBy('position')
            ->get(['section_key', 'label_fr', 'label_en', 'is_required'])->all()];
    }
}
