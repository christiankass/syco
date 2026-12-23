<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/**
 * @property string $id
 * @property string $organization_id
 * @property string $department_id
 * @property string $name
 * @property string|null $leader_id
 * @property bool $is_active
 */
class Team extends Model
{
    use HasUuids;

    protected $table = 'teams';

    public $timestamps = false;

    protected $fillable = ['organization_id', 'department_id', 'name', 'leader_id', 'is_active'];

    protected $casts = ['is_active' => 'boolean'];
}
