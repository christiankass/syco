const { execFileSync } = require("node:child_process");
const { join } = require("node:path");

const port = 8200;

/** Réglages du serveur Laravel pour ces essais. La base syco_mobile est effacée à chaque lancement. */
const settings = {
  port,
  origin: `http://127.0.0.1:${port}`,
  password: "une phrase facile à retenir",
  secret: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP",
  env: {
    ...process.env,
    APP_ENV: "local",
    APP_DEBUG: "false",
    APP_KEY: "base64:MDEyMzQ1Njc4OTAxMjM0NTY3ODkwMTIzNDU2Nzg5MDE=",
    CACHE_STORE: "redis",
    CACHE_PREFIX: "syco-mobile-",
    SESSION_DRIVER: "redis",
    QUEUE_CONNECTION: "sync",
    MAIL_MAILER: "array",
    LOG_CHANNEL: "stderr",
    DB_DATABASE: "syco_mobile",
    DB_HOST: process.env.DB_HOST ?? "127.0.0.1",
    DB_PORT: process.env.DB_PORT ?? "5432",
  },
};

const api = join(__dirname, "../../api");
const artisan = (...args) => execFileSync("php", ["artisan", ...args], { cwd: api, env: settings.env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
/** Joue le rôle d'un administrateur, directement dans la base. */
const suspend = (email, suspended) => artisan("tinker", "--execute", `DB::connection('owner')->table('users')->where('email', '${email}')->update(['is_active' => ${!suspended}]);`);

module.exports = { ...settings, api, artisan, suspend };
