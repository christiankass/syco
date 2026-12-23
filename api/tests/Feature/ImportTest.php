<?php

namespace Tests\Feature;

use Illuminate\Mail\Transport\ArrayTransport;
use Illuminate\Notifications\ChannelManager;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Notification;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;
use Tests\WritesReports;

class ImportTest extends TestCase
{
    use WritesReports;

    private const TITLES = "Prénom;Nom;Postnom;Adresse électronique;Matricule;Rôle;Service;Équipe;Zone\n";

    private function import(string $content, bool $dryRun = false, ?string $token = null, string $path = '/users/import'): TestResponse
    {
        return $this->api('POST', $path, ['content' => $content, 'dry_run' => $dryRun], $token ?? $this->adminToken());
    }

    /** Le vrai envoi : une invitation ne part qu'une fois l'import enregistré. */
    private function mails(): int
    {
        $transport = Mail::mailer('array')->getSymfonyTransport();

        return $transport instanceof ArrayTransport ? $transport->messages()->count() : -1;
    }

    private function realNotifications(): void
    {
        Notification::swap(new ChannelManager($this->app));
    }

    private function adminToken(): string
    {
        static $tokens = [];

        return $tokens[$this->cousp->id] ??= $this->tokenFor($this->user($this->cousp, ['cousp_admin']), $this->cousp);
    }

    public function test_importer_des_comptes(): void
    {
        $this->realNotifications();
        DB::connection('owner')->table('geographic_zones')->insert(['id' => $this->team, 'zone_type' => 'province', 'code' => 'KN', 'name' => 'Kinshasa']);
        $list = "\u{FEFF}".self::TITLES."Jean;Ilunga;Kabeya;Jean@Example.org;M-1;Agent de terrain;alerte precoce;SURVEILLANCE 2;kn\r\n\r\nMarie;\"Mbala\nNgoy\";;marie@example.org;;chef d'équipe;;Surveillance 2;\r\nPaul;Kasongo;;paul@example.org;;Responsable de service;Direction des opérations;;\r\nRuth;Ngoy;;ruth@example.org;;;;;\n";
        $this->import($list, true)->assertOk()->assertJson(['rows' => 4, 'created' => 0, 'errors' => []]);
        $this->assertSame(0, $this->owner('users')->where('email', 'jean@example.org')->count());
        $this->assertSame(0, $this->mails());

        $this->import($list)->assertOk()->assertJson(['rows' => 4, 'created' => 4, 'errors' => []]);
        $this->assertSame(4, $this->mails());
        $of = fn (string $mail) => $this->owner('users')->where('email', $mail)->value('id');
        $jean = $this->owner('user_assignments')->where('user_id', $of('jean@example.org'))->first();
        $this->assertSame([$this->service, $this->team, $this->team, '{1,2,3,4,5}', $this->cousp->today()], [$jean->department_id, $jean->team_id, $jean->zone_id, $jean->reporting_weekdays, $jean->starts_on]);
        $role = fn (string $mail) => (array) $this->owner('user_roles as ur')->join('roles as r', 'r.id', '=', 'ur.role_id')->where('ur.user_id', $of($mail))->first(['r.code', 'ur.department_id', 'ur.team_id']);
        $this->assertSame(['code' => 'team_leader', 'department_id' => null, 'team_id' => $this->team], $role('marie@example.org'));
        $this->assertSame(['code' => 'service_manager', 'department_id' => $this->direction, 'team_id' => null], $role('paul@example.org'));
        $this->assertSame('{}', $this->owner('user_assignments')->where('user_id', $of('paul@example.org'))->value('reporting_weekdays'));
        $this->assertSame('field_agent', $role('ruth@example.org')['code']);
        $this->assertSame(0, $this->owner('user_assignments')->where('user_id', $of('ruth@example.org'))->count());
        $this->assertSame([1, 4], [$this->audited('user.imported'), $this->audited('user.created')]);
    }

