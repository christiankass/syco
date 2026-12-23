<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Models\Organization;
use App\Models\Partnership;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

/** La table organizations n'est pas isolée par la base : chaque route contrôle elle-même l'accès. */
class OrganizationController extends Controller
{
    private const TIME = ['required', 'string', 'regex:/^([01][0-9]|2[0-3]):[0-5][0-9]$/'];

    public function index(): JsonResponse
    {
        return response()->json($this->page(Organization::query()->orderBy('name')->orderBy('id'),
            fn (array $list) => array_map($this->present->organization(...), $list)));
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate(['code' => 'required|string|max:20|regex:/^[A-Z0-9-]+$/', 'name' => 'required|string|max:200'] + $this->rules());
        $organization = Organization::query()->create($data);
        $this->audit->record('organization.created', 'organization', $organization->id, null, $data);

        return response()->json($this->present->organization($organization), 201);
    }

    public function show(string $id): JsonResponse
    {
        $linked = $id === $this->context->organization->id || $this->context->can('organizations.manage')
            || Partnership::query()->where('coordinator_organization_id', $id)->orWhere('partner_organization_id', $id)->exists();

        return response()->json($this->present->organization($linked ? $this->find($id) : throw ApiException::notFound()));
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $data = $this->atLeastOne($request->validate(['name' => 'string|min:1|max:200'] + $this->rules()));
        $organization = $this->find($id);
        if ($organization->isCoordinator() && ($data['is_active'] ?? true) === false) {
            throw ApiException::forbidden(__('errors.detail.coordinator_active'));
        }
        $before = $organization->only(array_keys($data));
        $organization->fill($data)->save();
        $this->audit->changes('organization.updated', 'organization', $id, $before, $organization->only(array_keys($data)));

        return response()->json($this->present->organization($organization));
    }

    public function settings(string $id): JsonResponse
    {
        return response()->json($this->settingsOf($this->manageable($id)));
    }

    public function updateSettings(Request $request, string $id): JsonResponse
    {
        $organization = $this->manageable($id);
        $data = $request->validate([
            'report_deadline' => self::TIME, 'reminder_time' => self::TIME, 'max_file_mb' => 'required|integer|min:1|max:100',
            'archive_after_days' => 'nullable|integer|min:1|max:36500', 'retention_years' => 'nullable|integer|min:1|max:100',
        ]);
        $before = $this->settingsOf($organization);
        $organization->fill(['settings' => array_merge($organization->settings, $data)])->save();
        $this->audit->changes('organization.settings_updated', 'organization', $id, $before, $this->settingsOf($organization));

        return response()->json($this->settingsOf($organization));
    }

    /** @return array<string, string> */
    private function rules(): array
    {
        return ['timezone' => 'string|timezone:all', 'default_language' => 'in:fr,en', 'is_active' => 'boolean'];
    }

    private function find(string $id): Organization
    {
        return Organization::query()->find($id) ?? throw ApiException::notFound();
    }

    private function manageable(string $id): Organization
    {
        return $id === $this->context->organization->id || $this->context->can('organizations.manage')
            ? $this->find($id) : throw ApiException::notFound();
    }

    /** @return array<string, mixed> */
    private function settingsOf(Organization $organization): array
    {
        $defaults = config('syco.settings');

        return array_merge($defaults, array_intersect_key($organization->settings, $defaults));
    }

    /**
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    private function atLeastOne(array $data): array
    {
        return $data === [] ? throw ValidationException::withMessages(['name' => __('validation.required')]) : $data;
    }
}
