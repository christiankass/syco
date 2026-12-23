<?php

namespace Tests\Feature;

use App\Events\Signal;
use App\Jobs\CloseConnections;
use App\Models\Organization;
use App\Models\User;
use App\Services\Conversations;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

class ConversationTest extends TestCase
{
    /** @var array<string, User> */
    private array $people = [];

    /** @var array<string, string> */
    private array $tokens = [];

    protected function setUp(): void
    {
        parent::setUp();
        Event::fake([Signal::class]);
        $this->agree();
        foreach ([['grace', 'field_agent', $this->cousp], ['joel', 'team_leader', $this->cousp], ['alice', 'coordinator', $this->cousp], ['paul', 'partner_admin', $this->partner]] as [$name, $role, $organization]) {
            $this->arrive($name, $role, $organization);
        }
    }

    private function arrive(string $name, string $role, Organization $organization): void
    {
        $this->people[$name] = $user = $this->user($organization, [$role]);
        DB::connection('owner')->table('users')->where('id', $user->id)->update(['first_name' => ucfirst($name), 'last_name' => 'Essai']);
        $this->tokens[$name] = $this->tokenFor($user, $organization);
    }

    /** @param array<string, mixed> $extra */
    private function agree(array $extra = []): void
    {
        DB::connection('owner')->table('partnerships')->delete();
        DB::connection('owner')->table('partnerships')->insert($extra + ['id' => (string) Str::uuid7(), 'coordinator_organization_id' => $this->cousp->id, 'partner_organization_id' => $this->partner->id,
            'allow_messaging' => true, 'share_reports' => true, 'starts_on' => '2026-01-01', 'approved_by' => User::query()->value('id') ?? $this->user($this->cousp, ['cousp_admin'])->id]);
    }

    /** @param array<string, mixed>|null $body */
    private function as(string $name, string $method, string $path, ?array $body = null): TestResponse
    {
        return $this->api($method, $path, $body, $this->tokens[$name], ['Idempotency-Key' => (string) Str::uuid(), 'X-Device-Id' => 'essai']);
    }

    private function direct(string $from, string $to): string
    {
        return $this->as($from, 'POST', '/conversations', ['id' => (string) Str::uuid(), 'type' => 'direct', 'member_ids' => [$this->people[$to]->id]])->assertSuccessful()->json('id');
    }

    /** @param list<string> $members */
    private function group(string $from, array $members): TestResponse
    {
        return $this->as($from, 'POST', '/conversations', ['id' => (string) Str::uuid(), 'type' => 'group', 'name' => 'Réponse rapide', 'member_ids' => array_map(fn ($name) => $this->people[$name]->id, $members)]);
    }

    /** @param array<string, mixed> $extra */
    private function say(string $name, string $conversation, string $text, array $extra = []): TestResponse
    {
        return $this->as($name, 'POST', "/conversations/$conversation/messages", $extra + ['id' => (string) Str::uuid(), 'body' => $text]);
    }

    /** @return list<string> */
    private function told(string $event): array
    {
        $signal = Event::dispatched(Signal::class, fn (Signal $s) => $s->name === $event)->last()[0] ?? null;

        return array_map(fn ($person) => (string) array_search($person[0], array_map(fn (User $u) => $u->id, $this->people), true), $signal->people ?? []);
    }

