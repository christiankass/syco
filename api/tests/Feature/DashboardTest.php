<?php

namespace Tests\Feature;

use App\Jobs\BuildExport;
use App\Services\Exports;
use App\Services\Reports;
use Closure;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;
use Tests\WritesReports;
use ZipArchive;

class DashboardTest extends TestCase
{
    use WritesReports;

    /** Comme le compte des tâches, qui ignore l'isolation. */
    private function asWorker(Closure $action): void
    {
        DB::setDefaultConnection('owner');
        DB::statement('SET row_security = off');
        $action();
        DB::setDefaultConnection('app');
    }

    private function share(): void
    {
        $this->owner('partnerships')->insert(['id' => (string) Str::uuid(), 'coordinator_organization_id' => $this->cousp->id, 'partner_organization_id' => $this->partner->id,
            'share_reports' => true, 'allow_messaging' => false, 'starts_on' => '2026-01-01']);
    }

    /** @return array<string, mixed> */
    private function dashboard(string $token, string $query = ''): array
    {
        return $this->api('GET', '/dashboard?from='.self::DAY.'&to='.self::DAY.$query, token: $token)->assertOk()->json();
    }

    /**
     * Demande un export et renvoie le contenu du fichier.
     *
     * @param  array<string, mixed>  $body
     */
    private function export(array $body, string $token): string
    {
        $id = $this->api('POST', '/exports', $body, $token)->assertStatus(202)->json('id');
        $url = $this->api('GET', "/exports/$id", token: $token)->assertOk()->assertJsonPath('status', 'ready')->json('download_url');

        return $this->get($url)->assertOk()->streamedContent();
    }

    /** @return list<string> contenu XML des feuilles */
    private function sheets(string $xlsx): array
    {
        file_put_contents($path = (string) tempnam(sys_get_temp_dir(), 'essai'), $xlsx);
        $zip = new ZipArchive;
        $this->assertTrue($zip->open($path));
        for ($i = 1, $sheets = []; ($xml = $zip->getFromName("xl/worksheets/sheet$i.xml")) !== false; $i++) {
            $this->assertNotFalse(simplexml_load_string($xml));
            $sheets[] = $xml;
        }
        $zip->close();
        unlink($path);

        return $sheets;
    }

    public function test_indicateurs_et_portee(): void
    {
        $id = $this->submitted();
        $data = $this->dashboard($this->managerToken);
        $this->assertSame(['expected' => 2, 'submitted' => 1, 'pending' => 1, 'validated' => 0, 'correction_requested' => 0, 'rejected' => 0, 'missing' => 1], $data['totals']);
        $this->assertSame([null, null, 2], [$data['users'], $data['partner_organizations'], $data['active_agents']]);   // portée d'une direction
        $this->assertSame([['date' => self::DAY, 'counts' => $data['totals']]], $data['by_day']);
        $this->assertSame([['department' => ['id' => $this->service, 'name' => 'Alerte précoce'], 'counts' => $data['totals']]], $data['by_department']);
        $this->assertSame([['zone' => null, 'submitted' => 1]], $data['by_zone']);
        $this->assertSame([$id], array_column($data['oldest_pending'], 'id'));
        $this->assertSame([['Surveillance 2', 1]], array_map(fn (array $t) => [$t['team']['name'], $t['missing']], $data['teams_to_remind']));
        $this->assertNotNull($data['teams_to_remind'][0]['last_submitted_at']);

        $this->review($id, 'return', 2, $this->leaderToken, ['comment' => 'Préciser le lieu'])->assertOk();
        $data = $this->dashboard($this->managerToken);
        $this->assertSame([0, 1], [$data['totals']['pending'], $data['totals']['correction_requested']]);
        $this->assertSame(1, $data['by_organization'][0]['corrected']);

        $this->assertSame(0, $this->dashboard($this->managerToken, '&author_id='.$this->leader->id)['totals']['submitted']);
        $other = $this->tokenFor($this->user($this->cousp, [['service_manager', $this->department($this->cousp, 'Logistique')]]), $this->cousp);
        $data = $this->dashboard($other);
        $this->assertSame([0, 0, []], [$data['totals']['expected'], $data['totals']['submitted'], $data['oldest_pending']]);
        $this->api('GET', '/dashboard', token: $this->agentToken)->assertStatus(403);
        $this->api('GET', '/dashboard?from=2025-01-01&to=2026-12-01', token: $this->managerToken)->assertStatus(422);
        // Un jour à venir n'est pas en retard
        $this->assertSame($this->cousp->today(), $this->api('GET', '/dashboard?to=2027-06-01', token: $this->managerToken)->json('to'));
    }

