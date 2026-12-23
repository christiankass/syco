<?php

namespace App\Services;

use App\Models\User;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Crypt;
use PragmaRX\Google2FA\Google2FA;

class TwoFactor
{
    private const PENDING_MINUTES = 10;

    public function __construct(private readonly Google2FA $totp) {}

    /**
     * Prépare un nouveau secret. L'ancien reste valable jusqu'à la confirmation.
     *
     * @return array{secret: string, otpauth_url: string}
     */
    public function begin(User $user): array
    {
        $secret = $this->totp->generateSecretKey(32);
        Cache::put("2fa-pending:$user->id", Crypt::encryptString($secret), now()->addMinutes(self::PENDING_MINUTES));

        return ['secret' => $secret, 'otpauth_url' => $this->totp->getQRCodeUrl((string) config('app.name'), $user->email, $secret)];
    }

    public function confirm(User $user, string $code): bool
    {
        $pending = Cache::get("2fa-pending:$user->id");
        if (! is_string($pending) || ! $this->check($user, Crypt::decryptString($pending), $code)) {
            return false;
        }
        $user->forceFill(['two_factor_secret' => Crypt::decryptString($pending), 'two_factor_confirmed_at' => now()])->save();
        Cache::forget("2fa-pending:$user->id");

        return true;
    }

    public function verify(User $user, string $code): bool
    {
        return $user->hasTwoFactor() && $this->check($user, (string) $user->two_factor_secret, $code);
    }

    /** Un code déjà utilisé est refusé, même dans sa minute de validité. */
    private function check(User $user, string $secret, string $code): bool
    {
        $key = '2fa-last:'.hash('sha256', $user->id.$secret);

        return (bool) Cache::lock("$key:lock", 5)->block(3, function () use ($key, $secret, $code) {
            $step = $this->totp->verifyKeyNewer($secret, $code, (int) Cache::get($key, 0));
            if ($step === false) {
                return false;
            }
            Cache::put($key, $step, now()->addMinutes(5));

            return true;
        });
    }
}