    public function test_conversation_privee(): void
    {
        $id = $this->direct('grace', 'joel');
        $this->assertSame($id, $this->direct('joel', 'grace'));   // une seule entre deux personnes
        $first = (string) Str::uuid();
        $this->say('grace', $id, 'Bonjour', ['id' => $first])->assertCreated()->assertJsonPath('seq', 1);
        $this->say('grace', $id, 'Bonjour', ['id' => $first])->assertOk()->assertJsonPath('seq', 1);   // renvoi
        $this->assertEqualsCanonicalizing(['grace', 'joel'], $this->told('message.created'));
        $this->say('joel', $id, 'Reçu', ['reply_to_id' => $first])->assertCreated()->assertJsonPath('seq', 2)->assertJsonPath('reply_to.body', 'Bonjour')->assertJsonPath('reply_to.sender.name', 'Grace Essai');

        $this->as('grace', 'GET', '/conversations')->assertJsonPath('data.0.name', 'Joel Essai')->assertJsonPath('data.0.unread_count', 1)
            ->assertJsonPath('data.0.last_message.body', 'Reçu')->assertJsonPath('data.0.can_write', true)->assertJsonPath('data.0.person.is_online', false);
        $this->as('grace', 'PUT', "/conversations/$id/receipts", ['last_delivered_seq' => 99, 'last_read_seq' => 2])->assertNoContent();
        $this->as('grace', 'PUT', "/conversations/$id/receipts", ['last_delivered_seq' => 1, 'last_read_seq' => 0])->assertNoContent();   // ne recule pas
        $this->as('joel', 'GET', "/conversations/$id")->assertJsonPath('members.0.person.name', 'Grace Essai')->assertJsonPath('members.0.last_read_seq', 2)->assertJsonPath('members.0.last_delivered_seq', 2);

        $this->as('alice', 'GET', "/conversations/$id")->assertNotFound();
        $this->as('alice', 'GET', "/conversations/$id/messages")->assertNotFound();
        $this->say('alice', $id, 'Intrus')->assertNotFound();
        $this->as('grace', 'PATCH', "/conversations/$id", ['name' => 'Non'])->assertForbidden();
        $this->as('grace', 'DELETE', "/conversations/$id/members/{$this->people['joel']->id}")->assertForbidden();
        $this->as('grace', 'POST', '/conversations', ['id' => (string) Str::uuid(), 'type' => 'direct', 'member_ids' => [$this->people['joel']->id, $this->people['alice']->id]])
            ->assertStatus(409)->assertJsonPath('code', 'DIRECT_TWO_MEMBERS');
    }

    public function test_historique_et_recherche(): void
    {
        $id = $this->direct('grace', 'joel');
        foreach (['Un', 'Deux', 'Les échantillons sont prêts', 'Quatre'] as $text) {
            $this->say('grace', $id, $text)->assertCreated();
        }
        $seqs = fn (string $query) => array_column($this->as('joel', 'GET', "/conversations/$id/messages?$query")->assertOk()->json('data'), 'seq');
        $this->assertSame([3, 4], $seqs('limit=2'));
        $this->assertSame([1, 2], $seqs('before_seq=3'));
        $this->assertSame([3, 4], $seqs('after_seq=2'));
        $this->assertSame([3], $seqs('q=echantillon') ?: $seqs('q='.urlencode('échantillon')));
        $this->assertSame([], $seqs('q='.urlencode('100%')));
        $this->as('joel', 'GET', "/conversations/$id/messages?before_seq=2&after_seq=1")->assertStatus(422);
        $this->say('grace', $id, '   ')->assertStatus(422);
        $this->say('grace', $id, 'x', ['reply_to_id' => (string) Str::uuid()])->assertStatus(422);
    }

    public function test_messages_urgents(): void
    {
        $id = $this->direct('grace', 'joel');
        $this->say('grace', $id, 'Alerte', ['priority' => 'urgent'])->assertForbidden();
        $this->say('grace', $id, 'À lire', ['priority' => 'important'])->assertCreated();
        $this->say('joel', $id, 'Alerte', ['priority' => 'critical'])->assertCreated()->assertJsonPath('priority', 'critical');
    }

    public function test_groupes(): void
    {
        $this->group('grace', ['joel'])->assertForbidden();
        $this->group('joel', ['grace', 'paul'])->assertForbidden();   // entre organisations : réservé
        $id = $this->group('joel', ['grace'])->assertCreated()->assertJsonPath('role', 'admin')->assertJsonPath('is_cross_organization', false)->json('id');
        $path = fn (string $name) => "/conversations/$id/members/{$this->people[$name]->id}";
        $this->say('joel', $id, 'Avant')->assertCreated();

        $this->as('grace', 'PUT', $path('alice'), ['role' => 'member'])->assertForbidden();
        $this->as('joel', 'PUT', $path('paul'), ['role' => 'member'])->assertForbidden();
        $this->as('joel', 'PUT', $path('alice'), ['role' => 'member'])->assertOk()->assertJsonPath('person.name', 'Alice Essai')->assertJsonPath('last_read_seq', 1);
        $this->as('joel', 'PATCH', "/conversations/$id", ['name' => 'Logistique'])->assertOk()->assertJsonPath('name', 'Logistique');
        $this->as('alice', 'GET', '/conversations')->assertJsonPath('data.0.unread_count', 0);

        $this->as('joel', 'DELETE', $path('alice'))->assertNoContent();
        $this->assertEqualsCanonicalizing(['joel', 'grace', 'alice'], $this->told('conversation.updated'));
        $this->as('alice', 'GET', "/conversations/$id")->assertNotFound();
        $this->say('joel', $id, 'Sans Alice')->assertCreated();
        $this->assertEqualsCanonicalizing(['joel', 'grace'], $this->told('message.created'));

        // Le dernier administrateur part : le plus ancien membre le devient
        $this->as('joel', 'DELETE', $path('joel'))->assertNoContent();
        $this->as('joel', 'GET', "/conversations/$id")->assertNotFound();
        $this->as('grace', 'GET', "/conversations/$id")->assertJsonPath('role', 'admin')->assertJsonCount(1, 'members');
        $this->as('grace', 'PUT', $path('joel'), ['role' => 'member'])->assertOk();   // revient
    }

