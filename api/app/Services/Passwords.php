<?php

namespace App\Services;

use App\Models\AccessToken;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Password;

class Passwords
{
    public const RULE = 'required|string|min:12|max:128';

    /** Accepte un lien de réinitialisation ou d'invitation. */
    public function resetWithLink(string $email, string $token, string $password): bool
    {
        foreach (['users', 'invitations'] as $broker) {
            $status = Password::broker($broker)->reset(['email' => $email, 'token' => $token, 'password' => $password],
                fn (User $user) => $this->change($user, $password, keep: null));
            if ($status === Password::PASSWORD_RESET) {
                return true;
            }
        }

        return false;
    }

    /** Les sessions de navigateur tombent avec l'empreinte du mot de passe ; les jetons sont supprimés ici. */
    public function change(User $user, string $password, ?AccessToken $keep): void
    {
        DB::transaction(function () use ($user, $password, $keep) {
            $user->forceFill(['password' => $password, 'activated_at' => $user->activated_at ?? now()])->save();
            $user->tokens()->when($keep, fn ($q) => $q->whereKeyNot($keep?->getKey()))->delete();
            DB::table('password_reset_tokens')->where('email', $user->email)->delete();
            DB::table('invitation_tokens')->where('email', $user->email)->delete();
            Realtime::disconnect($user->id);
        });
    }
}
