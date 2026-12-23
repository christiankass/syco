<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;

/** Journal en ajout seul, rangé dans l'organisation sur laquelle porte l'action. */
class Audit
{
    public function __construct(private readonly AccessContext $context) {}

    /**
     * @param  array<string, mixed>|null  $old
     * @param  array<string, mixed>|null  $new
     */
    public function record(string $action, string $entityType, ?string $entityId, ?array $old = null, ?array $new = null): void
    {
        DB::table('audit_logs')->insert([
            'organization_id' => $this->context->organization->id,
            'user_id' => $this->context->user->id,
            'action' => $action,
            'entity_type' => $entityType,
            'entity_id' => $entityId,
            'old_values' => $old === null ? null : json_encode($old, JSON_THROW_ON_ERROR),
            'new_values' => $new === null ? null : json_encode($new, JSON_THROW_ON_ERROR),
            'ip_address' => request()->ip(),
        ]);
    }

    /**
     * Inscrit seulement les champs qui ont changé.
     *
     * @param  array<string, mixed>  $before
     * @param  array<string, mixed>  $after
     */
    public function changes(string $action, string $entityType, string $entityId, array $before, array $after): void
    {
        $new = array_filter($after, fn ($value, $key) => ($before[$key] ?? null) !== $value, ARRAY_FILTER_USE_BOTH);
        if ($new !== []) {
            $this->record($action, $entityType, $entityId, array_intersect_key($before, $new), $new);
        }
    }
}
