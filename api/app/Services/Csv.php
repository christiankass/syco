<?php

namespace App\Services;

use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/** Tableau enregistré en CSV par Excel ou LibreOffice : séparateur « ; », « , » ou tabulation, première ligne de titres. */
class Csv
{
    /**
     * @param  array<string, list<string>>  $columns  champ => titres acceptés, sans accent ni majuscule
     * @param  list<string>  $required
     * @return array<int, array<string, string>> numéro de ligne dans le fichier => valeurs non vides
     */
    public static function read(string $content, array $columns, array $required, int $max): array
    {
        $content = preg_replace('/^\x{FEFF}/u', '', $content) ?? '';
        $first = strtok($content, "\r\n") ?: '';
        $separator = collect([';', ',', "\t"])->sortByDesc(fn (string $s) => substr_count($first, $s))->first();
        $file = fopen('php://temp', 'r+') ?: throw new \RuntimeException('Mémoire indisponible');
        fwrite($file, str_replace("\r\n", "\n", $content));
        rewind($file);

        $titles = array_map(self::key(...), fgetcsv($file, null, $separator, '"', '') ?: []);
        $fields = [];
        foreach ($columns as $field => $names) {
            $at = array_keys(array_intersect($titles, $names));
            if (count($at) > 1 || ($at === [] && in_array($field, $required, true))) {
                throw ValidationException::withMessages(['content' => __($at === [] ? 'validation.custom_messages.csv_column' : 'validation.custom_messages.csv_twice', ['name' => $names[0]])]);
            }
            $at !== [] && $fields[$at[0]] = $field;
        }
        $rows = [];
        $line = 1;
        while (($cells = fgetcsv($file, null, $separator, '"', '')) !== false) {
            $line++;
            $values = array_filter(array_map(fn (?string $cell) => trim((string) $cell), $cells), fn (string $cell) => $cell !== '');
            if ($values !== []) {
                $rows[$line] = [];
                foreach (array_intersect_key($values, $fields) as $index => $value) {
                    $rows[$line][$fields[$index]] = $value;
                }
            }
            // Une cellule sur plusieurs lignes décale la suite
            $line += array_sum(array_map(fn (?string $cell) => substr_count((string) $cell, "\n"), $cells));
            if (count($rows) > $max) {
                throw ValidationException::withMessages(['content' => __('validation.custom_messages.csv_size', ['max' => $max])]);
            }
        }
        fclose($file);

        return $rows !== [] ? $rows : throw ValidationException::withMessages(['content' => __('validation.custom_messages.csv_empty')]);
    }

    /** « Chef d’équipe » et « chef d'equipe » se valent. */
    public static function key(?string $text): string
    {
        return trim((string) preg_replace('/[^a-z0-9]+/', ' ', Str::lower(Str::ascii((string) $text))));
    }
}
