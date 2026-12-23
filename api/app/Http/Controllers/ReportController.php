<?php

namespace App\Http\Controllers;

use App\Services\ReportAccess;
use App\Services\ReportList;
use App\Services\ReportPresenter;
use App\Services\Reports;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Validation\Rule;

class ReportController extends Controller
{
    public function index(Request $request, ReportList $list, ReportPresenter $present): JsonResponse
    {
        $query = $list->query($list->validate($request->query()));

        return response()->json($this->page($query->select(['r.id', 'r.report_date'])->orderByDesc('r.report_date')->orderByDesc('r.id'),
            fn (array $rows) => $present->summaries(array_column($rows, 'id'))));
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
}
