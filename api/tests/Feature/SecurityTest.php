<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Facades\Route as Routes;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;
use Tests\WritesReports;

/**
 * Balaie toutes les routes : une route ajoutée plus tard est contrôlée sans rien écrire ici.
 * Les réponses ne sont pas comparées au contrat, seul le refus compte.
 */
class SecurityTest extends TestCase
{
    use WritesReports;

    /** Routes ouvertes à un visiteur. */
    private const PUBLIC = ['post auth/token', 'post auth/session', 'post auth/two-factor', 'post auth/password/forgot', 'post auth/password/reset', 'get files/{token}'];

    /** @return list<array{0: string, 1: string, 2: string|null}> méthode, chemin, permission */
    private function routes(): array
    {
        $routes = [];
        foreach (Routes::getRoutes() as $route) {
            if (str_starts_with($route->uri(), 'api/v1/')) {
                $permission = collect($route->gatherMiddleware())->first(fn ($m) => is_string($m) && str_starts_with($m, 'permission:'));
                $routes[] = [strtolower($route->methods()[0]), substr($route->uri(), 7), $permission === null ? null : substr($permission, 11)];
            }
        }

        return $routes;
    }

    private function hit(string $method, string $path, ?string $token, array $body = []): int
    {
        app('auth')->forgetGuards();

        return $this->json($method, "/api/v1/$path", $body, ['Authorization' => $token ? "Bearer $token" : '', 'Idempotency-Key' => (string) Str::uuid(), 'X-Device-Id' => 'essai', 'Upload-Offset' => '0'])->status();
    }

    public function test_sans_connexion_rien_ne_s_ouvre(): void
    {
        $open = [];
        foreach ($this->routes() as [$method, $path]) {
            $status = $this->hit($method, preg_replace('/\{\w+\}/', (string) Str::uuid(), $path), null);
            $status === 401 || $open[] = "$method $path";
        }
        $this->assertEqualsCanonicalizing(self::PUBLIC, array_values(array_filter($open, fn (string $r) => in_array($r, self::PUBLIC, true))));
        $this->assertSame([], array_diff($open, self::PUBLIC));
    }

    public function test_chaque_role_n_a_que_ses_routes(): void
    {
        $granted = $this->owner('role_permissions as rp')->join('roles as r', 'r.id', '=', 'rp.role_id')->get(['r.code', 'rp.permission_code'])->groupBy('code')->map->pluck('permission_code');
        $wide = ['cousp_admin' => $this->cousp, 'coordinator' => $this->cousp, 'partner_admin' => $this->partner, 'field_agent' => $this->cousp, 'observer' => $this->cousp];
        $tested = 0;
        foreach ($wide as $role => $organization) {
            $token = $this->tokenFor($this->user($organization, [$role]), $organization);
            foreach ($this->routes() as [$method, $path, $permission]) {
                if ($permission !== null && ! $granted[$role]->contains($permission)) {
                    $this->assertSame(403, $this->hit($method, preg_replace('/\{\w+\}/', (string) Str::uuid(), $path), $token), "$role : $method $path");
                    $tested++;
                }
            }
        }
        $this->assertGreaterThan(60, $tested);
    }

