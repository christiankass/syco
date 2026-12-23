<?php

namespace App\Exceptions;

use Illuminate\Auth\AuthenticationException;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;

/** Convertit toute erreur au format RFC 9457. */
class ProblemRenderer
{
    private const HTTP_CODES = [401 => 'UNAUTHENTICATED', 403 => 'FORBIDDEN', 404 => 'NOT_FOUND', 405 => 'METHOD_NOT_ALLOWED',
        413 => 'CHUNK_TOO_LARGE', 419 => 'CSRF_MISMATCH', 429 => 'TOO_MANY_REQUESTS', 503 => 'MAINTENANCE'];

    /** Refus attendus de la base, traduits en réponse 409 ou 422 */
    public const EXPECTED_SQLSTATES = ['23505', '23503', '22P02', '22007', '22008'];

    public function __invoke(Throwable $e): JsonResponse
    {
        return match (true) {
            $e instanceof ApiException => self::problem($e->status, $e->errorCode, $e->detail ? ['detail' => $e->detail] : [], $e->headers),
            $e instanceof ValidationException => self::problem(422, 'VALIDATION_FAILED', ['errors' => $e->errors()]),
            $e instanceof AuthenticationException => self::problem(401, 'UNAUTHENTICATED'),
            $e instanceof QueryException => $this->database($e),
            $e instanceof HttpExceptionInterface => self::problem($e->getStatusCode(),
                self::HTTP_CODES[$e->getStatusCode()] ?? 'HTTP_ERROR', [], $e->getHeaders()),
            default => self::problem(500, 'SERVER_ERROR'),
        };
    }

    /** Les contraintes de la base restent le dernier rempart, même avec deux envois simultanés. */
    private function database(QueryException $e): JsonResponse
    {
        return match ($e->getCode()) {
            '23505' => self::problem(409, 'ALREADY_EXISTS'),
            '23503' => self::problem(409, 'IN_USE'),
            '22P02', '22007', '22008' => self::problem(422, 'VALIDATION_FAILED', ['errors' => (object) []]),
            default => self::problem(500, 'SERVER_ERROR'),
        };
    }

    /**
     * @param  array<string, mixed>  $extra
     * @param  array<string, string|int>  $headers
     */
    public static function problem(int $status, string $code, array $extra = [], array $headers = []): JsonResponse
    {
        return new JsonResponse(['type' => 'about:blank', 'title' => __("errors.$code"), 'status' => $status, 'code' => $code] + $extra,
            $status, ['Content-Type' => 'application/problem+json'] + $headers);
    }
}
