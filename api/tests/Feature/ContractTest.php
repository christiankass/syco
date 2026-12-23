<?php

namespace Tests\Feature;

use Illuminate\Support\Facades\Route as Routes;
use Tests\OpenApi;
use Tests\TestCase;

class ContractTest extends TestCase
{
    public function test_routes_et_permissions_suivent_le_contrat(): void
    {
        $implemented = [];
        foreach (Routes::getRoutes() as $route) {
            if (! str_starts_with($route->uri(), 'api/v1/')) {
                continue;
            }
            $method = strtolower($route->methods()[0]);
            $path = OpenApi::match('/'.$route->uri(), $method);
            $operation = OpenApi::spec()['paths'][$path][$method];
            $implemented[] = $operation['tags'][0];
            $permission = array_values(array_filter($route->gatherMiddleware(), fn ($m) => is_string($m) && str_starts_with($m, 'permission:')));
            $this->assertSame(isset($operation['x-permission']) ? ['permission:'.$operation['x-permission']] : [], $permission, "$method $path");
            $sync = array_values(array_filter($route->gatherMiddleware(), fn ($m) => is_string($m) && str_starts_with($m, 'sync:')));
            $this->assertSame(isset($operation['x-sync-operation']) ? ['sync:'.$operation['x-sync-operation']] : [], $sync, "$method $path");
            $this->assertSame(($operation['security'] ?? null) !== [], in_array('auth:sanctum', $route->gatherMiddleware(), true), "$method $path");
        }
        // Le module Connexion est complet
        $expected = array_filter(OpenApi::spec()['paths'], fn ($item) => collect($item)->except('parameters')->first()['tags'][0] === 'Connexion');
        $this->assertCount(collect($expected)->sum(fn ($item) => count(collect($item)->except('parameters'))), array_keys($implemented, 'Connexion'));
    }
}
