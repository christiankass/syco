<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Jobs\VerifyMedia;
use App\Models\Organization;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;
use RuntimeException;

/**
 * Pièces jointes. Les morceaux s'ajoutent dans un dossier d'arrivée ; VerifyMedia contrôle le fichier complet,
 * puis le range sur le disque « media ». Un fichier vérifié n'est jamais réécrit.
 */
class MediaFiles
{
    public const MAX_CHUNK = 5 * 1024 * 1024;

    private const LINK_MINUTES = 5;

    private const KEEP_UNUSED_DAYS = 7;

    public function __construct(private readonly AccessContext $context, private readonly ReportAccess $reports) {}

    /**
     * @param  array<string, mixed>  $data
     * @return array{0: \stdClass, 1: bool} le fichier, et s'il vient d'être créé
     */
    public function declare(array $data): array
    {
        $id = strtolower($data['id']);
        if ($known = $this->own($id)) {
            return $known->sha256 === $data['sha256'] && $known->byte_size === (int) $data['byte_size'] ? [$known, false] : throw new ApiException(409, 'ALREADY_EXISTS');
        }
        if (! MediaTypes::accepts($data['kind'], $data['mime_type'])) {
            throw ValidationException::withMessages(['mime_type' => __('validation.custom_messages.media_type')]);
        }
        $max = self::maxMegabytes($this->context->organization);
        if ($data['byte_size'] > $max * 1024 * 1024) {
            throw ValidationException::withMessages(['byte_size' => __('validation.custom_messages.media_size', ['max' => $max])]);
        }
        DB::table('media_files')->insert(['id' => $id, 'organization_id' => $this->context->organization->id, 'owner_id' => $this->context->user->id] + $data);

        return [$this->own($id) ?? throw ApiException::notFound(), true];
    }

    /** @param resource $body */
    public function append(string $id, int $offset, $body): \stdClass
    {
        $file = $this->own($id, lock: true) ?? throw ApiException::notFound();
        if ($file->upload_status === 'rejected') {
            throw new ApiException(409, 'MEDIA_REJECTED');
        }
        if ($offset !== $file->received_bytes || in_array($file->upload_status, ['verifying', 'ready'], true)) {
            throw $this->at('MEDIA_OFFSET_MISMATCH', $file);
        }
        $room = min(self::MAX_CHUNK, $file->byte_size - $offset);
        File::ensureDirectoryExists((string) config('syco.media.incoming'), 0750);
        $target = fopen(self::incoming($id), 'c+b') ?: throw new RuntimeException('Dossier d\'arrivée inaccessible');
        try {
            ftruncate($target, $offset);   // reste d'un envoi annulé
            fseek($target, $offset);
            $written = stream_copy_to_stream($body, $target, $room + 1);
            if ($written > $room) {
                ftruncate($target, $offset);
                throw new ApiException(413, 'CHUNK_TOO_LARGE');
            }
            if ($written === false || ! fflush($target)) {
                throw new RuntimeException('Écriture du morceau impossible');
            }
        } finally {
            fclose($target);
        }

        return $this->update($file, ['received_bytes' => $offset + $written, 'upload_status' => 'uploading']);
    }

    public function complete(string $id): \stdClass
    {
        $file = $this->own($id, lock: true) ?? throw ApiException::notFound();
        if (in_array($file->upload_status, ['verifying', 'ready'], true)) {
            return $file;
        }
        if ($file->upload_status === 'rejected') {
            throw new ApiException(409, 'MEDIA_REJECTED');
        }
        if ($file->received_bytes < $file->byte_size) {
            throw $this->at('MEDIA_INCOMPLETE', $file);
        }
        VerifyMedia::dispatch($id, $file->organization_id, $file->owner_id)->afterCommit();

        return $this->update($file, ['received_bytes' => $file->received_bytes, 'upload_status' => 'verifying']);
    }

    /** Son propre fichier, celui d'un rapport lisible, ou celui d'une de ses conversations. */
    public function find(string $id): \stdClass
    {
        if ($own = $this->own($id)) {
            return $own;
        }
        $file = $this->shared($id);
        if (! $file && $this->context->can('reports.view_partners')) {
            $this->context->openPartnerReports();
            $file = $this->shared($id);
        }

        return $file ?? throw ApiException::notFound();
    }

