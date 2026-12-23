const { spawn } = require("node:child_process");
const { join } = require("node:path");
const { api, artisan, env, origin, password, port, secret } = require("./environment");

/** Vraie base et vrai serveur, avec une agente, son chef d'équipe, une zone fictive, une coordonnatrice et un administrateur. */
module.exports = async () => {
  artisan("cache:clear");
  // Le schéma contient aussi des fonctions, que migrate:fresh ne supprime pas
  artisan("tinker", "--execute", `
    $db = DB::connection('owner');
    $db->getDatabaseName() === '${env.DB_DATABASE}' || throw new Exception('Base inattendue');
    $db->unprepared('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  `);
  artisan("migrate", "--database=owner", "--force");
  artisan("syco:install", "admin@example.org", "Marc", "Dupont");
  const seeded = artisan("tinker", "--execute", `
    $db = DB::connection('owner');
    $cousp = $db->table('organizations')->where('kind', 'coordinator')->value('id');
    $partner = (string) Str::uuid7();
    $db->table('organizations')->insert(['id' => $partner, 'kind' => 'partner', 'code' => 'PARTA', 'name' => 'Partenaire A']);
    App\\Models\\User::query()->where('email', 'admin@example.org')->sole()->forceFill(['password' => '${password}', 'activated_at' => now()])->save();
    $person = function (string $email, string $first, string $last, string $role, array $organizations, array $extra = []) use ($db) {
        $user = new App\\Models\\User(['email' => $email, 'first_name' => $first, 'last_name' => $last, 'password' => '${password}']);
        $user->forceFill(['activated_at' => now()] + $extra)->save();
        foreach ($organizations as $i => $id) {
            $db->table('organization_members')->insert(['organization_id' => $id, 'user_id' => $user->id, 'job_title' => 'Infirmière', 'joined_at' => now()->addSeconds($i)]);
            $db->table('user_roles')->insert(['organization_id' => $id, 'user_id' => $user->id, 'role_id' => $db->table('roles')->where('code', $role)->value('id')]);
        }
        return $user->id;
    };
    $agent = $person('grace@example.org', 'Grâce', 'Ngoma', 'field_agent', [$cousp, $partner]);
    $person('alice@example.org', 'Alice', 'Rukiya', 'coordinator', [$cousp], ['two_factor_secret' => '${secret}', 'two_factor_confirmed_at' => now()]);
    $department = (string) Str::uuid7(); $team = (string) Str::uuid7();
    $db->table('departments')->insert(['id' => $department, 'organization_id' => $cousp, 'type' => 'service', 'name' => 'Alerte précoce']);
    $db->table('teams')->insert(['id' => $team, 'organization_id' => $cousp, 'department_id' => $department, 'name' => 'Surveillance 2']);
    $db->table('user_assignments')->insert(['organization_id' => $cousp, 'user_id' => $agent, 'department_id' => $department, 'team_id' => $team, 'reporting_weekdays' => '{1,2,3}', 'starts_on' => '2026-01-01']);
    $leader = $person('joel@example.org', 'Joël', 'Kasongo', 'team_leader', [$cousp]);
    $db->table('user_roles')->where('user_id', $leader)->update(['team_id' => $team]);
    $db->table('user_assignments')->insert(['organization_id' => $cousp, 'user_id' => $leader, 'department_id' => $department, 'team_id' => $team, 'starts_on' => '2026-01-01']);
    $db->table('teams')->where('id', $team)->update(['leader_id' => $leader]);
    $province = (string) Str::uuid7();
    $db->table('geographic_zones')->insert(['id' => $province, 'zone_type' => 'province', 'code' => 'FICTIF', 'name' => 'Province fictive']);
    $db->table('geographic_zones')->insert(['id' => (string) Str::uuid7(), 'parent_id' => $province, 'zone_type' => 'health_zone', 'code' => 'FICTIF-1', 'name' => 'Zone fictive 1']);
    echo 'comptes-prets';
  `);
  if (!seeded.includes("comptes-prets")) throw new Error(seeded);

  const server = spawn("php", ["-d", "opcache.jit=disable", "-S", `127.0.0.1:${port}`, "../vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php"], { cwd: join(api, "public"), env, stdio: "ignore" });
  const reverb = spawn("php", ["artisan", "reverb:start"], { cwd: api, env, stdio: "ignore" });
  globalThis.__SERVERS__ = [server, reverb];
  for (let attempt = 0; attempt < 50; attempt++) {
    if (await fetch(`${origin}/up`).then((response) => response.ok, () => false)) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  server.kill();
  reverb.kill();
  throw new Error("Le serveur Laravel n'a pas démarré");
};
