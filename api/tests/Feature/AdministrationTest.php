<?php

namespace Tests\Feature;

use App\Models\Department;
use App\Models\Organization;
use App\Models\Team;
use App\Models\User;
use App\Notifications\PasswordLink;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;
use Tests\TestCase;

class AdministrationTest extends TestCase
{
    private User $admin;

    private string $token;

    private string $partnerToken;

    protected function setUp(): void
    {
        parent::setUp();
        $this->admin = $this->user($this->cousp, ['cousp_admin']);
        $this->token = $this->tokenFor($this->admin, $this->cousp);
        $this->partnerToken = $this->tokenFor($this->user($this->partner, ['partner_admin']), $this->partner);
    }

    private function department(Organization $organization, string $name = 'Surveillance'): string
    {
        $id = (string) Str::uuid();
        DB::connection('owner')->table('departments')->insert(['id' => $id, 'organization_id' => $organization->id, 'type' => 'service', 'name' => $name]);

        return $id;
    }

    /**
     * @param  array<string, mixed>  $extra
     * @return array<string, mixed>
     */
    private function newUser(array $extra = []): array
    {
        return $extra + ['email' => Str::lower(Str::random(8)).'@example.org', 'first_name' => 'Joël', 'last_name' => 'M.', 'roles' => [['role' => 'field_agent']]];
    }

    // ── Organisations et accords

    public function test_gerer_les_organisations(): void
    {
        $body = ['code' => 'PARTB', 'name' => 'Partenaire B', 'timezone' => 'Africa/Lubumbashi'];
        $id = $this->api('POST', '/organizations', $body, $this->token)->assertCreated()->assertJsonPath('kind', 'partner')->json('id');
        $this->api('POST', '/organizations', $body, $this->token)->assertStatus(409)->assertJsonPath('code', 'ALREADY_EXISTS');
        $this->api('POST', '/organizations', ['code' => 'minuscule', 'timezone' => 'Mars/Base'] + $body, $this->token)->assertStatus(422)
            ->assertJsonStructure(['errors' => ['code', 'timezone']]);
        $this->api('PATCH', "/organizations/$id", ['is_active' => false], $this->token)->assertOk()->assertJsonPath('is_active', false);
        $this->api('PATCH', "/organizations/{$this->cousp->id}", ['is_active' => false], $this->token)->assertStatus(403);
        $this->api('GET', '/organizations?limit=2', token: $this->token)->assertOk()->assertJsonCount(2, 'data');
        $this->assertSame(1, $this->audited('organization.updated'));

        $this->api('GET', '/organizations', token: $this->partnerToken)->assertStatus(403);
        $this->api('GET', "/organizations/{$this->partner->id}", token: $this->partnerToken)->assertOk();
        $this->api('GET', "/organizations/{$this->cousp->id}", token: $this->partnerToken)->assertNotFound();   // sans accord
    }

    public function test_reglages(): void
    {
        $url = "/organizations/{$this->partner->id}/settings";
        $this->api('GET', $url, token: $this->partnerToken)->assertOk()->assertJsonPath('report_deadline', '18:00');
        $body = ['report_deadline' => '19:30', 'reminder_time' => '18:00', 'max_file_mb' => 10];
        $this->api('PUT', $url, $body, $this->partnerToken)->assertOk()->assertJsonPath('max_file_mb', 10);
        $this->api('PUT', $url, ['report_deadline' => '25:00'] + $body, $this->partnerToken)->assertStatus(422);
        $this->api('GET', "/organizations/{$this->cousp->id}/settings", token: $this->partnerToken)->assertNotFound();
        $this->api('GET', $url, token: $this->token)->assertOk();
    }

