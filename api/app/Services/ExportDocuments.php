<?php

namespace App\Services;

use Dompdf\Dompdf;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

/**
 * Contenu des fichiers PDF et Excel, dans la langue de la personne. Chaque méthode écrit $target et renvoie le nom du fichier, sans extension.
 *
 * @phpstan-type Table array{title: string, columns: list<string>, rows: iterable<list<string|int|float|Carbon|null>>}
 */
class ExportDocuments
{
    private const PHOTO = 1100;

    public function __construct(
        private readonly AccessContext $context,
        private readonly ReportAccess $access,
        private readonly ReportList $reports,
        private readonly ReportPresenter $present,
        private readonly Dashboard $dashboard,
        private readonly AuditLog $log,
    ) {}

    public function report(string $id, string $format, string $target): string
    {
        $this->access->find($id);   // un rapport partenaire ouvre ici la lecture entre organisations
        $report = $this->present->full($id);
        $about = array_filter([
            __('exports.agent') => $report['author']['name'], __('exports.date') => $this->day($report['report_date']), __('exports.organization') => $report['organization']['name'],
            __('exports.department') => $report['department']['name'], __('exports.team') => $report['team']['name'] ?? null, __('exports.zone') => $report['zone']['name'] ?? null,
            __('exports.location') => $report['location_name'], __('exports.mission') => $report['mission_title'], __('exports.status') => __('exports.statuses.'.$report['status']),
            __('exports.submitted_at') => $this->moment($report['submitted_at']), __('exports.reason') => $report['status_reason'],
        ], fn (?string $value) => $value !== null && $value !== '');
        $decisions = array_map(fn (array $s) => [$s['decided_by']['name'], __('exports.decisions.'.$s['status']), $this->local($s['decided_at']), $s['comments']],
            array_reverse(array_values(array_filter($this->present->steps($id), fn (array $s) => $s['decided_by'] !== null))));
        $files = DB::table('report_attachments as a')->join('media_files as f', 'f.id', '=', 'a.media_file_id')->where('a.report_id', $id)->where('f.upload_status', 'ready')
            ->orderBy('a.position')->orderBy('a.id')->get(['f.kind', 'f.original_name', 'f.storage_path', 'a.caption']);
        $title = $report['reference'] ?? __('exports.draft');

        if ($format === 'xlsx') {
            $texts = DB::table('report_sections')->where('report_id', $id)->orderBy('position')->get(['title', 'plain_text']);
            Spreadsheet::write($target, [
                ['title' => __('exports.report'), 'columns' => [__('exports.field'), __('exports.content')],
                    'rows' => [[__('exports.reference'), $title], ...array_map(null, array_keys($about), array_values($about)), ...$texts->map(fn ($s) => [$s->title, $s->plain_text])->all()]],
                ['title' => __('exports.validation'), 'columns' => __('exports.decision_columns'), 'rows' => $decisions],
                ['title' => __('exports.attachments'), 'columns' => [__('exports.file'), __('exports.caption')], 'rows' => $files->map(fn ($f) => [$f->original_name, $f->caption])->all()],
            ]);
        } else {
            $sections = array_filter($report['sections'], fn (array $s) => trim(strip_tags(RichText::html($s['content']))) !== '');
            $photos = $files->where('kind', 'image')->map(fn ($f) => ['name' => $f->caption ?? $f->original_name, 'data' => $this->photo($f->storage_path)]);
            $this->pdf($target, 'exports.report', compact('title', 'about', 'sections', 'decisions') + ['photos' => $photos->whereNotNull('data')->all(),
                // Une image illisible reste au moins citée
                'others' => [...$files->where('kind', '<>', 'image')->map(fn ($f) => $f->original_name.($f->caption ? " ($f->caption)" : ''))->all(), ...$photos->whereNull('data')->pluck('name')->all()]]);
        }

        return $title;
    }

