<?php

namespace App\Http\Middleware;

use App\Exceptions\ApiException;
use App\Services\AccessContext;
use Closure;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Symfony\Component\HttpFoundation\Response;

/**
 * Un téléphone sans réponse renvoie la même opération. La première réponse réussie est gardée et renvoyée telle quelle.
 * Un refus n'est pas gardé : la même opération peut réussir plus tard.
 */
class ReplaySyncOperation
{
    public function __construct(private readonly AccessContext $context) {}

    public function handle(Request $request, Closure $next, string $operation): Response
    {
        $headers = ['Idempotency-Key' => $request->header('Idempotency-Key'), 'X-Device-Id' => $request->header('X-Device-Id')];
        Validator::validate($headers, ['Idempotency-Key' => 'required|uuid', 'X-Device-Id' => 'required|string|max:100']);
        $key = strtolower((string) $headers['Idempotency-Key']);
        $hash = hash('sha256', $request->method().' '.$request->path()."\n".$request->getContent());

        // Deux envois simultanés de la même clé passent l'un après l'autre
        DB::select('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', [$key]);
        $known = DB::table('sync_operations')->where('id', $key)->first(['payload_sha256', 'response']);
        if ($known) {
            if ($known->payload_sha256 !== $hash) {
                throw new ApiException(422, 'IDEMPOTENCY_KEY_REUSED');
            }
            $first = json_decode($known->response);

            return $first->status === 204 ? response()->noContent() : new JsonResponse($first->body, $first->status);
        }

        $response = $next($request);
        if ($response->isSuccessful()) {
            $stored = DB::table('sync_operations')->insertOrIgnore([
                'id' => $key, 'organization_id' => $this->context->organization->id, 'user_id' => $this->context->user->id,
                'device_id' => $headers['X-Device-Id'], 'operation' => $operation, 'entity_id' => $request->route('id'),
                'payload_sha256' => $hash, 'result' => 'applied',
                'response' => json_encode(['status' => $response->getStatusCode(), 'body' => json_decode((string) $response->getContent())], JSON_THROW_ON_ERROR),
            ]);
            if ($stored === 0) {   // clé déjà prise par un autre compte, que l'isolation cache
                throw new ApiException(422, 'IDEMPOTENCY_KEY_REUSED');
            }
        }

        return $response;
    }
}
