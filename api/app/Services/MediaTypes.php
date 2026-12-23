<?php

namespace App\Services;

use Illuminate\Support\Facades\File;
use ZipArchive;

/** Types de fichiers acceptés. Le type réel, lu dans le contenu, doit correspondre au type annoncé. */
class MediaTypes
{
    private const OFFICE = 'application/vnd.openxmlformats-officedocument.';

    private const OPEN = 'application/vnd.oasis.opendocument.';

    /** @var array<string, array<string, list<string>>> genre => type annoncé => types réels possibles */
    private const ACCEPTED = [
        'image' => ['image/jpeg' => ['image/jpeg'], 'image/png' => ['image/png'], 'image/webp' => ['image/webp']],
        'audio' => [
            'audio/mp4' => ['audio/mp4', 'audio/x-m4a', 'video/mp4', 'video/3gpp', 'audio/3gpp'], 'audio/aac' => ['audio/aac', 'audio/x-hx-aac-adts'],
            'audio/mpeg' => ['audio/mpeg'], 'audio/ogg' => ['audio/ogg', 'application/ogg', 'video/ogg'], 'audio/wav' => ['audio/wav', 'audio/x-wav'],
        ],
        'document' => [
            'application/pdf' => ['application/pdf'],
            self::OFFICE.'wordprocessingml.document' => [self::OFFICE.'wordprocessingml.document'],
            self::OFFICE.'spreadsheetml.sheet' => [self::OFFICE.'spreadsheetml.sheet'],
            self::OPEN.'text' => [self::OPEN.'text'], self::OPEN.'spreadsheet' => [self::OPEN.'spreadsheet'],
            'text/plain' => ['text/plain'], 'text/csv' => ['text/csv', 'text/plain', 'application/csv'],
        ],
    ];

    public static function accepts(string $kind, string $mime): bool
    {
        return isset(self::ACCEPTED[$kind][$mime]);
    }

    public static function matches(string $kind, string $mime, string $path): bool
    {
        $real = (string) File::mimeType($path);

        return in_array($real, self::ACCEPTED[$kind][$mime] ?? [], true)
            || (in_array($real, ['application/zip', 'application/octet-stream'], true) && self::isOffice($mime, $path));
    }

    /** Selon le logiciel qui l'a écrit, un document Office n'est reconnu que comme une archive : on y cherche sa pièce principale. */
    private static function isOffice(string $mime, string $path): bool
    {
        $main = [self::OFFICE.'wordprocessingml.document' => 'word/document.xml', self::OFFICE.'spreadsheetml.sheet' => 'xl/workbook.xml'][$mime] ?? null;
        $zip = new ZipArchive;

        return $main !== null && $zip->open($path) === true && $zip->locateName($main) !== false;
    }

    /** Peut s'ouvrir dans la page. Les autres se téléchargent. */
    public static function opensInline(string $mime): bool
    {
        return $mime === 'application/pdf' || isset(self::ACCEPTED['image'][$mime]) || isset(self::ACCEPTED['audio'][$mime]);
    }
}
