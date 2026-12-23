export const webPort = 3100;
export const apiPort = 8100;
export const reverbPort = 8180;
export const apiOrigin = `http://127.0.0.1:${apiPort}`;

/** Réglages du serveur Laravel pour ces essais. La base syco_e2e est effacée à chaque lancement. */
export const apiEnv = {
  APP_ENV: "local",
  APP_DEBUG: "false",
  APP_KEY: "base64:MDEyMzQ1Njc4OTAxMjM0NTY3ODkwMTIzNDU2Nzg5MDE=",
  APP_URL: apiOrigin,
  FRONTEND_URL: `http://localhost:${webPort}`,
  SANCTUM_STATEFUL_DOMAINS: `localhost:${webPort}`,
  SESSION_SECURE_COOKIE: "false",
  SESSION_DRIVER: "redis",
  CACHE_STORE: "redis",
  CACHE_PREFIX: "syco-e2e-",
  QUEUE_CONNECTION: "sync",
  MAIL_MAILER: "log",
  LOG_CHANNEL: "single",
  LOG_LEVEL: "debug",
  BROADCAST_CONNECTION: "reverb",
  REVERB_APP_ID: "syco",
  REVERB_APP_KEY: "syco",
  REVERB_APP_SECRET: "secret-des-essais",
  REVERB_HOST: "127.0.0.1",
  REVERB_PORT: String(reverbPort),
  REVERB_SERVER_PORT: String(reverbPort),
  DB_DATABASE: "syco_e2e",
  DB_HOST: process.env.DB_HOST ?? "127.0.0.1",
  DB_PORT: process.env.DB_PORT ?? "5432",
};
