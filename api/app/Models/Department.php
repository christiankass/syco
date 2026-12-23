<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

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
}
