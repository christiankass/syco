<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Référentiel des provinces et des zones de santé, commun à toutes les organisations. Une zone se reconnaît à son code :
 * une liste ajoute et renomme, et ne retire jamais rien. Tout ou rien, comme pour les comptes.
 */
class ZoneImport
{
    private const MAX_ROWS = 1000;

    private const COLUMNS = ['code' => ['code'], 'name' => ['nom', 'name'], 'type' => ['type'], 'parent' => ['code de la province', 'province', 'code province', 'parent']];

    private const TYPES = ['province' => 'province', 'zone de sante' => 'health_zone', 'health zone' => 'health_zone'];

    public function __construct(private readonly Audit $audit) {}

    /** @return array{rows: int, created: int, updated: int, errors: list<array{line: int, field: string|null, message: string}>} */
    public function run(string $content, bool $dryRun): array
    {
        $rows = Csv::read($content, self::COLUMNS, ['code', 'name', 'type'], self::MAX_ROWS);
        $known = DB::table('geographic_zones')->get(['id', 'code', 'name', 'zone_type', 'parent_id'])->keyBy('code');
        $errors = [];
        $seen = [];
        foreach ($rows as $line => $row) {
            $fail = function (string $field, string $key) use (&$errors, $line): void {
                $errors[] = ['line' => $line, 'field' => $field, 'message' => __("validation.$key", ['max' => $field === 'code' ? 40 : 150])];
            };
            $type = self::TYPES[Csv::key($row['type'] ?? '')] ?? null;
            foreach (['code' => 40, 'name' => 150] as $field => $max) {
                if (mb_strlen($row[$field] ?? '') === 0 || mb_strlen($row[$field]) > $max) {
                    $fail($field, isset($row[$field]) ? 'max.string' : 'required');
                }
            }
            if ($type === null || isset($known[$row['code'] ?? '']) && $known[$row['code']]->zone_type !== $type) {
                $fail('type', 'custom_messages.zone_type');
            }
            if (isset($row['code'])) {
                isset($seen[$row['code']]) && $fail('code', 'distinct');
                $seen[$row['code']] = $type;
            }
        }
        foreach ($rows as $line => $row) {
            // La province peut venir plus bas dans la liste, ou être déjà connue
            $parent = $row['parent'] ?? null;
            $parentType = $seen[$parent] ?? $known[$parent]->zone_type ?? null;
            if (($seen[$row['code'] ?? ''] ?? null) === 'province' ? $parent !== null : $parentType !== 'province') {
                $errors[] = ['line' => $line, 'field' => 'parent', 'message' => __('validation.custom_messages.zone_parent')];
            }
        }
        usort($errors, fn (array $a, array $b) => $a['line'] <=> $b['line']);
        $added = count(array_diff_key($seen, $known->all()));
        $result = ['rows' => count($rows), 'created' => $errors ? 0 : $added, 'updated' => $errors ? 0 : count($rows) - $added, 'errors' => $errors];
        if ($errors === [] && ! $dryRun) {
            $ids = $known->map(fn (\stdClass $zone) => $zone->id)->all();
            foreach ($rows as $row) {
                $ids[$row['code']] ??= (string) Str::uuid7();
            }
            $values = array_map(fn (array $row) => ['id' => $ids[$row['code']], 'code' => $row['code'], 'name' => $row['name'],
                'zone_type' => $seen[$row['code']], 'parent_id' => isset($row['parent']) ? $ids[$row['parent']] : null, 'is_active' => true], $rows);
            // Les provinces d'abord : les zones s'y rattachent
            foreach (collect($values)->sortBy(fn (array $v) => $v['parent_id'] !== null)->chunk(500) as $chunk) {
                DB::table('geographic_zones')->upsert($chunk->values()->all(), ['code'], ['name', 'parent_id', 'is_active']);
            }
            $this->audit->record('zone.imported', 'zone', null, null, ['created_count' => $result['created'], 'updated_count' => $result['updated']]);
        }

        return $result;
    }
}
