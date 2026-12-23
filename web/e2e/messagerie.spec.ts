import { expect, test, type Page } from "@playwright/test";
import { artisan, PASSWORD, signIn } from "./helpers";

test.describe.configure({ mode: "serial" });

let agent: Page;
let leader: Page;
const refused: string[] = [];

test.beforeAll(async ({ browser }) => {
  artisan("tinker", "--execute", `
    $db = DB::connection('owner');
    $cousp = App\\Models\\Organization::where('kind', 'coordinator')->value('id');
    foreach ([['nadia', 'Nadia', 'Ilunga', 'field_agent'], ['victor', 'Victor', 'Mwamba', 'team_leader'], ['ines', 'Inès', 'Kabongo', 'field_agent']] as [$mail, $first, $last, $role]) {
      $user = new App\\Models\\User(['email' => "$mail@example.org", 'first_name' => $first, 'last_name' => $last, 'password' => '${PASSWORD}']);
      $user->forceFill(['activated_at' => now()])->save();
      $db->table('organization_members')->insert(['organization_id' => $cousp, 'user_id' => $user->id]);
      $db->table('user_roles')->insert(['organization_id' => $cousp, 'user_id' => $user->id, 'role_id' => $db->table('roles')->where('code', $role)->value('id')]);
    }
  `);
  agent = await (await browser.newContext()).newPage();
  leader = await (await browser.newContext()).newPage();
  for (const page of [agent, leader]) {
    page.on("pageerror", (error) => refused.push(error.message));
    page.on("console", (message) => { if (/Content Security Policy|hydrat/i.test(message.text())) refused.push(message.text()); });
  }
  await signIn(agent, "nadia@example.org");
  const online = leader.waitForEvent("websocket", (socket) => socket.url().includes("/app/")).then((socket) => socket.waitForEvent("framereceived", (frame) => String(frame.payload).includes("subscription_succeeded")));
  await signIn(leader, "victor@example.org");
  await online;
  artisan("tinker", "--execute", "Cache::forget('realtime.online');");   // la liste des personnes en ligne est gardée 10 secondes
  await agent.getByRole("link", { name: "Messagerie" }).click();
  await leader.getByRole("link", { name: "Messagerie" }).click();
});

const write = async (page: Page, text: string) => {
  await page.getByLabel("Votre message").fill(text);
  await page.getByRole("button", { name: "Envoyer", exact: true }).click();
};
const bubble = (page: Page, text: string) => page.getByRole("article").filter({ hasText: text });

test("un message arrive aussitôt, puis se marque comme lu", async () => {
  await agent.getByRole("button", { name: "Nouvelle conversation" }).click();
  await agent.getByLabel("Rechercher une personne").fill("mwamba");
  await agent.getByRole("button", { name: /Victor Mwamba/ }).click();
  await expect(agent.getByText(/^En ligne/)).toBeVisible();
  await write(agent, "Les échantillons sont partis.");
  // Moins que l'intervalle de relecture : c'est bien le temps réel qui prévient
  const row = leader.getByRole("link", { name: /Nadia Ilunga/ });
  await expect(row).toContainText("Les échantillons sont partis.", { timeout: 5_000 });
  await expect(row.getByLabel("Messages non lus : 1")).toBeVisible();
  await expect(bubble(agent, "échantillons").getByText("· Reçu")).toBeVisible({ timeout: 5_000 });
  await row.click();
  await expect(bubble(agent, "échantillons").getByText("· Lu")).toBeVisible({ timeout: 5_000 });
  await expect(leader.getByLabel(/Messages non lus/)).toHaveCount(0);
});

test("on répond en citant, et un message urgent se distingue", async () => {
  await leader.getByRole("button", { name: "Répondre à Nadia Ilunga" }).click();
  await leader.getByLabel("Importance").selectOption({ label: "Urgent" });
  await write(leader, "Prévenez le laboratoire.");
  const urgent = bubble(agent, "Prévenez le laboratoire.");
  await expect(urgent.getByText("Urgent", { exact: true })).toBeVisible({ timeout: 5_000 });
  await expect(urgent.locator("blockquote")).toContainText("Les échantillons sont partis.");
  await expect(agent.getByLabel("Importance").getByRole("option")).toHaveText(["Normal", "Important"]);
});

test("un fichier part avec le message", async () => {
  await agent.getByLabel("Joindre des fichiers").and(agent.locator("input")).setInputFiles({ name: "bordereau.txt", mimeType: "text/plain", buffer: Buffer.from("Bordereau fictif") });
  await expect(agent.getByText(/^1.Ko$/)).toBeVisible();
  await agent.getByRole("button", { name: "Envoyer", exact: true }).click();
  await leader.getByRole("button", { name: "Ouvrir bordereau.txt" }).click();
  await expect(leader.getByRole("dialog").getByRole("link", { name: "Ouvrir le fichier" })).toBeVisible();
  await leader.getByRole("button", { name: "Fermer" }).click();
});

test("sans réseau, le message attend puis part une seule fois", async () => {
  await agent.context().setOffline(true);
  await write(agent, "Écrit pendant la coupure.");
  await expect(agent.getByText("En attente du réseau")).toBeVisible();
  await agent.context().setOffline(false);
  await expect(bubble(leader, "Écrit pendant la coupure.")).toHaveCount(1);
  await expect(agent.getByText("En attente du réseau")).toHaveCount(0);
  await expect(bubble(agent, "Écrit pendant la coupure.")).toHaveCount(1);
});

test("la recherche retrouve un message", async () => {
  await agent.getByRole("button", { name: "Rechercher dans la conversation" }).click();
  await agent.getByRole("searchbox", { name: "Rechercher dans la conversation" }).fill("laboratoire");
  await expect(agent.getByRole("listitem").filter({ hasText: "Prévenez le laboratoire." }).last()).toBeVisible();
  await expect(agent.getByText("Écrit pendant la coupure.")).toHaveCount(1); // seulement dans la liste de gauche
});

test("un chef d’équipe crée un groupe, l’agent non", async () => {
  await expect(agent.getByRole("button", { name: "Créer un groupe" })).toHaveCount(0);
  await leader.getByRole("button", { name: "Créer un groupe" }).click();
  const dialog = leader.getByRole("dialog");
  await dialog.getByLabel("Nom du groupe").fill("Riposte fictive");
  for (const [query, name] of [["ilunga", /Nadia Ilunga/], ["kabongo", /Inès Kabongo/]] as const) {
    await dialog.getByLabel("Rechercher une personne").fill(query);
    await dialog.getByRole("button", { name }).click();
  }
  await dialog.getByRole("button", { name: "Créer un groupe" }).click();
  await expect(leader.getByText("3 membres, 2 en ligne")).toBeVisible();
  await agent.getByRole("link", { name: /Riposte fictive/ }).click();
  await write(leader, "Point à 16 h.");
  await expect(bubble(leader, "Point à 16 h.").getByText("Lu par 1 sur 2")).toBeVisible();
});

test("une personne retirée perd le groupe aussitôt", async () => {
  await leader.getByRole("button", { name: "Retirer Nadia Ilunga", exact: true }).click();
  await leader.getByRole("dialog").getByRole("button", { name: "Retirer Nadia Ilunga" }).click();
  await expect(agent.getByText("Cette conversation n’existe pas, ou vous n’en faites plus partie.")).toBeVisible({ timeout: 5_000 });
  await expect(agent.getByRole("link", { name: /Riposte fictive/ })).toHaveCount(0);
});

test("aucune erreur de page ni de politique de sécurité", () => {
  expect(refused).toEqual([]);
});
