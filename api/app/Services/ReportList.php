<?php

namespace App\Services;

use App\Models\Department;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/** Filtres communs à la liste des rapports, au tableau de bord et aux exports. */
class ReportList
{
    private const STATUSES = ['draft', 'submitted', 'in_review', 'correction_requested', 'validated', 'rejected', 'archived'];

    public const PLACES = ['from' => 'date_format:Y-m-d', 'to' => 'date_format:Y-m-d', 'organization_id' => 'uuid', 'department_id' => 'uuid',
        'team_id' => 'uuid', 'zone_id' => 'uuid', 'author_id' => 'uuid', 'include_partners' => 'in:true,false'];

    public function __construct(private readonly AccessContext $context, private readonly ReportAccess $access) {}

    /**
     * @param  array<string, mixed>  $input
     * @return array<string, mixed>
     */
    public function validate(array $input): array
    {
        $status = $input['status'] ?? null;

        return self::checkPeriod(Validator::validate(['status' => is_string($status) ? explode(',', $status) : null] + $input, self::PLACES + [
            'q' => 'string|min:2|max:200', 'status' => 'nullable|array', 'status.*' => Rule::in(self::STATUSES), 'awaiting_my_review' => 'in:true,false',
        ]));
    }

    /**
     * @param  array<string, mixed>  $f
     * @return array<string, mixed>
     */
    public static function checkPeriod(array $f): array
    {
        if (isset($f['from'], $f['to']) && Carbon::parse($f['from'])->diffInDays(Carbon::parse($f['to'])) > 365) {
            throw ValidationException::withMessages(['to' => __('validation.custom_messages.period')]);
        }

        return $f;
    }

    /**
     * Rapports lisibles qui correspondent aux filtres, sous l'alias « r ».
     *
     * @param  array<string, mixed>  $f  filtres déjà validés
     */
    public function query(array $f): Builder
    {
        $this->openPartners($f);
        $query = $this->access->readable()
            ->when($f['status'] ?? null, fn (Builder $q, array $list) => $q->whereIn('r.status', $list), fn (Builder $q) => $q->where('r.status', '<>', 'archived'))
            ->when($f['q'] ?? null, $this->search(...))
            ->when(($f['awaiting_my_review'] ?? null) === 'true', $this->access->awaitingMe(...));

        return $this->places($this->period($query, $f), $f);
    }

    /** @param array<string, mixed> $f */
    public function openPartners(array $f): void
    {
        if (($f['include_partners'] ?? null) === 'true') {
            $this->context->openPartnerReports();
        }
    }

    /** @param array<string, mixed> $f */
    public function period(Builder $query, array $f): Builder
    {
        return $query->when($f['from'] ?? null, fn (Builder $q, string $day) => $q->where('r.report_date', '>=', $day))
            ->when($f['to'] ?? null, fn (Builder $q, string $day) => $q->where('r.report_date', '<=', $day));
    }

    /**
     * Lieu et personne, sur un rapport ou sur une affectation.
     *
     * @param  array<string, mixed>  $f
     */
    public function places(Builder $query, array $f, string $table = 'r', string $author = 'author_id'): Builder
    {
        return $query->when($f['department_id'] ?? null, fn (Builder $q, string $id) => $q->whereIn("$table.department_id", [$id, ...Department::withDescendants($id)]))
            ->when($f['zone_id'] ?? null, fn (Builder $q, string $id) => $q->whereIn("$table.zone_id", self::zones($id)))
            ->when($f['organization_id'] ?? null, fn (Builder $q, string $id) => $q->where("$table.organization_id", $id))
            ->when($f['team_id'] ?? null, fn (Builder $q, string $id) => $q->where("$table.team_id", $id))
            ->when($f['author_id'] ?? null, fn (Builder $q, string $id) => $q->where("$table.$author", $id));
    }

    /** @return list<string> la zone et celles qu'elle contient */
    private static function zones(string $id): array
    {
        return [$id, ...array_column(DB::select('WITH RECURSIVE tree AS (SELECT id FROM geographic_zones WHERE parent_id = ?
            UNION SELECT z.id FROM geographic_zones z JOIN tree ON z.parent_id = tree.id) SELECT id FROM tree', [$id]), 'id')];
    }

    private function search(Builder $query, string $text): void
    {
        $like = '%'.addcslashes($text, '%_\\').'%';
        $query->where(fn (Builder $q) => $q->whereLike('r.reference', $like)->orWhereLike('r.author_name', $like)->orWhereLike('r.mission_title', $like)
            ->orWhereExists(fn (Builder $s) => $s->from('report_sections as s')->whereColumn('s.report_id', 'r.id')
                ->whereRaw("to_tsvector('french', s.plain_text) @@ websearch_to_tsquery('french', ?)", [$text])));
    }
}
