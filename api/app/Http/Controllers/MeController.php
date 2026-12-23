<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Models\AccessToken;
use App\Models\User;
use App\Services\Passwords;
use App\Services\Presenter;
use App\Services\Realtime;
use App\Services\TwoFactor;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;

class MeController extends Controller
{
    public function show(): JsonResponse
    {
        return response()->json($this->present->me($this->context));
    }

    public function update(Request $request): JsonResponse
    {
        $this->context->user->fill($request->validate([
            'phone' => 'nullable|string|max:30', 'language' => 'in:fr,en', 'availability' => 'in:available,unavailable',
        ]))->save();

        return $this->show();
    }

    public function changePassword(Request $request, Passwords $passwords): Response
    {
        $data = $request->validate(['current_password' => 'required|string', 'password' => Passwords::RULE]);
        $user = $this->confirmPassword($data['current_password']);
        $token = $user->currentAccessToken();
        $passwords->change($user, $data['password'], $token instanceof AccessToken ? $token : null);
        if (! $token instanceof AccessToken) {
            $request->session()->put('stamp', $user->sessionStamp());
        }

        return response()->noContent();
    }

    public function switchOrganization(Request $request): JsonResponse
    {
        $id = $request->validate(['organization_id' => 'required|uuid'])['organization_id'];
        try {
            $this->context->start($this->context->user, $id);
        } catch (ApiException) {
            throw ApiException::notFound();
        }
        $token = $this->context->user->currentAccessToken();
        $token instanceof AccessToken
            ? $token->forceFill(['organization_id' => $id])->save()
            : $request->session()->put('organization_id', $id);

        return $this->show();
    }

    public function logins(): JsonResponse
    {
        $query = DB::table('login_history')->where('user_id', $this->context->user->id)->orderByDesc('id')
            ->select(['id', 'succeeded', 'ip_address', 'user_agent', 'created_at']);

        return response()->json($this->page($query, fn (array $rows) => array_map(fn ($r) => [
            'succeeded' => $r->succeeded, 'ip_address' => $r->ip_address, 'user_agent' => $r->user_agent, 'created_at' => Presenter::time($r->created_at),
        ], $rows)));
    }

    public function devices(): JsonResponse
    {
        return response()->json(['data' => $this->ownDevices()->orderByDesc('last_seen_at')->get()->map($this->device(...))->all()]);
    }

    public function updateDevice(Request $request, string $deviceId): JsonResponse
    {
        $data = $request->validate(['push_token' => 'present|nullable|string|max:4096', 'app_version' => 'string|max:20']);
        $this->ownDevices()->where('id', $deviceId)->update($data + ['last_seen_at' => now()]) || throw ApiException::notFound();

        return response()->json($this->device($this->ownDevices()->where('id', $deviceId)->sole()));
    }

    /** Le jeton reste en base : l'appareil doit pouvoir apprendre sa révocation pour effacer ses données. */
    public function revokeDevice(string $deviceId): Response
    {
        $this->ownDevices()->where('id', $deviceId)->update(['revoked_at' => now(), 'push_token' => null]) || throw ApiException::notFound();
        Realtime::disconnect($this->context->user->id);

        return response()->noContent();
    }

    public function beginTwoFactor(Request $request, TwoFactor $twoFactor): JsonResponse
    {
        $enabled = $this->context->user->hasTwoFactor();
        $data = $request->validate(['current_password' => 'required|string', 'code' => ($enabled ? 'required|' : '').'string|digits:6']);
        $user = $this->confirmPassword($data['current_password']);
        if ($enabled && ! $twoFactor->verify($user, $data['code'])) {
            RateLimiter::hit($this->confirmKey($user), 900);
            throw self::invalid('code', 'wrong_code');
        }

        return response()->json($twoFactor->begin($user));
    }

    public function confirmTwoFactor(Request $request, TwoFactor $twoFactor): JsonResponse
    {
        $code = $request->validate(['code' => 'required|string|digits:6'])['code'];
        $user = $this->context->user;
        $this->throttleConfirmation($user);
        if (! $twoFactor->confirm($user, $code)) {
            RateLimiter::hit($this->confirmKey($user), 900);
            throw self::invalid('code', 'wrong_code');
        }
        $this->audit->record('two_factor.enabled', 'user', $user->id);

        return $this->show();
    }

    private function confirmPassword(string $password): User
    {
        $user = $this->context->user;
        $this->throttleConfirmation($user);
        if (! Hash::check($password, $user->password)) {
            RateLimiter::hit($this->confirmKey($user), 900);
            throw self::invalid('current_password', 'wrong_password');
        }

        return $user;
    }

    private function throttleConfirmation(User $user): void
    {
        $key = $this->confirmKey($user);
        if (RateLimiter::tooManyAttempts($key, 5)) {
            throw new ApiException(429, 'TOO_MANY_REQUESTS', headers: ['Retry-After' => RateLimiter::availableIn($key)]);
        }
    }

    private function confirmKey(User $user): string
    {
        return "confirm:$user->id";
    }

    private function ownDevices(): Builder
    {
        return DB::table('devices')->where('user_id', $this->context->user->id);
    }

    /** @return array<string, mixed> */
    private function device(\stdClass $d): array
    {
        return ['id' => $d->id, 'platform' => $d->platform, 'last_seen_at' => Presenter::time($d->last_seen_at), 'revoked_at' => Presenter::time($d->revoked_at)]
            + ($d->app_version === null ? [] : ['app_version' => $d->app_version]);
    }
}