    /** L'administrateur d'un partenaire vise un à un les éléments du COUSP, avec leur vrai identifiant. */
    public function test_les_identifiants_d_une_autre_organisation_ne_donnent_rien(): void
    {
        Storage::fake('media');
        $report = $this->submitted();
        $admin = $this->user($this->cousp, ['cousp_admin']);
        $adminToken = $this->tokenFor($admin, $this->cousp);
        $group = $this->api('POST', '/conversations', ['id' => (string) Str::uuid(), 'type' => 'group', 'name' => 'Interne', 'member_ids' => [$this->agent->id, $this->leader->id]], $this->managerToken)->assertCreated()->json('id');
        $export = $this->api('POST', '/exports', ['kind' => 'report', 'format' => 'xlsx', 'report_id' => $report], $this->managerToken)->assertStatus(202)->json('id');
        $this->owner('media_files')->insert(['id' => $media = (string) Str::uuid(), 'organization_id' => $this->cousp->id, 'owner_id' => $this->agent->id, 'kind' => 'document', 'original_name' => 'note.pdf',
            'mime_type' => 'application/pdf', 'byte_size' => 10, 'received_bytes' => 10, 'verified_at' => now(), 'scan_status' => 'clean', 'sha256' => hash('sha256', 'x'), 'storage_path' => 'x', 'upload_status' => 'ready']);
        $workflow = $this->api('POST', '/review-workflows', ['name' => 'Interne', 'department_id' => $this->service, 'is_active' => true, 'steps' => [['approver_type' => 'user', 'user_id' => $this->manager->id]]], $adminToken)->assertCreated()->json('id');
        $ids = ['reports' => $report, 'conversations' => $group, 'exports' => $export, 'media' => $media, 'users' => $this->agent->id, 'departments' => $this->service, 'teams' => $this->team,
            'organizations' => $this->cousp->id, 'review-workflows' => $workflow];
        $snapshot = fn () => collect(['daily_reports', 'conversations', 'conversation_members', 'media_files', 'users', 'departments', 'teams', 'review_workflows', 'user_roles', 'user_assignments', 'organizations'])
            ->mapWithKeys(fn (string $table) => [$table => $this->owner($table)->orderByRaw("$table::text")->get()->toJson()])->all();

        $partner = $this->user($this->partner, ['partner_admin', 'service_manager', 'team_leader', 'field_agent']);
        $token = $this->tokenFor($partner, $this->partner);
        $before = $snapshot();
        $tested = [];
        foreach ($this->routes() as [$method, $path]) {
            $id = $ids[Str::before($path, '/')] ?? null;
            if ($id === null || ! str_contains($path, '{id}')) {
                continue;
            }
            $status = $this->hit($method, strtr($path, ['{id}' => $id, '{userId}' => $partner->id]), $token, ['name' => 'Pirate', 'type' => 'service', 'version' => 2, 'decision' => 'approve', 'reason' => 'x', 'is_active' => false,
                'department_id' => $this->service, 'first_name' => 'Pirate', 'roles' => [], 'role' => 'admin', 'starts_on' => '2026-12-23', 'reporting_weekdays' => [], 'id' => (string) Str::uuid(), 'last_delivered_seq' => 1, 'last_read_seq' => 1, 'muted_until' => null,
                'body' => 'x', 'steps' => [['approver_type' => 'user', 'user_id' => $partner->id]], 'base_version' => 2, 'report_date' => self::DAY, 'template_id' => $this->template, 'mission_title' => 'Pirate', 'sections' => [], 'attachments' => []]);
            // Créer un rapport avec un identifiant déjà pris : seul ce refus dit que l'identifiant existe
            $this->assertContains($status, $path === 'reports/{id}' && $method === 'put' ? [409] : [403, 404], "$method $path : $status");
            $tested[] = "$method $path";
        }
        $this->assertGreaterThan(30, count($tested));
        $this->assertSame($before, $snapshot());
    }

    public function test_les_listes_d_un_partenaire_ne_citent_jamais_le_cousp(): void
    {
        $this->submitted();
        $token = $this->tokenFor($this->user($this->partner, ['partner_admin', 'service_manager', 'field_agent']), $this->partner);
        $secrets = [$this->agent->email, $this->agent->id, $this->service, $this->team, 'Alerte précoce', 'Surveillance 2', 'Supervision'];
        foreach ($this->routes() as [$method, $path]) {
            if ($method === 'get' && ! str_contains($path, '{')) {
                app('auth')->forgetGuards();
                $text = (string) $this->json('GET', "/api/v1/$path?include_partners=true", [], ['Authorization' => "Bearer $token"])->baseResponse->getContent();
                foreach ($secrets as $secret) {
                    $this->assertStringNotContainsString($secret, json_encode(json_decode($text), JSON_UNESCAPED_UNICODE) ?: '', $path);
                }
            }
        }
    }

    public function test_entrees_hostiles(): void
    {
        $admin = $this->tokenFor($this->user($this->cousp, ['cousp_admin']), $this->cousp);
        $before = $this->owner('users')->count();
        foreach (["' OR '1'='1", "'; DROP TABLE users; --", '%', '\\', "\u{0}", '<script>alert(1)</script>', str_repeat('é', 200), "\u{202E}abc"] as $text) {
            foreach (['users?q=', 'reports?q=', 'directory?q=', 'audit-logs?action=', 'reports?status=', 'users?cursor=', 'reports?team_id=', 'dashboard?from='] as $path) {
                $this->assertContains($this->hit('get', $path.rawurlencode($text), $admin), [200, 422], $path.$text);
            }
            $this->assertContains($this->hit('patch', 'me', $this->agentToken, ['phone' => $text]), [200, 422], $text);
            $this->assertContains($this->hit('post', 'departments', $admin, ['type' => 'service', 'name' => $text]), [201, 422], $text);
            $this->assertContains($this->hit('put', 'reports/'.Str::uuid(), $this->agentToken, $this->body(['mission_title' => $text, 'sections' => [$this->section('objective', $text)], 'report_date' => '2026-12-'.random_int(10, 20)])), [200, 201, 409, 422], $text);
        }
        $this->assertSame($before, $this->owner('users')->count());
        // On ne s'accorde aucun droit en ajoutant des champs
        $this->assertSame(200, $this->hit('patch', 'me', $this->agentToken, ['phone' => '1', 'is_super_admin' => true, 'activated_at' => null, 'email' => 'pirate@example.org', 'roles' => [['role' => 'cousp_admin']]]));
        $agent = User::query()->findOrFail($this->agent->id);
        $this->assertSame([false, $this->agent->email], [$agent->is_super_admin, $agent->email]);
        $this->assertSame(1, $this->owner('user_roles')->where('user_id', $this->agent->id)->count());
    }
}
