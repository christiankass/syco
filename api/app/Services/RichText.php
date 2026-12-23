<?php

namespace App\Services;

use Illuminate\Validation\ValidationException;

/**
 * Texte d'une rubrique : paragraphes, titres et listes, au format de l'éditeur (ProseMirror).
 * Le document est reconstruit à partir des seuls éléments connus, donc rien d'autre n'est enregistré.
 */
class RichText
{
    private const CHILDREN = [
        'doc' => ['paragraph', 'heading', 'bulletList', 'orderedList'],
        'paragraph' => ['text', 'hardBreak'],
        'heading' => ['text', 'hardBreak'],
        'bulletList' => ['listItem'],
        'orderedList' => ['listItem'],
        'listItem' => ['paragraph', 'bulletList', 'orderedList'],
    ];

    private const MARKS = ['bold', 'italic', 'underline'];

    private const MAX_CHARACTERS = 50_000;

    private const MAX_DEPTH = 12;

    /**
     * @param  string  $field  champ cité dans l'erreur
     * @return array{content: array<string, mixed>, plain_text: string}
     */
    public static function clean(mixed $document, string $field): array
    {
        if (! is_array($document) || ($document['type'] ?? null) !== 'doc') {
            throw self::invalid($field, 'rich_text');
        }
        $text = '';
        $clean = self::node($document, $field, 0, $text);
        $text = trim((string) preg_replace("/\n{2,}/", "\n", $text));
        if (mb_strlen($text) > self::MAX_CHARACTERS) {
            throw self::invalid($field, 'text_length');
        }

        return ['content' => $clean, 'plain_text' => $text];
    }

    /** Texte enregistré, donc déjà contrôlé par clean(), pour un document PDF. */
    public static function html(\stdClass $node): string
    {
        if ($node->type === 'text') {
            $tags = ['bold' => 'strong', 'italic' => 'em', 'underline' => 'u'];

            return array_reduce($node->marks ?? [], fn (string $text, \stdClass $mark) => "<{$tags[$mark->type]}>$text</{$tags[$mark->type]}>", e($node->text));
        }
        $inside = implode('', array_map(self::html(...), $node->content ?? []));

        return match ($node->type) {
            'doc' => $inside,
            'hardBreak' => '<br>',
            'heading' => "<h3>$inside</h3>",
            'bulletList' => "<ul>$inside</ul>",
            'orderedList' => "<ol>$inside</ol>",
            'listItem' => "<li>$inside</li>",
            default => "<p>$inside</p>",
        };
    }

    /**
     * @param  array<mixed>  $node
     * @return array<string, mixed>
     */
    private static function node(array $node, string $field, int $depth, string &$text): array
    {
        $type = $node['type'];
        $clean = ['type' => $type];
        if ($type === 'heading') {
            $clean['attrs'] = ['level' => min(3, max(1, (int) ($node['attrs']['level'] ?? 2)))];
        }
        $children = $node['content'] ?? [];
        if (! is_array($children) || ! array_is_list($children) || $depth > self::MAX_DEPTH) {
            throw self::invalid($field, 'rich_text');
        }
        $clean['content'] = [];
        foreach ($children as $child) {
            $childType = is_array($child) ? ($child['type'] ?? null) : null;
            if (! in_array($childType, self::CHILDREN[$type], true)) {
                throw self::invalid($field, 'rich_text');
            }
            if ($childType === 'hardBreak') {
                $text .= "\n";
                $clean['content'][] = ['type' => 'hardBreak'];
            } elseif ($childType === 'text') {
                $clean['content'][] = self::text($child, $field, $text);
            } else {
                $clean['content'][] = self::node($child, $field, $depth + 1, $text);
            }
        }
        $text .= "\n";

        return $clean;
    }

    /**
     * @param  array<mixed>  $node
     * @return array<string, mixed>
     */
    private static function text(array $node, string $field, string &$text): array
    {
        $value = $node['text'] ?? null;
        $marks = $node['marks'] ?? [];
        // PostgreSQL refuse le caractère nul
        if (! is_string($value) || $value === '' || str_contains($value, "\0") || ! is_array($marks)) {
            throw self::invalid($field, 'rich_text');
        }
        $text .= $value;
        $kept = [];
        foreach ($marks as $mark) {
            if (! is_array($mark) || ! in_array($mark['type'] ?? null, self::MARKS, true)) {
                throw self::invalid($field, 'rich_text');
            }
            $kept[] = ['type' => $mark['type']];
        }

        return ['type' => 'text', 'text' => $value] + ($kept ? ['marks' => $kept] : []);
    }

    private static function invalid(string $field, string $message): ValidationException
    {
        return ValidationException::withMessages([$field => __("validation.custom_messages.$message")]);
    }
}