    public function test_indicateurs_des_partenaires(): void
    {
        $author = $this->user($this->partner, ['field_agent']);
        $this->assign($author, $this->partner, $terrain = $this->department($this->partner, 'Terrain'), $this->team($this->partner, $terrain, 'Équipe Nord'));
        $this->submitted($this->tokenFor($author, $this->partner));
        $coordinator = $this->tokenFor($this->user($this->cousp, ['coordinator']), $this->cousp);
        $this->assertSame([2, 0], array_values(array_intersect_key($this->dashboard($coordinator, '&include_partners=true')['totals'], ['expected' => 1, 'submitted' => 1])));   // sans accord
        $this->share();
        $this->assertSame(2, $this->dashboard($coordinator)['totals']['expected']);
        $data = $this->dashboard($coordinator, '&include_partners=true');
        $this->assertSame([3, 1, 2], [$data['totals']['expected'], $data['totals']['submitted'], $data['totals']['missing']]);
        $this->assertSame([5, 1], [$data['users'], $data['partner_organizations']]);
        $this->assertSame(['Organisation COUSP' => 0, 'Organisation PARTA' => 1], array_column(array_map(fn (array $o) => [$o['organization']['name'], $o['counts']['submitted']], $data['by_organization']), 1, 0));
        $this->assertStringNotContainsString('Terrain', (string) json_encode($data['by_department']));
        $this->assertStringNotContainsString('Équipe Nord', (string) json_encode($data['teams_to_remind'], JSON_UNESCAPED_UNICODE));
        $this->assertSame(1, $this->dashboard($coordinator, '&include_partners=true&organization_id='.$this->partner->id)['totals']['expected']);
    }

    public function test_exports(): void
    {
        Storage::fake('media');
        $id = $this->submitted(extra: ['mission_title' => '=1+1', 'sections' => [$this->section('objective', 'Visite <b>& contrôle'), $this->section('activities'), $this->section('results')]]);
        $reference = $this->owner('daily_reports')->value('reference');
        $this->review($id, 'approve', 2, $this->leaderToken, ['comment' => 'Complet'])->assertOk();

        $pdf = $this->export(['kind' => 'report', 'format' => 'pdf', 'report_id' => $id], $this->managerToken);
        $this->assertStringStartsWith('%PDF-', $pdf);
        $this->assertSame(3, count($this->sheets($this->export(['kind' => 'report', 'format' => 'xlsx', 'report_id' => $id], $this->managerToken))));

        [$list] = $this->sheets($this->export(['kind' => 'report_list', 'format' => 'xlsx', 'filters' => ['status' => 'validated,rejected', 'from' => self::DAY]], $this->managerToken));
        foreach ([$reference, '=1+1', 'Visite &lt;b&gt;&amp; contrôle', 'Validé'] as $text) {
            $this->assertStringContainsString(">$text</t>", $list);
        }
        $this->assertStringNotContainsString('<f>', $list);   // jamais une formule
        $this->assertStringNotContainsString($reference, $this->sheets($this->export(['kind' => 'report_list', 'format' => 'xlsx', 'filters' => ['status' => 'rejected']], $this->managerToken))[0]);
        $this->assertStringStartsWith('%PDF-', $this->export(['kind' => 'report_list', 'format' => 'pdf'], $this->managerToken));
        $this->assertCount(5, $this->sheets($this->export(['kind' => 'statistics', 'format' => 'xlsx', 'filters' => ['from' => self::DAY, 'to' => self::DAY]], $this->managerToken)));
        $this->assertStringStartsWith('%PDF-', $this->export(['kind' => 'statistics', 'format' => 'pdf'], $this->managerToken));
        $this->assertSame(7, $this->audited('export.created'));
    }