    /** @return array{url: string, expires_at: string} */
    public function link(string $id, string $variant): array
    {
        $file = $this->find($id);
        if ($file->upload_status !== 'ready') {
            throw new ApiException(409, $file->upload_status === 'rejected' ? 'MEDIA_REJECTED' : 'MEDIA_NOT_READY');
        }
        $small = $variant === 'thumbnail';

        return self::sign($small ? $file->thumbnail_path ?? throw ApiException::notFound() : $file->storage_path, $small ? 'image/jpeg' : $file->mime_type, $file->original_name);
    }

    /**
     * Adresse chiffrée d'un fichier du disque « media ». L'appelant a déjà contrôlé les droits.
     *
     * @return array{url: string, expires_at: string}
     */
    public static function sign(string $path, string $mime, string $name): array
    {
        $expires = now()->addMinutes(self::LINK_MINUTES);
        $token = Crypt::encryptString((string) json_encode(['use' => 'media', 'path' => $path, 'mime' => $mime, 'name' => $name, 'until' => $expires->timestamp]));

        return ['url' => url('/api/v1/files/'.strtr(rtrim($token, '='), '+/', '-_')), 'expires_at' => $expires->utc()->toIso8601ZuluString()];
    }

    /** Efface les fichiers qui ne sont joints à rien. Lancé avec le compte des tâches, qui voit toutes les organisations. */
    public function prune(): void
    {
        DB::table('media_files as f')->where('f.created_at', '<', now()->subDays(self::KEEP_UNUSED_DAYS))
            ->whereNotExists(fn ($q) => $q->from('report_attachments as a')->whereColumn('a.media_file_id', 'f.id'))
            ->whereNotExists(fn ($q) => $q->from('message_attachments as a')->whereColumn('a.media_file_id', 'f.id'))
            ->select(['f.id', 'f.storage_path', 'f.thumbnail_path'])->lazyById(200, 'f.id', 'id')
            ->each(function (\stdClass $file): void {
                DB::table('media_files')->where('id', $file->id)->delete();   // d'abord : une pièce jointe ajoutée entre-temps l'interdit
                Storage::disk('media')->delete(array_filter([$file->storage_path, $file->thumbnail_path]));
                File::delete(self::incoming($file->id));
            });
    }

    public static function incoming(string $id): string
    {
        return config('syco.media.incoming')."/$id";
    }

    private static function maxMegabytes(Organization $organization): int
    {
        return (int) ($organization->settings['max_file_mb'] ?? config('syco.settings.max_file_mb'));
    }

    private function own(string $id, bool $lock = false): ?\stdClass
    {
        $file = DB::table('media_files')->where('id', $id)->where('owner_id', $this->context->user->id)
            ->when($lock, fn ($q) => $q->lockForUpdate())->first();
        // Le disque fait foi : après une panne, le fichier peut être plus court que la position enregistrée
        if ($file && in_array($file->upload_status, ['pending', 'uploading'], true)) {
            clearstatcache();
            $path = self::incoming($file->id);
            $file->received_bytes = min($file->received_bytes, is_file($path) ? (int) filesize($path) : 0);
        }

        return $file;
    }

    private function shared(string $id): ?\stdClass
    {
        if (DB::table('message_attachments')->where('media_file_id', $id)->exists()) {   // la base n'en montre que ses conversations
            return DB::table('media_files')->where('id', $id)->first();
        }
        $reports = DB::table('report_attachments')->where('media_file_id', $id)->pluck('report_id');

        return $this->reports->readable()->whereIn('r.id', $reports)->exists() ? DB::table('media_files')->where('id', $id)->first() : null;
    }

    /** @param array<string, mixed> $change */
    private function update(\stdClass $file, array $change): \stdClass
    {
        DB::table('media_files')->where('id', $file->id)->update($change);

        return (object) ($change + (array) $file);
    }

    private function at(string $code, \stdClass $file): ApiException
    {
        return new ApiException(409, $code, extra: ['received_bytes' => $file->received_bytes]);
    }
}
