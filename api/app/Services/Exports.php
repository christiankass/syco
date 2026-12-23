<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Jobs\BuildExport;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/** Demandes d'export. Le fichier est écrit par une tâche, avec les droits qu'a la personne à ce moment-là. */
class Exports
{
    private const MIME = ['pdf' => 'application/pdf', 'xlsx' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];

    /** Un PDF se compose entièrement en mémoire. */
    private const MAX_ROWS = ['pdf' => 1000, 'xlsx' => 20000];

    private const KEEP_HOURS = 24;

    public function __construct(
        private readonly AccessContext $context,
        private readonly Audit $audit,
        private readonly ReportAccess $access,
        private readonly ReportList $reports,
        private readonly AuditLog $log,
        private readonly ExportDocuments $documents,
    ) {}

    /** @param array<string, mixed> $filters */
    public function request(string $kind, string $format, ?string $reportId, array $filters): \stdClass
    {
        $params = $kind === 'report' ? ['report_id' => $reportId] : ['filters' => $filters = $this->filters($kind, $filters)];
        $about = match ($kind) {
            'report' => ['reference' => $this->access->find((string) $reportId)->reference],
            'report_list' => ['reports' => $this->checkSize($this->reports->query($filters)->count(), $format)],
            'audit_log' => ['lines' => $this->checkSize($this->log->query($filters)->count(), $format)],
            default => [],
        };
        $id = (string) Str::uuid7();
        DB::table('exports')->insert(['id' => $id, 'organization_id' => $this->context->organization->id, 'user_id' => $this->context->user->id, 'kind' => $kind,
            'format' => $format, 'params' => json_encode($params, JSON_THROW_ON_ERROR)]);
        $this->audit->record('export.created', $kind === 'report' ? 'report' : 'export', $reportId ?? $id, new: ['kind' => $kind, 'format' => $format] + $about + ($filters ? ['filters' => $filters] : []));
        BuildExport::dispatch($id, $this->context->user->id, $this->context->organization->id)->afterCommit();

        return $this->find($id);
    }

    public function find(string $id): \stdClass
    {
        return DB::table('exports')->where('id', $id)->where('user_id', $this->context->user->id)->first() ?? throw ApiException::notFound();
    }

    /** @return array<string, mixed> */
    public function format(\stdClass $export): array
    {
        return ['id' => $export->id, 'status' => $export->status, 'download_url' => $export->status === 'ready'
            ? MediaFiles::sign($export->storage_path, self::MIME[$export->format], $export->file_name)['url'] : null];
    }

    /** Appelé par la tâche, dans le contexte de la personne. */
    public function build(string $id): void
    {
        $export = $this->find($id);
        if ($export->status === 'ready') {
            return;
        }
        $this->context->authorize('reports.export');
        $params = json_decode($export->params, true);
        $filters = $this->filters($export->kind, $params['filters'] ?? []);
        $target = (string) tempnam(sys_get_temp_dir(), 'syco');
        try {
            $name = $export->kind === 'report'
                ? $this->documents->report($params['report_id'], $export->format, $target)
                : $this->documents->tables($export->kind, $filters, $export->format, $target);
            $path = "exports/{$export->organization_id}/$id.{$export->format}";
            $source = fopen($target, 'rb');
            Storage::disk('media')->writeStream($path, $source);
            is_resource($source) && fclose($source);
        } finally {
            @unlink($target);
        }
        DB::table('exports')->where('id', $id)->update(['status' => 'ready', 'file_name' => "$name.{$export->format}", 'storage_path' => $path]);
    }

    /** Lancé avec le compte des tâches, qui voit toutes les organisations. */
    public function prune(): void
    {
        foreach (DB::table('exports')->where('created_at', '<', now()->subHours(self::KEEP_HOURS))->get(['id', 'storage_path']) as $export) {
            $export->storage_path && Storage::disk('media')->delete($export->storage_path);
            DB::table('exports')->where('id', $export->id)->delete();
        }
    }

    /**
     * @param  array<string, mixed>  $filters
     * @return array<string, mixed>
     */
    private function filters(string $kind, array $filters): array
    {
        if ($kind === 'audit_log') {
            $this->context->authorize('audit.view');

            return Validator::validate($filters, AuditLog::FILTERS);
        }
        if ($kind === 'report') {
            return [];
        }
        $this->context->authorize($kind === 'statistics' ? 'dashboard.view' : 'reports.view');
        // Même écriture que dans l'adresse d'une liste
        $filters = array_map(fn (mixed $value) => is_bool($value) ? ($value ? 'true' : 'false') : (is_array($value) && array_is_list($value) ? implode(',', array_filter($value, is_string(...))) : $value), $filters);

        return $kind === 'statistics' ? ReportList::checkPeriod(Validator::validate($filters, ReportList::PLACES)) : array_filter($this->reports->validate($filters));
    }

    private function checkSize(int $count, string $format): int
    {
        return $count <= self::MAX_ROWS[$format] ? $count : throw ValidationException::withMessages(['filters' => __('validation.custom_messages.export_size', ['count' => $count, 'max' => self::MAX_ROWS[$format]])]);
    }
}
