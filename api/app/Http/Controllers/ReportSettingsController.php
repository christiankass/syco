<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Services\ReportTemplates;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

/** Modèle de rapport et circuits de validation de l'organisation active. */
class ReportSettingsController extends Controller
{
    public function template(ReportTemplates $templates): JsonResponse
    {
        return response()->json($templates->show($templates->currentId()));
    }

    public function publishTemplate(Request $request, ReportTemplates $templates): JsonResponse
    {
        $data = $request->validate([
            'name' => 'required|string|max:150', 'sections' => 'required|array|min:1|max:50',
            'sections.*.section_key' => ['required', 'string', 'max:50', 'regex:/^[a-z][a-z0-9_]*$/', 'distinct'],
            'sections.*.label_fr' => 'required|string|max:150', 'sections.*.label_en' => 'required|string|max:150', 'sections.*.is_required' => 'required|boolean',
        ]);
        $own = fn () => DB::table('report_templates')->where('organization_id', $this->context->organization->id);
        $previous = $templates->currentId();
        $id = (string) Str::uuid7();
        $version = 1 + (int) $own()->max('version');
        $own()->where('is_active', true)->update(['is_active' => false]);
        DB::table('report_templates')->insert(['id' => $id, 'organization_id' => $this->context->organization->id, 'name' => $data['name'], 'version' => $version]);
        DB::table('report_template_sections')->insert(array_map(fn (array $s, int $i) => [
            'template_id' => $id, 'section_key' => $s['section_key'], 'label_fr' => $s['label_fr'], 'label_en' => $s['label_en'],
            'position' => $i + 1, 'is_required' => (bool) $s['is_required'],
        ], $data['sections'], array_keys($data['sections'])));
        $this->audit->record('report_template.published', 'report_template', $id, ['template_id' => $previous], $data + ['version' => $version]);

        return response()->json($templates->show($id), 201);
    }

    public function workflows(): JsonResponse
    {
        return response()->json($this->page(DB::table('review_workflows')->orderBy('name')->orderBy('id'), $this->format(...)));
    }

    public function storeWorkflow(Request $request): JsonResponse
    {
        return $this->saveWorkflow($request, null);
    }

    public function updateWorkflow(Request $request, string $id): JsonResponse
    {
        return $this->saveWorkflow($request, DB::table('review_workflows')->where('id', $id)->first() ?? throw ApiException::notFound());
    }

    private function saveWorkflow(Request $request, ?\stdClass $existing): JsonResponse
    {
        $data = $request->validate([
            'name' => 'required|string|max:150', 'is_active' => 'boolean',
            'department_id' => ['bail', 'nullable', 'uuid', 'prohibits:team_id', Rule::exists('departments', 'id')],
            'team_id' => ['bail', 'nullable', 'uuid', Rule::exists('teams', 'id')],
            'steps' => 'required|array|min:1|max:10', 'steps.*.approver_type' => 'required|in:team_leader,department_manager,role,user',
            'steps.*.role' => 'required_if:steps.*.approver_type,role|string', 'steps.*.user_id' => ['bail', 'required_if:steps.*.approver_type,user', 'uuid', $this->activeMember()],
        ]);
        $row = ['name' => $data['name'], 'department_id' => $data['department_id'] ?? null, 'team_id' => $data['team_id'] ?? null, 'is_active' => $data['is_active'] ?? true];
        $steps = array_map($this->step(...), $data['steps'], array_keys($data['steps']));

        $id = $existing->id ?? (string) Str::uuid7();
        $before = $existing ? $this->format([$existing])[0] : null;
        DB::table('review_workflows')->updateOrInsert(['id' => $id], $row + ['organization_id' => $this->context->organization->id]);
        DB::table('review_workflow_steps')->where('workflow_id', $id)->delete();
        DB::table('review_workflow_steps')->insert(array_map(fn (array $s) => $s + ['workflow_id' => $id], $steps));
        $after = $this->format([(object) ($row + ['id' => $id])])[0];
        $before === null
            ? $this->audit->record('review_workflow.created', 'review_workflow', $id, null, $after)
            : $this->audit->changes('review_workflow.updated', 'review_workflow', $id, $before, $after);

        return response()->json($after, $before === null ? 201 : 200);
    }

    /**
     * @param  array<string, string>  $step
     * @return array<string, mixed>
     */
    private function step(array $step, int $index): array
    {
        $canReview = fn ($query) => $query->join('role_permissions as rp', 'rp.role_id', '=', 'r.id')->where('rp.permission_code', 'reports.validate');
        $roleId = $userId = null;
        if ($step['approver_type'] === 'role') {
            $roleId = $canReview(DB::table('roles as r')->where('r.code', $step['role']))->value('r.id')
                ?? throw self::invalid("steps.$index.role", 'cannot_review');
        } elseif ($step['approver_type'] === 'user') {
            $userId = $step['user_id'];
            $canReview(DB::table('user_roles as ur')->join('roles as r', 'r.id', '=', 'ur.role_id')->where('ur.organization_id', $this->context->organization->id)
                ->where('ur.user_id', $userId))->exists() || throw self::invalid("steps.$index.user_id", 'cannot_review');
        }

        return ['step_order' => $index + 1, 'approver_type' => $step['approver_type'], 'role_id' => $roleId, 'user_id' => $userId];
    }

    /**
     * @param  list<\stdClass>  $workflows
     * @return list<array<string, mixed>>
     */
    private function format(array $workflows): array
    {
        $steps = DB::table('review_workflow_steps as s')->leftJoin('roles as r', 'r.id', '=', 's.role_id')->whereIn('s.workflow_id', array_column($workflows, 'id'))
            ->orderBy('s.step_order')->get(['s.workflow_id', 's.approver_type', 'r.code', 's.user_id'])->groupBy('workflow_id');

        return array_map(fn (\stdClass $w) => [
            'id' => $w->id, 'name' => $w->name, 'department_id' => $w->department_id, 'team_id' => $w->team_id, 'is_active' => $w->is_active,
            'steps' => ($steps[$w->id] ?? collect())->map(fn ($s) => ['approver_type' => $s->approver_type]
                + ($s->code ? ['role' => $s->code] : []) + ($s->user_id ? ['user_id' => $s->user_id] : []))->values()->all(),
        ], $workflows);
    }
}
