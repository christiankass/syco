<?php

namespace Tests;

use App\Models\Organization;
use App\Models\User;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;

/** Un service, son équipe, un agent, un chef d'équipe et un responsable, avec de quoi écrire des rapports. */
trait WritesReports
{
    protected const DAY = '2026-12-21';   // un lundi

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
}
