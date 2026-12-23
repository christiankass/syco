<?php

namespace App\Http\Middleware;

use App\Exceptions\ApiException;
use App\Models\AccessToken;
use App\Models\User;
use App\Services\AccessContext;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

/** Ouvre une transaction par requête et y pose l'identité vérifiée. Toute réponse d'erreur annule les écritures. */
class OpenAccessContext
{
    public function __construct(private readonly AccessContext $context) {}

    public function handle(Request $request, Closure $next): Response
    {
        /** @var User $user */
        $user = $request->user();
        $token = $user->currentAccessToken();

        DB::beginTransaction();
        try {
            $this->context->start($user, $token instanceof AccessToken ? $token->organization_id : $this->sessionOrganization($request, $user));
            if ($token instanceof AccessToken) {
                $this->checkDevice($token);
            }
            if ($user->last_seen_at === null || $user->last_seen_at->lt(now()->subMinutes(5))) {
                $user->forceFill(['last_seen_at' => now()])->save();
            }
            $response = $next($request);
        } catch (Throwable $e) {
            DB::rollBack();
            throw $e;
        }
        $response->getStatusCode() < 400 ? DB::commit() : DB::rollBack();

        return $response;
    }

    private function sessionOrganization(Request $request, User $user): string
    {
        $session = $request->session();
        $organizationId = $session->get('organization_id');
        if (! is_string($organizationId) || ! hash_equals($user->sessionStamp(), (string) $session->get('stamp'))) {
            throw new ApiException(401, 'UNAUTHENTICATED');
        }

        return $organizationId;
    }

    private function checkDevice(AccessToken $token): void
    {
        $device = DB::table('devices')->where('id', $token->device_id)->first(['revoked_at']);
        if ($device === null || $device->revoked_at !== null) {
            throw new ApiException(401, 'DEVICE_REVOKED');
        }
        $days = (int) config('syco.token_days');
        if ($token->expires_at?->lt(now()->addDays($days - 1))) {   // durée glissante, écrite au plus une fois par jour
            $token->forceFill(['expires_at' => now()->addDays($days)])->save();
            DB::table('devices')->where('id', $token->device_id)->update(['last_seen_at' => now()]);
        }
    }
}
