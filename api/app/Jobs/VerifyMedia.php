<?php

namespace App\Jobs;

use App\Services\Antivirus;
use App\Services\MediaFiles;
use App\Services\MediaTypes;
use Illuminate\Contracts\Queue\ShouldBeUnique;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Http\File as UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

/** Contrôle un fichier arrivé en entier : empreinte, type réel, antivirus. Puis fait sa vignette et le range. */
class VerifyMedia implements ShouldBeUnique, ShouldQueue
{
    use Queueable;

    private const THUMBNAIL = 480;

    /** Au-delà, l'image est gardée sans vignette, pour ne pas épuiser la mémoire. */
    private const MAX_PIXELS = 60_000_000;

    public int $tries = 5;

    public int $timeout = 300;

    public int $uniqueFor = 900;

    /** @var list<int> */
    public array $backoff = [30, 60, 120, 240];

    public function __construct(private readonly string $id, private readonly string $organizationId, private readonly string $ownerId) {}

    public function uniqueId(): string
    {
        return $this->id;
    }

    public function handle(Antivirus $antivirus): void
    {
        $file = $this->asOwner(fn () => DB::table('media_files')->where('id', $this->id)->where('upload_status', 'verifying')->first());
        if (! $file) {
            return;
        }
        $path = MediaFiles::incoming($this->id);
        if (! is_file($path)) {
            // Fichier d'arrivée perdu : le téléphone recommence l'envoi
            $this->save(['upload_status' => 'uploading', 'received_bytes' => 0]);

            return;
        }
        $refusal = $this->refusal($file, $path);
        $scan = $refusal ? 'pending' : $antivirus->scan($path);
        if ($refusal || $scan === 'infected') {
            Log::warning('Pièce jointe refusée', ['media' => $this->id, 'reason' => $refusal ?? 'virus']);
            $this->save(['upload_status' => 'rejected', 'scan_status' => $scan]);
            File::delete($path);

            return;
        }

        $folder = $file->organization_id.'/'.substr((string) $file->created_at, 0, 7);
        $this->store($folder, $this->id, $path);
        $thumbnail = $file->kind === 'image' ? $this->thumbnail($path) : null;
        if ($thumbnail !== null) {
            Storage::disk('media')->put("$folder/$this->id.jpg", $thumbnail);
        }
        $this->save(['upload_status' => 'ready', 'scan_status' => $scan, 'verified_at' => now(), 'storage_path' => "$folder/$this->id",
            'thumbnail_path' => $thumbnail === null ? null : "$folder/$this->id.jpg"]);
        File::delete($path);
    }

    private function refusal(\stdClass $file, string $path): ?string
    {
        return match (true) {
            filesize($path) !== $file->byte_size, hash_file('sha256', $path) !== $file->sha256 => 'empreinte',
            ! MediaTypes::matches($file->kind, $file->mime_type, $path) => 'type',
            $file->kind === 'image' && @getimagesize($path) === false => 'image illisible',
            default => null,
        };
    }

    private function store(string $folder, string $name, string $path): void
    {
        Storage::disk('media')->putFileAs($folder, new UploadedFile($path), $name) ?: throw new RuntimeException('Rangement du fichier impossible');
    }

    private function thumbnail(string $path): ?string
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
        $scale = min(1, self::THUMBNAIL / max($width, $height));
        $small = imagecreatetruecolor(max(1, (int) round($width * $scale)), max(1, (int) round($height * $scale))) ?: throw new RuntimeException('Vignette impossible');
        imagefill($small, 0, 0, (int) imagecolorallocate($small, 255, 255, 255));   // fond des images transparentes
        imagecopyresampled($small, $image, 0, 0, 0, 0, imagesx($small), imagesy($small), $width, $height);
        $angle = [3 => 180, 6 => 270, 8 => 90][@exif_read_data($path)['Orientation'] ?? 1] ?? 0;
        $small = $angle ? imagerotate($small, $angle, 0) ?: $small : $small;
        ob_start();
        imagejpeg($small, null, 80);

        return ob_get_clean() ?: null;
    }

    /** @param array<string, mixed> $change */
    private function save(array $change): void
    {
        $this->asOwner(fn () => DB::table('media_files')->where('id', $this->id)->where('upload_status', 'verifying')->update($change));
    }

    /**
     * La base n'ouvre ce fichier qu'à son propriétaire : la tâche agit en son nom, quel que soit le compte PostgreSQL.
     *
     * @template T
     *
     * @param  callable(): T  $action
     * @return T
     */
    private function asOwner(callable $action): mixed
    {
        return DB::transaction(function () use ($action) {
            DB::select("SELECT set_config('app.user_id', ?, true), set_config('app.organization_id', ?, true)", [$this->ownerId, $this->organizationId]);

            return $action();
        });
    }
}
