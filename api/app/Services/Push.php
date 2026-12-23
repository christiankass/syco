<?php

namespace App\Services;

use Firebase\JWT\JWT;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * Alerte un téléphone, par Firebase (Android) ou APNs (iPhone). Le texte passe par Google ou Apple : il ne dit que le type et le niveau.
 * Sans clés, l'application fonctionne, mais n'alerte que lorsqu'elle est ouverte.
 */
class Push
{
    private const URGENT = ['urgent', 'critical'];

    /** Une alerte plus ancienne n'a plus d'intérêt quand le téléphone retrouve le réseau. */
    private const LIFETIME = 86400;

    public function isConfigured(): bool
    {
        return $this->reaches('android') || $this->reaches('ios');
    }

    public function reaches(string $platform): bool
    {
        return match ($platform) {
            'android' => (bool) config('syco.push.firebase_credentials'),
            'ios' => (bool) config('syco.push.apns.key'),
            default => false,
        };
    }

    /** @return bool faux si ce jeton ne sert plus */
    public function send(string $platform, string $token, \stdClass $notification, string $language): bool
    {
        $text = ['title' => Notifications::title($notification->type, $notification->priority, $notification->type === 'report.reminder' && $notification->entity_id !== null, $language), 'body' => __('notifications.open', locale: $language)];
        $data = ['id' => $notification->id, 'type' => $notification->type, 'entity_id' => $notification->entity_id, 'organization_id' => $notification->organization_id];

        return $platform === 'ios' ? $this->apple($token, $text, $data) : $this->google($token, $text, $data, in_array($notification->priority, self::URGENT, true));
    }

    /**
     * @param  array{title: string, body: string}  $text
     * @param  array<string, string|null>  $data
     */
    private function google(string $token, array $text, array $data, bool $urgent): bool
    {
        $account = $this->firebaseAccount();
        $channel = $urgent ? 'urgent' : 'default';
        $response = Http::withToken($this->firebaseToken($account))->timeout(20)->post("https://fcm.googleapis.com/v1/projects/{$account['project_id']}/messages:send", ['message' => [
            'token' => $token,
            'data' => ['channelId' => $channel, 'body' => json_encode($data, JSON_THROW_ON_ERROR)],   // format lu par expo-notifications
            // Le même « tag » remplace l'alerte précédente de la conversation ou du rapport
            'android' => ['priority' => 'HIGH', 'ttl' => self::LIFETIME.'s', 'notification' => $text + ['channel_id' => $channel, 'tag' => $data['entity_id'] ?? $data['id']]],
        ]]);
        if ($response->successful()) {
            return true;
        }
        $code = collect((array) $response->json('error.details'))->firstWhere('errorCode', '!=', null)['errorCode'] ?? $response->json('error.status');
        if ($code === 'UNREGISTERED' || $code === 'SENDER_ID_MISMATCH') {
            return false;
        }
        if ($response->status() === 401) {
            Cache::forget('push.firebase');
        }
        throw $this->failure('Firebase', $response, (string) $code);
    }

    /**
     * @param  array{title: string, body: string}  $text
     * @param  array<string, string|null>  $data
     */
    private function apple(string $token, array $text, array $data): bool
    {
        $apns = config('syco.push.apns');
        $response = Http::withToken($this->appleToken($apns), 'bearer')->withOptions(['version' => 2.0])->timeout(20)->withHeaders([
            'apns-topic' => $apns['topic'], 'apns-push-type' => 'alert', 'apns-priority' => '10',
            'apns-expiration' => (string) (time() + self::LIFETIME), 'apns-collapse-id' => $data['entity_id'] ?? $data['id'],
        ])->post("https://{$apns['host']}/3/device/$token", ['aps' => ['alert' => $text, 'sound' => 'default'], 'body' => $data]);
        if ($response->successful()) {
            return true;
        }
        $reason = (string) $response->json('reason');
        if (in_array($reason, ['Unregistered', 'ExpiredToken', 'BadDeviceToken', 'DeviceTokenNotForTopic'], true)) {
            return false;
        }
        if ($reason === 'ExpiredProviderToken') {
            Cache::forget('push.apple');
        }
        throw $this->failure('APNs', $response, $reason);
    }

    /** @return array{project_id: string, client_email: string, private_key: string} */
    private function firebaseAccount(): array
    {
        return json_decode((string) file_get_contents(config('syco.push.firebase_credentials')), true, flags: JSON_THROW_ON_ERROR);
    }

    /** @param array{project_id: string, client_email: string, private_key: string} $account */
    private function firebaseToken(array $account): string
    {
        return Cache::remember('push.firebase', 3000, function () use ($account) {   // valable une heure
            $url = 'https://oauth2.googleapis.com/token';
            $signed = JWT::encode(['iss' => $account['client_email'], 'scope' => 'https://www.googleapis.com/auth/firebase.messaging', 'aud' => $url,
                'iat' => time(), 'exp' => time() + 3600], $account['private_key'], 'RS256');

            return (string) Http::asForm()->timeout(20)->post($url, ['grant_type' => 'urn:ietf:params:oauth:grant-type:jwt-bearer', 'assertion' => $signed])->throw()->json('access_token');
        });
    }

    /** @param array{key: string, key_id: string, team_id: string} $apns */
    private function appleToken(array $apns): string
    {
        // Apple refuse un jeton de plus d'une heure, et un renouvellement trop fréquent
        return Cache::remember('push.apple', 3000, fn () => JWT::encode(['iss' => $apns['team_id'], 'iat' => time()], (string) file_get_contents($apns['key']), 'ES256', $apns['key_id']));
    }

    private function failure(string $service, Response $response, string $reason): RuntimeException
    {
        return new RuntimeException("$service refuse l'envoi : {$response->status()} $reason");
    }
}
