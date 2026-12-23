import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react-native";
import * as ImagePicker from "expo-image-picker";
import * as Network from "expo-network";
import { Alert } from "react-native";
import type { Conversation, Message } from "@/lib/api";
import { artisan, origin, password, suspend } from "./environment";
import { image, source, stored } from "./samples";
import { clearPhone, elsewhere, fill, goOffline, goOnline, network, press, see, signIn, start, wait } from "./helpers";

const photos = (ImagePicker as unknown as { picked: { photos: object[]; camera: boolean } }).picked;
const phoneNetwork = (Network as unknown as { network: { type: string } }).network;
const later = { timeout: 12_000 };
/** Moins que l'intervalle de relecture : seul le temps réel arrive si vite. */
const soon = { timeout: 6_000 };

let joel: string;
let ids: Record<string, string>;
const asJoel = <T = unknown>(method: string, path: string, body?: object): Promise<T> => elsewhere(method, path, body, joel);
const say = (conversation: string, body: string, extra = {}) => asJoel<Message>("POST", `/conversations/${conversation}/messages`, { id: crypto.randomUUID(), body, ...extra });
const history = async (conversation: string) => (await asJoel<{ data: Message[] }>("GET", `/conversations/${conversation}/messages`)).data;
const talk = async () => (await asJoel<Conversation>("POST", "/conversations", { id: crypto.randomUUID(), type: "direct", member_ids: [ids["grace@example.org"]] })).id;

beforeAll(async () => {
  const response = await network(`${origin}/api/v1/auth/token`, {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ email: "joel@example.org", password, device: { id: "telephone-joel", platform: "android", app_version: "1" } }),
  });
  joel = (await response.json()).token;
  ids = JSON.parse(artisan("tinker", "--execute", "echo DB::connection('owner')->table('users')->pluck('id', 'email')->toJson();"));
});
beforeEach(async () => {
  await clearPhone();
  artisan("tinker", "--execute", "DB::connection('owner')->unprepared('TRUNCATE conversations, media_files, sync_operations CASCADE'); Cache::flush();");
  jest.spyOn(Alert, "alert").mockImplementation(() => {});
  photos.photos = [{ uri: source("IMG_1.HEIC", image), fileName: "IMG_1.HEIC", width: 4000, height: 3000 }];
  phoneNetwork.type = "CELLULAR";
});
afterEach(async () => {
  await cleanup();
  goOnline();
  jest.restoreAllMocks();
});

const open = async () => {
  await start();
  await signIn("grace@example.org");
  await see("Bonjour, Grâce");
};
const unread = async (count: number) => screen.findByRole("button", { name: `Messages, ${count} non lus` }, soon);

test("un message arrive aussitôt, se lit, et la réponse le cite", async () => {
  const id = await talk();
  await open();
  await press(/^Messages/);
  await see("Joël Kasongo");
  await new Promise((resolve) => setTimeout(resolve, 1500)); // laisse la connexion temps réel s'établir
  await say(id, "Prévenez le laboratoire.", { priority: "urgent" });
  await unread(1);
  await press(/^Joël Kasongo/);
  await see("Prévenez le laboratoire.");
  await see("Urgent");
  await waitFor(async () => {
    const { members } = await asJoel<{ members: { person: { name: string }; last_read_seq: number }[] }>("GET", `/conversations/${id}`);
    expect(members.find(({ person }) => person.name === "Grâce Ngoma")?.last_read_seq).toBe(1);
  }, soon);

  await press("Répondre à Joël Kasongo");
  await fill("Votre message", "C’est fait.");
  await press("Envoyer");
  await screen.findByText(/· Envoyé$/, {}, soon);
  expect((await history(id)).at(-1)).toMatchObject({ body: "C’est fait.", reply_to: { body: "Prévenez le laboratoire." } });
  await asJoel("PUT", `/conversations/${id}/receipts`, { last_delivered_seq: 2, last_read_seq: 2 });
  await screen.findByText(/· Lu$/, {}, soon);
});