    public function test_droits_des_exports(): void
    {
        Storage::fake('media');
        $id = $this->submitted();
        $this->api('POST', '/exports', ['kind' => 'report_list', 'format' => 'pdf'], $this->agentToken)->assertStatus(403);
        $this->api('POST', '/exports', ['kind' => 'audit_log', 'format' => 'pdf'], $this->managerToken)->assertStatus(403);
        $this->api('POST', '/exports', ['kind' => 'report', 'format' => 'pdf'], $this->managerToken)->assertStatus(422);
        $other = $this->tokenFor($this->user($this->cousp, [['service_manager', $this->department($this->cousp, 'Logistique')]]), $this->cousp);
        $this->api('POST', '/exports', ['kind' => 'report', 'format' => 'pdf', 'report_id' => $id], $other)->assertNotFound();
        $export = $this->api('POST', '/exports', ['kind' => 'report', 'format' => 'pdf', 'report_id' => $id], $this->managerToken)->json('id');
        $this->api('GET', "/exports/$export", token: $other)->assertNotFound();
        $admin = $this->tokenFor($this->user($this->cousp, ['cousp_admin']), $this->cousp);
        $this->assertStringContainsString('export.created', $this->sheets($this->export(['kind' => 'audit_log', 'format' => 'xlsx'], $admin))[0]);

        // Le droit retiré entre la demande et l'écriture arrête la tâche
        $this->owner('exports')->where('id', $export)->update(['status' => 'queued']);
        $this->owner('user_roles')->where('user_id', $this->manager->id)->delete();
        $job = new BuildExport($export, $this->manager->id, $this->cousp->id);
        $this->assertThrows(fn () => app()->call([$job, 'handle']));
        $job->failed();
        $this->assertSame('failed', $this->owner('exports')->where('id', $export)->value('status'));
    }

    public function test_effacement_et_archivage(): void
    {
        Storage::fake('media');
        $id = $this->submitted();
        $this->review($id, 'approve', 2, $this->leaderToken)->assertOk();
        $this->export(['kind' => 'report', 'format' => 'pdf', 'report_id' => $id], $this->managerToken);
        $this->asWorker(fn () => app(Exports::class)->prune());
        $this->assertCount(1, Storage::disk('media')->allFiles('exports'));
        $this->owner('exports')->update(['created_at' => now()->subHours(25)->toIso8601String()]);
        $this->asWorker(fn () => app(Exports::class)->prune());
        $this->assertCount(0, Storage::disk('media')->allFiles('exports'));

        $status = fn () => $this->owner('daily_reports')->value('status');
        $this->asWorker(fn () => app(Reports::class)->archive());   // aucun délai choisi
        $this->assertSame('validated', $status());
        $this->owner('organizations')->update(['settings' => json_encode(['archive_after_days' => 30])]);
        $this->asWorker(fn () => app(Reports::class)->archive());
        $this->assertSame('validated', $status());
        DB::connection('owner')->unprepared("ALTER TABLE daily_reports DISABLE TRIGGER daily_reports_guard; UPDATE daily_reports SET updated_at = now() - interval '31 days'; ALTER TABLE daily_reports ENABLE TRIGGER daily_reports_guard");
        $this->asWorker(fn () => app(Reports::class)->archive());
        $this->assertSame('archived', $status());
        $this->assertSame(1, $this->dashboard($this->managerToken)['totals']['validated']);
        $this->api('GET', '/reports?status=archived', token: $this->managerToken)->assertOk()->assertJsonCount(1, 'data');

        // Durée de conservation : rien sans choix de l'organisation, ni avant l'échéance
        $this->asWorker(fn () => app(Reports::class)->purge());
        $this->owner('organizations')->update(['settings' => json_encode(['retention_years' => 5])]);
        $this->asWorker(fn () => app(Reports::class)->purge());
        $this->assertSame(1, $this->owner('daily_reports')->count());
        DB::connection('owner')->unprepared("ALTER TABLE daily_reports DISABLE TRIGGER USER; UPDATE daily_reports SET report_date = report_date - interval '6 years'; ALTER TABLE daily_reports ENABLE TRIGGER USER");
        $this->assertThrows(fn () => $this->owner('daily_reports')->delete(), QueryException::class);   // le compte seul ne suffit pas
        $this->asWorker(fn () => app(Reports::class)->purge());
        $this->assertSame([0, 0, 1], [$this->owner('daily_reports')->count(), $this->owner('report_sections')->count(), $this->audited('report.purged')]);
    }
}
