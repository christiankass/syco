<?php

namespace App\Http\Controllers;

use App\Models\Department;
use App\Services\ReportAccess;
use App\Services\ReportPresenter;
use App\Services\Reports;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;

class ReportController extends Controller
{
    private const STATUSES = ['draft', 'submitted', 'in_review', 'correction_requested', 'validated', 'rejected', 'archived'];

    public function index(Request $request, ReportAccess $access, ReportPresenter $present): JsonResponse
    {
        $status = $request->query('status');
        $f = Validator::validate(['status' => is_string($status) ? explode(',', $status) : null] + $request->query(), [
            'q' => 'string|min:2|max:200', 'status' => 'nullable|array', 'status.*' => Rule::in(self::STATUSES),
            'awaiting_my_review' => 'in:true,false', 'include_partners' => 'in:true,false',
            'from' => 'date_format:Y-m-d', 'to' => 'date_format:Y-m-d',
            'organization_id' => 'uuid', 'department_id' => 'uuid', 'team_id' => 'uuid', 'zone_id' => 'uuid', 'author_id' => 'uuid',
        ]);
        if (isset($f['from'], $f['to']) && Carbon::parse($f['from'])->diffInDays(Carbon::parse($f['to'])) > 365) {
            throw self::invalid('to', 'period');
        }
        if ($request->boolean('include_partners')) {
            $this->context->openPartnerReports();
        }

        $query = $access->readable()->select(['r.id', 'r.report_date'])
            ->when($f['status'] ?? null, fn (Builder $q, array $list) => $q->whereIn('r.status', $list), fn (Builder $q) => $q->where('r.status', '<>', 'archived'))
            ->when($f['from'] ?? null, fn (Builder $q, string $day) => $q->where('r.report_date', '>=', $day))
            ->when($f['to'] ?? null, fn (Builder $q, string $day) => $q->where('r.report_date', '<=', $day))
            ->when($f['department_id'] ?? null, fn (Builder $q, string $id) => $q->whereIn('r.department_id', [$id, ...Department::withDescendants($id)]))
            ->when($f['q'] ?? null, $this->search(...))
            ->when($request->boolean('awaiting_my_review'), $access->awaitingMe(...));
        foreach (['organization_id', 'team_id', 'zone_id', 'author_id'] as $column) {
            $query->when($f[$column] ?? null, fn (Builder $q, string $id) => $q->where("r.$column", $id));
        }

        return response()->json($this->page($query->orderByDesc('r.report_date')->orderByDesc('r.id'),
            fn (array $list) => $present->summaries(array_column($list, 'id'))));
    }

    public function show(string $id, ReportAccess $access, ReportPresenter $present): JsonResponse
    {
        $report = $access->find($id);
        if ($report->organization_id !== $this->context->organization->id) {
            $this->audit->record('partner_report.viewed', 'report', $id, null, ['organization_id' => $report->organization_id, 'reference' => $report->reference]);
        }

        return response()->json($present->full($id));
    }

    public function save(Request $request, string $id, Reports $reports, ReportPresenter $present): JsonResponse
    {
        $data = $request->validate([
            'base_version' => 'present|nullable|integer|min:1', 'report_date' => 'required|date_format:Y-m-d', 'template_id' => 'required|uuid',
            'mission_title' => 'present|nullable|string|max:255', 'location_name' => 'nullable|string|max:255',
            'zone_id' => ['bail', 'nullable', 'uuid', Rule::exists('geographic_zones', 'id')->where('is_active', true)],
            'sections' => 'present|array|max:50', 'sections.*.section_key' => 'required|string|max:50|distinct',
            'attachments' => 'present|array|max:50', 'attachments.*.id' => 'required|uuid|distinct', 'attachments.*.media_id' => 'required|uuid|distinct',
            'attachments.*.section_key' => 'nullable|string|max:50', 'attachments.*.caption' => 'nullable|string|max:500',
            'attachments.*.position' => 'integer|min:0|max:1000',
        ]);
        // Laravel retire les espaces au bord des champs, donc entre un mot en gras et le suivant : on lit le texte d'origine
        $documents = array_column(json_decode($request->getContent(), true)['sections'], 'content', 'section_key');
        $created = $reports->save(strtolower($id), $data, $documents);

        return response()->json($present->full(strtolower($id)), $created ? 201 : 200);
    }

    public function destroy(string $id, Reports $reports): Response
    {
        $reports->delete($id);

        return response()->noContent();
    }

    public function submit(Request $request, string $id, Reports $reports, ReportPresenter $present): JsonResponse
    {
        $data = $request->validate(['version' => 'required|integer|min:1', 'client_submitted_at' => 'nullable|date']);
        $reports->submit($id, (int) $data['version'], $data['client_submitted_at'] ?? null);

        return response()->json($present->full($id));
    }

    public function history(string $id, ReportAccess $access, ReportPresenter $present): JsonResponse
    {
        $access->find($id);

        return response()->json(['data' => $present->history($id)]);
    }

    private function search(Builder $query, string $text): void
    {
        $like = '%'.addcslashes($text, '%_\\').'%';
        $query->where(fn (Builder $q) => $q->whereLike('r.reference', $like)->orWhereLike('r.author_name', $like)->orWhereLike('r.mission_title', $like)
            ->orWhereExists(fn (Builder $s) => $s->from('report_sections as s')->whereColumn('s.report_id', 'r.id')
                ->whereRaw("to_tsvector('french', s.plain_text) @@ websearch_to_tsquery('french', ?)", [$text])));
    }
}
