<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/**
 * @property string $id
 * @property string $kind
 * @property string $code
 * @property string $name
 * @property string $timezone
 * @property string $default_language
 * @property bool $is_active
 * @property array<string, mixed> $settings
 */
class Organization extends Model
{
    use HasUuids;

    protected $table = 'organizations';

    public $timestamps = false;

    protected $fillable = ['code', 'name', 'timezone', 'default_language', 'is_active', 'settings'];

    protected $attributes = ['kind' => 'partner', 'timezone' => 'Africa/Kinshasa', 'default_language' => 'fr', 'is_active' => true, 'settings' => '{}'];

    protected $casts = ['is_active' => 'boolean', 'settings' => 'array'];

    public function isCoordinator(): bool
    {
        return $this->kind === 'coordinator';
    }

    /** Date du jour dans le fuseau de l'organisation. */
    public function today(): string
    {
        return now($this->timezone)->toDateString();
    }
}
