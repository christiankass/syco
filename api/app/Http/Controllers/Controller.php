<?php

namespace App\Http\Controllers;

use App\Models\Department;
use App\Models\Organization;
use App\Models\Partnership;
use App\Models\Team;
use App\Services\AccessContext;
use App\Services\Audit;
use App\Services\Presenter;
use Closure;
use Illuminate\Contracts\Database\Query\Builder;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Exists;
use Illuminate\Validation\ValidationException;
use UnexpectedValueException;

abstract class Controller
{
    public function __construct(
        protected readonly AccessContext $context,
        protected readonly Audit $audit,
        protected readonly Presenter $present,
    ) {}

    /**
     * Page par curseur. La requête doit être triée par une clé unique.
     *
     * @param  \Illuminate\Database\Query\Builder|\Illuminate\Database\Eloquent\Builder<covariant Department|Organization|Partnership|Team>  $query
     * @param  Closure(list<mixed>): list<mixed>  $format
     * @return array{data: list<mixed>, next_cursor: string|null}
     */
    protected function page(Builder $query, Closure $format): array
    {
        Validator::validate(request()->query(), ['limit' => 'integer|min:1|max:100', 'cursor' => 'string']);
        try {
            $page = $query->cursorPaginate((int) request()->query('limit', '25'));
        } catch (UnexpectedValueException) {
            throw self::invalid('cursor', 'cursor');
        }

        return ['data' => $format(array_values($page->items())), 'next_cursor' => $page->nextCursor()?->encode()];
    }

    protected static function invalid(string $field, string $message): ValidationException
    {
        return ValidationException::withMessages([$field => __("validation.custom_messages.$message")]);
    }

    /** L'annuaire des partenaires est lisible : l'organisation se précise toujours. */
    protected function activeMember(): Exists
    {
        return Rule::exists('organization_members', 'user_id')
            ->where('organization_id', $this->context->organization->id)->where('is_active', true);
    }
}
