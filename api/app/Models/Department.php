<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\DB;

/**
 * @property string $id
 * @property string $organization_id
 * @property string|null $parent_id
 * @property string $type
 * @property string $name
 * @property string|null $manager_id
 * @property bool $is_active
 */
class Department extends Model
{
    use HasUuids;

    protected $table = 'departments';

    public $timestamps = false;

    protected $fillable = ['organization_id', 'parent_id', 'type', 'name', 'manager_id', 'is_active'];

    protected $casts = ['is_active' => 'boolean'];

    /** @return list<string> */
    public static function withDescendants(string $id): array
    {
        return array_column(DB::select('WITH RECURSIVE tree AS (SELECT id FROM departments WHERE id = ?
            UNION SELECT d.id FROM departments d JOIN tree ON d.parent_id = tree.id) SELECT id FROM tree', [$id]), 'id');
    }
}
