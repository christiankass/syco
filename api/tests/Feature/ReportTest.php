<?php

namespace Tests\Feature;

use App\Models\Organization;
use App\Models\User;
use App\Services\Notifications;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

class ReportTest extends TestCase
{
    private const DAY = '2026-12-21';   // un lundi

    private string $direction;

    private string $service;

    private string $team;

    private string $template;

    private User $agent;

    private User $leader;

    private User $manager;

    private string $agentToken;

    private string $leaderToken;

    private string $managerToken;

    protected function setUp(): void
    {
        parent::setUp();
        $this->direction = $this->department($this->cousp, 'Direction des opérations', 'direction');
        $this->service = $this->department($this->cousp, 'Alerte précoce', 'service', $this->direction);
        $this->team = $this->team($this->cousp, $this->service, 'Surveillance 2');
        $this->template = $this->owner('report_templates')->value('id');

        $this->agent = $this->user($this->cousp, ['field_agent']);
        $this->leader = $this->user($this->cousp, [['team_leader', null, $this->team]]);
        $this->manager = $this->user($this->cousp, [['service_manager', $this->direction]]);
        foreach ([$this->agent, $this->leader] as $user) {
            $this->assign($user, $this->cousp, $this->service, $this->team);
        }
        $this->owner('teams')->where('id', $this->team)->update(['leader_id' => $this->leader->id]);
        $this->owner('departments')->where('id', $this->direction)->update(['manager_id' => $this->manager->id]);
        [$this->agentToken, $this->leaderToken, $this->managerToken] = array_map(fn (User $u) => $this->tokenFor($u, $this->cousp), [$this->agent, $this->leader, $this->manager]);
    }

    private function owner(string $table): Builder
    {
        return DB::connection('owner')->table($table);
    }

    private function department(Organization $o, string $name, string $type = 'service', ?string $parent = null): string
    {
        $this->owner('departments')->insert(['id' => $id = (string) Str::uuid(), 'organization_id' => $o->id, 'type' => $type, 'name' => $name, 'parent_id' => $parent]);

        return $id;
    }

    private function team(Organization $o, string $department, string $name): string
    {
        $this->owner('teams')->insert(['id' => $id = (string) Str::uuid(), 'organization_id' => $o->id, 'department_id' => $department, 'name' => $name]);

        return $id;
    }

    private function assign(User $user, Organization $o, string $department, ?string $team = null): void
    {
        $this->owner('user_assignments')->insert(['organization_id' => $o->id, 'user_id' => $user->id, 'department_id' => $department, 'team_id' => $team, 'starts_on' => '2026-01-01']);
    }

