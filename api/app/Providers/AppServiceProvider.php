<?php

namespace App\Providers;

use App\Models\AccessToken;
use App\Services\AccessContext;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;

class AppServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        $this->app->scoped(AccessContext::class);
    }

    public function boot(): void
    {
        Model::shouldBeStrict(! $this->app->isProduction());
        Sanctum::usePersonalAccessTokenModel(AccessToken::class);

        RateLimiter::for('api', fn (Request $r) => Limit::perMinute(300)->by((string) $r->user()?->getAuthIdentifier()));
        RateLimiter::for('files', fn (Request $r) => Limit::perMinute(600)->by((string) $r->ip()));
        RateLimiter::for('sign-in', fn (Request $r) => Limit::perMinute(60)->by((string) $r->ip()));
        RateLimiter::for('password-link', fn (Request $r) => [
            Limit::perMinute(20)->by((string) $r->ip()),
            Limit::perHour(10)->by(Str::lower((string) $r->string('email'))),
        ]);
    }
}