    public function test_accords_geres_par_le_cousp_et_lus_par_les_deux_parties(): void
    {
        $body = ['partner_organization_id' => $this->partner->id, 'share_reports' => true, 'shared_from_status' => 'submitted', 'allow_messaging' => true, 'starts_on' => '2026-01-01'];
        $this->api('POST', '/partnerships', $body, $this->partnerToken)->assertStatus(403);
        $id = $this->api('POST', '/partnerships', $body, $this->token)->assertCreated()->assertJsonPath('is_active', true)
            ->assertJsonPath('approved_by.id', $this->admin->id)->json('id');
        $this->api('POST', '/partnerships', $body, $this->token)->assertStatus(409);
        $this->api('PUT', "/partnerships/$id", ['ends_on' => '2025-12-31'] + $body, $this->token)->assertStatus(422);
        $this->api('PUT', "/partnerships/$id", ['partner_organization_id' => $this->organization('AUTRE')->id] + $body, $this->token)->assertStatus(422);
        $this->api('PUT', "/partnerships/$id", ['ends_on' => '2026-01-31'] + $body, $this->token)->assertOk()->assertJsonPath('is_active', false);

        $this->api('GET', '/partnerships', token: $this->partnerToken)->assertOk()->assertJsonCount(1, 'data');
        $this->api('GET', "/organizations/{$this->cousp->id}", token: $this->partnerToken)->assertOk();
        $other = $this->tokenFor($this->user($this->organization('TIERS'), ['partner_admin']), Organization::query()->where('code', 'TIERS')->sole());
        $this->api('GET', '/partnerships', token: $other)->assertJsonCount(0, 'data');
    }

    // ── Structures

    public function test_services_et_equipes(): void
    {
        $direction = $this->api('POST', '/departments', ['type' => 'direction', 'name' => 'Direction'], $this->token)->assertCreated()->json('id');
        $service = $this->api('POST', '/departments', ['type' => 'service', 'name' => 'Surveillance', 'parent_id' => $direction], $this->token)->json('id');
        $this->api('POST', '/departments', ['type' => 'service', 'name' => 'Surveillance', 'parent_id' => $direction], $this->token)->assertStatus(409);
        $this->api('PUT', "/departments/$direction", ['type' => 'direction', 'name' => 'Direction', 'parent_id' => $service], $this->token)
            ->assertStatus(422)->assertJsonStructure(['errors' => ['parent_id']]);

        $team = $this->api('POST', '/teams', ['department_id' => $service, 'name' => 'Équipe 2', 'leader_id' => $this->admin->id], $this->token)
            ->assertCreated()->assertJsonPath('agent_count', 0)->assertJsonPath('leader.id', $this->admin->id)->json('id');
        $agent = $this->user($this->cousp, ['field_agent']);
        $this->api('POST', "/users/$agent->id/assignments", ['department_id' => $service, 'team_id' => $team, 'starts_on' => '2026-01-05', 'reporting_weekdays' => [1, 2]], $this->token)
            ->assertCreated()->assertJsonPath('assignment.team.name', 'Équipe 2')->assertJsonPath('assignment.reporting_weekdays', [1, 2]);
        $this->api('GET', "/teams?department_id=$direction", token: $this->token)->assertJsonPath('data.0.agent_count', 1);
        $this->api('PUT', "/teams/$team", ['department_id' => $direction, 'name' => 'Équipe 2'], $this->token)->assertStatus(409)->assertJsonPath('code', 'IN_USE');
        $this->api('PUT', "/teams/$team", ['department_id' => $service, 'name' => 'Équipe 3', 'is_active' => false], $this->token)->assertOk();
        $this->api('GET', '/zones', token: $this->token)->assertOk();

        // Rien n'est visible ni utilisable depuis une autre organisation
        $this->api('GET', '/departments', token: $this->partnerToken)->assertJsonCount(0, 'data');
        $this->api('PUT', "/departments/$service", ['type' => 'service', 'name' => 'X'], $this->partnerToken)->assertNotFound();
        $this->api('POST', '/teams', ['department_id' => $service, 'name' => 'X'], $this->partnerToken)->assertStatus(422);
        $mine = $this->department($this->partner);
        $this->api('PUT', "/departments/$mine", ['type' => 'service', 'name' => 'X', 'manager_id' => $this->admin->id], $this->partnerToken)->assertStatus(422);
        $this->assertSame(2, Department::on('owner')->where('organization_id', $this->cousp->id)->count());
        $this->assertSame(1, Team::on('owner')->count());
    }

