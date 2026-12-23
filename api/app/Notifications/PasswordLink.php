<?php

namespace App\Notifications;

use App\Models\User;
use Illuminate\Auth\Passwords\PasswordBroker;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldBeEncrypted;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;
use Illuminate\Support\Facades\Password;
use LogicException;

/** Lien pour choisir son mot de passe : invitation, ou mot de passe oublié. */
class PasswordLink extends Notification implements ShouldBeEncrypted, ShouldQueue
{
    use Queueable;

    public function __construct(private readonly string $token, private readonly ?string $invitedBy)
    {
        $this->afterCommit();
    }

    public static function invitation(User $user, string $organization): self
    {
        $broker = Password::broker('invitations');

        return $broker instanceof PasswordBroker ? new self($broker->createToken($user), $organization) : throw new LogicException('Service de mots de passe inattendu');
    }

    /** @return list<string> */
    public function via(): array
    {
        return ['mail'];
    }

    public function toMail(User $user): MailMessage
    {
        $kind = $this->invitedBy === null ? 'reset' : 'invitation';
        $text = fn (string $key): string => __("mail.$kind.$key", ['name' => $user->first_name, 'organization' => (string) $this->invitedBy], $user->language);

        return (new MailMessage)->subject($text('subject'))->greeting($text('greeting'))->line($text('body'))
            ->action($text('action'), $this->url($user))->line($text('expiry'))->salutation('SYCO');
    }

    /** Le jeton est placé après « # » : il n'est jamais envoyé au serveur web ni gardé dans ses journaux. */
    public function url(User $user): string
    {
        return config('syco.frontend_url').'/mot-de-passe#'.http_build_query(['email' => $user->email, 'token' => $this->token]);
    }
}
