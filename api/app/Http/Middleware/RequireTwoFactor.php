<?php

namespace App\Http\Middleware;

use App\Exceptions\ApiException;
use App\Services\AccessContext;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/** Un compte privilégié sans second facteur n'accède qu'à son profil. */
class RequireTwoFactor
{
    public function __construct(private readonly AccessContext $context) {}

    public function handle(Request $request, Closure $next): Response
    {
        if ($this->context->mustEnableTwoFactor()) {
            throw new ApiException(403, 'TWO_FACTOR_REQUIRED');
        }

        return $next($request);
    }
}