    public function test_entre_organisations(): void
    {
        $names = fn (string $who, string $q) => array_column($this->as($who, 'GET', "/directory?q=$q")->assertOk()->json('data'), 'name');
        $this->assertSame(['Alice Essai', 'Joel Essai', 'Paul Essai'], $names('grace', 'essai'));
        $this->arrive('zoe', 'field_agent', $this->organization('PARTB'));
        $this->assertNotContains('Zoe Essai', $names('grace', 'zoe'));
        $this->assertNotContains('Zoe Essai', $names('paul', 'zoe'));
        $this->as('grace', 'POST', '/conversations', ['id' => (string) Str::uuid(), 'type' => 'direct', 'member_ids' => [$this->people['zoe']->id]])->assertStatus(422);

        $direct = $this->direct('paul', 'grace');
        $group = $this->group('alice', ['grace', 'paul'])->assertCreated()->assertJsonPath('is_cross_organization', true)->json('id');
        $this->say('paul', $direct, 'Bonjour')->assertCreated();
        $this->say('paul', $group, 'Bonjour')->assertCreated();

        $this->agree(['ends_on' => '2026-02-01']);
        $this->say('paul', $direct, 'Encore')->assertStatus(409)->assertJsonPath('code', 'PARTNERSHIP_REQUIRED');
        $this->say('grace', $direct, 'Encore')->assertStatus(409);
        $this->say('paul', $group, 'Encore')->assertStatus(409);
        $this->as('grace', 'GET', "/conversations/$direct")->assertOk()->assertJsonPath('can_write', false);   // l'historique reste
        $this->assertSame([], $names('paul', 'grace'));

        DB::setDefaultConnection('owner');   // comme le compte des tâches
        DB::statement('SET row_security = off');
        app(Conversations::class)->releaseFormerPartners();
        DB::setDefaultConnection('app');
        $this->as('paul', 'GET', "/conversations/$group")->assertNotFound();
        $this->say('alice', $group, 'Entre nous')->assertCreated();
    }

    public function test_fichiers(): void
    {
        Storage::fake('media');
        $id = $this->direct('grace', 'joel');
        $media = (string) Str::uuid();
        DB::connection('owner')->table('media_files')->insert(['id' => $media, 'owner_id' => $this->people['grace']->id, 'organization_id' => $this->cousp->id, 'kind' => 'audio', 'original_name' => 'voix.m4a',
            'mime_type' => 'audio/mp4', 'byte_size' => 4, 'received_bytes' => 2, 'sha256' => str_repeat('a', 64), 'upload_status' => 'uploading']);
        $send = fn (string $who) => $this->as($who, 'POST', "/conversations/$id/messages", ['id' => (string) Str::uuid(), 'media_ids' => [$media]]);
        $send('grace')->assertStatus(409)->assertJsonPath('code', 'MEDIA_NOT_READY');
        Storage::disk('media')->put('x', 'abcd');
        DB::connection('owner')->table('media_files')->update(['received_bytes' => 4, 'upload_status' => 'ready', 'storage_path' => 'x', 'verified_at' => now(), 'scan_status' => 'skipped']);
        $this->as('joel', 'GET', "/media/$media")->assertNotFound();
        $send('joel')->assertStatus(422);   // le fichier d'une autre personne
        $send('grace')->assertCreated()->assertJsonPath('media.0.original_name', 'voix.m4a')->assertJsonPath('body', '');
        $this->as('joel', 'GET', "/media/$media/content")->assertOk();
        $this->as('alice', 'GET', "/media/$media/content")->assertNotFound();
    }

