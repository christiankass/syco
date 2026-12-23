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
jest.mock("expo-crypto", () => ({ randomUUID: () => require("node:crypto").randomUUID() }));
jest.mock("expo-network", () => ({ addNetworkStateListener: () => ({ remove: () => {} }) }));
jest.mock("expo-localization", () => ({ getLocales: () => [{ languageCode: "fr" }] }));
jest.mock("@expo-google-fonts/inter/useFonts", () => ({ useFonts: () => [true, null] }));

// Le vrai serveur répond quand il veut, donc hors de act() : cet avertissement est attendu ici.
const { error } = console;
console.error = (...args) => { if (!String(args[0]).includes("not wrapped in act")) error(...args); };