    public function test_affectations_successives(): void
    {
        $agent = $this->user($this->cousp, ['field_agent']);
        [$a, $b] = [$this->department($this->cousp, 'A'), $this->department($this->cousp, 'B')];
        $assign = fn (string $department, string $start) => $this->api('POST', "/users/$agent->id/assignments",
            ['department_id' => $department, 'starts_on' => $start, 'reporting_weekdays' => [1]], $this->token);
        $rows = fn () => DB::connection('owner')->table('user_assignments')->orderBy('starts_on')->get(['department_id', 'starts_on', 'ends_on'])->map(fn ($r) => array_values((array) $r))->all();

        $assign($a, '2026-01-01')->assertCreated();
        $assign($b, '2026-02-01')->assertCreated()->assertJsonPath('assignment.department.name', 'B');
        $this->assertSame([[$a, '2026-01-01', '2026-01-31'], [$b, '2026-02-01', null]], $rows());
        $assign($a, '2026-01-15')->assertStatus(422);
        $future = now()->addMonth()->toDateString();
        $assign($a, $future)->assertCreated()->assertJsonPath('assignment.department.name', 'B');   // pas encore commencée
        $assign($b, $future)->assertCreated();
        $this->assertCount(3, $rows());
    }

    // ── Comptes

    public function test_creer_un_compte_envoie_une_invitation(): void
    {
        $department = $this->department($this->cousp);
        $id = $this->api('POST', '/users', $this->newUser(['email' => 'Joel@example.org', 'employee_number' => 'M-7', 'phone' => '+243 811',
            'assignment' => ['department_id' => $department, 'starts_on' => '2026-01-01', 'reporting_weekdays' => [1, 2, 3, 4, 5]],
            'roles' => [['role' => 'field_agent'], ['role' => 'team_leader', 'department_id' => $department]]]), $this->token)
            ->assertCreated()->assertJsonPath('invitation_pending', true)->assertJsonPath('email', 'joel@example.org')->assertJsonCount(2, 'roles')->json('id');

        $joel = User::query()->findOrFail($id);
        $link = '';
        Notification::assertSentTo($joel, PasswordLink::class, function (PasswordLink $n) use ($joel, &$link) {
            $link = $n->url($joel);

            return str_contains(implode($n->toMail($joel)->introLines), 'Organisation COUSP');
        });
        parse_str((string) parse_url($link, PHP_URL_FRAGMENT), $data);
        $this->travel(6)->days();
        $this->api('POST', '/auth/password/reset', $data + ['password' => 'un mot de passe choisi'])->assertNoContent();
        $this->api('GET', "/users/$id", token: $this->token)->assertJsonPath('invitation_pending', false);

        $this->api('POST', '/users', $this->newUser(['email' => 'joel@example.org']), $this->token)->assertStatus(409);
        $this->api('POST', '/users', $this->newUser(['employee_number' => 'M-7']), $this->token)->assertStatus(409);
        $this->assertDatabaseCount(User::class, 3);   // la création refusée est entièrement annulée
    }

    public function test_chercher_des_comptes(): void
    {
        foreach ([['Alice', 'R.', 'A-1'], ['Patrick', 'L.', 'A-2'], ['100%', 'Z.', 'A-3']] as [$first, $last, $number]) {
            $this->api('POST', '/users', $this->newUser(['first_name' => $first, 'last_name' => $last, 'employee_number' => $number]), $this->token)->assertCreated();
        }
        foreach (['q=alice r' => 1, 'q=a-' => 3, 'q=0%25' => 1, 'role=field_agent' => 3, 'role=cousp_admin' => 1, 'is_active=false' => 0, 'is_active=true' => 4] as $query => $count) {
            $this->api('GET', '/users?'.str_replace(' ', '%20', $query), token: $this->token)->assertOk()->assertJsonCount($count, 'data');
        }
        $seen = [];
        $cursor = '';
        do {
            $page = $this->api('GET', "/users?limit=3$cursor", token: $this->token)->assertOk();
            array_push($seen, ...array_column($page->json('data'), 'id'));
            $cursor = '&cursor='.$page->json('next_cursor');
        } while ($page->json('next_cursor'));
        $this->assertCount(4, array_unique($seen));
    }

