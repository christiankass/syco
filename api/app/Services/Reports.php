<?php

namespace App\Services;

use App\Exceptions\ApiException;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/** Écriture des rapports par leur auteur. Les transitions, la référence et les heures sont garanties par la base. */
class Reports
{
    private const EDITABLE = ['draft', 'correction_requested'];

    public function __construct(
        private readonly AccessContext $context,
        private readonly ReportTemplates $templates,
        private readonly ReportPresenter $present,
        private readonly ReviewCircuit $circuit,
    ) {}

    /** Range les rapports traités depuis assez longtemps. Lancé avec le compte des tâches, qui voit toutes les organisations. */
    public function archive(): void
    {
        DB::statement("UPDATE daily_reports r SET status = 'archived' FROM organizations o
            WHERE o.id = r.organization_id AND r.status IN ('validated', 'rejected')
              AND r.updated_at < now() - make_interval(days => (o.settings->>'archive_after_days')::int)");
    }

    /**
     * Efface les rapports traités plus anciens que la durée de conservation de leur organisation, avec leurs rubriques et leur historique.
     * Leurs fichiers partent ensuite avec MediaFiles::prune(). Le journal garde le nombre de rapports effacés, sans leur contenu.
     */
    public function purge(): void
    {
        DB::transaction(function () {
            DB::statement("SELECT set_config('app.purge', 'on', true)");
            DB::statement("WITH gone AS (DELETE FROM daily_reports r USING organizations o
                WHERE o.id = r.organization_id AND r.status IN ('validated', 'rejected', 'archived')
                  AND r.report_date < current_date - make_interval(years => (o.settings->>'retention_years')::int)
                RETURNING r.organization_id, r.report_date)
                INSERT INTO audit_logs (organization_id, action, entity_type, entity_id, new_values)
                SELECT organization_id, 'report.purged', 'organization', organization_id, jsonb_build_object('reports', count(*), 'until', max(report_date)) FROM gone GROUP BY organization_id");
        });
    }

    /**
     * @param  array<string, mixed>  $data  entrée déjà validée
     * @param  array<string, mixed>  $documents  texte de chaque rubrique, tel que reçu
     * @return bool vrai si le rapport vient d'être créé
     */
    public function save(string $id, array $data, array $documents): bool
    {
        $report = $this->locked($id);
        if ($report && $report->author_id !== $this->context->user->id) {
            throw new ApiException(403, 'REPORT_AUTHOR_ONLY');
        }
        if ($report && ! in_array($report->status, self::EDITABLE, true)) {
            throw $this->conflict('REPORT_LOCKED', $report->id);
        }
        // Un rapport absent alors que le téléphone le croit enregistré a été supprimé depuis un autre appareil
        if (($report->version ?? null) !== $data['base_version']) {
            throw $this->conflict('REPORT_VERSION_CONFLICT', $report?->id);
        }
        if ($data['report_date'] > $this->context->organization->today()) {
            throw new ApiException(422, 'REPORT_DATE_FUTURE');
        }
        $this->refuseSecondReport($id, $data['report_date']);
        if ($data['template_id'] !== $report?->template_id && $data['template_id'] !== $this->templates->currentId()) {
            throw self::invalid('template_id', __('validation.exists'));
        }

        $values = [
            'report_date' => $data['report_date'], 'template_id' => $data['template_id'],
            'mission_title' => $data['mission_title'] ?? '', 'location_name' => $data['location_name'] ?? null,
        ];
        // Une correction garde le service et l'équipe de la première soumission
        if ($report === null || $report->status === 'draft') {
            $values += $this->unit($data['report_date']);
        }
        if (array_key_exists('zone_id', $data)) {
            $values['zone_id'] = $data['zone_id'];
        }
        try {
            $report
                ? DB::table('daily_reports')->where('id', $id)->update($values)
                : DB::table('daily_reports')->insert($values + ['id' => $id, 'author_id' => $this->context->user->id, 'organization_id' => $this->context->organization->id]);
        } catch (UniqueConstraintViolationException $e) {
            // Envoi simultané, ou rapport du même jour dans une autre organisation, que l'isolation cache
            throw new ApiException(409, str_contains($e->getMessage(), 'one_report_per_agent_per_day') ? 'REPORT_DUPLICATE_DATE' : 'REPORT_VERSION_CONFLICT');
        }
        $this->writeSections($id, $data['template_id'], $documents);
        $this->writeAttachments($id, $data['attachments']);

        return $report === null;
    }

    public function delete(string $id): void
    {
        $report = $this->own($id);
        if ($report->status !== 'draft') {
            throw $this->conflict('REPORT_LOCKED', $id);
        }
        DB::table('daily_reports')->where('id', $id)->delete();
    }

    public function submit(string $id, int $version, ?string $clientTime): void
    {
        $report = $this->own($id);
        if ($report->version !== $version) {
            throw $this->conflict('REPORT_VERSION_CONFLICT', $id);
        }
        if (! in_array($report->status, self::EDITABLE, true)) {
            throw $this->conflict('REPORT_TRANSITION', $id);
        }
        $this->requireComplete($report);
        $pending = DB::table('report_attachments as a')->join('media_files as f', 'f.id', '=', 'a.media_file_id')
            ->where('a.report_id', $id)->where('f.upload_status', '<>', 'ready')->pluck('f.id')->all();
        if ($pending !== []) {
            throw new ApiException(409, 'REPORT_MEDIA_PENDING', extra: ['pending_media_ids' => $pending]);
        }
        DB::table('daily_reports')->where('id', $id)->update(['status' => 'submitted', 'status_reason' => null, 'client_submitted_at' => $clientTime]);
        $this->circuit->open($report);
    }

    public function conflict(string $code, ?string $reportId): ApiException
    {
        return new ApiException(409, $code, extra: $reportId ? ['current' => $this->present->full($reportId)] : []);
    }

    /** Verrouille le rapport : deux appareils passent l'un après l'autre. */
    private function locked(string $id): ?\stdClass
    {
        return DB::table('daily_reports')->where('id', $id)->lockForUpdate()->first();
    }

    private function own(string $id): \stdClass
    {
        $report = $this->locked($id);

        return $report?->author_id === $this->context->user->id ? $report : throw ApiException::notFound();
    }

    private function refuseSecondReport(string $id, string $date): void
    {
        $existing = DB::table('daily_reports')->where('author_id', $this->context->user->id)->where('report_date', $date)->where('id', '<>', $id)->value('id');
        if ($existing) {
            throw new ApiException(409, 'REPORT_DUPLICATE_DATE', extra: ['existing_report_id' => $existing]);
        }
    }

    /**
     * Service et équipe à la date du rapport, avec les noms figés pour l'archive.
     *
     * @return array<string, mixed>
     */
    private function unit(string $date): array
    {
        $user = $this->context->user;
        $a = DB::table('user_assignments as a')->join('departments as d', 'd.id', '=', 'a.department_id')->leftJoin('teams as t', 't.id', '=', 'a.team_id')
            ->where('a.user_id', $user->id)->where('a.organization_id', $this->context->organization->id)
            ->orderByRaw('(a.starts_on <= ? AND (a.ends_on IS NULL OR a.ends_on >= ?)) DESC', [$date, $date])->orderByDesc('a.starts_on')
            ->first(['a.department_id', 'd.name as department_name', 'a.team_id', 't.name as team_name', 'a.zone_id'])
            ?? throw self::invalid('report_date', __('validation.custom_messages.no_assignment'));

        return (array) $a + ['author_name' => Presenter::fullName($user)];
    }

    /** @param array<string, mixed> $documents */
    private function writeSections(string $id, string $templateId, array $documents): void
    {
        $label = $this->context->organization->default_language === 'en' ? 'label_en' : 'label_fr';
        $template = DB::table('report_template_sections')->where('template_id', $templateId)->get(['section_key', "$label as label", 'position'])->keyBy('section_key');
        $rows = [];
        foreach ($documents as $key => $document) {
            $section = $template[$key] ?? throw self::invalid("sections.$key", __('validation.exists'));
            $clean = RichText::clean($document, "sections.$key");
            $rows[] = ['report_id' => $id, 'organization_id' => $this->context->organization->id, 'section_key' => $key, 'title' => $section->label,
                'position' => $section->position, 'content' => json_encode($clean['content'], JSON_THROW_ON_ERROR), 'plain_text' => $clean['plain_text']];
        }
        DB::table('report_sections')->where('report_id', $id)->delete();
        DB::table('report_sections')->insert($rows);
    }

    /** @param list<array<string, mixed>> $attachments */
    private function writeAttachments(string $id, array $attachments): void
    {
        $me = $this->context->user->id;
        $mine = DB::table('media_files')->where('owner_id', $me)->whereIn('id', array_column($attachments, 'media_id'))->pluck('id')->flip();
        $sections = DB::table('report_sections')->where('report_id', $id)->pluck('section_key')->flip();
        $rows = [];
        foreach ($attachments as $i => $a) {
            if (! isset($mine[$a['media_id']])) {
                throw self::invalid("attachments.$i.media_id", __('validation.exists'));
            }
            if (isset($a['section_key']) && ! isset($sections[$a['section_key']])) {
                throw self::invalid("attachments.$i.section_key", __('validation.exists'));
            }
            $rows[] = ['id' => $a['id'], 'organization_id' => $this->context->organization->id, 'report_id' => $id, 'section_key' => $a['section_key'] ?? null,
                'media_file_id' => $a['media_id'], 'media_owner_id' => $me, 'caption' => $a['caption'] ?? null, 'position' => $a['position'] ?? $i];
        }
        DB::table('report_attachments')->where('report_id', $id)->delete();
        DB::table('report_attachments')->insert($rows);
    }

    private function requireComplete(\stdClass $report): void
    {
        $missing = DB::table('report_template_sections as t')->where('t.template_id', $report->template_id)->where('t.is_required', true)
            ->whereNotExists(fn ($q) => $q->from('report_sections as s')->where('s.report_id', $report->id)
                ->whereColumn('s.section_key', 't.section_key')->whereRaw("s.plain_text ~ '\\S'"))
            ->orderBy('t.position')->pluck('t.section_key');
        $errors = $missing->mapWithKeys(fn (string $key) => ["sections.$key" => [__('validation.custom_messages.section_required')]])->all();
        if (trim($report->mission_title) === '') {
            $errors = ['mission_title' => [__('validation.required')]] + $errors;
        }
        if ($errors !== []) {
            throw new ApiException(422, 'REPORT_SECTION_REQUIRED', extra: ['errors' => $errors]);
        }
    }

    private static function invalid(string $field, string $message): ValidationException
    {
        return ValidationException::withMessages([$field => $message]);
    }
}
