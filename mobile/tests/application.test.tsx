import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { ExpoRoot } from "expo-router";
import "expo-router/testing-library";
import { getMockContext } from "expo-router/build/testing-library/mock-config";
import * as SecureStore from "expo-secure-store";
import * as OTPAuth from "otpauth";
import { Alert, Linking } from "react-native";
import { origin, password, secret, suspend } from "./environment";

const { vault } = SecureStore as unknown as { vault: Map<string, string> };
const wait = { timeout: 4_000 };
const network = globalThis.fetch;

/** Comme renderRouter, sans la fausse horloge : elle ferait expirer les attentes avant la réponse du vrai serveur. */
const start = () => render(<ExpoRoot context={getMockContext("./src/app")} location="/" />);
const see = (text: string | RegExp) => screen.findByText(text, {}, wait);
const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole("button", { name }, wait));
const fill = async (label: string, text: string) => fireEvent.changeText(await screen.findByLabelText(label, {}, wait), text);
const code = (key: string, step = 0) => new OTPAuth.TOTP({ secret: key }).generate({ timestamp: Date.now() + step * 30_000 });

async function signIn(email: string, word = password) {
  await fill("Adresse électronique", email);
  await fill("Mot de passe", word);
  await press("Se connecter");
}

/** Agit comme un autre appareil du même compte. */
async function elsewhere(path: string, method: string) {
  const response = await network(`${origin}/api/v1${path}`, { method, headers: { Accept: "application/json", Authorization: `Bearer ${vault.get("token")}` } });
  expect(response.ok).toBe(true);
}

const goOffline = () => { globalThis.fetch = () => Promise.reject(new TypeError("Network request failed")); };

beforeEach(() => vault.clear());
afterEach(async () => {
  await cleanup();
  globalThis.fetch = network;
  jest.restoreAllMocks();
});

test("un agent se connecte et voit son affectation", async () => {
  await start();
  await signIn("grace@example.org", "mauvais");
  await see("Adresse e-mail, mot de passe ou code incorrect");
  expect(vault.has("token")).toBe(false);

  await signIn("grace@example.org");
  await see("Bonjour, Grâce");
  await see("Alerte précoce, Surveillance 2");
  await see("lun., mar., mer.");
});

test("les champs vides sont signalés par le serveur", async () => {
  await start();
  await press("Se connecter");
  expect(await screen.findAllByText("Ce champ est obligatoire.", {}, wait)).toHaveLength(2);
});

test("l’application s’ouvre hors ligne après la première connexion", async () => {
  await start();
  await signIn("grace@example.org");
  await see("Bonjour, Grâce");
  await cleanup();

  goOffline();
  await start();
  await see("Bonjour, Grâce");
  await see(/^Hors ligne/);
  await press("Profil");
  fireEvent(await screen.findByRole("switch", { name: "Disponible" }, wait), "valueChange", false);
  await see("Cette modification demande Internet.");
  expect(vault.has("token")).toBe(true);
});

test("sans réseau, la première connexion est refusée clairement", async () => {
  goOffline();
  await start();
  await signIn("grace@example.org");
  await see(/^Le serveur ne répond pas/);
});

test("un téléphone révoqué à distance perd ses données", async () => {
  await start();
  await signIn("grace@example.org");
  await see("Bonjour, Grâce");
  await cleanup();

  await elsewhere(`/me/devices/${vault.get("device")}`, "DELETE");
  await start();
  await see("Ce téléphone a été déconnecté à distance. Ses données ont été effacées.");
  expect([...vault.keys()]).toEqual(["device"]);

  // La personne peut s'y reconnecter
  await signIn("grace@example.org");
  await see("Bonjour, Grâce");
});

test("la coordonnatrice confirme un code à chaque connexion", async () => {
  await start();
  await signIn("alice@example.org");
  await see("Code de vérification");
  await fill("Code à 6 chiffres", "000000");
  await press("Vérifier");
  await see("Adresse e-mail, mot de passe ou code incorrect");
  await fill("Code à 6 chiffres", code(secret));
  await press("Vérifier");
  await see("Bonjour, Alice");
});

test("un administrateur active le second facteur avant tout accès", async () => {
  jest.spyOn(Linking, "openURL").mockRejectedValue(new Error("aucune application"));
  await start();
  await signIn("admin@example.org");
  await see("Protégez votre compte");
  await fill("Mot de passe actuel", password);
  await press("Continuer");
  const key = (await see(/^([A-Z2-7]{4} ?){8}$/)).props.children.replaceAll(" ", "");
  await press("Ouvrir mon application d’authentification");
  await see(/^Aucune application d’authentification trouvée/);
  await fill("Code affiché par l’application", code(key));
  await press("Activer");
  await see("Bonjour, Marc");
});

test("le profil change la langue, le téléphone et l’organisation", async () => {
  await start();
  await signIn("grace@example.org");
  await see("Bonjour, Grâce");
  await press("Profil");
  await fill("Téléphone", "+243 800 000 000");
  await press("Enregistrer");
  await see("Modifications enregistrées.");
  await act(async () => fireEvent.press(screen.getByRole("radio", { name: "Partenaire A" })));
  await waitFor(() => expect(screen.getByRole("radio", { name: "Partenaire A" })).toBeChecked(), wait);
  await act(async () => fireEvent.press(screen.getByRole("radio", { name: "English" })));
  await see("Active organisation");
  await act(async () => fireEvent.press(screen.getByRole("radio", { name: "Français" })));
  await see("Organisation active");
  expect(JSON.parse(vault.get("me") ?? "")).toMatchObject({ language: "fr", phone: "+243 800 000 000", active_organization: { name: "Partenaire A" } });
});

test("la page de sécurité liste les téléphones, et la déconnexion vide le coffre", async () => {
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  await start();
  await signIn("grace@example.org");
  await see("Bonjour, Grâce");
  await press("Profil");
  await press(/^Mot de passe et sécurité/);
  await see("Ce téléphone");

  await fill("Mot de passe actuel", "mauvais");
  await fill("Nouveau mot de passe", "court");
  await press("Changer le mot de passe");
  await see("Au moins 12 caractères.");

  const token = vault.get("token");
  await press("Retour");
  await press("Se déconnecter");
  await act(async () => alert.mock.calls[0][2]?.find((button) => button.style === "destructive")?.onPress?.());
  await see("Mot de passe oublié");
  expect([...vault.keys()]).toEqual(["device"]);
  await waitFor(async () => {
    const response = await network(`${origin}/api/v1/me`, { headers: { Accept: "application/json", Authorization: `Bearer ${token}` } });
    expect(response.status).toBe(401);
  }, wait);
});

test("la demande de nouveau mot de passe est envoyée", async () => {
  await start();
  await press("Mot de passe oublié");
  await fill("Adresse électronique", "grace@example.org");
  await press("Envoyer le lien");
  await see(/^Si un compte existe pour grace@example.org/);
});

test("un compte suspendu est fermé à la prochaine ouverture", async () => {
  await start();
  await signIn("grace@example.org");
  await see("Bonjour, Grâce");
  await cleanup();

  suspend("grace@example.org", true);
  await start();
  await see("Votre compte est suspendu. Contactez votre administrateur.");
  expect(vault.has("token")).toBe(false);
  suspend("grace@example.org", false);
});