test("les messages écrits hors ligne survivent à la fermeture, et partent une fois, dans l’ordre", async () => {
  const id = await talk();
  await say(id, "Où êtes-vous ?");
  await open();
  await unread(1);
  await press(/^Messages/);
  await press(/^Joël Kasongo/);
  await see("Où êtes-vous ?");
  goOffline();
  for (const text of ["Au centre A.", "Je repars à midi."]) {
    await fill("Votre message", text);
    await press("Envoyer");
    await see(text);
  }
  await fill("Votre message", "Un brouillon");
  await cleanup();

  await start();
  await press(/^Envois/);
  await see("Messages à envoyer");
  await press(/^Messages/);
  await press(/^Joël Kasongo/);
  await see("Où êtes-vous ?"); // lisible sans réseau
  await screen.findByDisplayValue("Un brouillon", {}, wait);
  await cleanup();

  // La première réponse se perd : le serveur a le message, le téléphone le renvoie
  let lost = 0;
  globalThis.fetch = async (...request) => {
    const response = await network(...request);
    if (request[1]?.method === "POST" && String(request[0]).endsWith("/messages") && lost++ === 0) throw new TypeError("Network request failed");
    return response;
  };
  await start();
  await waitFor(async () => expect((await history(id)).map(({ body }) => body)).toEqual(["Où êtes-vous ?", "Au centre A.", "Je repars à midi."]), { timeout: 25_000 });
  expect(lost).toBeGreaterThan(2);
}, 60_000);

test("une photo part avec son message ; avec l’option Wi-Fi, elle attend sans retenir le texte", async () => {
  const id = await talk();
  await open();
  await press(/^Envois/);
  await act(async () => fireEvent(await screen.findByLabelText("Envoyer les fichiers en Wi-Fi seulement", {}, wait), "valueChange", true));
  await press(/^Messages/);
  await press(/^Joël Kasongo/);
  await press("Fichiers et importance");
  await press("Choisir des photos");
  await see("Fichiers du message");
  await press("Important");
  await press("Revenir au message");
  await see("1 fichier(s)");
  await fill("Votre message", "Le registre.");
  await press("Envoyer");
  await screen.findByText(/En attente du réseau$/, {}, soon);
  await fill("Votre message", "Sans fichier.");
  await press("Envoyer");
  await waitFor(async () => expect((await history(id)).map(({ body }) => body)).toEqual(["Sans fichier."]), later);

  phoneNetwork.type = "WIFI";
  await press("Retour");
  await press(/^Envois/);
  await press("Envoyer maintenant");
  await screen.findByText("Tout est envoyé.", {}, later);
  expect((await history(id)).at(-1)).toMatchObject({ body: "Le registre.", priority: "important", media: [{ kind: "image", upload_status: "ready", byte_size: image.length }] });
  expect(stored()).toHaveLength(0);
});

test("un message refusé s’explique et se supprime", async () => {
  await talk();
  await open();
  await press(/^Messages/);
  await press(/^Joël Kasongo/);
  goOffline();
  await fill("Votre message", "Trop tard.");
  await press("Envoyer");
  try {
    suspend("joel@example.org", true);
    goOnline();
    await press("Retour");
    await press(/^Envois/);
    await press("Envoyer maintenant");
    await screen.findByText(/^Non envoyé : Cette personne/, {}, later);
    await press(/^Joël Kasongo/);
    await press("Supprimer");
    await waitFor(() => expect(screen.queryByText("Trop tard.")).toBeNull(), wait);
    await see(/^Vous pouvez relire cette conversation/);
  } finally {
    suspend("joel@example.org", false);
  }
});

test("une personne retirée d’un groupe ne le voit plus", async () => {
  const { id } = await asJoel<Conversation>("POST", "/conversations", { id: crypto.randomUUID(), type: "group", name: "Riposte fictive", member_ids: [ids["grace@example.org"], ids["alice@example.org"]] });
  await say(id, "Point à 16 h.");
  await open();
  await press(/^Messages/);
  expect(screen.queryByRole("button", { name: "Créer un groupe" })).toBeNull();
  await press(/^Riposte fictive/);
  await see(/^3 membres/);
  await press("Rechercher dans la conversation");
  await fill("Rechercher", "point");
  await see(/^Aujourd’hui,/);
  await press("Retour");
  await press("Détails de la conversation");
  await see(/^Admin ·/);
  await asJoel("DELETE", `/conversations/${id}/members/${ids["grace@example.org"]}`);
  await screen.findAllByText("Vous ne faites plus partie de cette conversation.", {}, soon);
});

test("on commence une conversation depuis l’annuaire", async () => {
  await open();
  await press(/^Messages/);
  await press("Nouvelle conversation");
  await fill("Rechercher une personne", "rukiya");
  await press(/^Alice Rukiya/);
  await see("Aucun message pour l’instant.");
  await fill("Votre message", "Bonjour Alice.");
  await press("Envoyer");
  await screen.findByText(/· Envoyé$/, {}, soon);
});
