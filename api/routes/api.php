<?php

use App\Http\Controllers\AccountController;
use App\Http\Controllers\AuditLogController;
use App\Http\Controllers\AuthController;
use App\Http\Controllers\MeController;
use App\Http\Controllers\OrganizationController;
use App\Http\Controllers\PartnershipController;
use App\Http\Controllers\StructureController;
use Illuminate\Support\Facades\Route;

// Contrat : docs/api/openapi.yaml. Le test ContractTest compare ces routes et leurs permissions à ce fichier.
Route::pattern('id', '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}');

Route::controller(AuthController::class)->middleware('throttle:sign-in')->group(function () {
    Route::post('/auth/token', 'createToken');
    Route::post('/auth/session', 'createSession');
    Route::post('/auth/two-factor', 'completeTwoFactor');
    Route::post('/auth/password/forgot', 'forgotPassword')->middleware('throttle:password-link');
    Route::post('/auth/password/reset', 'resetPassword')->middleware('throttle:password-link');
});

Route::middleware('auth:sanctum')->controller(AuthController::class)->group(function () {
    Route::delete('/auth/token', 'revokeToken');
    Route::delete('/auth/session', 'deleteSession');
});

Route::middleware(['auth:sanctum', 'throttle:api', 'context'])->group(function () {
    Route::controller(MeController::class)->group(function () {
        Route::get('/me', 'show');
        Route::patch('/me', 'update');
        Route::put('/me/password', 'changePassword');
        Route::post('/me/two-factor', 'beginTwoFactor');
        Route::post('/me/two-factor/confirm', 'confirmTwoFactor');
        Route::put('/me/active-organization', 'switchOrganization');
        Route::get('/me/logins', 'logins');
        Route::get('/me/devices', 'devices');
        Route::put('/me/devices/{device}', 'updateDevice');
        Route::delete('/me/devices/{device}', 'revokeDevice');
    });

    Route::middleware('two-factor')->group(function () {
        Route::controller(OrganizationController::class)->group(function () {
            Route::get('/organizations', 'index')->middleware('permission:organizations.manage');
            Route::post('/organizations', 'store')->middleware('permission:organizations.manage');
            Route::get('/organizations/{id}', 'show');
            Route::patch('/organizations/{id}', 'update')->middleware('permission:organizations.manage');
            Route::get('/organizations/{id}/settings', 'settings')->middleware('permission:structures.manage');
            Route::put('/organizations/{id}/settings', 'updateSettings')->middleware('permission:structures.manage');
        });

        Route::controller(PartnershipController::class)->group(function () {
            Route::get('/partnerships', 'index');
            Route::post('/partnerships', 'store')->middleware('permission:partnerships.manage');
            Route::put('/partnerships/{id}', 'update')->middleware('permission:partnerships.manage');
        });

        Route::controller(StructureController::class)->group(function () {
            Route::get('/departments', 'departments');
            Route::post('/departments', 'storeDepartment')->middleware('permission:structures.manage');
            Route::put('/departments/{id}', 'updateDepartment')->middleware('permission:structures.manage');
            Route::get('/teams', 'teams');
            Route::post('/teams', 'storeTeam')->middleware('permission:structures.manage');
            Route::put('/teams/{id}', 'updateTeam')->middleware('permission:structures.manage');
            Route::get('/zones', 'zones');
        });

        Route::controller(AccountController::class)->group(function () {
            Route::get('/users', 'index')->middleware('permission:users.manage');
            Route::post('/users', 'store')->middleware('permission:users.manage');
            Route::get('/users/{id}', 'show')->middleware('permission:users.manage');
            Route::patch('/users/{id}', 'update')->middleware('permission:users.manage');
            Route::delete('/users/{id}/two-factor', 'resetTwoFactor')->middleware('permission:users.manage');
            Route::put('/users/{id}/roles', 'setRoles')->middleware('permission:roles.assign');
            Route::post('/users/{id}/assignments', 'assign')->middleware('permission:structures.manage');
            Route::get('/roles', 'roles')->middleware('permission:roles.assign');
        });

        Route::get('/audit-logs', [AuditLogController::class, 'index'])->middleware('permission:audit.view');
    });
});
