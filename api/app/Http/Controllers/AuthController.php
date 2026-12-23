<?php

namespace App\Http\Controllers;

use App\Models\AccessToken;
use App\Models\User;
use App\Notifications\PasswordLink;
use App\Services\Passwords;
use App\Services\SignIn;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Str;

class AuthController extends Controller
{
    private const CREDENTIALS = ['email' => 'required|string|email|max:190', 'password' => 'required|string|max:128'];

    public function createToken(Request $request, SignIn $signIn): JsonResponse
    {
        $data = $request->validate(self::CREDENTIALS + [
            'device' => 'required|array', 'device.id' => 'required|string|max:100',
            'device.platform' => 'required|in:android,ios,web', 'device.app_version' => 'string|max:20',
        ]);

        return response()->json($signIn->withPassword($request, $data['email'], $data['password'], $data['device']));
    }

    public function createSession(Request $request, SignIn $signIn): JsonResponse
    {
        $data = $request->validate(self::CREDENTIALS);

        return response()->json($signIn->withPassword($request, $data['email'], $data['password'], null));
    }

    public function completeTwoFactor(Request $request, SignIn $signIn): JsonResponse
    {
        $data = $request->validate(['challenge' => 'required|string|max:100', 'code' => 'required|string|digits:6']);

        return response()->json($signIn->withCode($request, $data['challenge'], $data['code']));
    }

    public function revokeToken(Request $request): Response
    {
        $token = $request->user()?->currentAccessToken();
        if ($token instanceof AccessToken) {
            $token->delete();
        }

        return response()->noContent();
    }

    public function deleteSession(Request $request): Response
    {
        if ($request->hasSession()) {
            Auth::guard('web')->logout();
            $request->session()->invalidate();
            $request->session()->regenerateToken();
        }

        return response()->noContent();
    }

    public function forgotPassword(Request $request): JsonResponse
    {
        $data = $request->validate(['email' => 'required|string|email|max:190']);
        Password::broker('users')->sendResetLink(['email' => Str::lower($data['email']), 'is_active' => true],
            fn (User $user, string $token) => $user->notify(new PasswordLink($token, invitedBy: null)));

        return response()->json(null, 202);
    }

    public function resetPassword(Request $request, Passwords $passwords): Response
    {
        $data = $request->validate(['email' => 'required|string|email|max:190', 'token' => 'required|string|max:200', 'password' => Passwords::RULE]);
        if (! $passwords->resetWithLink(Str::lower($data['email']), $data['token'], $data['password'])) {
            throw self::invalid('token', 'reset_token');
        }

        return response()->noContent();
    }
}
