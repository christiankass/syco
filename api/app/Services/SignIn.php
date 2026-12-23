<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;

/** Connexion en une ou deux étapes, depuis le téléphone (jeton) ou le navigateur (session). */
class SignIn
{
    private const BLOCK_SECONDS = 900;

    private const CHALLENGE_MINUTES = 5;

    public function __construct(private readonly AccessContext $context, private readonly TwoFactor $twoFactor, private readonly Presenter $present) {}

    /**
     * @param  array{id: string, platform: string, app_version?: string|null}|null  $device  null pour le navigateur
     * @return array<string, mixed>
     */
    public function withPassword(Request $request, string $email, string $password, ?array $device): array
    {
        $email = Str::lower($email);
        // Le couple adresse et IP bloque vite ; les deux autres limites arrêtent les attaques réparties
        // sans bloquer tout un bureau qui partage la même connexion.
        $limits = ["login:$email|{$request->ip()}" => 5, "login:$email" => 20, "login-ip:{$request->ip()}" => 60];
        foreach ($limits as $key => $max) {
            if (RateLimiter::tooManyAttempts($key, $max)) {
                throw new ApiException(429, 'TOO_MANY_REQUESTS', headers: ['Retry-After' => RateLimiter::availableIn($key)]);
            }
        }

        $user = User::query()->where(DB::raw('lower(email)'), $email)->first();
        // Le même calcul est fait si le compte n'existe pas : la durée de réponse ne révèle rien
        $matches = Hash::check($password, $user->password ?? $this->dummyHash());
        if (! $user || ! $matches) {
            foreach (array_keys($limits) as $key) {
                RateLimiter::hit($key, self::BLOCK_SECONDS);
            }
            $this->log($request, $email, $user, 'invalid_credentials');
            throw new ApiException(401, 'INVALID_CREDENTIALS');
        }
        if ($this->firstOrganization($user) === null) {
            $this->log($request, $email, $user, 'account_suspended');
            throw new ApiException(401, 'ACCOUNT_SUSPENDED');
        }
        RateLimiter::clear("login:$email|{$request->ip()}");
        RateLimiter::clear("login:$email");

        if ($user->hasTwoFactor()) {
            $challenge = Str::random(48);
            Cache::put($this->challengeKey($challenge), ['user' => $user->id, 'stamp' => $user->sessionStamp(), 'device' => $device],
                now()->addMinutes(self::CHALLENGE_MINUTES));

            return ['challenge' => $challenge];
        }

        return $this->complete($request, $user, $device);
    }

    /** @return array<string, mixed> */
    public function withCode(Request $request, string $challenge, string $code): array
    {
        $key = $this->challengeKey($challenge);
        $pending = Cache::get($key);
        $user = is_array($pending) ? User::query()->find($pending['user']) : null;
        if (! $user || ! hash_equals($user->sessionStamp(), $pending['stamp'])) {
            throw new ApiException(401, 'INVALID_CREDENTIALS');
        }
        if (RateLimiter::tooManyAttempts("2fa:$user->id", 5)) {
            throw new ApiException(429, 'TOO_MANY_REQUESTS', headers: ['Retry-After' => RateLimiter::availableIn("2fa:$user->id")]);
        }
        if (! $this->twoFactor->verify($user, $code)) {
            RateLimiter::hit("2fa:$user->id", self::BLOCK_SECONDS);
            $this->log($request, $user->email, $user, 'invalid_code');
            throw new ApiException(401, 'INVALID_CREDENTIALS');
        }
        RateLimiter::clear("2fa:$user->id");
        Cache::forget($key);

        return $this->complete($request, $user, $pending['device']);
    }

    /**
     * @param  array{id: string, platform: string, app_version?: string|null}|null  $device
     * @return array<string, mixed>
     */
    private function complete(Request $request, User $user, ?array $device): array
    {
        if ($device === null && ! $request->hasSession()) {
            throw ApiException::forbidden(__('errors.detail.browser_only'));
        }
        $organizationId = $this->firstOrganization($user) ?? throw new ApiException(401, 'ACCOUNT_SUSPENDED');

        $result = DB::transaction(function () use ($user, $device, $organizationId) {
            $this->context->start($user, $organizationId);
            $user->forceFill(['last_seen_at' => now()])->save();
            $me = $this->present->me($this->context);
            if ($device === null) {
                return $me;
            }
            DB::select('SELECT app_claim_device(?, ?, ?)', [$device['id'], $device['platform'], $device['app_version'] ?? null]);
            $plain = $user->generateTokenString();
            $token = $user->tokens()->create([
                'name' => $device['platform'], 'token' => hash('sha256', $plain), 'abilities' => ['*'],
                'expires_at' => now()->addDays((int) config('syco.token_days')),
                'organization_id' => $organizationId, 'device_id' => $device['id'],
            ]);

            return ['token' => $token->getKey().'|'.$plain, 'expires_at' => $token->expires_at?->toIso8601ZuluString(), 'me' => $me];
        });

        if ($device === null) {
            Auth::guard('web')->login($user);   // régénère l'identifiant de session
            $request->session()->put(['organization_id' => $organizationId, 'stamp' => $user->sessionStamp()]);
        }
        $this->log($request, $user->email, $user, null);

        return $result;
    }

    private function firstOrganization(User $user): ?string
    {
        if (! $user->is_active) {
            return null;
        }

        return DB::transaction(function () use ($user) {
            DB::select("SELECT set_config('app.user_id', ?, true)", [$user->id]);

            return DB::table('organization_members as m')->join('organizations as o', 'o.id', '=', 'm.organization_id')
                ->where('m.user_id', $user->id)->where('m.is_active', true)->where('o.is_active', true)
                ->orderBy('m.joined_at')->orderBy('o.id')->value('o.id');
        });
    }

    private function log(Request $request, string $email, ?User $user, ?string $failure): void
    {
        DB::table('login_history')->insert([
            'user_id' => $user?->id, 'email' => Str::limit($email, 190, ''), 'succeeded' => $failure === null, 'failure_reason' => $failure,
            'ip_address' => $request->ip(), 'user_agent' => Str::limit((string) $request->userAgent(), 500, ''),
        ]);
    }

    private function challengeKey(string $challenge): string
    {
        return '2fa-challenge:'.hash('sha256', $challenge);
    }

    private function dummyHash(): string
    {
        return Cache::rememberForever('login-dummy-hash', fn () => Hash::make(Str::random(32)));
    }
}
