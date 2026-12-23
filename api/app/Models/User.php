<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Illuminate\Support\Carbon;
use Laravel\Sanctum\HasApiTokens;
use Laravel\Sanctum\TransientToken;

/**
 * La table n'est pas isolée par organisation : toute lecture d'un autre compte passe par organization_members.
 *
 * @property string $id
 * @property string $email
 * @property string $password
 * @property string $first_name
 * @property string $last_name
 * @property string|null $middle_name
 * @property string|null $phone
 * @property string $language
 * @property string $availability
 * @property bool $is_super_admin
 * @property bool $is_active
 * @property string|null $two_factor_secret
 * @property Carbon|null $two_factor_confirmed_at
 * @property Carbon|null $activated_at
 * @property Carbon|null $last_seen_at
 */
class User extends Authenticatable
{
    /** @use HasApiTokens<AccessToken|TransientToken> */
    use HasApiTokens, HasUuids, Notifiable;

    public const UPDATED_AT = null;

    // is_super_admin, is_active, two_factor_* et activated_at ne s'écrivent que par forceFill
    protected $fillable = ['email', 'password', 'last_name', 'middle_name', 'first_name', 'phone', 'language', 'availability'];

    protected $hidden = ['password', 'two_factor_secret'];

    protected $rememberTokenName = '';

    protected function casts(): array
    {
        return [
            'password' => 'hashed',
            'two_factor_secret' => 'encrypted',
            'two_factor_confirmed_at' => 'datetime',
            'activated_at' => 'datetime',
            'last_seen_at' => 'datetime',
            'is_super_admin' => 'boolean',
            'is_active' => 'boolean',
        ];
    }

    public function hasTwoFactor(): bool
    {
        return $this->two_factor_confirmed_at !== null;
    }

    /** Change avec le mot de passe : les sessions de navigateur ouvertes avant deviennent invalides. */
    public function sessionStamp(): string
    {
        return hash_hmac('sha256', $this->password, (string) config('app.key'));
    }
}
