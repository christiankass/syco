<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/**
 * @property string $id
 * @property string $coordinator_organization_id
 * @property string $partner_organization_id
 * @property bool $share_reports
 * @property string $shared_from_status
 * @property bool $allow_messaging
 * @property string $starts_on
 * @property string|null $ends_on
 * @property string|null $approved_by
 */
class Partnership extends Model
{
    use HasUuids;

    protected $table = 'partnerships';

    public $timestamps = false;

    protected $fillable = ['coordinator_organization_id', 'partner_organization_id', 'share_reports', 'shared_from_status', 'allow_messaging', 'starts_on', 'ends_on', 'approved_by'];

    protected $casts = ['share_reports' => 'boolean', 'allow_messaging' => 'boolean'];
}
