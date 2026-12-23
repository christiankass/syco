<?php

use App\Http\Controllers\AccountController;
use App\Http\Controllers\AuditLogController;
use App\Http\Controllers\AuthController;
use App\Http\Controllers\ConversationController;
use App\Http\Controllers\DashboardController;
use App\Http\Controllers\ExportController;
use App\Http\Controllers\MeController;
use App\Http\Controllers\MediaController;
use App\Http\Controllers\NotificationController;
use App\Http\Controllers\OrganizationController;
use App\Http\Controllers\PartnershipController;
use App\Http\Controllers\RealtimeController;
use App\Http\Controllers\ReportController;
use App\Http\Controllers\ReportSettingsController;
use App\Http\Controllers\ReviewController;
use App\Http\Controllers\StructureController;
use App\Http\Controllers\SyncController;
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

// L'adresse chiffrée vaut autorisation : elle est donnée par /media/{id}/content, pour 5 minutes
Route::get('/files/{token}', [MediaController::class, 'file'])->middleware('throttle:files');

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
            Route::post('/zones/import', 'importZones')->middleware('permission:organizations.manage');
        });

        Route::controller(AccountController::class)->group(function () {
            Route::get('/users', 'index')->middleware('permission:users.manage');
            Route::post('/users', 'store')->middleware('permission:users.manage');
            Route::post('/users/import', 'import')->middleware('permission:users.manage');
            Route::get('/users/{id}', 'show')->middleware('permission:users.manage');
            Route::patch('/users/{id}', 'update')->middleware('permission:users.manage');
            Route::delete('/users/{id}/two-factor', 'resetTwoFactor')->middleware('permission:users.manage');
            Route::put('/users/{id}/roles', 'setRoles')->middleware('permission:roles.assign');
            Route::post('/users/{id}/assignments', 'assign')->middleware('permission:structures.manage');
            Route::get('/roles', 'roles')->middleware('permission:roles.assign');
        });

        Route::controller(ReportController::class)->group(function () {
            Route::get('/reports', 'index');
            Route::get('/reports/{id}', 'show');
            Route::put('/reports/{id}', 'save')->middleware(['permission:reports.write', 'sync:report.save']);
            Route::delete('/reports/{id}', 'destroy')->middleware(['permission:reports.write', 'sync:report.delete_draft']);
            Route::post('/reports/{id}/submit', 'submit')->middleware(['permission:reports.write', 'sync:report.submit']);
            Route::get('/reports/{id}/history', 'history');
        });

        Route::controller(ReviewController::class)->group(function () {
            Route::get('/reports/{id}/reviews', 'index');
            Route::post('/reports/{id}/reviews', 'store')->middleware('permission:reports.validate');
            Route::post('/reports/{id}/reopen', 'reopen')->middleware('permission:reports.reopen');
        });

        Route::controller(ReportSettingsController::class)->group(function () {
            Route::get('/report-templates', 'template');
            Route::post('/report-templates', 'publishTemplate')->middleware('permission:templates.manage');
            Route::get('/review-workflows', 'workflows')->middleware('permission:workflows.manage');
            Route::post('/review-workflows', 'storeWorkflow')->middleware('permission:workflows.manage');
            Route::put('/review-workflows/{id}', 'updateWorkflow')->middleware('permission:workflows.manage');
        });

        Route::controller(MediaController::class)->group(function () {
            Route::post('/media', 'store');
            Route::get('/media/{id}', 'show');
            Route::patch('/media/{id}', 'append');
            Route::post('/media/{id}/complete', 'complete')->middleware('sync:media.complete');
            Route::get('/media/{id}/content', 'content');
        });

        Route::controller(ConversationController::class)->group(function () {
            Route::get('/directory', 'directory');
            Route::get('/conversations', 'index');
            Route::post('/conversations', 'store');
            Route::get('/conversations/{id}', 'show');
            Route::patch('/conversations/{id}', 'rename');
            Route::put('/conversations/{id}/members/{userId}', 'putMember')->whereUuid('userId');
            Route::delete('/conversations/{id}/members/{userId}', 'removeMember')->whereUuid('userId');
            Route::get('/conversations/{id}/messages', 'messages');
            Route::post('/conversations/{id}/messages', 'send')->middleware('sync:message.send');
            Route::put('/conversations/{id}/receipts', 'receipts');
            Route::put('/conversations/{id}/mute', 'mute');
        });
        Route::post('/broadcasting/auth', [RealtimeController::class, 'authorizeChannel']);

        Route::controller(NotificationController::class)->group(function () {
            Route::get('/notifications', 'index');
            Route::post('/notifications/read', 'markRead');
            Route::post('/alerts', 'publish')->middleware('permission:alerts.publish');
        });

        Route::get('/sync/bootstrap', [SyncController::class, 'bootstrap']);
        Route::get('/sync/changes', [SyncController::class, 'changes']);
        Route::get('/dashboard', [DashboardController::class, 'show'])->middleware('permission:dashboard.view');
        Route::get('/dashboard/missing-reports', [DashboardController::class, 'missingReports'])->middleware('permission:dashboard.view');

        Route::post('/exports', [ExportController::class, 'store'])->middleware('permission:reports.export');
        Route::get('/exports/{id}', [ExportController::class, 'show']);

        Route::get('/audit-logs', [AuditLogController::class, 'index'])->middleware('permission:audit.view');
    });
});