    public function test_synchronisation_sourdine_et_compte_ferme(): void
    {
        $id = $this->direct('grace', 'joel');
        $cursor = $this->as('joel', 'GET', '/sync/bootstrap')->assertOk()->assertJsonPath('conversations.0.id', $id)->json('cursor');
        $this->say('grace', $id, 'Nouveau')->assertCreated();
        $this->as('joel', 'GET', '/sync/changes?cursor='.urlencode($cursor))->assertOk()->assertJsonPath('conversations.0.last_message.body', 'Nouveau');
        $this->as('joel', 'PUT', "/conversations/$id/mute", ['muted_until' => '2027-01-01T00:00:00Z'])->assertNoContent();
        $this->as('joel', 'GET', "/conversations/$id")->assertJsonPath('muted_until', '2027-01-01T00:00:00Z');

        DB::connection('owner')->table('organization_members')->where('user_id', $this->people['joel']->id)->update(['is_active' => false]);
        $this->say('grace', $id, 'Encore')->assertForbidden()->assertJsonPath('detail', 'Cette personne n\'a plus de compte actif.');
    }

    public function test_canal_temps_reel(): void
    {
        $body = fn (string $who, Organization $o) => ['socket_id' => '12.34', 'channel_name' => "presence-user.{$this->people[$who]->id}.$o->id"];
        $this->as('grace', 'POST', '/broadcasting/auth', $body('grace', $this->cousp))->assertForbidden();   // temps réel non réglé
        config(['broadcasting.default' => 'reverb', 'broadcasting.connections.reverb' => ['driver' => 'reverb', 'key' => 'k', 'secret' => 's', 'app_id' => 'a', 'options' => ['host' => '127.0.0.1', 'port' => 1, 'scheme' => 'http']]]);
        $this->as('grace', 'POST', '/broadcasting/auth', $body('grace', $this->cousp))->assertOk()->assertJsonPath('channel_data', json_encode(['user_id' => $this->people['grace']->id]));
        $this->as('grace', 'POST', '/broadcasting/auth', $body('joel', $this->cousp))->assertForbidden();
        $this->as('grace', 'POST', '/broadcasting/auth', $body('grace', $this->partner))->assertForbidden();
        $this->as('grace', 'GET', '/directory?q=joel')->assertOk()->assertJsonPath('data.0.is_online', false);   // serveur injoignable

        Queue::fake();
        $device = $this->as('grace', 'GET', '/me/devices')->json('data.0.id') ?? $this->as('grace', 'GET', '/me/devices')->json('0.id');
        $this->as('grace', 'DELETE', "/me/devices/$device")->assertNoContent();
        Queue::assertPushed(CloseConnections::class);
    }

    // ── Notifications

    /** @return list<array<string, mixed>> */
    private function inbox(string $name): array
    {
        return $this->as($name, 'GET', '/notifications?unread=true')->assertOk()->json('data');
    }

    public function test_notifications_de_messages(): void
    {
        $group = $this->group('joel', ['grace', 'alice'])->json('id');
        $this->say('joel', $group, 'Texte confidentiel')->assertCreated();
        $this->say('joel', $group, 'Suite')->assertCreated();
        $this->assertCount(1, $this->inbox('grace'));   // une seule par conversation
        $this->assertSame([], $this->inbox('joel'));
        $this->assertSame(['Nouveau message', 'Joel Essai, Réponse rapide', $group], [$this->inbox('grace')[0]['title'], $this->inbox('grace')[0]['body'], $this->inbox('grace')[0]['entity_id']]);
        $this->assertStringNotContainsString('confidentiel', DB::connection('owner')->table('notifications')->pluck('data')->implode(''));

        $this->as('grace', 'PUT', "/conversations/$group/receipts", ['last_delivered_seq' => 2, 'last_read_seq' => 2])->assertNoContent();
        $this->assertSame([], $this->inbox('grace'));
        $this->assertCount(1, $this->inbox('alice'));

        $this->as('grace', 'PUT', "/conversations/$group/mute", ['muted_until' => now()->addDay()->toIso8601ZuluString()])->assertSuccessful();
        $this->say('joel', $group, 'En sourdine')->assertCreated();
        $this->assertSame([], $this->inbox('grace'));
        $this->say('joel', $group, 'Vite', ['priority' => 'urgent'])->assertCreated();
        $this->say('joel', $group, 'Merci')->assertCreated();
        $this->assertSame(['Message urgent', 'urgent'], [$this->inbox('grace')[0]['title'], $this->inbox('grace')[0]['priority']]);
        $this->assertSame('urgent', $this->inbox('alice')[0]['priority']);   // la notification déjà là monte de niveau
    }

