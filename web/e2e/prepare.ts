import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { apiEnv } from "./environment";
import { mailLog, saveInstallLink } from "./helpers";

const artisan = (...args: string[]) =>
  execFileSync("php", ["artisan", ...args], { cwd: "../api", env: { ...process.env, ...apiEnv }, encoding: "utf8" });

/** Base vide, puis premier administrateur, comme lors d'une vraie installation. */
export default function prepare() {
  rmSync(mailLog, { force: true });
  artisan("cache:clear");
  // Le schéma contient aussi des fonctions, que migrate:fresh ne supprime pas
  artisan("tinker", "--execute", `
    $db = DB::connection('owner');
    $db->getDatabaseName() === '${apiEnv.DB_DATABASE}' || throw new Exception('Base inattendue');
    $db->unprepared('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  `);
  artisan("migrate", "--database=owner", "--force");
  const output = artisan("syco:install", "admin@example.org", "Marc", "Dupont");
  const link = output.match(/https?:\/\/\S+/)?.[0];
  if (!link) throw new Error(output);
  saveInstallLink(link);
}
