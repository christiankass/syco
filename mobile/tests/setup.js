const { origin } = require("./environment");

process.env.EXPO_PUBLIC_API_URL = origin;
process.env.EXPO_ROUTER_IMPORT_MODE = "sync";
Object.defineProperty(globalThis, "fetch", { value: globalThis.nodeFetch, writable: true, configurable: true });

// Le coffre du téléphone, en mémoire. Il survit au redémarrage de l'application dans un même essai.
jest.mock("expo-secure-store", () => {
  const vault = new Map();
  return {
    AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1,
    vault,
    getItemAsync: async (key) => vault.get(key) ?? null,
    setItemAsync: async (key, value) => void vault.set(key, value),
    deleteItemAsync: async (key) => void vault.delete(key),
  };
});
jest.mock("expo-crypto", () => ({ randomUUID: () => require("node:crypto").randomUUID(), getRandomBytes: (size) => new Uint8Array(require("node:crypto").randomBytes(size)) }));

// La base du téléphone, avec le vrai SQLite de Node mais sans chiffrement. Elle survit aussi au redémarrage.
jest.mock("expo-sqlite", () => {
  const { DatabaseSync } = require("node:sqlite");
  const files = new Map();
  return {
    files,
    openDatabaseAsync: async (name) => {
      if (!files.has(name)) files.set(name, new DatabaseSync(":memory:"));
      const db = files.get(name);
      return {
        execAsync: async (sql) => db.exec(sql),
        runAsync: async (sql, ...values) => db.prepare(sql).run(...values.flat()),
        getAllAsync: async (sql, ...values) => db.prepare(sql).all(...values.flat()),
        getFirstAsync: async (sql, ...values) => db.prepare(sql).get(...values.flat()) ?? null,
        closeAsync: async () => {},
      };
    },
    deleteDatabaseAsync: async (name) => {
      if (!files.delete(name)) throw new Error("Base absente");
    },
  };
});
jest.mock("expo-network", () => ({ addNetworkStateListener: () => ({ remove: () => {} }) }));
jest.mock("expo-localization", () => ({ getLocales: () => [{ languageCode: "fr" }] }));
jest.mock("@expo-google-fonts/inter/useFonts", () => ({ useFonts: () => [true, null] }));

// Le vrai serveur répond quand il veut, donc hors de act() : cet avertissement est attendu ici.
const { error } = console;
console.error = (...args) => { if (!String(args[0]).includes("not wrapped in act")) error(...args); };
