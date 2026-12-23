<?php

namespace App\Exceptions;

use RuntimeException;

/** Erreur prévue par l'API. Le titre vient de lang/{langue}/errors.php. */
class ApiException extends RuntimeException
{
    /** @param array<string, string|int> $headers */
    public function __construct(public readonly int $status, public readonly string $errorCode, public readonly ?string $detail = null, public readonly array $headers = [])
    {
        parent::__construct($errorCode);
    }

    public static function forbidden(?string $detail = null): self
    {
        return new self(403, 'FORBIDDEN', $detail);
    }

    public static function notFound(): self
    {
        return new self(404, 'NOT_FOUND');
    }
}
