<?php

namespace Tests\Feature;

use App\Models\User;
use App\Notifications\PasswordLink;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;
use PragmaRX\Google2FA\Google2FA;
use Tests\TestCase;

class SignInTest extends TestCase
{
    /** @return array<string, mixed> */
    private function credentials(User $user, string $device = 'tel-1', string $password = self::PASSWORD): array
    {
        return ['email' => $user->email, 'password' => $password, 'device' => ['id' => $device, 'platform' => 'android', 'app_version' => '1.0.0']];
    }

    private function code(string $secret = 'JBSWY3DPEHPK3PXP', int $shift = 0): string
    {
        $totp = new Google2FA;

        return $totp->oathTotp($secret, $totp->getTimestamp() + $shift);
    }

    public function test_connexion_mobile_puis_deconnexion(): void
    {
        $agent = $this->user($this->cousp, ['field_agent'], twoFactor: false);
        $token = $this->api('POST', '/auth/token', ['email' => Str::upper($agent->email)] + $this->credentials($agent))
            ->assertOk()->assertJsonPath('me.permissions', ['reports.write'])->json('token');

        $this->api('GET', '/me', token: $token)->assertOk()->assertJsonPath('active_organization.code', 'COUSP');
        $this->api('GET', '/me/logins', token: $token)->assertJsonPath('data.0.succeeded', true);
        $this->api('DELETE', '/auth/token', token: $token)->assertNoContent();
        $this->api('GET', '/me', token: $token)->assertStatus(401)->assertJsonPath('code', 'UNAUTHENTICATED');
    }

    public function test_cinq_echecs_bloquent_meme_le_bon_mot_de_passe(): void
    {
        $agent = $this->user($this->cousp, ['field_agent'], twoFactor: false);
        foreach (range(1, 5) as $_) {
            $this->api('POST', '/auth/token', $this->credentials($agent, password: 'faux'))->assertStatus(401);
        }
        $this->api('POST', '/auth/token', $this->credentials($agent))->assertStatus(429)->assertHeader('Retry-After');
        $this->assertSame(5, DB::table('login_history')->where('failure_reason', 'invalid_credentials')->count());

        $colleague = $this->user($this->cousp, ['field_agent'], twoFactor: false);   // même adresse IP
        $this->api('POST', '/auth/token', $this->credentials($colleague))->assertOk();
    }

    public function test_un_compte_inconnu_recoit_la_meme_reponse(): void
    {
        $agent = $this->user($this->cousp, ['field_agent'], twoFactor: false);
        $known = $this->api('POST', '/auth/token', $this->credentials($agent, password: 'faux'));
        $unknown = $this->api('POST', '/auth/token', ['email' => 'inconnu@example.org'] + $this->credentials($agent));
        $this->assertSame($known->getContent(), $unknown->getContent());
    }

    public function test_second_facteur_obligatoire_et_code_a_usage_unique(): void
    {
        $admin = $this->user($this->cousp, ['cousp_admin']);
        $challenge = $this->api('POST', '/auth/token', $this->credentials($admin))->assertOk()->assertJsonMissingPath('token')->json('challenge');
        $this->api('POST', '/auth/two-factor', ['challenge' => $challenge, 'code' => $this->code(shift: 50)])->assertStatus(401);
        $this->api('POST', '/auth/two-factor', ['challenge' => 'inventé', 'code' => $this->code()])->assertStatus(401);
        $token = $this->api('POST', '/auth/two-factor', ['challenge' => $challenge, 'code' => $this->code()])->assertOk()->json('token');
        $this->api('GET', '/organizations', token: $token)->assertOk();

        $this->api('POST', '/auth/two-factor', ['challenge' => $challenge, 'code' => $this->code()])->assertStatus(401);   // défi déjà servi
        $again = $this->api('POST', '/auth/token', $this->credentials($admin))->json('challenge');
        $this->api('POST', '/auth/two-factor', ['challenge' => $again, 'code' => $this->code()])->assertStatus(401);        // code déjà servi
    }

    public function test_cinq_codes_faux_bloquent_le_second_facteur(): void
    {
        $admin = $this->user($this->cousp, ['cousp_admin']);
        foreach (range(1, 5) as $_) {
            $challenge = $this->api('POST', '/auth/token', $this->credentials($admin))->json('challenge');
            $this->api('POST', '/auth/two-factor', ['challenge' => $challenge, 'code' => $this->code(shift: 50)])->assertStatus(401);
        }
        $this->api('POST', '/auth/two-factor', ['challenge' => $challenge, 'code' => $this->code()])->assertStatus(429);
    }

