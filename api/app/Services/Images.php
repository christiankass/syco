<?php

namespace App\Services;

use RuntimeException;

class Images
{
    /** Au-delà, l'image n'est pas ouverte, pour ne pas épuiser la mémoire. */
    private const MAX_PIXELS = 60_000_000;

    /** Copie JPEG, redressée, dont le grand côté ne dépasse pas $max. Null si l'image ne s'ouvre pas. */
    public static function reduce(string $path, int $max): ?string
    {
        [$width, $height] = getimagesize($path) ?: [0, 0];
        if ($width * $height > self::MAX_PIXELS) {
            return null;
        }
        ini_set('memory_limit', '512M');
        $image = @imagecreatefromstring((string) file_get_contents($path));
        if (! $image) {
            return null;
        }
        $scale = min(1, $max / max($width, $height));
        $small = imagecreatetruecolor(max(1, (int) round($width * $scale)), max(1, (int) round($height * $scale))) ?: throw new RuntimeException('Copie de l\'image impossible');
        imagefill($small, 0, 0, (int) imagecolorallocate($small, 255, 255, 255));   // fond des images transparentes
        imagecopyresampled($small, $image, 0, 0, 0, 0, imagesx($small), imagesy($small), $width, $height);
        $angle = [3 => 180, 6 => 270, 8 => 90][@exif_read_data($path)['Orientation'] ?? 1] ?? 0;
        $small = $angle ? imagerotate($small, $angle, 0) ?: $small : $small;
        ob_start();
        imagejpeg($small, null, 80);

        return ob_get_clean() ?: null;
    }
}