    /** @param array<string, mixed> $filters filtres déjà validés */
    public function tables(string $kind, array $filters, string $format, string $target): string
    {
        [$tables, $period] = match ($kind) {
            'report_list' => [[$this->reportTable($filters, $format)], $filters],
            'audit_log' => [[$this->auditTable($filters)], $filters],
            default => $this->statistics($filters),
        };
        $title = __("exports.kinds.$kind");
        if ($format === 'xlsx') {
            Spreadsheet::write($target, $tables);
        } else {
            $this->pdf($target, 'exports.tables', ['title' => $title, 'tables' => $tables, 'subtitle' => $this->period($period)], landscape: true);
        }

        return __("exports.files.$kind").'-'.$this->context->organization->today();
    }

    /**
     * Excel contient aussi le texte des rubriques.
     *
     * @param  array<string, mixed>  $filters
     * @return Table
     */
    private function reportTable(array $filters, string $format): array
    {
        $ids = $this->reports->query($filters)->orderByDesc('r.report_date')->orderByDesc('r.id')->pluck('r.id')->all();
        $sections = $format === 'xlsx' ? $this->sectionTitles($ids) : [];
        $rows = (function () use ($ids, $sections) {
            foreach (array_chunk($ids, 200) as $chunk) {
                $texts = $sections ? DB::table('report_sections')->whereIn('report_id', $chunk)->get(['report_id', 'section_key', 'plain_text'])->groupBy('report_id') : collect();
                foreach ($this->present->summaries($chunk) as $r) {
                    $text = $texts->get($r['id'], collect())->pluck('plain_text', 'section_key');
                    yield [$r['reference'] ?? __('exports.draft'), Carbon::parse($r['report_date']), $r['author']['name'], $r['organization']['name'], $r['department']['name'], $r['team']['name'] ?? null,
                        $r['zone']['name'] ?? null, $r['mission_title'], __('exports.statuses.'.$r['status']), $this->local($r['submitted_at']), $r['attachment_count'],
                        ...array_map(fn (string $key) => $text[$key] ?? null, array_keys($sections))];
                }
            }
        })();

        return ['title' => __('exports.kinds.report_list'), 'columns' => [...__('exports.report_columns'), ...array_values($sections)], 'rows' => $rows];
    }

    /**
     * Rubriques présentes, avec leur titre le plus récent.
     *
     * @param  list<string>  $ids
     * @return array<string, string>
     */
    private function sectionTitles(array $ids): array
    {
        $rows = collect();
        foreach (array_chunk($ids, 5000) as $chunk) {
            $rows = $rows->merge(DB::table('report_sections as s')->join('daily_reports as r', 'r.id', '=', 's.report_id')->whereIn('s.report_id', $chunk)
                ->selectRaw('DISTINCT ON (s.section_key) s.section_key, s.title, s.position')->orderBy('s.section_key')->orderByDesc('r.report_date')->get());
        }

        return $rows->unique('section_key')->sortBy('position')->pluck('title', 'section_key')->all();
    }

