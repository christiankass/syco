<?php

namespace Tests;

use App\Models\Organization;
use App\Models\User;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;

/**
 * Les tests utilisent le compte syco_app, comme le serveur web : l'isolation de la base est donc active.
 * Ils effacent la base syco_test.
 */
abstract class TestCase extends BaseTestCase
{
    protected const PASSWORD = 'un mot de passe solide';

    private static bool $migrated = false;

    protected Organization $cousp;

    protected Organization $partner;

    protected function setUp(): void
    {
        parent::setUp();
        Notification::fake();
        $owner = DB::connection('owner');
        if (! self::$migrated) {
            $owner->unprepared('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
            Artisan::call('migrate', ['--database' => 'owner', '--force' => true]);
            self::$migrated = true;
        } else {
            $owner->unprepared('TRUNCATE organizations, users, permissions, geographic_zones, password_reset_tokens, invitation_tokens CASCADE');
            $owner->unprepared((string) file_get_contents(base_path('../database/02_reference_data.sql')));
        }
        $this->cousp = $this->organization('COUSP', 'coordinator');
        $this->partner = $this->organization('PARTA');
    }

    protected function tearDown(): void
    {
        DB::connection('owner')->disconnect();
        DB::disconnect();
        parent::tearDown();
    }

    protected function organization(string $code, string $kind = 'partner'): Organization
    {
        $organization = new Organization(['code' => $code, 'name' => "Organisation $code"]);
        $organization->forceFill(['kind' => $kind])->save();

        return $organization;
    }

    /** @param list<string|array{0: string, 1: string|null, 2?: string|null}> $roles code, ou [code, service, équipe] */
    protected function user(Organization $organization, array $roles, bool $twoFactor = true): User
    {
        $user = new User(['email' => Str::lower(Str::random(10)).'@example.org', 'first_name' => 'Grâce', 'last_name' => 'N.', 'password' => self::PASSWORD]);
        $user->forceFill(['activated_at' => now()] + ($twoFactor ? ['two_factor_secret' => 'JBSWY3DPEHPK3PXP', 'two_factor_confirmed_at' => now()] : []))->save();
        $this->join($user, $organization, $roles);

        return $user;
    }

    /** @param list<string|array{0: string, 1: string|null, 2?: string|null}> $roles */
    protected function join(User $user, Organization $organization, array $roles): void
    {
        $owner = DB::connection('owner');
        $owner->table('organization_members')->insert(['organization_id' => $organization->id, 'user_id' => $user->id]);
        foreach ($roles as $role) {
            [$code, $department, $team] = array_pad((array) $role, 3, null);
            $owner->table('user_roles')->insert(['organization_id' => $organization->id, 'user_id' => $user->id, 'department_id' => $department,
                'team_id' => $team, 'role_id' => $owner->table('roles')->where('code', $code)->value('id')]);
        }
    }

    /** Jeton délivré directement, sans passer par la connexion. */
    protected function tokenFor(User $user, Organization $organization): string
    {
        $plain = Str::random(48);
        $device = (string) Str::uuid();
        DB::connection('owner')->table('devices')->insert(['id' => $device, 'user_id' => $user->id, 'platform' => 'android']);
        $token = $user->tokens()->create(['name' => 'android', 'token' => hash('sha256', $plain), 'abilities' => ['*'],
            'expires_at' => now()->addDays(30), 'organization_id' => $organization->id, 'device_id' => $device]);

        return $token->getKey().'|'.$plain;
    }

    /**
     * Appelle l'API, puis compare la réponse au contrat.
     *
     * @param  array<string, mixed>|null  $body
     * @param  array<string, string>  $headers
     */
    protected function api(string $method, string $path, ?array $body = null, ?string $token = null, array $headers = []): TestResponse
    {
        app('auth')->forgetGuards();
        $this->withHeaders(['Authorization' => $token ? "Bearer $token" : '']);
        $response = $this->json($method, "/api/v1$path", $body ?? [], $headers);
        OpenApi::check($method, $path, $body, $response);

        return $response;
    }

    protected function audited(string $action): int
    {
        return DB::connection('owner')->table('audit_logs')->where('action', $action)->count();
    }
}
