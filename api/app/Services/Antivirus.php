<?php

namespace App\Services;

use RuntimeException;

/** Analyse par ClamAV (commande INSTREAM). */
class Antivirus
{
    private const CHUNK = 65536;

    /** @return 'clean'|'infected'|'skipped' */
    public function scan(string $path): string
    {
        $address = config('syco.media.antivirus');
        if ($address === 'off') {
            return 'skipped';
        }
        $socket = is_string($address) ? @stream_socket_client($address, timeout: 10) : false;
        if (! $socket) {
            throw new RuntimeException('Antivirus injoignable : vérifier ANTIVIRUS');
        }
        stream_set_timeout($socket, 120);
        $file = fopen($path, 'rb') ?: throw new RuntimeException('Fichier illisible');
        try {
            fwrite($socket, "zINSTREAM\0");
            while (($chunk = (string) fread($file, self::CHUNK)) !== '') {
                fwrite($socket, pack('N', strlen($chunk)).$chunk);
            }
            fwrite($socket, pack('N', 0));
            $answer = trim((string) stream_get_contents($socket), "\0\n ");
        } finally {
            fclose($file);
            fclose($socket);
        }

        return match (true) {
            str_ends_with($answer, ' OK') => 'clean',
            str_ends_with($answer, ' FOUND') => 'infected',
            default => throw new RuntimeException("Réponse inattendue de l'antivirus : $answer"),
        };
    }
}
