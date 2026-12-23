import { defineConfig, devices } from "@playwright/test";
import { apiEnv, apiOrigin, apiPort, reverbPort, webPort } from "./e2e/environment";

// Un seul parcours, dans l'ordre : chaque étape s'appuie sur les données de la précédente.
export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  globalSetup: "./e2e/prepare.ts",
  reporter: "line",
  expect: { timeout: 10_000 },
  use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${webPort}`, locale: "fr-FR", screenshot: "only-on-failure" },
  webServer: [
    {
      // Sans le compilateur JIT de PHP, actif chez GitHub : il fait parfois tomber le serveur pendant une requête
      command: `php -d opcache.jit=disable -S 127.0.0.1:${apiPort} ../vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php`,
      cwd: "../api/public",
      env: { ...apiEnv, PHP_CLI_SERVER_WORKERS: "4" },
      url: `${apiOrigin}/up`,
      stderr: "ignore",
    },
    { command: "php artisan reverb:start", cwd: "../api", env: apiEnv, port: reverbPort },
    { command: `npx next start --port ${webPort}`, url: `http://localhost:${webPort}/connexion` },
  ],
});