    public function test_un_administrateur_active_le_second_facteur_avant_tout(): void
    {
        $admin = $this->user($this->partner, ['partner_admin'], twoFactor: false);
        $token = $this->tokenFor($admin, $this->partner);
        $this->api('GET', '/me', token: $token)->assertOk()->assertJsonPath('two_factor_required', true);
        $this->api('GET', '/users', token: $token)->assertStatus(403)->assertJsonPath('code', 'TWO_FACTOR_REQUIRED');

        $this->api('POST', '/me/two-factor', ['current_password' => 'faux'], $token)->assertStatus(422);
        $secret = $this->api('POST', '/me/two-factor', ['current_password' => self::PASSWORD], $token)->assertOk()->json('secret');
        $this->api('POST', '/me/two-factor/confirm', ['code' => $this->code($secret, 50)], $token)->assertStatus(422);
        $this->api('POST', '/me/two-factor/confirm', ['code' => $this->code($secret)], $token)->assertOk()->assertJsonPath('two_factor_required', false);
        $this->api('GET', '/users', token: $token)->assertOk();
        $this->assertStringNotContainsString($secret, (string) DB::table('users')->where('id', $admin->id)->value('two_factor_secret'));

        // Changer de téléphone demande le code actuel
        $this->api('POST', '/me/two-factor', ['current_password' => self::PASSWORD], $token)->assertStatus(422);
        $this->api('POST', '/me/two-factor', ['current_password' => self::PASSWORD, 'code' => $this->code($secret, 1)], $token)->assertOk();
    }

    public function test_un_appareil_revoque_apprend_sa_revocation(): void
    {
        $agent = $this->user($this->cousp, ['field_agent'], twoFactor: false);
        $lost = $this->api('POST', '/auth/token', $this->credentials($agent, 'perdu'))->json('token');
        $kept = $this->api('POST', '/auth/token', $this->credentials($agent, 'neuf'))->json('token');
        $this->api('PUT', '/me/devices/perdu', ['push_token' => 'fcm-1'], $lost)->assertOk();
        $this->api('DELETE', '/me/devices/perdu', token: $kept)->assertNoContent();

        $this->api('GET', '/me', token: $lost)->assertStatus(401)->assertJsonPath('code', 'DEVICE_REVOKED');
        $this->api('GET', '/me/devices', token: $kept)->assertOk()->assertJsonCount(2, 'data');
        $other = $this->user($this->cousp, ['field_agent'], twoFactor: false);
        $this->api('DELETE', '/me/devices/neuf', token: $this->tokenFor($other, $this->cousp))->assertNotFound();
    }

    public function test_un_telephone_partage_change_de_proprietaire(): void
    {
        [$first, $second] = [$this->user($this->cousp, ['field_agent'], false), $this->user($this->partner, ['field_agent'], false)];
        $old = $this->api('POST', '/auth/token', $this->credentials($first, 'commun'))->json('token');
        $this->api('PUT', '/me/devices/commun', ['push_token' => 'fcm-1'], $old)->assertOk();
        $new = $this->api('POST', '/auth/token', $this->credentials($second, 'commun'))->assertOk()->json('token');

        $this->api('GET', '/me', token: $old)->assertStatus(401);
        $this->api('GET', '/me', token: $new)->assertJsonPath('id', $second->id);
        $this->assertNull(DB::connection('owner')->table('devices')->where('id', 'commun')->value('push_token'));
    }

    public function test_un_compte_ou_une_organisation_suspendue_coupe_l_acces_aussitot(): void
    {
        $agent = $this->user($this->partner, ['field_agent'], twoFactor: false);
        $token = $this->tokenFor($agent, $this->partner);
        $this->partner->fill(['is_active' => false])->save();
        $this->api('GET', '/me', token: $token)->assertStatus(401)->assertJsonPath('code', 'ACCOUNT_SUSPENDED');
        $this->api('POST', '/auth/token', $this->credentials($agent))->assertStatus(401)->assertJsonPath('code', 'ACCOUNT_SUSPENDED');
    }

    public function test_mot_de_passe_oublie(): void
    {
        $agent = $this->user($this->cousp, ['field_agent'], twoFactor: false);
        $token = $this->tokenFor($agent, $this->cousp);
        $this->api('POST', '/auth/password/forgot', ['email' => 'inconnu@example.org'])->assertStatus(202);
        Notification::assertNothingSent();
        $this->api('POST', '/auth/password/forgot', ['email' => $agent->email])->assertStatus(202);

        $link = '';
        Notification::assertSentTo($agent, PasswordLink::class, function (PasswordLink $n, array $_, User $to) use (&$link) {
            $link = $n->url($to);

            return str_contains($n->toMail($to)->subject, 'mot de passe');
        });
        parse_str((string) parse_url($link, PHP_URL_FRAGMENT), $data);
        $new = ['password' => 'un nouveau mot de passe'];
        $this->api('POST', '/auth/password/reset', ['token' => 'faux'] + $data + $new)->assertStatus(422);
        $this->api('POST', '/auth/password/reset', ['password' => 'court'] + $data)->assertStatus(422);
        $this->api('POST', '/auth/password/reset', $data + $new)->assertNoContent();
        $this->api('POST', '/auth/password/reset', $data + $new)->assertStatus(422);

        $this->api('GET', '/me', token: $token)->assertStatus(401);
        $this->api('POST', '/auth/token', $this->credentials($agent))->assertStatus(401);
        $this->api('POST', '/auth/token', $this->credentials($agent, password: $new['password']))->assertOk();
    }

