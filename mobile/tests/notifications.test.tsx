import { cleanup, screen, waitFor } from "@testing-library/react-native";
import * as Notifications from "expo-notifications";
import { Alert } from "react-native";
import type { Conversation, Notification } from "@/lib/api";
import { artisan, origin, password } from "./environment";
import { clearPhone, elsewhere, goOffline, goOnline, network, press, see, signIn, start } from "./helpers";

type Phone = { permission: object; answer: object; token: string | null; dismissed: number; touch: (data: object | null) => void; handler: { handleNotification: (n: object) => Promise<{ shouldShowBanner: boolean }> } };
const { phone } = Notifications as unknown as { phone: Phone };
/** Moins que l'intervalle de relecture : seul le temps réel arrive si vite. */
const soon = { timeout: 6_000 };
const sql = (code: string) => artisan("tinker", "--execute", `$db = DB::connection('owner'); $grace = $db->table('users')->where('email', 'grace@example.org')->value('id'); $cousp = $db->table('organizations')->where('kind', 'coordinator')->value('id'); $partner = $db->table('organizations')->where('kind', 'partner')->value('id'); ${code}`);
/** Comme le serveur : une ligne, puis un signal sans contenu. */
const notify = (type: string, data: string, priority = "normal", entity = "null", organization = "$cousp") => sql(`
  $db->table('notifications')->insert(['id' => (string) Str::uuid7(), 'organization_id' => ${organization}, 'user_id' => $grace, 'type' => '${type}', 'priority' => '${priority}', 'entity_id' => ${entity}, 'data' => json_encode(${data})]);
  App\\Events\\Signal::dispatch([[$grace, ${organization}]], 'notifications.updated', []);`);
const alert = (title: string, priority = "normal") => notify("alert.operational", `['title' => '${title}', 'body' => 'Rejoignez le point de rassemblement.', 'sender' => 'Alice Rukiya, COUSP']`, priority);
const mine = () => elsewhere("GET", "/notifications") as Promise<{ data: Notification[]; unread_count: number }>;
const bell = (count: number) => screen.findByRole("button", { name: `Notifications non lues : ${count}` }, soon);
const open = async () => {
  await start();
  await signIn("grace@example.org");
  await see("Bonjour, Grâce");
};
const live = () => new Promise((resolve) => setTimeout(resolve, 1500)); // laisse la connexion temps réel s'établir

beforeEach(async () => {
  await clearPhone();
  sql("$db->unprepared('TRUNCATE notifications, conversations, sync_operations CASCADE'); $db->table('devices')->update(['push_token' => null]); Cache::flush();");
  jest.spyOn(Alert, "alert").mockImplementation(() => {});
  Object.assign(phone, { permission: { granted: false, canAskAgain: true }, answer: { granted: true, canAskAgain: true }, token: "jeton-du-telephone", dismissed: 0 });
  phone.touch(null);
});
afterEach(async () => {
  await cleanup();
  goOnline();
  jest.restoreAllMocks();
});

test("une alerte critique reste en tête des écrans jusqu’à sa lecture", async () => {
  await open();
  await screen.findByRole("button", { name: "Notifications" });
  await live();
  alert("Évacuez le centre A", "critical");
  await bell(1);
  await press(/^Messages/);
  await press("Alerte critique : Évacuez le centre A");
  await see("Rejoignez le point de rassemblement.");
  await see("Critique");
  expect(screen.queryByRole("button", { name: /^Alerte critique/ })).toBeNull();
  await press("Marquer comme lue");
  await see("Tout est lu");
  await waitFor(async () => expect((await mine()).unread_count).toBe(0), soon);
  expect(phone.dismissed).toBeGreaterThan(0);
});

test("les notifications se lisent hors ligne, et la lecture part au retour du réseau", async () => {
  alert("Réunion à 15 h");
  notify("report.reminder", "['date' => '2026-12-23', 'deadline' => '18:00']");
  await open();
  await bell(2);
  goOffline();
  await cleanup();
  await start();
  await press("Notifications non lues : 2");
  await see("Réunion à 15 h");
  await press("Marquer comme lue");
  await see("1 non lue");
  await cleanup();
  await start();
  await bell(1);
  goOnline();
  expect((await mine()).unread_count).toBe(2);
  await cleanup();
  await start();
  await waitFor(async () => expect((await mine()).unread_count).toBe(1), soon);

  await press("Notifications non lues : 1");
  await press("Tout lire");
  await see("Tout est lu");
  await waitFor(async () => expect((await mine()).unread_count).toBe(0), soon);
});

test("la personne active les alertes, et une alerte touchée ouvre la conversation", async () => {
  await open();
  await press("Activer les alertes");
  const token = () => sql("echo 'jeton='.$db->table('devices')->where('user_id', $grace)->whereNotNull('push_token')->value('push_token');");
  await waitFor(() => expect(token()).toContain("jeton=jeton-du-telephone"), soon);
  expect(screen.queryByText("Alertes sur ce téléphone")).toBeNull();

  const response = await network(`${origin}/api/v1/auth/token`, {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ email: "joel@example.org", password, device: { id: "telephone-joel", platform: "android", app_version: "1" } }),
  });
  const joel = (await response.json()).token as string;
  const grace = sql("echo 'id='.$grace;").split("id=")[1].trim();
  const { id } = (await elsewhere("POST", "/conversations", { id: crypto.randomUUID(), type: "direct", member_ids: [grace] }, joel)) as Conversation;
  await elsewhere("POST", `/conversations/${id}/messages`, { id: crypto.randomUUID(), body: "Prévenez le laboratoire." }, joel);
  const [notice] = (await mine()).data;
  const data = { id: notice.id, type: notice.type, entity_id: notice.entity_id, organization_id: sql("echo 'id='.$cousp;").split("id=")[1].trim() };
  const shown = async () => (await phone.handler.handleNotification({ request: { content: { data } } })).shouldShowBanner;
  expect(await shown()).toBe(true);
  phone.touch(data);
  await see("Prévenez le laboratoire.");
  await waitFor(async () => expect((await mine()).unread_count).toBe(0), soon);
  expect(await shown()).toBe(false); // déjà sous les yeux
});

test("une alerte d’une autre organisation change d’organisation avant de s’ouvrir", async () => {
  notify("alert.operational", "['title' => 'Stock de vaccins', 'body' => 'Livraison retardée.', 'sender' => 'Partenaire A']", "normal", "null", "$partner");
  await open();
  phone.touch({ id: crypto.randomUUID(), type: "alert.operational", entity_id: null, organization_id: sql("echo 'id='.$partner;").split("id=")[1].trim() });
  await screen.findByText("Livraison retardée.", {}, soon);
});

test("sans accès à Firebase, ou si la personne refuse, l’application continue", async () => {
  phone.answer = { granted: false, canAskAgain: false };
  const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
  await open();
  await press("Activer les alertes");
  await see("Ouvrir les réglages");
  await cleanup();
  phone.permission = { granted: true, canAskAgain: true };
  phone.token = null;
  await start();
  await see("Bonjour, Grâce");
  await waitFor(() => expect(warn).toHaveBeenCalled(), soon);
  await press("Notifications");
  await see("Aucune notification.");
});