    public function test_une_erreur_n_importe_rien(): void
    {
        $this->realNotifications();
        $list = self::TITLES."Jean;Ilunga;;jean@example.org;M-1;;;;\nMarie;Mbala;;jean@example.org;;;;;\nPaul;;;paul;;;;;\nRuth;Ngoy;;ruth@example.org;M-1;;;;\n"
            ."Alain;Ngoy;;alain@example.org;;Administrateur COUSP;;;\nLuc;Ngoy;;luc@example.org;;Chef d’équipe;;;\nEve;Ngoy;;eve@example.org;;;Inconnu;;\n";
        $errors = $this->import($list)->assertOk()->assertJson(['rows' => 7, 'created' => 0])->json('errors');
        $this->assertSame([[3, 'email'], [4, 'email'], [4, 'last_name'], [5, 'employee_number'], [6, 'role'], [7, 'team'], [8, 'department']], array_map(fn (array $e) => [$e['line'], $e['field']], $errors));
        $this->assertSame(0, $this->owner('users')->where('email', 'like', '%@example.org')->whereIn('first_name', ['Jean', 'Ruth'])->count());
        $this->assertSame(0, $this->mails());

        $this->import("Prénom;Nom\nJean;Ilunga")->assertStatus(422)->assertJsonPath('errors.content.0', 'La colonne « adresse electronique » est absente de la première ligne.');
        $this->import(self::TITLES)->assertStatus(422);
        $this->import("\x00\x01")->assertStatus(422);
        $this->import(self::TITLES.str_repeat("Jean;Ilunga;;jean@example.org;;;;;\n", 501))->assertStatus(422);
        $this->import($list, token: $this->managerToken)->assertStatus(403);
    }

    public function test_un_partenaire_n_importe_que_chez_lui(): void
    {
        $partner = $this->tokenFor($this->user($this->partner, ['partner_admin']), $this->partner);
        $this->import(self::TITLES.'Jean;Ilunga;;jean@example.org;;;Alerte précoce;;', token: $partner)->assertOk()->assertJsonPath('errors.0.field', 'department');
        $this->api('POST', '/users/import', ['content' => self::TITLES.'Jean;Ilunga;;jean@example.org;;;;;', 'dry_run' => false, 'organization_id' => $this->cousp->id], $partner)->assertStatus(403);
        // Un compte existant ne révèle pas son organisation
        $this->import(self::TITLES."Jean;Ilunga;;{$this->agent->email};;;;;", token: $partner)->assertOk()->assertJsonPath('errors.0.field', 'email');
        $this->import(self::TITLES.'Jean;Ilunga;;jean@example.org;;;;;', token: $partner)->assertOk()->assertJsonPath('created', 1);
        $this->assertSame($this->partner->id, $this->owner('organization_members as m')->join('users as u', 'u.id', '=', 'm.user_id')->where('u.email', 'jean@example.org')->value('m.organization_id'));
        $this->import("Code;Nom;Type\nKN;Kinshasa;province", token: $partner, path: '/zones/import')->assertStatus(403);
    }

    public function test_importer_des_zones(): void
    {
        $zones = fn (string $list, bool $dry = false) => $this->import($list, $dry, path: '/zones/import');
        $list = "Code,Nom,Type,Province\nKN-01,Zone A,Zone de santé,KN\nKN,Kinshasa,Province,\n";
        $zones($list, true)->assertOk()->assertJson(['created' => 2, 'updated' => 0]);
        $this->assertSame(0, $this->owner('geographic_zones')->count());
        $zones($list)->assertOk()->assertJson(['created' => 2, 'updated' => 0, 'errors' => []]);
        $zones("Code,Nom,Type,Province\nKN-01,Zone A bis,zone de sante,KN\n")->assertOk()->assertJson(['created' => 0, 'updated' => 1]);
        $this->assertSame(['Kinshasa', 'Zone A bis'], $this->owner('geographic_zones')->orderBy('code')->pluck('name')->all());
        $errors = $zones("Code,Nom,Type,Province\nKN,Kinshasa,zone de santé,KN\nX,,province,\nY,Zone,village,\nZ,Zone,zone de santé,?\nZ,Zone,zone de santé,KN\n")->assertOk()->json('errors');
        $this->assertSame([[2, 'type'], [2, 'parent'], [3, 'name'], [4, 'type'], [4, 'parent'], [5, 'parent'], [6, 'code'], [6, 'parent']], array_map(fn (array $e) => [$e['line'], $e['field']], $errors));
        $this->assertSame(2, $this->owner('geographic_zones')->count());
    }
}
