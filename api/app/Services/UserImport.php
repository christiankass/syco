<?php

namespace App\Services;

use App\Exceptions\ApiException;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\ValidationException;

/**
 * Crée les comptes d'une liste, dans l'organisation du contexte. Tout ou rien : une seule erreur n'en crée aucun.
 * Les rôles d'administration se donnent un par un, jamais par une liste.
 */
class UserImport
{
    private const MAX_ROWS = 500;

    private const COLUMNS = [
        'first_name' => ['prenom', 'first name'], 'last_name' => ['nom', 'last name'], 'middle_name' => ['postnom', 'post nom', 'middle name'],
        'email' => ['adresse electronique', 'email', 'e mail', 'adresse e mail'], 'phone' => ['telephone', 'phone'],
        'employee_number' => ['matricule', 'employee number'], 'job_title' => ['fonction', 'job title'], 'role' => ['role'],
        'department' => ['service', 'direction', 'direction ou service', 'department'], 'team' => ['equipe', 'team'], 'zone' => ['zone', 'code de zone', 'area'],
    ];

    private const ROLES = [
        'field_agent' => ['agent de terrain', 'agent', 'field agent'], 'team_leader' => ['chef d equipe', 'team leader'],
        'service_manager' => ['responsable de service', 'service manager'], 'observer' => ['observateur', 'observer'],
    ];

    private const RULES = ['email' => 'required|email|max:190', 'first_name' => 'required|max:80', 'last_name' => 'required|max:80', 'middle_name' => 'max:80',
        'phone' => 'max:30', 'employee_number' => 'max:50', 'job_title' => 'max:150'];

    public function __construct(private readonly AccessContext $context, private readonly Accounts $accounts, private readonly Audit $audit) {}

    /** @return array{rows: int, created: int, errors: list<array{line: int, field: string|null, message: string}>} */
    public function run(string $content, bool $dryRun): array
    {
        $rows = Csv::read($content, self::COLUMNS, ['first_name', 'last_name', 'email'], self::MAX_ROWS);
        $places = $this->places();
        $errors = [];
        DB::beginTransaction();   // un point de retour, dans la transaction de la requête
        try {
            foreach ($rows as $line => $row) {
                try {
                    // Chaque ligne a son point de retour : une erreur n'empêche pas de contrôler les suivantes
                    DB::transaction(fn () => $this->accounts->create($this->data($row, $places)));
                } catch (ValidationException $e) {
                    foreach ($e->errors() as $field => $messages) {
                        $errors[] = ['line' => $line, 'field' => isset(self::COLUMNS[$field]) ? $field : null, 'message' => $messages[0]];
                    }
                } catch (UniqueConstraintViolationException) {
                    $errors[] = ['line' => $line, 'field' => 'employee_number', 'message' => __('validation.custom_messages.import_number')];
                } catch (ApiException $e) {
                    $errors[] = ['line' => $line, 'field' => $e->errorCode === 'ALREADY_EXISTS' ? 'email' : null, 'message' => $e->detail ?? __("errors.{$e->errorCode}")];
                }
            }
            $keep = ! $dryRun && $errors === [];
            $keep && $this->audit->record('user.imported', 'organization', $this->context->organization->id, null, ['accounts' => count($rows)]);
            $keep ? DB::commit() : DB::rollBack();
        } catch (\Throwable $e) {
            DB::rollBack();
            throw $e;
        }

        return ['rows' => count($rows), 'created' => $keep ? count($rows) : 0, 'errors' => $errors];
    }

    /**
     * @param  array<string, string>  $row
     * @param  array{departments: array<string, list<string>>, teams: array<string, list<\stdClass>>, zones: array<string, list<string>>}  $places
     * @return array<string, mixed>
     */
    private function data(array $row, array $places): array
    {
        $data = Validator::validate($row, self::RULES);
        $fail = fn (string $field, string $key) => throw ValidationException::withMessages([$field => __("validation.custom_messages.$key")]);
        $one = fn (string $field, array $found) => count($found) === 1 ? $found[0] : $fail($field, $found === [] ? 'import_unknown' : 'import_ambiguous');

        $role = isset($row['role']) ? array_key_first(array_filter(self::ROLES, fn (array $names, string $code) => $row['role'] === $code || in_array(Csv::key($row['role']), $names, true), ARRAY_FILTER_USE_BOTH)) : 'field_agent';
        $role ?? $fail('role', 'import_role');
        $department = isset($row['department']) ? $one('department', $places['departments'][Csv::key($row['department'])] ?? []) : null;
        $team = null;
        if (isset($row['team'])) {
            // Deux services peuvent avoir une équipe du même nom
            $team = $one('team', array_values(array_filter($places['teams'][Csv::key($row['team'])] ?? [], fn (\stdClass $t) => $department === null || $t->department_id === $department)));
            $department = $team->department_id;
        }
        $zone = isset($row['zone']) ? $one('zone', $places['zones'][Csv::key($row['zone'])] ?? []) : null;
        if ($department === null && ($zone !== null || $role === 'service_manager')) {
            $fail('department', 'import_department');
        }
        if ($team === null && $role === 'team_leader') {
            $fail('team', 'import_team');
        }

        return $data + [
            'roles' => [['role' => $role, 'department_id' => $role === 'service_manager' ? $department : null, 'team_id' => $role === 'team_leader' ? $team->id : null]],
            'assignment' => $department === null ? null : ['department_id' => $department, 'team_id' => $team?->id, 'zone_id' => $zone,
                // Aucun rapport n'est attendu d'une personne qui ne fait que diriger ou consulter
                'reporting_weekdays' => in_array($role, ['field_agent', 'team_leader'], true) ? [1, 2, 3, 4, 5] : [], 'starts_on' => $this->context->organization->today()],
        ];
    }

    /** @return array{departments: array<string, list<string>>, teams: array<string, list<\stdClass>>, zones: array<string, list<string>>} */
    private function places(): array
    {
        $home = $this->context->organization->id;
        $places = ['departments' => [], 'teams' => [], 'zones' => []];
        foreach (DB::table('departments')->where('organization_id', $home)->where('is_active', true)->get(['id', 'name']) as $row) {
            $places['departments'][Csv::key($row->name)][] = $row->id;
        }
        foreach (DB::table('teams')->where('organization_id', $home)->where('is_active', true)->get(['id', 'department_id', 'name']) as $row) {
            $places['teams'][Csv::key($row->name)][] = $row;
        }
        foreach (DB::table('geographic_zones')->where('is_active', true)->get(['id', 'code', 'name']) as $row) {
            foreach (array_unique([Csv::key($row->code), Csv::key($row->name)]) as $key) {
                $places['zones'][$key][] = $row->id;
            }
        }

        return $places;
    }
}