    public function test_changer_son_mot_de_passe_deconnecte_les_autres_appareils(): void
    {
        $agent = $this->user($this->cousp, ['field_agent'], twoFactor: false);
        [$here, $elsewhere] = [$this->tokenFor($agent, $this->cousp), $this->tokenFor($agent, $this->cousp)];
        $this->api('PUT', '/me/password', ['current_password' => 'faux', 'password' => 'un nouveau mot de passe'], $here)->assertStatus(422);
        $this->api('PUT', '/me/password', ['current_password' => self::PASSWORD, 'password' => 'un nouveau mot de passe'], $here)->assertNoContent();
        $this->api('GET', '/me', token: $here)->assertOk();
        $this->api('GET', '/me', token: $elsewhere)->assertStatus(401);
    }

    public function test_session_du_navigateur(): void
    {
        $agent = $this->user($this->cousp, ['field_agent'], twoFactor: false);
        $credentials = ['email' => $agent->email, 'password' => self::PASSWORD];
        $this->api('POST', '/auth/session', $credentials)->assertStatus(403);   // hors du site web

        $this->withHeader('Origin', 'http://localhost');
        $this->api('POST', '/auth/session', $credentials)->assertOk()->assertJsonPath('id', $agent->id);
        $this->api('GET', '/me')->assertOk();
        $this->api('PUT', '/me/password', ['current_password' => self::PASSWORD, 'password' => 'un nouveau mot de passe'])->assertNoContent();
        $this->api('GET', '/me')->assertOk();
        $agent->refresh()->forceFill(['password' => 'changé depuis un autre poste'])->save();
        $this->api('GET', '/me')->assertStatus(401);
    }

    public function test_changer_d_organisation(): void
    {
        $agent = $this->user($this->cousp, ['field_agent'], twoFactor: false);
        $this->join($agent, $this->partner, ['observer']);
        $other = $this->organization('AUTRE');
        $token = $this->tokenFor($agent, $this->cousp);
        $this->api('PUT', '/me/active-organization', ['organization_id' => $other->id], $token)->assertNotFound();
        $this->api('PUT', '/me/active-organization', ['organization_id' => $this->partner->id], $token)->assertOk()
            ->assertJsonPath('permissions', ['dashboard.view', 'reports.view'])->assertJsonCount(2, 'organizations');
        $this->api('GET', '/me', token: $token)->assertJsonPath('active_organization.code', 'PARTA');
    }

    public function test_modifier_son_profil_sans_toucher_a_ses_droits(): void
    {
        $agent = $this->user($this->cousp, ['field_agent'], twoFactor: false);
        $this->api('PATCH', '/me', ['phone' => '+243 900 000 000', 'language' => 'en', 'availability' => 'unavailable', 'is_super_admin' => true],
            $token = $this->tokenFor($agent, $this->cousp))->assertOk()->assertJsonPath('availability', 'unavailable');
        $this->assertFalse($agent->fresh()?->is_super_admin);
        $this->api('GET', '/users', token: $token)->assertStatus(403)->assertJsonPath('title', 'Action not allowed');
    }

    public function test_installation(): void
    {
        $this->artisan('syco:install', ['email' => 'a@example.org', 'first_name' => 'A', 'last_name' => 'B'])->assertFailed();
        DB::connection('owner')->unprepared("DELETE FROM organizations WHERE kind = 'coordinator'");
        $this->artisan('syco:install', ['email' => 'Chef@example.org', 'first_name' => 'A', 'last_name' => 'B'])->assertSuccessful()
            ->expectsOutputToContain('mot-de-passe#email=chef%40example.org&token=');
        $chef = User::query()->where('email', 'chef@example.org')->sole();
        $this->assertTrue($chef->is_super_admin);
        $this->artisan('syco:reset-two-factor', ['email' => 'chef@example.org'])
            ->expectsConfirmation('Retirer le second facteur de chef@example.org et déconnecter ses appareils ?', 'yes')->assertSuccessful();
    }
}
