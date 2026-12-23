import { fireEvent, render, screen } from "@testing-library/react-native";
import { ExpoRoot } from "expo-router";
import "expo-router/testing-library";
import { getMockContext } from "expo-router/build/testing-library/mock-config";
import * as SecureStore from "expo-secure-store";
import * as SQLite from "expo-sqlite";
import { eraseDatabase } from "@/lib/database";
import { origin, password } from "./environment";

export const { vault } = SecureStore as unknown as { vault: Map<string, string> };
export const { files } = SQLite as unknown as { files: Map<string, unknown> };
export const wait = { timeout: 4_000 };
export const network = globalThis.fetch;

/** Comme renderRouter, sans la fausse horloge : elle ferait expirer les attentes avant la réponse du vrai serveur. */
export const start = () => render(<ExpoRoot context={getMockContext("./src/app")} location="/" />);
export const see = (text: string | RegExp) => screen.findByText(text, {}, wait);
export const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole("button", { name }, wait));
export const fill = async (label: string | RegExp, text: string) => fireEvent.changeText(await screen.findByLabelText(label, {}, wait), text);

export async function signIn(email: string, word = password) {
  await fill("Adresse électronique", email);
  await fill("Mot de passe", word);
  await press("Se connecter");
}

/** Appelle le serveur comme un autre appareil, par défaut avec le compte ouvert sur ce téléphone. */
export async function elsewhere(method: string, path: string, body?: object, token = vault.get("token")) {
  const response = await network(`${origin}/api/v1${path}`, {
    method, body: body && JSON.stringify(body),
    headers: { Accept: "application/json", "Content-Type": "application/json", Authorization: `Bearer ${token}`, "Idempotency-Key": crypto.randomUUID(), "X-Device-Id": "autre-appareil" },
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${response.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

export const goOffline = () => { globalThis.fetch = () => Promise.reject(new TypeError("Network request failed")); };
export const goOnline = () => { globalThis.fetch = network; };

export async function clearPhone() {
  await eraseDatabase();
  vault.clear();
}
