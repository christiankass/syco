<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Models\Partnership;
use App\Services\Presenter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/** La base limite la lecture aux deux parties, et l'écriture au coordinateur. */
class PartnershipController extends Controller
{
    private const FIELDS = ['partner_organization_id', 'share_reports', 'shared_from_status', 'allow_messaging', 'starts_on', 'ends_on'];

    public function index(): JsonResponse
    {
        return response()->json($this->page(Partnership::query()->orderByDesc('starts_on')->orderBy('id'), $this->format(...)));
    }

    public function store(Request $request): JsonResponse
    {
        $this->coordinatorOnly();
        $data = $this->validated($request);
        $partnership = Partnership::query()->create($data + [
            'coordinator_organization_id' => $this->context->organization->id, 'approved_by' => $this->context->user->id,
        ]);
        $this->audit->record('partnership.created', 'partnership', $partnership->id, null, $data);

        return response()->json($this->format([$partnership])[0], 201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $this->coordinatorOnly();
        $partnership = Partnership::query()->find($id) ?? throw ApiException::notFound();
        $data = $this->validated($request);
        if ($data['partner_organization_id'] !== $partnership->partner_organization_id) {
            throw self::invalid('partner_organization_id', 'partner_fixed');
        }
        $before = $partnership->only(self::FIELDS);
        $partnership->fill($data + ['ends_on' => null, 'approved_by' => $this->context->user->id])->save();
        $this->audit->changes('partnership.updated', 'partnership', $id, $before, $partnership->only(self::FIELDS));

        return response()->json($this->format([$partnership])[0]);
    }

    private function coordinatorOnly(): void
    {
        $this->context->organization->isCoordinator() || throw ApiException::forbidden();
    }

    /** @return array<string, mixed> */
    private function validated(Request $request): array
    {
        return $request->validate([
            'partner_organization_id' => ['bail', 'required', 'uuid', Rule::exists('organizations', 'id')->where('kind', 'partner')],
            'share_reports' => 'required|boolean', 'shared_from_status' => 'required|in:submitted,validated', 'allow_messaging' => 'required|boolean',
            'starts_on' => 'required|date_format:Y-m-d', 'ends_on' => 'nullable|date_format:Y-m-d|after_or_equal:starts_on',
        ]);
    }

    /**
     * @param  list<Partnership>  $list
     * @return list<array<string, mixed>>
     */
    private function format(array $list): array
    {
        $approvers = DB::table('users')->whereIn('id', array_filter(array_column($list, 'approved_by')))->get(['id', 'first_name', 'last_name'])->keyBy('id');
        $today = $this->context->organization->today();

        return array_map(fn (Partnership $p) => ['id' => $p->id] + $p->only(self::FIELDS) + [
            'is_active' => $p->starts_on <= $today && ($p->ends_on === null || $p->ends_on >= $today),
            'approved_by' => ($a = $approvers[$p->approved_by ?? ''] ?? null) ? ['id' => $a->id, 'name' => Presenter::fullName($a)] : null,
        ], $list);
    }
}