    public function test_alerter_les_telephones(): void
    {
        openssl_pkey_export(openssl_pkey_new(['private_key_type' => OPENSSL_KEYTYPE_RSA, 'private_key_bits' => 2048]), $rsa);
        openssl_pkey_export(openssl_pkey_new(['private_key_type' => OPENSSL_KEYTYPE_EC, 'curve_name' => 'prime256v1']), $ec);
        file_put_contents($google = (string) tempnam(sys_get_temp_dir(), 'fcm'), json_encode(['project_id' => 'essai', 'client_email' => 'serveur@example.org', 'private_key' => $rsa]));
        file_put_contents($apple = (string) tempnam(sys_get_temp_dir(), 'apns'), $ec);
        config(['syco.push' => ['firebase_credentials' => $google, 'apns' => ['key' => $apple, 'key_id' => 'CLE', 'team_id' => 'EQUIPE', 'topic' => 'cd.cousp.syco', 'host' => 'api.push.apple.com']]]);
        $gone = false;
        Http::preventStrayRequests();
        Http::fake(['oauth2.googleapis.com/*' => Http::response(['access_token' => 'acces']), 'api.push.apple.com/*' => Http::response(),
            'fcm.googleapis.com/*' => function () use (&$gone) {
                return $gone ? Http::response(['error' => ['status' => 'NOT_FOUND', 'details' => [['errorCode' => 'UNREGISTERED']]]], 404) : Http::response(['name' => 'ok']);
            }]);
        $owner = DB::connection('owner');
        $device = fn (string $name) => $owner->table('devices')->where('user_id', $this->people[$name]->id);
        $this->tokenFor($this->people['grace'], $this->cousp);   // second téléphone
        [$android, $iphone] = $device('grace')->pluck('id')->all();
        $device('grace')->where('id', $iphone)->update(['platform' => 'ios']);
        $this->as('grace', 'PUT', "/me/devices/$android", ['push_token' => 'jeton-android'])->assertOk();
        $this->as('grace', 'PUT', "/me/devices/$iphone", ['push_token' => 'jeton-iphone'])->assertOk();

        $id = $this->direct('joel', 'grace');
        $this->say('joel', $id, 'Texte confidentiel', ['priority' => 'urgent'])->assertCreated();
        $sent = fn (string $host) => Http::recorded(fn ($r) => str_contains($r->url(), $host))->map(fn ($pair) => $pair[0])->values();
        $this->assertCount(1, $sent('fcm.googleapis.com'));
        $message = $sent('fcm.googleapis.com')[0]->data()['message'];
        $this->assertSame(['jeton-android', 'Message urgent', 'urgent', $id], [$message['token'], $message['android']['notification']['title'], $message['android']['notification']['channel_id'], $message['android']['notification']['tag']]);
        $this->assertSame('jeton-iphone', basename($sent('api.push.apple.com')[0]->url()));
        $this->assertSame('Message urgent', $sent('api.push.apple.com')[0]->data()['aps']['alert']['title']);
        Http::recorded()->each(function ($pair) {
            foreach (['confidentiel', 'Joel', 'Essai'] as $private) {
                $this->assertStringNotContainsString($private, $pair[0]->body());
            }
        });

        $this->say('joel', $id, 'Suite')->assertCreated();
        $this->assertCount(1, $sent('fcm.googleapis.com'));   // moins de deux minutes après

        $this->as('grace', 'DELETE', "/me/devices/$iphone")->assertNoContent();
        $gone = true;
        $this->say('joel', $id, 'Encore', ['priority' => 'urgent'])->assertCreated();
        $this->assertCount(1, $sent('api.push.apple.com'));
        $this->assertNull($device('grace')->where('id', $android)->value('push_token'));   // jeton mort oublié

        // Même jeton après une réinstallation, ou avec un autre compte
        $this->as('grace', 'PUT', "/me/devices/$android", ['push_token' => 'jeton-android'])->assertOk();
        $this->as('joel', 'PUT', '/me/devices/'.$device('joel')->value('id'), ['push_token' => 'jeton-android'])->assertOk();
        $this->assertNull($device('grace')->where('id', $android)->value('push_token'));
    }
}
