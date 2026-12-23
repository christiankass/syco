<?php

use App\Exceptions\ApiException;
use App\Exceptions\ProblemRenderer;
use App\Http\Middleware\OpenAccessContext;
use App\Http\Middleware\ReplaySyncOperation;
use App\Http\Middleware\RequirePermission;
use App\Http\Middleware\RequireTwoFactor;
use App\Http\Middleware\SetGuestLocale;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Support\Facades\Log;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
        apiPrefix: 'api/v1',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->statefulApi();
        $middleware->api(prepend: SetGuestLocale::class);
        $middleware->alias(['context' => OpenAccessContext::class, 'permission' => RequirePermission::class, 'two-factor' => RequireTwoFactor::class,
            'sync' => ReplaySyncOperation::class]);
        $middleware->redirectGuestsTo(fn () => null);
        $middleware->trustProxies(at: array_filter(explode(',', (string) env('TRUSTED_PROXIES', ''))));
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->dontReport(ApiException::class);
        // Le message d'origine contient les valeurs de la requête : noms, téléphones, texte des rapports.
        $exceptions->report(function (QueryException $e): bool {
            if (! in_array($e->getCode(), ProblemRenderer::EXPECTED_SQLSTATES, true)) {
                Log::error('Erreur SQL '.$e->getCode(), ['sql' => $e->getSql(), 'at' => collect($e->getTrace())->first(fn ($f) => str_contains($f['file'] ?? '', '/app/'))['file'] ?? null]);
            }

            return false;
        });
        $exceptions->dontFlash(['current_password', 'password', 'token', 'code', 'challenge']);
        $exceptions->render(fn (Throwable $e) => (new ProblemRenderer)($e));
    })->create();
