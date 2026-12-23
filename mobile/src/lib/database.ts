import * as Crypto from "expo-crypto";
import * as SQLite from "expo-sqlite";
import { eraseFiles } from "./files";
import { clearDatabaseKey, databaseKey, saveDatabaseKey } from "./vault";

/** Base locale chiffrée (SQLCipher). Sa clé est dans le coffre du téléphone. */
const FILE = "syco.db";
let opened: Promise<SQLite.SQLiteDatabase> | null = null;

async function open() {
  let key = await databaseKey();
  if (!key) {
    // Sans clé, un ancien fichier est illisible
    await SQLite.deleteDatabaseAsync(FILE).catch(() => {});
    eraseFiles();
    key = [...Crypto.getRandomBytes(32)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    await saveDatabaseKey(key);
  }
  const db = await SQLite.openDatabaseAsync(FILE);
  await db.execAsync(`PRAGMA key = "x'${key}'"`);
  await db.execAsync(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS reports (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS chats (id TEXT NOT NULL, user_id TEXT NOT NULL, organization_id TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (id, user_id));
    CREATE TABLE IF NOT EXISTS outgoing (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);
  return db;
}

export function database() {
  opened ??= open().catch((problem) => {
    opened = null;
    throw problem;
  });
  return opened;
}

/** Efface tout ce que le téléphone a gardé, fichiers compris, puis la clé. */
export async function eraseDatabase() {
  const db = await opened?.catch(() => null);
  opened = null;
  await db?.closeAsync().catch(() => {});
  await clearDatabaseKey();
  eraseFiles();
  await SQLite.deleteDatabaseAsync(FILE).catch(() => {}); // déjà absente
}
