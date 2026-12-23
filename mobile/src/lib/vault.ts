import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import type { Me } from "./api";

/**
 * Coffre chiffré du téléphone (Keychain ou Keystore). Lisible dès le premier déverrouillage,
 * pour les envois en arrière-plan à venir, et jamais copié vers un autre appareil.
 */
const options: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

/** Une valeur illisible, par exemple après une restauration, vaut une valeur absente. */
const read = (key: string) => SecureStore.getItemAsync(key, options).catch(() => null);

export type StoredSession = { token: string; me: Me };

export async function loadSession(): Promise<StoredSession | null> {
  const [token, me] = await Promise.all([read("token"), read("me")]);
  try {
    return token && me ? { token, me: JSON.parse(me) } : null;
  } catch {
    return null;
  }
}

export async function saveSession({ token, me }: StoredSession) {
  await SecureStore.setItemAsync("me", JSON.stringify(me), options);
  await SecureStore.setItemAsync("token", token, options);
}

/** Clé de la base locale. Une erreur de lecture n'est pas cachée : une nouvelle clé rendrait les rapports illisibles. */
export const databaseKey = () => SecureStore.getItemAsync("database", options);
export const saveDatabaseKey = (key: string) => SecureStore.setItemAsync("database", key, options);
export const clearDatabaseKey = () => SecureStore.deleteItemAsync("database", options);

export async function clearSession() {
  await Promise.all([SecureStore.deleteItemAsync("token", options), SecureStore.deleteItemAsync("me", options)]);
}

/** Identifiant de cette installation, gardé après la déconnexion : le même téléphone n'apparaît qu'une fois. */
export async function deviceId(): Promise<string> {
  const known = await read("device");
  if (known) return known;
  const id = Crypto.randomUUID();
  await SecureStore.setItemAsync("device", id, options);
  return id;
}
