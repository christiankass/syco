<?php

namespace Tests;

use Illuminate\Testing\TestResponse;
use Opis\JsonSchema\Errors\ErrorFormatter;
use Opis\JsonSchema\Validator;
use PHPUnit\Framework\Assert;
use Symfony\Component\Yaml\Yaml;

/** Compare chaque réponse obtenue pendant les tests au contrat docs/api/openapi.yaml. */
class OpenApi
{
    private const URI = 'https://syco.example.org/openapi.json';

    /** @var array<string, mixed>|null */
    private static ?array $spec = null;

    private static ?Validator $validator = null;

    /** @return array<string, mixed> */
    public static function spec(): array
    {
        return self::$spec ??= Yaml::parseFile(base_path('../docs/api/openapi.yaml'));
    }

    /** @param array<string, mixed>|null $body */
    public static function check(string $method, string $url, ?array $body, TestResponse $response): void
    {
        $method = strtolower($method);
        $path = self::match((string) parse_url($url, PHP_URL_PATH), $method);
        $operation = self::spec()['paths'][$path][$method];
        $status = (string) $response->getStatusCode();
        $at = '/paths/'.self::escape($path)."/$method";
        Assert::assertArrayHasKey($status, $operation['responses'], "$method $path : statut $status absent du contrat. ".$response->getContent());

        if (isset($operation['responses'][$status]['$ref'])) {
            $at = substr($operation['responses'][$status]['$ref'], 1);
            preg_match_all('/`([A-Z_]+)`/', self::spec()['components']['responses'][basename($at)]['description'], $codes);
            Assert::assertContains($response->json('code'), $codes[1], "$method $path : code non documenté");
            Assert::assertSame('application/problem+json', $response->headers->get('Content-Type'));
            self::validate("$at/content/application~1problem+json/schema", $response->getContent());
        } elseif (isset($operation['responses'][$status]['content'])) {
            self::validate("$at/responses/$status/content/application~1json/schema", $response->getContent());
        } else {
            Assert::assertContains($response->getContent(), ['', '{}', 'null'], "$method $path : corps inattendu");
        }
        if ($response->isSuccessful() && $body !== null && isset($operation['requestBody'])) {
            self::validate("$at/requestBody/content/application~1json/schema", (string) json_encode($body));
        }
    }

    /** Chemin du contrat qui correspond à une adresse, paramètres compris. */
    public static function match(string $url, string $method): string
    {
        $url = preg_replace('#^/api/v1#', '', $url);
        foreach (self::spec()['paths'] as $path => $item) {
            if (isset($item[$method]) && preg_match('#^'.preg_replace('/\\\\\{[^}]+\\\\\}/', '[^/]+', preg_quote($path, '#')).'$#', (string) $url)) {
                return $path;
            }
        }
        Assert::fail("$method $url absent du contrat");
    }

    private static function validate(string $pointer, string $json): void
    {
        if (self::$validator === null) {
            self::$validator = new Validator;
            self::$validator->resolver()?->registerRaw((string) json_encode(self::spec() + ['$schema' => 'https://json-schema.org/draft/2020-12/schema']), self::URI);
        }
        $result = self::$validator->validate(json_decode($json), self::URI.'#'.str_replace(['{', '}'], ['%7B', '%7D'], $pointer));
        Assert::assertTrue($result->isValid(), "$pointer\n$json\n".($result->hasError() ? json_encode((new ErrorFormatter)->format($result->error())) : ''));
    }

    private static function escape(string $path): string
    {
        return str_replace(['~', '/'], ['~0', '~1'], $path);
    }
}