    /** @return array<string, mixed> */
    private function section(string $key, string $text = 'Visite de trois centres de santé.'): array
    {
        return ['section_key' => $key, 'content' => ['type' => 'doc', 'content' => [['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => $text]]]]]];
    }

    /**
     * @param  array<string, mixed>  $extra
     * @return array<string, mixed>
     */
    private function body(array $extra = []): array
    {
        return $extra + ['base_version' => null, 'report_date' => self::DAY, 'template_id' => $this->template, 'mission_title' => 'Supervision',
            'sections' => array_map($this->section(...), ['objective', 'activities', 'results']), 'attachments' => []];
    }

    /** @param array<string, mixed>|null $body */
    private function send(string $method, string $path, ?array $body, string $token, ?string $key = null): TestResponse
    {
        return $this->api($method, $path, $body, $token, ['Idempotency-Key' => $key ?? (string) Str::uuid(), 'X-Device-Id' => 'essai']);
    }

    /** @param array<string, mixed> $extra */
    private function submitted(?string $token = null, array $extra = []): string
    {
        $id = (string) Str::uuid();
        $this->send('PUT', "/reports/$id", $this->body($extra), $token ?? $this->agentToken)->assertCreated();
        $this->send('POST', "/reports/$id/submit", ['version' => 1], $token ?? $this->agentToken)->assertOk();

        return $id;
    }

    /** @param array<string, mixed> $extra */
    private function review(string $id, string $decision, int $version, string $token, array $extra = []): TestResponse
    {
        return $this->api('POST', "/reports/$id/reviews", ['decision' => $decision, 'version' => $version] + $extra, $token);
    }

    // ── Rédaction

    public function test_rediger_puis_soumettre(): void
    {
        $id = (string) Str::uuid();
        $body = $this->body(['location_name' => 'Goma']);
        $body['sections'][0]['content']['content'][0]['content'] = [
            ['type' => 'text', 'text' => 'Mot ', 'marks' => [['type' => 'bold']]], ['type' => 'text', 'text' => ' suivant'],
        ];
        $this->send('PUT', "/reports/$id", $body, $this->agentToken)->assertCreated()
            ->assertJsonPath('version', 1)->assertJsonPath('status', 'draft')->assertJsonPath('department.name', 'Alerte précoce')
            ->assertJsonPath('team.name', 'Surveillance 2')->assertJsonPath('sections.0.title', 'Objectif de la mission')
            ->assertJsonPath('sections.0.content.content.0.content.0.text', 'Mot ');   // l'espace reste
        $this->assertSame('Mot  suivant', $this->owner('report_sections')->where('report_id', $id)->where('section_key', 'objective')->value('plain_text'));
        $this->api('GET', "/reports/$id", token: $this->leaderToken)->assertNotFound();   // brouillon privé

        $this->send('PUT', "/reports/$id", $this->body(['base_version' => 1, 'mission_title' => 'Riposte']), $this->agentToken)->assertOk()->assertJsonPath('version', 2);
        $this->send('POST', "/reports/$id/submit", ['version' => 2, 'client_submitted_at' => '2026-12-21T17:00:00Z'], $this->agentToken)->assertOk()
            ->assertJsonPath('status', 'submitted')->assertJsonPath('reference', 'COUSP-RJ-2026-000001')->assertJsonPath('mission_title', 'Riposte');
        $this->api('GET', "/reports/$id", token: $this->leaderToken)->assertOk();
        $this->send('PUT', "/reports/$id", $this->body(['base_version' => 3]), $this->agentToken)->assertStatus(409)->assertJsonPath('code', 'REPORT_LOCKED');
        $this->send('DELETE', "/reports/$id", null, $this->agentToken)->assertStatus(409)->assertJsonPath('code', 'REPORT_LOCKED');
        $this->api('GET', "/reports/$id/history", token: $this->agentToken)->assertOk()->assertJsonPath('data.0.new_status', 'submitted')->assertJsonPath('data.0.actor.id', $this->agent->id);
    }

    public function test_conflits_entre_deux_appareils(): void
    {
        $id = (string) Str::uuid();
        $this->send('PUT', "/reports/$id", $this->body(), $this->agentToken)->assertCreated();
        $this->send('PUT', "/reports/$id", $this->body(['base_version' => 1, 'mission_title' => 'Tablette']), $this->agentToken)->assertOk();
        $this->send('PUT', "/reports/$id", $this->body(['base_version' => 1, 'mission_title' => 'Téléphone']), $this->agentToken)->assertStatus(409)
            ->assertJsonPath('code', 'REPORT_VERSION_CONFLICT')->assertJsonPath('current.mission_title', 'Tablette')->assertJsonPath('current.version', 2);
        $this->send('POST', "/reports/$id/submit", ['version' => 1], $this->agentToken)->assertStatus(409)->assertJsonPath('code', 'REPORT_VERSION_CONFLICT');

        $this->send('PUT', '/reports/'.Str::uuid(), $this->body(), $this->agentToken)->assertStatus(409)
            ->assertJsonPath('code', 'REPORT_DUPLICATE_DATE')->assertJsonPath('existing_report_id', $id);
        $this->send('DELETE', "/reports/$id", null, $this->agentToken)->assertNoContent();
        $this->send('PUT', "/reports/$id", $this->body(['base_version' => 2]), $this->agentToken)->assertStatus(409)->assertJsonMissingPath('current');
    }

    public function test_un_seul_rapport_par_jour_toutes_organisations_confondues(): void
    {
        $this->send('PUT', '/reports/'.Str::uuid(), $this->body(), $this->agentToken)->assertCreated();
        $this->join($this->agent, $this->partner, ['field_agent']);
        $this->assign($this->agent, $this->partner, $this->department($this->partner, 'Terrain'));
        $this->send('PUT', '/reports/'.Str::uuid(), $this->body(), $this->tokenFor($this->agent, $this->partner))->assertStatus(409)
            ->assertJsonPath('code', 'REPORT_DUPLICATE_DATE')->assertJsonMissingPath('existing_report_id');
    }

    public function test_un_envoi_repete_renvoie_la_premiere_reponse(): void
    {
        [$id, $key] = [(string) Str::uuid(), (string) Str::uuid()];
        $first = $this->send('PUT', "/reports/$id", $this->body(), $this->agentToken, $key)->assertCreated()->json();
        $this->send('PUT', "/reports/$id", $this->body(['base_version' => 1, 'mission_title' => 'Ensuite']), $this->agentToken)->assertOk();
        $this->assertEquals($first, $this->send('PUT', "/reports/$id", $this->body(), $this->agentToken, $key)->assertCreated()->json());
        $this->send('PUT', "/reports/$id", $this->body(['mission_title' => 'Autre']), $this->agentToken, $key)->assertStatus(422)->assertJsonPath('code', 'IDEMPOTENCY_KEY_REUSED');
        $this->send('PUT', "/reports/$id", $this->body(), $this->leaderToken, $key)->assertStatus(409)->assertJsonPath('code', 'REPORT_VERSION_CONFLICT')->assertJsonMissingPath('current');   // identifiant pris
        $this->assertSame(2, $this->owner('daily_reports')->value('version'));

        $delete = (string) Str::uuid();
        $this->send('DELETE', "/reports/$id", null, $this->agentToken, $delete)->assertNoContent();
        $this->send('DELETE', "/reports/$id", null, $this->agentToken, $delete)->assertNoContent();
        $this->api('PUT', "/reports/$id", $this->body(), $this->agentToken)->assertStatus(422)->assertJsonStructure(['errors' => ['Idempotency-Key', 'X-Device-Id']]);
    }

    public function test_contenu_refuse(): void
    {
        $bad = fn (array $extra) => $this->send('PUT', '/reports/'.Str::uuid(), $this->body($extra), $this->agentToken)->assertStatus(422);
        $bad(['report_date' => now()->addDays(2)->toDateString()])->assertJsonPath('code', 'REPORT_DATE_FUTURE');
        $bad(['template_id' => (string) Str::uuid()])->assertJsonStructure(['errors' => ['template_id']]);
        $bad(['sections' => [$this->section('inconnue')]])->assertJsonStructure(['errors' => ['sections.inconnue']]);
        $bad(['zone_id' => (string) Str::uuid()])->assertJsonStructure(['errors' => ['zone_id']]);
        $bad(['attachments' => [['id' => (string) Str::uuid(), 'media_id' => (string) Str::uuid()]]])->assertJsonStructure(['errors' => ['attachments.0.media_id']]);
        foreach ([
            ['type' => 'iframe', 'content' => []], ['type' => 'paragraph', 'content' => [['type' => 'image']]], 'texte',
            ['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => 'x', 'marks' => [['type' => 'link']]]]],
            ['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => "a\0b"]]],
        ] as $block) {
            $bad(['sections' => [['section_key' => 'results', 'content' => ['type' => 'doc', 'content' => [$block]]]]])->assertJsonStructure(['errors' => ['sections.results']]);
        }
        $newcomer = $this->user($this->cousp, ['field_agent']);
        $this->send('PUT', '/reports/'.Str::uuid(), $this->body(), $this->tokenFor($newcomer, $this->cousp))->assertStatus(422)->assertJsonStructure(['errors' => ['report_date']]);
        $this->send('PUT', '/reports/'.Str::uuid(), $this->body(), $this->managerToken)->assertStatus(403);
        $this->assertSame(0, $this->owner('daily_reports')->count());
    }

    public function test_rubriques_obligatoires_et_fichiers_en_attente(): void
    {
        $media = (string) Str::uuid();
        $this->owner('media_files')->insert(['id' => $media, 'organization_id' => $this->cousp->id, 'owner_id' => $this->agent->id, 'kind' => 'image',
            'original_name' => 'photo.jpg', 'mime_type' => 'image/jpeg', 'byte_size' => 10, 'sha256' => str_repeat('a', 64)]);
        $id = (string) Str::uuid();
        $photo = ['attachments' => [['id' => (string) Str::uuid(), 'media_id' => $media, 'section_key' => 'activities', 'caption' => 'Entrée du centre']]];
        $this->send('PUT', "/reports/$id", $this->body($photo + ['mission_title' => '', 'sections' => [$this->section('activities'), $this->section('results', '  ')]]), $this->agentToken)->assertCreated();
        $errors = $this->send('POST', "/reports/$id/submit", ['version' => 1], $this->agentToken)->assertStatus(422)->assertJsonPath('code', 'REPORT_SECTION_REQUIRED')->json('errors');
        $this->assertSame(['mission_title', 'sections.objective', 'sections.results'], array_keys($errors));

        $this->send('PUT', "/reports/$id", $this->body($photo + ['base_version' => 1]), $this->agentToken)->assertOk()
            ->assertJsonPath('attachment_count', 1)->assertJsonPath('attachments.0.media.upload_status', 'pending');
        $this->send('POST', "/reports/$id/submit", ['version' => 2], $this->agentToken)->assertStatus(409)
            ->assertJsonPath('code', 'REPORT_MEDIA_PENDING')->assertJsonPath('pending_media_ids', [$media]);
        $this->owner('media_files')->update(['received_bytes' => 10, 'storage_path' => 'x', 'verified_at' => now(), 'scan_status' => 'clean', 'upload_status' => 'ready']);
        $this->send('POST', "/reports/$id/submit", ['version' => 2], $this->agentToken)->assertOk();
    }

    // ── Validation

    public function test_le_chef_d_equipe_traite_puis_l_agent_corrige(): void
    {
        $id = $this->submitted();
        $this->api('GET', '/reports?awaiting_my_review=true', token: $this->leaderToken)->assertOk()->assertJsonCount(1, 'data');
        $this->api('GET', '/reports?awaiting_my_review=true', token: $this->managerToken)->assertOk()->assertJsonCount(0, 'data');
        $this->api('GET', "/reports/$id/reviews", token: $this->agentToken)->assertOk()->assertJsonPath('data.0.approver.id', $this->leader->id)->assertJsonPath('data.0.status', 'pending');
        $this->review($id, 'approve', 2, $this->agentToken)->assertStatus(403);      // pas de permission
        $this->review($id, 'approve', 2, $this->managerToken)->assertStatus(403);    // le chef d'équipe est disponible

        $this->review($id, 'start', 2, $this->leaderToken)->assertOk()->assertJsonPath('status', 'in_review');
        $this->review($id, 'return', 3, $this->leaderToken)->assertStatus(422)->assertJsonPath('code', 'REPORT_REASON_REQUIRED');
        $this->review($id, 'return', 2, $this->leaderToken, ['comment' => 'Préciser'])->assertStatus(409)->assertJsonPath('code', 'REPORT_VERSION_CONFLICT');
        $this->review($id, 'return', 3, $this->leaderToken, ['comment' => 'Préciser les lieux'])->assertOk()
            ->assertJsonPath('status', 'correction_requested')->assertJsonPath('status_reason', 'Préciser les lieux');
        $this->review($id, 'approve', 4, $this->leaderToken)->assertStatus(409)->assertJsonPath('code', 'REVIEW_FINAL');

        $this->send('PUT', "/reports/$id", $this->body(['base_version' => 4, 'report_date' => '2026-12-20']), $this->agentToken)->assertStatus(409)->assertJsonPath('code', 'REPORT_IMMUTABLE');
        $this->send('PUT', "/reports/$id", $this->body(['base_version' => 4, 'location_name' => 'Goma']), $this->agentToken)->assertOk();
        $this->send('POST', "/reports/$id/submit", ['version' => 5], $this->agentToken)->assertOk()->assertJsonPath('reference', 'COUSP-RJ-2026-000001')->assertJsonPath('status_reason', null);
        $this->review($id, 'approve', 6, $this->leaderToken)->assertOk()->assertJsonPath('status', 'validated');
        $this->assertSame([2, 1], array_column($this->api('GET', "/reports/$id/reviews", token: $this->leaderToken)->json('data'), 'cycle'));

        $this->api('POST', "/reports/$id/reopen", ['version' => 7, 'reason' => 'Chiffre erroné'], $this->leaderToken)->assertStatus(403);
        $this->api('POST', "/reports/$id/reopen", ['version' => 7, 'reason' => 'Chiffre erroné'], $this->managerToken)->assertOk()->assertJsonPath('status', 'correction_requested');
    }

    public function test_un_responsable_remplace_un_chef_indisponible(): void
    {
        $id = $this->submitted();
        $this->owner('users')->where('id', $this->leader->id)->update(['availability' => 'unavailable']);
        $this->api('GET', '/reports?awaiting_my_review=true', token: $this->managerToken)->assertOk()->assertJsonCount(1, 'data');
        $this->review($id, 'approve', 2, $this->managerToken)->assertOk()->assertJsonPath('status', 'validated');
    }

    public function test_personne_ne_valide_son_propre_rapport(): void
    {
        $id = $this->submitted($this->leaderToken);   // le rapport du chef d'équipe va au responsable de la direction
        $this->api('GET', "/reports/$id/reviews", token: $this->leaderToken)->assertJsonPath('data.0.approver.id', $this->manager->id);
        $this->review($id, 'approve', 2, $this->leaderToken)->assertStatus(403)->assertJsonPath('code', 'REPORT_SELF_REVIEW');
        $this->review($id, 'reject', 2, $this->managerToken, ['comment' => 'Hors mission'])->assertOk()->assertJsonPath('status', 'rejected');
    }

    public function test_circuit_configure_en_deux_etapes(): void
    {
        $admin = $this->tokenFor($this->user($this->cousp, ['cousp_admin']), $this->cousp);
        $body = ['name' => 'Alerte', 'department_id' => $this->direction, 'steps' => [['approver_type' => 'team_leader'], ['approver_type' => 'role', 'role' => 'service_manager']]];
        $flow = $this->api('POST', '/review-workflows', $body, $admin)->assertCreated()->assertJsonPath('steps.1.role', 'service_manager')->json('id');
        $this->api('POST', '/review-workflows', $body, $admin)->assertStatus(409);
        $this->api('POST', '/review-workflows', ['steps' => [['approver_type' => 'role', 'role' => 'observer']]] + $body, $admin)->assertStatus(422)->assertJsonStructure(['errors' => ['steps.0.role']]);
        $this->api('POST', '/review-workflows', ['steps' => [['approver_type' => 'user', 'user_id' => $this->agent->id]]] + $body, $admin)->assertStatus(422);
        $this->api('POST', '/review-workflows', $body, $this->managerToken)->assertStatus(403);

        $id = $this->submitted();
        $this->review($id, 'approve', 2, $this->leaderToken)->assertOk()->assertJsonPath('status', 'in_review');
        $this->review($id, 'approve', 3, $this->leaderToken)->assertStatus(403);
        $this->review($id, 'approve', 3, $this->managerToken)->assertOk()->assertJsonPath('status', 'validated');

        $this->api('PUT', "/review-workflows/$flow", ['is_active' => false, 'steps' => [['approver_type' => 'user', 'user_id' => $this->manager->id]]] + $body, $admin)->assertOk()->assertJsonPath('is_active', false);
        $this->api('GET', '/review-workflows', token: $admin)->assertOk()->assertJsonPath('data.0.steps.0.user_id', $this->manager->id);
        $this->assertSame(1, $this->audited('review_workflow.updated'));
    }

    // ── Portée et recherche

    public function test_portee_des_roles_et_recherche(): void
    {
        $id = $this->submitted();
        $elsewhere = $this->department($this->cousp, 'Logistique');
        $count = fn (string $token, string $query = '') => count($this->api('GET', "/reports$query", token: $token)->assertOk()->json('data'));
        $colleague = $this->tokenFor($this->user($this->cousp, ['field_agent']), $this->cousp);
        $other = $this->tokenFor($this->user($this->cousp, [['service_manager', $elsewhere]]), $this->cousp);
        $observer = $this->tokenFor($this->user($this->cousp, ['observer']), $this->cousp);
        $this->assertSame([1, 1, 1, 1, 0, 0], array_map($count, [$this->agentToken, $this->leaderToken, $this->managerToken, $observer, $colleague, $other]));
        foreach (['', '/history', '/reviews'] as $path) {
            $this->api('GET', "/reports/$id$path", token: $other)->assertNotFound();
        }
        $this->review($id, 'approve', 2, $other)->assertNotFound();

        foreach (['q=visites' => 1, 'q=000001' => 1, 'q=ngo%25' => 0, 'q=superv' => 1, 'status=submitted,validated' => 1, 'status=draft' => 0, 'from=2026-12-22' => 0,
            "department_id=$this->direction" => 1, "department_id=$elsewhere" => 0, "team_id=$this->team" => 1, "author_id={$this->agent->id}" => 1] as $query => $expected) {
            $this->assertSame($expected, $count($observer, "?$query"), $query);
        }
        $this->api('GET', '/reports?from=2025-01-01&to=2026-12-31', token: $observer)->assertStatus(422);
        $this->api('GET', '/reports?status=perdu', token: $observer)->assertStatus(422);
        $this->submitted(extra: ['report_date' => '2026-12-18']);
        $page = $this->api('GET', '/reports?limit=1', token: $observer)->assertOk()->assertJsonPath('data.0.report_date', self::DAY)->json();
        $this->api('GET', '/reports?limit=1&cursor='.$page['next_cursor'], token: $observer)->assertOk()->assertJsonPath('data.0.report_date', '2026-12-18')->assertJsonPath('next_cursor', null);
    }

    public function test_rapports_des_partenaires(): void
    {
        $author = $this->user($this->partner, ['field_agent']);
        $this->assign($author, $this->partner, $this->department($this->partner, 'Terrain'));
        $id = $this->submitted($this->tokenFor($author, $this->partner));
        $coordinator = $this->tokenFor($this->user($this->cousp, ['coordinator']), $this->cousp);
        $this->api('GET', "/reports/$id", token: $coordinator)->assertNotFound();      // sans accord
        $this->owner('partnerships')->insert(['id' => (string) Str::uuid(), 'coordinator_organization_id' => $this->cousp->id, 'partner_organization_id' => $this->partner->id,
            'share_reports' => true, 'allow_messaging' => false, 'starts_on' => '2026-01-01']);

        $this->api('GET', '/reports', token: $coordinator)->assertOk()->assertJsonCount(0, 'data');
        $this->api('GET', '/reports?include_partners=true', token: $coordinator)->assertOk()->assertJsonPath('data.0.organization.id', $this->partner->id)->assertJsonPath('data.0.department.name', 'Terrain');
        $this->assertSame(0, $this->audited('partner_report.viewed'));
        $this->api('GET', "/reports/$id", token: $coordinator)->assertOk()->assertJsonCount(3, 'sections');
        $this->assertSame(1, $this->audited('partner_report.viewed'));
        $this->api('POST', "/reports/$id/reopen", ['version' => 2, 'reason' => 'x'], $coordinator)->assertNotFound();
        $this->api('GET', "/reports/$id", token: $this->managerToken)->assertNotFound();
        $this->api('GET', '/dashboard/missing-reports?date=2026-12-18&include_partners=true', token: $coordinator)->assertOk()->assertJsonCount(3, 'data');
    }

    public function test_agents_sans_rapport(): void
    {
        $this->submitted();
        $names = fn (string $token, string $date) => array_column($this->api('GET', "/dashboard/missing-reports?date=$date", token: $token)->assertOk()->json('data'), 'id');
        $this->assertSame([$this->leader->id], $names($this->managerToken, self::DAY));
        $this->assertSame([], $names($this->managerToken, '2026-12-20'));   // dimanche
        $other = $this->tokenFor($this->user($this->cousp, [['service_manager', $this->department($this->cousp, 'Logistique')]]), $this->cousp);
        $this->assertSame([], $names($other, self::DAY));
        $this->api('GET', '/dashboard/missing-reports?date='.self::DAY, token: $this->agentToken)->assertStatus(403);
    }

    // ── Modèle et synchronisation

    public function test_nouvelle_version_du_modele(): void
    {
        $id = (string) Str::uuid();
        $this->send('PUT', "/reports/$id", $this->body(), $this->agentToken)->assertCreated();
        $admin = $this->tokenFor($this->user($this->cousp, ['cousp_admin']), $this->cousp);
        $body = ['name' => 'Rapport COUSP', 'sections' => [['section_key' => 'objective', 'label_fr' => 'Objectif', 'label_en' => 'Objective', 'is_required' => true]]];
        $this->api('POST', '/report-templates', $body, $this->managerToken)->assertStatus(403);
        $this->api('POST', '/report-templates', $body, $admin)->assertCreated();
        $new = $this->api('POST', '/report-templates', $body, $admin)->assertCreated()->assertJsonPath('version', 2)->json('id');
        $this->api('GET', '/report-templates', token: $this->agentToken)->assertOk()->assertJsonPath('id', $new)->assertJsonCount(1, 'sections');
        $this->send('PUT', "/reports/$id", $this->body(['base_version' => 1]), $this->agentToken)->assertOk();   // commencé avec l'ancienne version
        $this->send('PUT', '/reports/'.Str::uuid(), $this->body(['report_date' => '2026-12-18']), $this->agentToken)->assertStatus(422)->assertJsonStructure(['errors' => ['template_id']]);
        $partner = $this->tokenFor($this->user($this->partner, ['field_agent']), $this->partner);
        $this->api('GET', '/report-templates', token: $partner)->assertOk()->assertJsonPath('id', $this->template);
    }

    public function test_synchronisation(): void
    {
        $id = $this->submitted();
        $start = $this->api('GET', '/sync/bootstrap', token: $this->agentToken)->assertOk()->assertJsonCount(1, 'reports')->assertJsonCount(9, 'report_template.sections')->json('cursor');
        $this->owner('daily_reports')->getConnection()->unprepared("ALTER TABLE daily_reports DISABLE TRIGGER USER; UPDATE daily_reports SET updated_at = now() - interval '1 hour'; ALTER TABLE daily_reports ENABLE TRIGGER USER");
        $cursor = $this->api('GET', '/sync/changes?cursor='.urlencode($start), token: $this->agentToken)->assertOk()
            ->assertJsonCount(0, 'reports')->assertJsonPath('has_more', false)->assertJsonPath('report_template', null)->json('cursor');
        $this->review($id, 'return', 2, $this->leaderToken, ['comment' => 'Préciser'])->assertOk();
        $this->api('GET', '/sync/changes?cursor='.urlencode($cursor), token: $this->agentToken)->assertOk()->assertJsonPath('reports.0.status', 'correction_requested');
        $this->api('GET', '/sync/changes?cursor='.urlencode($cursor), token: $this->leaderToken)->assertOk()->assertJsonCount(0, 'reports');

        $this->api('GET', '/sync/changes?cursor=abc', token: $this->agentToken)->assertStatus(410);
        Carbon::setTestNow(now()->addDays(31));
        $this->owner('personal_access_tokens')->update(['expires_at' => now()->addDays(60)]);
        $this->api('GET', '/sync/changes?cursor='.urlencode($cursor), token: $this->agentToken)->assertStatus(410)->assertJsonPath('code', 'SYNC_CURSOR_EXPIRED');
    }

    // ── Notifications

    /** @return list<string> */
    private function inbox(string $token): array
    {
        return array_map(fn ($n) => $n['title'].' : '.$n['body'], $this->api('GET', '/notifications?unread=true', token: $token)->assertOk()->json('data'));
    }

    public function test_notifications_du_circuit(): void
    {
        $day = Carbon::parse(self::DAY)->locale('fr')->isoFormat('D MMMM');
        $id = $this->submitted();
        $this->assertSame(["Rapport à valider : Grâce N., rapport du $day"], $this->inbox($this->leaderToken));
        $this->assertSame([], $this->inbox($this->agentToken));
        $this->assertSame([], $this->inbox($this->managerToken));   // seule la personne désignée est prévenue

        $this->api('POST', '/notifications/read', ['entity_id' => $id], $this->agentToken)->assertNoContent();
        $this->assertCount(1, $this->inbox($this->leaderToken));    // chacun ne ferme que les siennes
        $this->api('POST', '/notifications/read', ['entity_id' => $id], $this->leaderToken)->assertNoContent();
        $this->assertSame([], $this->inbox($this->leaderToken));

        $this->review($id, 'return', 2, $this->leaderToken, ['comment' => 'Précisez les activités'])->assertOk();
        $this->assertSame(["Rapport à corriger : Rapport du $day"], $this->inbox($this->agentToken));
        $this->assertStringNotContainsString('Précisez', (string) $this->owner('notifications')->pluck('data')->implode(''));
        $this->api('POST', '/notifications/read', ['all' => true], $this->agentToken)->assertNoContent();
        $this->assertSame(0, $this->api('GET', '/notifications', token: $this->agentToken)->assertJsonCount(1, 'data')->json('unread_count'));
        $this->api('POST', '/notifications/read', [], $this->agentToken)->assertStatus(422);

        // Le chef devient indisponible : le responsable est prévenu à sa place
        $this->owner('users')->where('id', $this->leader->id)->update(['availability' => 'unavailable']);
        $this->send('POST', "/reports/$id/submit", ['version' => 3], $this->agentToken)->assertOk();
        $this->assertCount(1, $this->inbox($this->managerToken));
        $this->review($id, 'approve', 4, $this->managerToken)->assertOk();
        $this->assertSame(["Rapport validé : Rapport du $day"], $this->inbox($this->agentToken));
    }

    public function test_rappels(): void
    {
        $clock = fn (int $minutes) => (string) DB::connection('owner')->scalar("SELECT to_char((now() AT TIME ZONE 'Africa/Kinshasa') + ? * interval '1 minute', 'HH24:MI')", [$minutes]);
        $late = $clock(0) < '03:10' || $clock(0) > '23:50';
        $late && $this->markTestSkipped('Trop près de minuit');
        $other = $this->user($this->cousp, ['field_agent']);
        $this->assign($other, $this->cousp, $this->service, $this->team);
        $this->owner('user_assignments')->update(['reporting_weekdays' => '{1,2,3,4,5,6,7}']);
        $this->submitted(extra: ['report_date' => $this->cousp->today()]);
        $otherToken = $this->tokenFor($other, $this->cousp);
        $remind = function (array $settings) {
            $this->owner('organizations')->where('id', $this->cousp->id)->update(['settings' => json_encode($settings)]);
            DB::setDefaultConnection('owner');   // comme le compte des tâches
            DB::statement('SET row_security = off');
            app(Notifications::class)->remind();
            DB::setDefaultConnection('app');
        };
        $this->api('POST', '/notifications/read', ['all' => true], $this->leaderToken);

        $remind(['reminder_time' => $clock(5), 'report_deadline' => $clock(9)]);
        $this->assertSame([], $this->inbox($otherToken));
        $remind(['reminder_time' => $clock(-180), 'report_deadline' => $clock(9)]);   // rappel manqué depuis trop longtemps
        $this->assertSame([], $this->inbox($otherToken));
        foreach ([1, 2] as $again) {
            $remind(['reminder_time' => $clock(-5), 'report_deadline' => $clock(9)]);
            $this->assertSame(['Rapport du jour à transmettre : À transmettre avant '.str_replace(':', ' h ', $clock(9))], $this->inbox($otherToken));
            $this->assertSame([], $this->inbox($this->agentToken));   // déjà transmis
        }
        $this->api('POST', '/notifications/read', ['all' => true], $this->leaderToken);
        foreach ([1, 2] as $again) {
            $remind(['reminder_time' => $clock(-9), 'report_deadline' => $clock(-5)]);
            $inbox = $this->inbox($this->leaderToken);
            $this->assertCount(1, $inbox);
            $this->assertStringStartsWith('Rapports non transmis : 1 agent, équipe Surveillance 2', $inbox[0]);
        }
    }

    public function test_diffuser_une_alerte(): void
    {
        $agreement = ['id' => (string) Str::uuid(), 'coordinator_organization_id' => $this->cousp->id, 'partner_organization_id' => $this->partner->id, 'allow_messaging' => true, 'starts_on' => '2026-01-01'];
        $this->owner('partnerships')->insert($agreement);
        $nord = (string) Str::uuid();
        $goma = (string) Str::uuid();
        $this->owner('geographic_zones')->insert(['id' => $nord, 'zone_type' => 'province', 'code' => 'NK', 'name' => 'Nord-Kivu']);
        $this->owner('geographic_zones')->insert(['id' => $goma, 'zone_type' => 'health_zone', 'code' => 'GOM', 'name' => 'Goma', 'parent_id' => $nord]);
        $partner = $this->user($this->partner, ['field_agent']);
        $this->assign($partner, $this->partner, $this->department($this->partner, 'Terrain'));
        $this->owner('user_assignments')->whereIn('user_id', [$partner->id, $this->agent->id])->update(['zone_id' => $goma]);
        $partnerToken = $this->tokenFor($partner, $this->partner);
        $token = $this->tokenFor($this->user($this->cousp, ['coordinator']), $this->cousp);
        $publish = fn (array $audience, string $by) => $this->api('POST', '/alerts', ['type' => 'alert.operational', 'priority' => 'critical', 'title' => 'Route coupée', 'body' => "Passez par le nord.\nMerci.", 'audience' => $audience], $by);
        $both = [$this->cousp->id, $this->partner->id];

        $publish(['team_ids' => [$this->team]], $this->leaderToken)->assertForbidden();
        $publish(['organization_ids' => $both], $token)->assertStatus(202)->assertJsonPath('recipients', 4);
        $publish(['organization_ids' => $both, 'zone_ids' => [$nord]], $token)->assertJsonPath('recipients', 2);
        $publish(['department_ids' => [$this->direction]], $token)->assertJsonPath('recipients', 2);
        $publish(['department_ids' => [$this->direction], 'zone_ids' => [$nord]], $token)->assertJsonPath('recipients', 1);
        $this->api('GET', '/notifications?category=alerts', token: $partnerToken)->assertJsonCount(2, 'data')->assertJsonPath('data.0.title', 'Route coupée')
            ->assertJsonPath('data.0.priority', 'critical')->assertJsonPath('data.0.sender', 'Grâce N., Organisation COUSP');
        $this->api('GET', '/notifications?category=reports', token: $partnerToken)->assertJsonCount(0, 'data')->assertJsonPath('unread_count', 2);
        $this->assertSame(4, $this->audited('alert.published'));

        $this->owner('partnerships')->update(['ends_on' => '2026-02-01']);
        $publish(['organization_ids' => [$this->partner->id]], $token)->assertStatus(422);
        $publish(['team_ids' => [(string) Str::uuid()]], $token)->assertStatus(422);
        $cursor = $this->api('GET', '/sync/bootstrap', token: $this->agentToken)->json('cursor');
        $this->api('GET', '/sync/changes?cursor='.urlencode($cursor), token: $this->agentToken)->assertOk()->assertJsonCount(4, 'notifications');
    }
}
