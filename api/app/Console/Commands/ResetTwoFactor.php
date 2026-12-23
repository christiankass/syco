<?php

namespace App\Console\Commands;

use App\Models\User;
use App\Services\Realtime;
use Illuminate\Console\Command;
use Illuminate\Support\Str;

class ResetTwoFactor extends Command
{
    protected $signature = 'syco:reset-two-factor {email}';

    protected $description = 'Retire le second facteur d\'un compte, par exemple si un super administrateur a perdu son téléphone';

    public function handle(): int
    {
        $user = User::query()->where('email', Str::lower((string) $this->argument('email')))->first();
        if ($user === null) {
            $this->error('Compte introuvable.');

            return self::FAILURE;
        }
        if (! $this->confirm("Retirer le second facteur de $user->email et déconnecter ses appareils ?")) {
            return self::FAILURE;
        }
        $user->forceFill(['two_factor_secret' => null, 'two_factor_confirmed_at' => null])->save();
        $user->tokens()->delete();
        Realtime::disconnect($user->id);
        $this->info('Second facteur retiré.');

        return self::SUCCESS;
    }
}