    public function test_un_partenaire_ne_voit_que_ses_comptes(): void
    {
        $this->api('POST', '/partnerships', ['partner_organization_id' => $this->partner->id, 'share_reports' => true, 'shared_from_status' => 'submitted',
            'allow_messaging' => true, 'starts_on' => '2026-01-01'], $this->token)->assertCreated();   // l'annuaire devient commun
        $this->api('GET', '/users', token: $this->partnerToken)->assertJsonCount(1, 'data');
        $this->api('GET', '/users', token: $this->token)->assertJsonCount(1, 'data');
        foreach ([['GET', '', null], ['PATCH', '', ['job_title' => 'X']], ['PUT', '/roles', ['roles' => []]], ['DELETE', '/two-factor', null]] as [$method, $path, $body]) {
            $this->api($method, "/users/{$this->admin->id}$path", $body, $this->partnerToken)->assertNotFound();
        }
        $this->api('GET', "/users?organization_id={$this->cousp->id}", token: $this->partnerToken)->assertStatus(403);
        $this->api('POST', '/users', $this->newUser(['organization_id' => $this->cousp->id]), $this->partnerToken)->assertStatus(403);
    }

    public function test_le_cousp_cree_le_premier_administrateur_d_un_partenaire(): void
    {
        $new = $this->organization('NEUF');
        $body = $this->newUser(['organization_id' => $new->id, 'roles' => [['role' => 'partner_admin']]]);
        $this->api('POST', '/users', $body, $this->token)->assertCreated()->assertJsonPath('organization.id', $new->id);
        $this->api('GET', "/users?organization_id=$new->id", token: $this->token)->assertJsonCount(1, 'data');
        $this->api('GET', '/users', token: $this->token)->assertJsonCount(1, 'data');   // seulement le COUSP
        $this->assertSame($new->id, DB::connection('owner')->table('audit_logs')->where('action', 'user.created')->value('organization_id'));
    }

    public function test_on_ne_donne_pas_plus_de_droits_que_les_siens(): void
    {
        $agent = $this->user($this->partner, ['field_agent']);
        $roles = fn (array $role, string $id = '', string $token = '') => $this->api('PUT', '/users/'.($id ?: $agent->id).'/roles', ['roles' => [$role]], $token ?: $this->partnerToken);
        $roles(['role' => 'service_manager'])->assertOk()->assertJsonPath('roles.0.role', 'service_manager');
        $roles(['role' => 'cousp_admin'])->assertStatus(422);
        $roles(['role' => 'coordinator'])->assertStatus(422);
        $roles(['role' => 'partner_admin', 'department_id' => $this->department($this->partner)])->assertStatus(422);
        $roles(['role' => 'team_leader', 'department_id' => $this->department($this->cousp)])->assertStatus(422);

        // Un administrateur limité par erreur à un service n'administre rien
        $scoped = $this->user($this->partner, [['partner_admin', $this->department($this->partner, 'B')]]);
        $this->api('GET', '/users', token: $this->tokenFor($scoped, $this->partner))->assertStatus(403);

        // Soi-même et le super administrateur sont protégés
        $roles(['role' => 'observer'], $this->admin->id, $this->token)->assertStatus(403);
        $super = $this->user($this->cousp, ['field_agent']);
        $super->forceFill(['is_super_admin' => true])->save();
        $roles(['role' => 'observer'], $super->id, $this->token)->assertStatus(403);
        $this->api('PATCH', "/users/$super->id", ['is_active' => false], $this->token)->assertStatus(403);
        $this->api('PATCH', "/users/{$this->admin->id}", ['is_active' => false], $this->tokenFor($super, $this->cousp))->assertOk();
    }

