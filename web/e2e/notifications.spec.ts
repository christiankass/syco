import { expect, test, type Page } from "@playwright/test";
import { artisan, code, PASSWORD, signIn } from "./helpers";

test.describe.configure({ mode: "serial" });

const SECRET = "JBSWY3DPEHPK3PXP";
let agent: Page;
let leader: Page;
let coordinator: Page;
const refused: string[] = [];

test.beforeAll(async ({ browser }) => {
  // Un rapport attend déjà le chef d'équipe
  artisan("tinker", "--execute", `
    $db = DB::connection('owner');
    $cousp = App\\Models\\Organization::where('kind', 'coordinator')->value('id');
    $service = (string) Str::uuid7();
    $team = (string) Str::uuid7();
    $db->table('departments')->insert(['id' => $service, 'organization_id' => $cousp, 'type' => 'service', 'name' => 'Laboratoire']);
    $db->table('teams')->insert(['id' => $team, 'organization_id' => $cousp, 'department_id' => $service, 'name' => 'Prélèvements']);
    $ids = [];
    foreach ([['sarah', 'Sarah', 'Tshala', 'field_agent'], ['patrick', 'Patrick', 'Lumbala', 'team_leader'], ['alice', 'Alice', 'Rukiya', 'coordinator']] as [$mail, $first, $last, $role]) {
      $user = new App\\Models\\User(['email' => "$mail@example.org", 'first_name' => $first, 'last_name' => $last, 'password' => '${PASSWORD}']);
      $user->forceFill(['activated_at' => now()] + ($role === 'coordinator' ? ['two_factor_secret' => '${SECRET}', 'two_factor_confirmed_at' => now()] : []))->save();
      $db->table('organization_members')->insert(['organization_id' => $cousp, 'user_id' => $user->id]);
      $db->table('user_roles')->insert(['organization_id' => $cousp, 'user_id' => $user->id, 'role_id' => $db->table('roles')->where('code', $role)->value('id')]);
      if ($role !== 'coordinator') $db->table('user_assignments')->insert(['organization_id' => $cousp, 'user_id' => $user->id, 'department_id' => $service, 'team_id' => $team, 'starts_on' => '2026-01-01']);
      $ids[$mail] = $user->id;
    }
    $db->table('teams')->where('id', $team)->update(['leader_id' => $ids['patrick']]);
  `);
  [agent, leader, coordinator] = await Promise.all([1, 2, 3].map(async () => (await browser.newContext()).newPage()));
  for (const page of [agent, leader, coordinator]) {
    page.on("pageerror", (error) => refused.push(error.message));
    page.on("console", (message) => { if (/Content Security Policy|hydrat/i.test(message.text())) refused.push(message.text()); });
  }
  await signIn(agent, "sarah@example.org");
  await signIn(leader, "patrick@example.org");
  await signIn(coordinator, "alice@example.org");
  await coordinator.getByLabel("Code à 6 chiffres").fill(code(SECRET));
  await coordinator.getByRole("button", { name: "Vérifier" }).click();
  await leader.getByRole("link", { name: "Notifications" }).click();
  await expect(leader.getByText("Aucune notification.")).toBeVisible();
});

const row = (page: Page, text: string) => page.getByRole("main").getByRole("listitem").filter({ hasText: text });

test("un rapport soumis prévient aussitôt le chef d’équipe, puis se ferme à l’ouverture", async () => {
  await agent.getByRole("link", { name: "Rédiger un rapport" }).click();
  await agent.getByLabel("Mission du jour").fill("Prélèvements fictifs");
  await agent.getByRole("button", { name: "Commencer" }).click();
  for (const label of ["Objectif", "Activités", "Résultats"]) await agent.getByLabel(label).fill("Texte fictif.");
  await agent.getByRole("button", { name: "Soumettre le rapport" }).click();
  await agent.getByRole("dialog").getByRole("button", { name: "Soumettre le rapport" }).click();
  await expect(row(leader, "Rapport à valider")).toContainText("Sarah Tshala, rapport du", { timeout: 5_000 });
  await expect(leader.getByLabel("Notifications non lues : 1")).toBeVisible();
  await row(leader, "Rapport à valider").getByRole("link").click();
  await expect(leader.getByRole("button", { name: "Demander une correction" })).toBeVisible();
  await expect(leader.getByLabel(/Notifications non lues/)).toHaveCount(0);
});

test("l’agent apprend la décision et ouvre son rapport", async () => {
  // Resté sur son rapport, l'agent lirait la notification dès son arrivée
  await agent.getByRole("link", { name: "Notifications" }).click();
  await expect(agent.getByText("Aucune notification.")).toBeVisible();
  await leader.getByLabel(/^Observation/).fill("Précisez les lieux.");
  await leader.getByRole("button", { name: "Demander une correction" }).click();
  await expect(agent.getByLabel("Notifications non lues : 1")).toBeVisible({ timeout: 5_000 });
  await agent.getByRole("link", { name: "Notifications" }).click();
  await row(agent, "Rapport à corriger").getByRole("link").click();
  await expect(agent.getByText("Précisez les lieux.", { exact: true })).toBeVisible();
  await expect(agent.getByLabel(/Notifications non lues/)).toHaveCount(0);
});

test("la coordination diffuse une alerte à une équipe, après confirmation", async () => {
  await expect(agent.getByRole("link", { name: "Diffuser un message" })).toHaveCount(0);
  await coordinator.getByRole("link", { name: "Notifications" }).click();
  await coordinator.getByRole("link", { name: "Diffuser un message" }).click();
  const send = async () => {
    await coordinator.getByRole("button", { name: "Diffuser un message" }).click();
    await coordinator.getByRole("dialog").getByRole("button", { name: "Diffuser maintenant" }).click();
  };
  await coordinator.getByLabel("Type").selectOption({ label: "Alerte opérationnelle" });
  await coordinator.getByLabel("Importance").selectOption({ label: "Critique" });
  await send();
  await expect(coordinator.getByLabel("Titre")).toHaveAttribute("aria-invalid", "true");
  await coordinator.getByLabel("Titre").fill("Route fictive coupée");
  await coordinator.getByLabel("Texte").fill("Passez par la piste nord.");
  await coordinator.getByLabel("Équipe").selectOption({ label: "Prélèvements" });
  await send();
  await expect(coordinator.getByText("Diffusion envoyée à 2 personnes.")).toBeVisible();
});

test("l’alerte critique s’affiche partout jusqu’à sa lecture", async () => {
  const banner = agent.getByRole("alert").filter({ hasText: "Route fictive coupée" });
  await expect(banner).toContainText("Passez par la piste nord.", { timeout: 5_000 });
  await agent.getByRole("link", { name: "Messagerie" }).click();
  await banner.getByRole("link", { name: "Voir les notifications" }).click();
  await expect(row(agent, "Route fictive coupée")).toContainText("Alice Rukiya");
  await agent.getByLabel("Type").selectOption({ label: "Rapports" });
  await expect(row(agent, "Route fictive coupée")).toHaveCount(0);
  await expect(row(agent, "Rapport à corriger")).toHaveCount(1);
  await agent.getByLabel("Type").selectOption({ label: "Instructions et alertes" });
  await agent.getByRole("button", { name: "Marquer comme lue" }).click();
  await expect(agent.getByText("Tout est lu")).toBeVisible();
  await agent.getByRole("link", { name: "Messagerie" }).click();
  await expect(agent.getByRole("heading", { name: "Messagerie" })).toBeVisible();
  await expect(banner).toHaveCount(0);
});

test("aucune erreur de page ni de politique de sécurité", () => {
  expect(refused).toEqual([]);
});
