<?php

namespace App\Http\Controllers;

use App\Services\Exports;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class ExportController extends Controller
{
    public function store(Request $request, Exports $exports): JsonResponse
    {
        $data = $request->validate(['kind' => 'required|in:report,report_list,statistics,audit_log', 'format' => 'required|in:pdf,xlsx',
            'report_id' => 'required_if:kind,report|prohibited_unless:kind,report|uuid', 'filters' => 'array']);

        return response()->json($exports->format($exports->request($data['kind'], $data['format'], $data['report_id'] ?? null, $data['filters'] ?? [])), 202);
    }

    public function show(string $id, Exports $exports): JsonResponse
    {
        return response()->json($exports->format($exports->find($id)));
    }
}
