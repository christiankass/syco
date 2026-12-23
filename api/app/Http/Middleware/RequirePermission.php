<?php

namespace App\Http\Middleware;

use App\Services\AccessContext;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class RequirePermission
{
    public function __construct(private readonly AccessContext $context) {}

    public function handle(Request $request, Closure $next, string $permission): Response
    {
        $this->context->authorize($permission);

        return $next($request);
    }
}
