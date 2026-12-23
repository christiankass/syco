<?php

namespace App\Services;

use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/** Formes JSON des rapports. Les noms figés dans le rapport servent aussi pour les partenaires, dont les services sont cachés. */
class ReportPresenter
{
    /**
     * @param  list<string>  $ids
     * @return list<array<string, mixed>>
     */
    public function summaries(array $ids): array
    {
        $rows = $this->rows($ids);

        return array_values(array_filter(array_map(fn (string $id) => isset($rows[$id]) ? $this->summary($rows[$id]) : null, $ids)));
    }

    /** @return array<string, mixed> */
    public function full(string $id): array
    {
        return $this->fulls([$id])[0];
    }

    /**
     * @param  list<string>  $ids
     * @return list<array<string, mixed>>
     */
    public function fulls(array $ids): array
    {
        $rows = $this->rows($ids);
        $sections = DB::table('report_sections')->whereIn('report_id', $ids)->orderBy('position')
            ->get(['report_id', 'section_key', 'title', 'content'])->groupBy('report_id');
        $attachments = DB::table('report_attachments as a')->join('media_files as f', 'f.id', '=', 'a.media_file_id')
            ->whereIn('a.report_id', $ids)->orderBy('a.position')->orderBy('a.id')
            ->get(['a.report_id', 'a.id', 'a.media_file_id', 'a.section_key', 'a.caption', 'a.position', 'f.kind', 'f.original_name', 'f.mime_type',
                'f.byte_size', 'f.sha256', 'f.duration_ms', 'f.captured_at', 'f.received_bytes', 'f.upload_status', 'f.thumbnail_path'])->groupBy('report_id');

        $result = [];
        foreach ($ids as $id) {
            if ($r = $rows[$id] ?? null) {
                $result[] = $this->summary($r) + [
                    'template_id' => $r->template_id, 'location_name' => $r->location_name, 'status_reason' => $r->status_reason,
                    'sections' => ($sections[$id] ?? new Collection)->map(fn ($s) => [
                        'section_key' => $s->section_key, 'title' => $s->title, 'content' => json_decode($s->content),
                    ])->values()->all(),
                    'attachments' => ($attachments[$id] ?? new Collection)->map(fn ($a) => [
                        'id' => $a->id, 'media_id' => $a->media_file_id, 'section_key' => $a->section_key, 'caption' => $a->caption, 'position' => $a->position,
                        'media' => [
                            'id' => $a->media_file_id, 'kind' => $a->kind, 'original_name' => $a->original_name, 'mime_type' => $a->mime_type,
                            'byte_size' => $a->byte_size, 'sha256' => $a->sha256, 'duration_ms' => $a->duration_ms, 'captured_at' => Presenter::time($a->captured_at),
                            'received_bytes' => $a->received_bytes, 'upload_status' => $a->upload_status, 'has_thumbnail' => $a->thumbnail_path !== null,
                        ],
                    ])->values()->all(),
                ];
            }
        }

        return $result;
    }

    /** @return list<array<string, mixed>> */
    public function steps(string $reportId): array
    {
        $steps = DB::table('report_review_steps as v')->leftJoin('roles as o', 'o.id', '=', 'v.approver_role_id')
            ->where('v.report_id', $reportId)->orderByDesc('v.cycle')->orderBy('v.step_order')->get(['v.*', 'o.name as role_name']);
        $people = $this->people($steps->pluck('approver_id')->merge($steps->pluck('decided_by')));

        return $steps->map(fn ($s) => [
            'id' => $s->id, 'cycle' => $s->cycle, 'step_order' => $s->step_order, 'status' => $s->status,
            'approver' => $people[$s->approver_id] ?? null,
            'approver_role' => $s->approver_role_id ? ['id' => $s->approver_role_id, 'name' => $s->role_name] : null,
            'decided_by' => $people[$s->decided_by] ?? null, 'decided_at' => Presenter::time($s->decided_at), 'comments' => $s->comments,
        ])->all();
    }

    /** @return list<array<string, mixed>> */
    public function history(string $reportId): array
    {
        $rows = DB::table('report_status_history')->where('report_id', $reportId)->orderByDesc('id')->get();
        $people = $this->people($rows->pluck('actor_id'));

        return $rows->map(fn ($h) => [
            'actor' => $people[$h->actor_id] ?? null, 'previous_status' => $h->previous_status, 'new_status' => $h->new_status,
            'comment' => $h->comment, 'created_at' => Presenter::time($h->created_at),
        ])->all();
    }

    /**
     * @param  list<string>  $ids
     * @return Collection<string, \stdClass>
     */
    private function rows(array $ids): Collection
    {
        return DB::table('daily_reports as r')->join('organizations as o', 'o.id', '=', 'r.organization_id')
            ->leftJoin('geographic_zones as z', 'z.id', '=', 'r.zone_id')->whereIn('r.id', $ids)
            ->select(['r.*', 'o.name as organization_name', 'z.name as zone_name'])
            ->selectRaw('(SELECT count(*) FROM report_attachments a WHERE a.report_id = r.id) AS attachment_count')->get()->keyBy('id');
    }

    /** @return array<string, mixed> */
    private function summary(\stdClass $r): array
    {
        return [
            'id' => $r->id, 'reference' => $r->reference, 'report_date' => $r->report_date, 'status' => $r->status, 'version' => $r->version,
            'author' => ['id' => $r->author_id, 'name' => $r->author_name],
            'organization' => ['id' => $r->organization_id, 'name' => $r->organization_name],
            'department' => ['id' => $r->department_id, 'name' => $r->department_name],
            'team' => $r->team_id ? ['id' => $r->team_id, 'name' => $r->team_name] : null,
            'zone' => $r->zone_id ? ['id' => $r->zone_id, 'name' => $r->zone_name] : null,
            'mission_title' => $r->mission_title, 'attachment_count' => $r->attachment_count,
            'submitted_at' => Presenter::time($r->submitted_at), 'validated_at' => Presenter::time($r->validated_at),
            'updated_at' => Presenter::time($r->updated_at),
        ];
    }

    /**
     * @param  Collection<int, string|null>  $ids
     * @return array<string, array{id: string, name: string}>
     */
    private function people(Collection $ids): array
    {
        return DB::table('users')->whereIn('id', $ids->filter()->unique()->values())->get(['id', 'first_name', 'last_name'])
            ->mapWithKeys(fn ($u) => [$u->id => ['id' => $u->id, 'name' => Presenter::fullName($u)]])->all();
    }
}
