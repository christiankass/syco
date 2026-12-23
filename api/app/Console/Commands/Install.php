<?php

namespace App\Console\Commands;

use App\Models\Organization;
use App\Models\User;
use App\Notifications\PasswordLink;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;

class Install extends Command
{
    protected $signature = 'syco:install {email} {first_name} {last_name} {--name=Centre des opérations d\'urgences de santé publique} {--code=COUSP}';

    protected $description = 'Crée le COUSP et son premier administrateur, puis affiche le lien pour choisir le mot de passe';

    public function handle(): int
    {
        if (Organization::query()->where('kind', 'coordinator')->exists()) {
            $this->error('L\'organisation coordinatrice existe déjà.');

            return self::FAILURE;
        }
        $input = Validator::validate($this->arguments() + $this->options(), [
            'email' => 'required|email|max:190', 'first_name' => 'required|max:80', 'last_name' => 'required|max:80',
            'name' => 'required|max:200', 'code' => 'required|max:20|regex:/^[A-Z0-9-]+$/',
        ]);

        $user = DB::transaction(function () use ($input) {
            $organization = new Organization(['name' => $input['name'], 'code' => $input['code']]);
            $organization->forceFill(['kind' => 'coordinator'])->save();
            $user = new User(['email' => Str::lower($input['email']), 'first_name' => $input['first_name'], 'last_name' => $input['last_name'], 'password' => Str::random(64)]);
            $user->forceFill(['is_super_admin' => true])->save();
            DB::select("SELECT set_config('app.user_id', ?, true), set_config('app.organization_id', ?, true)", [$user->id, $organization->id]);
            DB::table('organization_members')->insert(['organization_id' => $organization->id, 'user_id' => $user->id]);
            DB::table('user_roles')->insert(['organization_id' => $organization->id, 'user_id' => $user->id,
                'role_id' => DB::table('roles')->whereNull('organization_id')->where('code', 'cousp_admin')->value('id')]);

            return $user;
        });
        $this->info('Administrateur créé. Lien valable 7 jours, à ouvrir une seule fois :');
        $this->line(PasswordLink::invitation($user, $input['name'])->url($user));

        return self::SUCCESS;
    }
}
