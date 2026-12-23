<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Services\MediaFiles;
use App\Services\MediaTypes;
use App\Services\Presenter;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\HeaderUtils;
use Symfony\Component\HttpFoundation\StreamedResponse;

class MediaController extends Controller
{
    public function store(Request $request, MediaFiles $files): JsonResponse
    {
        [$file, $created] = $files->declare($request->validate([
            'id' => 'required|uuid', 'kind' => 'required|in:image,audio,document', 'original_name' => 'required|string|max:255', 'mime_type' => 'required|string|max:100',
            'byte_size' => 'required|integer|min:1', 'sha256' => ['required', 'regex:/^[0-9a-f]{64}$/D'],
            'duration_ms' => 'nullable|integer|min:0|max:2147483647', 'captured_at' => 'nullable|date',
        ]));

        return response()->json(Presenter::media($file->id, $file), $created ? 201 : 200);
    }

    public function show(string $id, MediaFiles $files): JsonResponse
    {
        return response()->json(Presenter::media($id, $files->find($id)));
    }

    public function append(Request $request, string $id, MediaFiles $files): JsonResponse
    {
        $offset = Validator::validate(['Upload-Offset' => $request->header('Upload-Offset')], ['Upload-Offset' => 'required|integer|min:0'])['Upload-Offset'];

        return response()->json(Presenter::media($id, $files->append(strtolower($id), (int) $offset, $request->getContent(true))));
    }

    public function complete(string $id, MediaFiles $files): JsonResponse
    {
        return response()->json(Presenter::media($id, $files->complete(strtolower($id))), 202);
    }

    public function content(Request $request, string $id, MediaFiles $files): JsonResponse
    {
        $variant = $request->validate(['variant' => 'in:original,thumbnail'])['variant'] ?? 'original';

        return response()->json($files->link($id, $variant));
    }

    /** Sans jeton : l'adresse chiffrée porte le droit de lire, et sa fin de validité. */
    public function file(Request $request, string $token): StreamedResponse
    {
        try {
            $link = json_decode(Crypt::decryptString(strtr($token, '-_', '+/')), true);
        } catch (DecryptException) {
            throw ApiException::notFound();
        }
        $disk = Storage::disk('media');
        if (($link['use'] ?? null) !== 'media' || $link['until'] < now()->timestamp || ! $disk->exists($link['path'])) {
            throw ApiException::notFound();
        }
        $size = $disk->size($link['path']);
        [$from, $to] = $this->range($request->header('Range'), $size);
        $partial = $to - $from + 1 < $size;
        $inline = MediaTypes::opensInline($link['mime']);

        return response()->stream(function () use ($disk, $link, $from, $to): void {
            $source = $disk->readStream($link['path']);
            // Un flux S3 ne se rembobine pas : on lit jusqu'au début demandé
            for ($skip = $from; $skip > 0; $skip -= strlen($read)) {
                $read = (string) fread($source, min($skip, 65536));
                if ($read === '') {
                    return;
                }
            }
            stream_copy_to_stream($source, fopen('php://output', 'wb'), $to - $from + 1);
            fclose($source);
        }, $partial ? 206 : 200, [
            'Content-Type' => $link['mime'], 'Content-Length' => (string) ($to - $from + 1), 'Accept-Ranges' => 'bytes',
            'Cache-Control' => 'private, max-age=300', 'X-Content-Type-Options' => 'nosniff', 'Referrer-Policy' => 'no-referrer',
            'Content-Disposition' => HeaderUtils::makeDisposition($inline ? 'inline' : 'attachment', str_replace(['/', '\\'], '-', $link['name']), str_replace(['/', '\\', '%'], '-', Str::ascii($link['name'])) ?: 'fichier'),
        ] + ($partial ? ['Content-Range' => "bytes $from-$to/$size"] : []));
    }

    /** @return array{0: int, 1: int} première et dernière position. Une demande incorrecte vaut le fichier entier. */
    private function range(?string $header, int $size): array
    {
        if (preg_match('/^bytes=(\d*)-(\d*)$/D', (string) $header, $m) && $m[1].$m[2] !== '') {
            $from = $m[1] === '' ? max(0, $size - (int) $m[2]) : (int) $m[1];
            $to = $m[1] === '' || $m[2] === '' ? $size - 1 : min((int) $m[2], $size - 1);
            if ($from <= $to) {
                return [$from, $to];
            }
        }

        return [0, $size - 1];
    }
}
