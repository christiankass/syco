<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\MediaFiles;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\OpenApi;
use Tests\TestCase;

class MediaTest extends TestCase
{
    private string $service;

    private User $agent;

    private string $agentToken;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('media');
        config(['syco.media.incoming' => storage_path('framework/testing/incoming')]);
        File::deleteDirectory(MediaFiles::incoming(''));
        $owner = DB::connection('owner');
        $owner->table('departments')->insert(['id' => $this->service = (string) Str::uuid(), 'organization_id' => $this->cousp->id, 'type' => 'service', 'name' => 'Alerte précoce']);
        $this->agent = $this->user($this->cousp, ['field_agent']);
        $owner->table('user_assignments')->insert(['organization_id' => $this->cousp->id, 'user_id' => $this->agent->id, 'department_id' => $this->service, 'starts_on' => '2026-01-01']);
        $this->agentToken = $this->tokenFor($this->agent, $this->cousp);
    }

    private function photo(int $width = 1200, int $height = 800): string
    {
        $image = imagecreatetruecolor($width, $height);
        ob_start();
        imagejpeg($image);

        return (string) ob_get_clean();
    }

    /** @param array<string, mixed> $extra */
    private function declare(string $content, array $extra = [], ?string $token = null): TestResponse
    {
        return $this->api('POST', '/media', $extra + ['id' => (string) Str::uuid(), 'kind' => 'image', 'original_name' => 'Régistre du centre A.jpg', 'mime_type' => 'image/jpeg',
            'byte_size' => strlen($content), 'sha256' => hash('sha256', $content)], $token ?? $this->agentToken);
    }

    private function chunk(string $id, int $offset, string $bytes, ?string $token = null): TestResponse
    {
        app('auth')->forgetGuards();
        $response = $this->call('PATCH', "/api/v1/media/$id", server: $this->transformHeadersToServerVars(['Authorization' => 'Bearer '.($token ?? $this->agentToken),
            'Accept' => 'application/json', 'Content-Type' => 'application/offset+octet-stream', 'Upload-Offset' => (string) $offset]), content: $bytes);
        OpenApi::check('PATCH', "/media/$id", null, $response);

        return $response;
    }

    private function complete(string $id): TestResponse
    {
        return $this->api('POST', "/media/$id/complete", token: $this->agentToken, headers: ['Idempotency-Key' => (string) Str::uuid(), 'X-Device-Id' => 'essai']);
    }

    /** @param array<string, mixed> $extra */
    private function upload(string $content, array $extra = []): string
    {
        $id = $this->declare($content, $extra)->assertCreated()->json('id');
        $this->chunk($id, 0, $content)->assertOk();
        $this->complete($id)->assertStatus(202);

        return $id;
    }

    private function state(string $id): string
    {
        return $this->api('GET', "/media/$id", token: $this->agentToken)->assertOk()->json('upload_status');
    }

    private function report(string $media): string
    {
        $section = fn (string $key) => ['section_key' => $key, 'content' => ['type' => 'doc', 'content' => [['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => 'Texte']]]]]];
        $this->api('PUT', '/reports/'.($id = (string) Str::uuid()), ['base_version' => null, 'report_date' => '2026-12-21', 'mission_title' => 'Supervision',
            'template_id' => DB::connection('owner')->table('report_templates')->value('id'), 'sections' => array_map($section, ['objective', 'activities', 'results']),
            'attachments' => [['id' => (string) Str::uuid(), 'media_id' => $media, 'caption' => 'Registre']]],
            $this->agentToken, ['Idempotency-Key' => (string) Str::uuid(), 'X-Device-Id' => 'essai'])->assertCreated();

        return $id;
    }

    private function submit(string $report): TestResponse
    {
        return $this->api('POST', "/reports/$report/submit", ['version' => 1], $this->agentToken, ['Idempotency-Key' => (string) Str::uuid(), 'X-Device-Id' => 'essai']);
    }

    private function open(string $id, string $token, string $variant = 'original'): string
    {
        return $this->api('GET', "/media/$id/content?variant=$variant", token: $token)->assertOk()->json('url');
    }

    public function test_envoi_par_morceaux_avec_reprise(): void
    {
        $content = $this->photo();
        $half = intdiv(strlen($content), 2);
        $id = $this->declare($content)->assertCreated()->assertJsonPath('upload_status', 'pending')->json('id');
        $this->declare($content, ['id' => $id])->assertOk()->assertJsonPath('received_bytes', 0);
        $this->declare('autre', ['id' => $id])->assertStatus(409)->assertJsonPath('code', 'ALREADY_EXISTS');

        $this->chunk($id, 0, substr($content, 0, $half))->assertOk()->assertJsonPath('received_bytes', $half);
        $this->chunk($id, 0, substr($content, 0, $half))->assertStatus(409)->assertJsonPath('code', 'MEDIA_OFFSET_MISMATCH')->assertJsonPath('received_bytes', $half);
        $this->complete($id)->assertStatus(409)->assertJsonPath('code', 'MEDIA_INCOMPLETE');

        // Panne du serveur : le disque a moins que la base
        file_put_contents(MediaFiles::incoming($id), substr($content, 0, 100));
        $this->api('GET', "/media/$id", token: $this->agentToken)->assertJsonPath('received_bytes', 100);
        $this->chunk($id, 100, substr($content, 100).'trop')->assertStatus(413)->assertJsonPath('code', 'CHUNK_TOO_LARGE');
        $this->chunk($id, 100, substr($content, 100))->assertOk()->assertJsonPath('received_bytes', strlen($content));

        $this->complete($id)->assertStatus(202)->assertJsonPath('upload_status', 'verifying');
        $this->api('GET', "/media/$id", token: $this->agentToken)->assertJsonPath('upload_status', 'ready')->assertJsonPath('has_thumbnail', true);
        $this->complete($id)->assertStatus(202)->assertJsonPath('upload_status', 'ready');   // demande répétée
        $this->assertFileDoesNotExist(MediaFiles::incoming($id));
    }

    public function test_fichiers_refuses(): void
    {
        $this->declare('x', ['mime_type' => 'text/html', 'kind' => 'document'])->assertStatus(422)->assertJsonPath('errors.mime_type.0', 'Ce type de fichier n\'est pas accepté.');
        $this->declare('x', ['byte_size' => 26 * 1024 * 1024])->assertStatus(422)->assertJsonPath('errors.byte_size.0', 'Ce fichier dépasse la limite de 25 Mo.');

        $this->assertSame('rejected', $this->state($this->upload('<script>alert(1)</script>')));   // faux JPEG
        $this->assertSame('rejected', $this->state($altered = $this->upload($this->photo(), ['sha256' => str_repeat('a', 64)])));
        $this->chunk($altered, 0, 'x')->assertStatus(409)->assertJsonPath('code', 'MEDIA_REJECTED');
        $this->complete($altered)->assertStatus(409)->assertJsonPath('code', 'MEDIA_REJECTED');
        $this->api('GET', "/media/$altered/content", token: $this->agentToken)->assertStatus(409)->assertJsonPath('code', 'MEDIA_REJECTED');
        $this->assertSame([], Storage::disk('media')->allFiles());

        // Document Word dont l'archive ne commence pas par la pièce attendue
        $zip = new \ZipArchive;
        $zip->open($path = tempnam(sys_get_temp_dir(), 'docx'), \ZipArchive::OVERWRITE);
        $zip->addFromString('word/document.xml', '<w:document/>');
        $zip->close();
        $word = ['kind' => 'document', 'mime_type' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'original_name' => 'note.docx'];
        $this->assertSame('ready', $this->state($this->upload((string) file_get_contents($path), $word)));
        unlink($path);
        $this->assertSame('rejected', $this->state($this->upload('PK faux', $word)));

        $this->assertSame('ready', $this->state($this->upload("centre;cas\nA;3\n", ['kind' => 'document', 'mime_type' => 'text/csv', 'original_name' => 'cas.csv'])));
    }

    public function test_antivirus(): void
    {
        // Faux ClamAV : lit la commande et répond ce que le fichier demande
        $port = random_int(20000, 60000);
        $server = proc_open([PHP_BINARY, '-r', '$s = stream_socket_server("tcp://127.0.0.1:'.$port.'"); echo "ok\n"; while ($c = stream_socket_accept($s, 20)) { $d = "";
            while (! str_ends_with($d, "\0\0\0\0")) { $d .= fread($c, 8192); } fwrite($c, str_contains($d, "EICAR") ? "stream: Eicar FOUND\0" : "stream: OK\0"); fclose($c); }'], [1 => ['pipe', 'w']], $pipes);
        fgets($pipes[1]);
        config(['syco.media.antivirus' => "tcp://127.0.0.1:$port"]);
        $text = ['kind' => 'document', 'mime_type' => 'text/plain', 'original_name' => 'note.txt'];
        try {
            $this->assertSame('ready', $this->state($clean = $this->upload('Une note', $text)));
            $this->assertSame('rejected', $this->state($this->upload('EICAR', $text)));
            $this->assertSame('clean', DB::connection('owner')->table('media_files')->where('id', $clean)->value('scan_status'));
        } finally {
            proc_terminate($server);
        }
    }

    public function test_la_lecture_suit_le_rapport(): void
    {
        $content = $this->photo();
        $id = $this->declare($content)->json('id');
        $report = $this->report($id);
        $this->submit($report)->assertStatus(409)->assertJsonPath('code', 'REPORT_MEDIA_PENDING')->assertJsonPath('pending_media_ids', [$id]);
        $this->api('GET', "/media/$id/content", token: $this->agentToken)->assertStatus(409)->assertJsonPath('code', 'MEDIA_NOT_READY');
        $this->chunk($id, 0, $content)->assertOk();
        $this->complete($id)->assertStatus(202);

        $manager = $this->tokenFor($this->user($this->cousp, [['service_manager', $this->service]]), $this->cousp);
        $colleague = $this->tokenFor($this->user($this->cousp, ['field_agent']), $this->cousp);
        $partner = $this->tokenFor($this->user($this->partner, ['partner_admin']), $this->partner);
        $this->api('GET', "/media/$id", token: $manager)->assertNotFound();   // brouillon
        $this->submit($report)->assertOk()->assertJsonPath('attachments.0.media.upload_status', 'ready');
        $this->api('GET', "/media/$id", token: $colleague)->assertNotFound();
        $this->api('GET', "/media/$id/content", token: $partner)->assertNotFound();
        $this->chunk($id, 0, 'x', $manager)->assertNotFound();

        // Le PDF du rapport contient la photo
        $export = $this->api('POST', '/exports', ['kind' => 'report', 'format' => 'pdf', 'report_id' => $report], $manager)->assertStatus(202)->json('id');
        $this->flushHeaders();
        $this->assertStringContainsString('/Subtype /Image', $this->get($this->api('GET', "/exports/$export", token: $manager)->json('download_url'))->assertOk()->streamedContent());

        $url = $this->open($id, $manager);
        $this->flushHeaders();
        $full = $this->get($url)->assertOk()->assertHeader('Content-Type', 'image/jpeg')->assertHeader('X-Content-Type-Options', 'nosniff');
        $this->assertSame($content, $full->streamedContent());
        $part = $this->get($url, ['Range' => 'bytes=10-19'])->assertStatus(206)->assertHeader('Content-Range', 'bytes 10-19/'.strlen($content));
        $this->assertSame(substr($content, 10, 10), $part->streamedContent());
        $this->assertSame([480, 320], array_slice((array) getimagesizefromstring($this->get($this->open($id, $manager, 'thumbnail'))->streamedContent()), 0, 2));

        $this->flushHeaders();
        $this->get('/api/v1/files/faux')->assertNotFound();
        $this->travel(6)->minutes();
        $this->get($url)->assertNotFound();
    }

    public function test_un_partenaire_ne_partage_que_ses_rapports(): void
    {
        $id = $this->upload($this->photo());
        $this->submit($this->report($id))->assertOk();
        $partner = $this->tokenFor($this->user($this->partner, ['partner_admin']), $this->partner);
        $this->api('GET', "/media/$id", token: $partner)->assertNotFound();
        // Un fichier ne se joint pas au rapport d'une autre personne
        $other = $this->user($this->cousp, ['field_agent']);
        DB::connection('owner')->table('user_assignments')->insert(['organization_id' => $this->cousp->id, 'user_id' => $other->id, 'department_id' => $this->service, 'starts_on' => '2026-01-01']);
        $this->api('PUT', '/reports/'.Str::uuid(), ['base_version' => null, 'report_date' => '2026-12-21', 'mission_title' => 'Copie', 'sections' => [],
            'template_id' => DB::connection('owner')->table('report_templates')->value('id'), 'attachments' => [['id' => (string) Str::uuid(), 'media_id' => $id]]],
            $this->tokenFor($other, $this->cousp), ['Idempotency-Key' => (string) Str::uuid(), 'X-Device-Id' => 'essai'])->assertStatus(422);
    }

    public function test_les_fichiers_inutilises_sont_effaces(): void
    {
        $kept = $this->upload($this->photo());
        $this->report($kept);
        $unused = $this->upload($this->photo(100, 100));
        $recent = $this->upload($this->photo(50, 50));
        DB::connection('owner')->table('media_files')->whereIn('id', [$kept, $unused])->update(['created_at' => now()->subDays(8)]);

        DB::setDefaultConnection('owner');   // comme le compte des tâches, qui voit toutes les organisations
        DB::connection('owner')->statement('SET row_security = off');
        app(MediaFiles::class)->prune();
        DB::setDefaultConnection('app');

        $this->assertEqualsCanonicalizing([$kept, $recent], DB::connection('owner')->table('media_files')->pluck('id')->all());
        $this->assertCount(4, Storage::disk('media')->allFiles());
    }
}
