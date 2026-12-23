<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Services\ReportAccess;
use App\Services\ReportPresenter;
use App\Services\Reports;
use App\Services\ReviewCircuit;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class ReviewController extends Controller
{
    public function index(string $id, ReportAccess $access, ReportPresenter $present): JsonResponse
    {
        $access->find($id);

        return response()->json(['data' => $present->steps($id)]);
    }

    public function store(Request $request, string $id, ReportAccess $access, Reports $reports, ReviewCircuit $circuit, ReportPresenter $present): JsonResponse
    {
        $data = $request->validate(['decision' => 'required|in:start,approve,return,reject', 'version' => 'required|integer|min:1', 'comment' => 'nullable|string|max:2000']);
        $comment = $data['comment'] ?? null;
        if ($comment === null && in_array($data['decision'], ['return', 'reject'], true)) {
            throw new ApiException(422, 'REPORT_REASON_REQUIRED', extra: ['errors' => ['comment' => [__('validation.required')]]]);
        }
        $report = $access->find($id, lock: true);
        if ($report->version !== (int) $data['version']) {
            throw $reports->conflict('REPORT_VERSION_CONFLICT', $id);
        }
        $circuit->decide($report, $data['decision'], $comment);

        return response()->json($present->full($id));
    }

    public function reopen(Request $request, string $id, ReportAccess $access, Reports $reports, ReviewCircuit $circuit, ReportPresenter $present): JsonResponse
    {
        $data = $request->validate(['version' => 'required|integer|min:1', 'reason' => 'required|string|max:2000']);
        $report = $access->find($id, lock: true);
        if (! $this->context->covers('reports.reopen', $report->department_id, $report->team_id)) {
            throw ApiException::forbidden();
        }
        if ($report->version !== (int) $data['version']) {
            throw $reports->conflict('REPORT_VERSION_CONFLICT', $id);
        }
        if (! in_array($report->status, ['validated', 'rejected'], true)) {
            throw $reports->conflict('REPORT_TRANSITION', $id);
        }
        DB::table('daily_reports')->where('id', $id)->update(['status' => 'correction_requested', 'status_reason' => $data['reason']]);
        $circuit->tellAuthor($report, 'report.returned');

        return response()->json($present->full($id));
    }
}