    public function test_un_droit_manquant_bloque_l_attribution(): void
    {
        $owner = DB::connection('owner');
        $owner->table('role_permissions')->where('permission_code', 'audit.view')
            ->where('role_id', $owner->table('roles')->where('code', 'cousp_admin')->value('id'))->delete();
        $id = $this->organization('NEUF')->id;
        $this->api('POST', '/users', $this->newUser(['organization_id' => $id, 'roles' => [['role' => 'partner_admin']]]), $this->token)->assertStatus(403);
        $this->assertSame(0, $owner->table('organization_members')->where('organization_id', $id)->count());
    }

    public function test_suspendre_un_compte(): void
    {
        $agent = $this->user($this->partner, ['field_agent']);
        $session = $this->tokenFor($agent, $this->partner);
        $this->api('PATCH', "/users/$agent->id", ['is_active' => false, 'job_title' => 'Ancien agent'], $this->partnerToken)->assertOk()->assertJsonPath('is_active', false);
        $this->api('GET', '/me', token: $session)->assertStatus(401);
        $this->api('PATCH', "/users/$agent->id", ['is_active' => true], $this->partnerToken)->assertOk()->assertJsonPath('is_active', true);
        $log = $this->api('GET', '/audit-logs?action=user.updated&from='.now('Africa/Kinshasa')->toDateString(), token: $this->partnerToken)->assertJsonCount(2, 'data');
        $this->assertEquals(['is_active' => false, 'job_title' => 'Ancien agent'], $log->json('data.1.new_values'));
        $this->assertSame("$agent->first_name $agent->last_name", $log->json('data.1.entity_name'));
        $this->api('GET', '/audit-logs?action=user.updated', token: $this->token)->assertJsonCount(0, 'data');
    }

    public function test_une_personne_dans_deux_organisations(): void
    {
        $shared = $this->user($this->cousp, ['coordinator']);
        $body = $this->newUser(['email' => $shared->email, 'first_name' => 'Usurpé']);
        $this->api('POST', '/users', $body, $this->partnerToken)->assertStatus(409)->assertJsonMissing(['first_name' => 'Grâce']);
        $this->api('POST', '/users', $body + ['organization_id' => $this->partner->id], $this->token)->assertCreated()->assertJsonPath('first_name', 'Grâce');
        Notification::assertNothingSent();   // elle a déjà un mot de passe

        $this->api('PATCH', "/users/$shared->id", ['first_name' => 'Autre'], $this->partnerToken)->assertStatus(403);
        $this->api('DELETE', "/users/$shared->id/two-factor", token: $this->partnerToken)->assertStatus(403);
        $this->api('PATCH', "/users/$shared->id", ['job_title' => 'Point focal'], $this->partnerToken)->assertOk();
        $coordination = $this->tokenFor($shared, $this->cousp);
        $this->api('PATCH', "/users/$shared->id", ['is_active' => false], $this->partnerToken)->assertOk();
        $this->api('GET', '/me', token: $coordination)->assertOk();   // l'accès au COUSP n'est pas touché
    }

    public function test_retirer_le_second_facteur_d_un_telephone_perdu(): void
    {
        $leader = $this->user($this->partner, ['partner_admin']);
        $token = $this->tokenFor($leader, $this->partner);
        $this->api('DELETE', "/users/$leader->id/two-factor", token: $this->partnerToken)->assertNoContent();
        $this->api('GET', '/me', token: $token)->assertStatus(401);
        $this->assertFalse($leader->fresh()?->hasTwoFactor());
        $this->assertSame(1, $this->audited('two_factor.reset'));
    }

    public function test_roles_proposes_selon_l_organisation(): void
    {
        $this->assertNotContains('cousp_admin', array_column($this->api('GET', '/roles', token: $this->partnerToken)->json('data'), 'code'));
        $this->assertContains('coordinator', array_column($this->api('GET', '/roles', token: $this->token)->json('data'), 'code'));
    }

    public function test_curseur_ou_identifiant_errone(): void
    {
        $this->api('GET', '/users?cursor='.base64_encode('{"x":1,"_pointsToNextItems":true}'), token: $this->token)->assertStatus(422);
        $this->api('GET', '/users?limit=1000', token: $this->token)->assertStatus(422);
        $this->getJson('/api/v1/users/12')->assertNotFound()->assertJsonPath('code', 'NOT_FOUND');
    }
}