    /**
     * @param  array<string, mixed>  $filters
     * @return Table
     */
    private function auditTable(array $filters): array
    {
        $json = fn (?string $values) => $values === null ? null : json_encode(json_decode($values), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

        return ['title' => __('exports.kinds.audit_log'), 'columns' => __('exports.audit_columns'), 'rows' => $this->log->query($filters)->get()->map(fn (\stdClass $l) => [
            $this->local(Presenter::time($l->created_at)), $l->user_id ? Presenter::fullName($l) : null, $l->action, $l->entity_name ?? $l->entity_id, $json($l->old_values) ?: null, $json($l->new_values) ?: null, $l->ip_address,
        ])->all()];
    }

    /**
     * @param  array<string, mixed>  $filters
     * @return array{0: list<Table>, 1: array<string, mixed>}
     */
    private function statistics(array $filters): array
    {
        $data = $this->dashboard->read($filters);
        $numbers = fn (array $c) => [$c['expected'], $c['submitted'], $c['missing'], $this->rate($c), $c['pending'], $c['validated'], $c['correction_requested'], $c['rejected']];
        $columns = __('exports.count_columns');
        $table = fn (string $key, array $columns, array $rows) => ['title' => __("exports.tables.$key"), 'columns' => $columns, 'rows' => $rows];
        $summary = [
            ...($data['users'] === null ? [] : [[__('exports.users'), $data['users']], [__('exports.partner_organizations'), $data['partner_organizations']]]),
            [__('exports.active_agents'), $data['active_agents']],
            ...array_map(null, $columns, $numbers($data['totals'])),
        ];

        return [[
            $table('summary', [__('exports.indicator'), __('exports.value')], $summary),
            $table('by_organization', [__('exports.organization'), ...$columns, __('exports.corrected'), __('exports.review_hours')],
                array_map(fn (array $r) => [$r['organization']['name'], ...$numbers($r['counts']), $r['corrected'], $r['median_review_hours']], $data['by_organization'])),
            $table('by_department', [__('exports.department'), ...$columns], array_map(fn (array $r) => [$r['department']['name'], ...$numbers($r['counts'])], $data['by_department'])),
            $table('by_zone', [__('exports.zone'), __('exports.submitted')], array_map(fn (array $r) => [$r['zone']['name'] ?? __('exports.no_zone'), $r['submitted']], $data['by_zone'])),
            $table('by_day', [__('exports.date'), ...$columns], array_map(fn (array $r) => [Carbon::parse($r['date']), ...$numbers($r['counts'])], $data['by_day'])),
        ], $data];
    }

    /** @param array<string, int> $counts */
    private function rate(array $counts): ?int
    {
        return $counts['expected'] === 0 ? null : (int) round(100 * ($counts['expected'] - $counts['missing']) / $counts['expected']);
    }

    private function photo(string $path): ?string
    {
        $copy = (string) tempnam(sys_get_temp_dir(), 'syco');
        try {
            file_put_contents($copy, Storage::disk('media')->readStream($path));
            $jpeg = Images::reduce($copy, self::PHOTO);

            return $jpeg === null ? null : 'data:image/jpeg;base64,'.base64_encode($jpeg);
        } finally {
            unlink($copy);
        }
    }

    /** @param array<string, mixed> $data */
    private function pdf(string $target, string $view, array $data, bool $landscape = false): void
    {
        ini_set('memory_limit', '1G');
        // Rien ne se charge depuis Internet ni depuis le disque : les images sont dans la page
        $pdf = new Dompdf(['defaultFont' => 'DejaVu Sans', 'isRemoteEnabled' => false, 'isPhpEnabled' => false, 'fontCache' => sys_get_temp_dir(), 'tempDir' => sys_get_temp_dir()]);
        $pdf->setPaper('A4', $landscape ? 'landscape' : 'portrait');
        $by = __('exports.generated', ['name' => Presenter::fullName($this->context->user), 'date' => $this->moment(now()->toIso8601String())]);
        $pdf->loadHtml(view($view, $data + ['organization' => $this->context->organization->name, 'by' => $by])->render(), 'UTF-8');
        $pdf->render();
        $canvas = $pdf->getCanvas();
        $canvas->page_text($canvas->get_width() - 90, $canvas->get_height() - 32, '{PAGE_NUM} / {PAGE_COUNT}', $pdf->getFontMetrics()->getFont('DejaVu Sans') ?? throw new RuntimeException('Police absente'), 8, [.28, .33, .4]);
        file_put_contents($target, $pdf->output());
    }

    private function day(string $date): string
    {
        return Carbon::parse($date)->locale(app()->getLocale())->isoFormat('D MMMM YYYY');
    }

    private function moment(?string $at): ?string
    {
        return $this->local($at)?->locale(app()->getLocale())->isoFormat(__('exports.moment'));
    }

    private function local(?string $at): ?Carbon
    {
        return $at === null ? null : Carbon::parse($at)->tz($this->context->organization->timezone);
    }

    /** @param array<string, mixed> $f */
    private function period(array $f): string
    {
        return match (true) {
            isset($f['from'], $f['to']) => $f['from'] === $f['to'] ? $this->day($f['from']) : __('exports.between', ['from' => $this->day($f['from']), 'to' => $this->day($f['to'])]),
            isset($f['from']) => __('exports.since', ['from' => $this->day($f['from'])]),
            isset($f['to']) => __('exports.until', ['to' => $this->day($f['to'])]),
            default => __('exports.all_dates'),
        };
    }
}
