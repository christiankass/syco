import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { artisan, PASSWORD, signIn } from "./helpers";

test.describe.configure({ mode: "serial" });

let agent: Page;
let leader: Page;
const refused: string[] = [];

test.beforeAll(async ({ browser }) => {
  // Personnes, équipe et zones fictives, posées sans passer par les écrans d'administration
  artisan("tinker", "--execute", `
    $db = DB::connection('owner');
    $cousp = App\\Models\\Organization::where('kind', 'coordinator')->value('id');
    $service = (string) Str::uuid7();
    $team = (string) Str::uuid7();
    $db->table('departments')->insert(['id' => $service, 'organization_id' => $cousp, 'type' => 'service', 'name' => 'Riposte']);
    $db->table('teams')->insert(['id' => $team, 'organization_id' => $cousp, 'department_id' => $service, 'name' => 'Terrain 1']);
    foreach ([['aline', 'Aline', 'Mbuyi', 'field_agent', null], ['joel', 'Joël', 'Kasongo', 'team_leader', $team]] as [$mail, $first, $last, $role, $scope]) {
      $user = new App\\Models\\User(['email' => "$mail@example.org", 'first_name' => $first, 'last_name' => $last, 'password' => '${PASSWORD}']);
      $user->forceFill(['activated_at' => now()])->save();
      $db->table('organization_members')->insert(['organization_id' => $cousp, 'user_id' => $user->id]);
      $db->table('user_roles')->insert(['organization_id' => $cousp, 'user_id' => $user->id, 'team_id' => $scope, 'role_id' => $db->table('roles')->where('code', $role)->value('id')]);
      $db->table('user_assignments')->insert(['organization_id' => $cousp, 'user_id' => $user->id, 'department_id' => $service, 'team_id' => $team, 'starts_on' => '2026-01-01']);
    }
    $db->table('teams')->where('id', $team)->update(['leader_id' => $user->id]);
    $db->table('user_roles')->insert(['organization_id' => $cousp, 'user_id' => $user->id, 'department_id' => $service, 'role_id' => $db->table('roles')->where('code', 'service_manager')->value('id')]);
    $province = (string) Str::uuid7();
    $db->table('geographic_zones')->insert(['id' => $province, 'zone_type' => 'province', 'code' => 'FICTIF', 'name' => 'Province fictive']);
    $db->table('geographic_zones')->insert(['id' => (string) Str::uuid7(), 'parent_id' => $province, 'zone_type' => 'health_zone', 'code' => 'FICTIF-1', 'name' => 'Zone fictive 1']);
  `);
  agent = await (await browser.newContext()).newPage();
  leader = await (await browser.newContext()).newPage();
  for (const page of [agent, leader]) {
    page.on("pageerror", (error) => refused.push(error.message));
    page.on("console", (message) => { if (/Content Security Policy|hydrat/i.test(message.text())) refused.push(message.text()); });
  }
  await signIn(agent, "aline@example.org");
  await expect(agent.getByRole("heading", { name: "Mes rapports" })).toBeVisible();
  await signIn(leader, "joel@example.org");
  await leader.getByRole("link", { name: "Rapports à valider" }).click();
  await expect(leader.getByText("Aucun rapport n’attend votre décision.")).toBeVisible();
});

const saved = (page: Page) => expect(page.getByRole("status").filter({ hasText: /^Enregistré :/ })).toBeVisible();

async function submit(page: Page) {
  await page.getByRole("button", { name: "Soumettre le rapport" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Soumettre le rapport" }).click();
}

test("un brouillon s’enregistre seul et se retrouve après rechargement", async () => {
  await agent.getByRole("link", { name: "Rédiger un rapport" }).click();
  await agent.getByLabel("Mission du jour").fill("Supervision des centres");
  await agent.getByRole("button", { name: "Commencer" }).click();
  await expect(agent).toHaveURL(/\/modifier$/);
  await agent.getByLabel("Zone").selectOption({ label: "Zone fictive 1" });
  await agent.getByLabel("Objectif").fill("Vérifier les registres.\n\nDeuxième paragraphe.");
  await expect(agent.getByText("Modifications pas encore enregistrées")).toBeVisible();
  await saved(agent);
  await agent.reload();
  await expect(agent.getByLabel("Objectif")).toHaveValue("Vérifier les registres.\n\nDeuxième paragraphe.");
  await expect(agent.getByLabel("Zone").locator("option:checked")).toHaveText("Zone fictive 1");
});

test("le serveur refuse un rapport incomplet et désigne les rubriques", async () => {
  await submit(agent);
  await expect(agent.getByRole("dialog")).toBeHidden();
  await expect(agent.getByLabel("Activités")).toHaveAttribute("aria-invalid", "true");
  await expect(agent.getByLabel("Activités")).toBeFocused();
});

test("une saisie faite pendant une coupure part au retour du réseau", async () => {
  await agent.context().setOffline(true);
  await agent.getByLabel("Activités").fill("Visite de trois centres.");
  await expect(agent.getByText(/connexion/i).last()).toBeVisible();
  await agent.context().setOffline(false);
  await agent.getByLabel("Résultats").fill("Registres à jour.");
  await saved(agent);
});

test("deux appareils : l’agent choisit le texte à garder", async () => {
  const other = await agent.context().newPage();
  await other.goto(agent.url());
  await other.getByLabel("Lieu").fill("Centre A");
  await saved(other);
  await agent.getByLabel("Lieu").fill("Centre B");
  await expect(agent.getByText("modifié sur un autre appareil")).toBeVisible();
  await agent.getByRole("button", { name: "Garder le texte de cette page" }).click();
  await saved(agent);
  await other.reload();
  await expect(other.getByLabel("Lieu")).toHaveValue("Centre B");
  await other.close();
});

test("les pièces jointes partent par morceaux, reprennent après une coupure et s’ouvrent", async () => {
  const photo = execFileSync("php", ["-r", "$i = imagecreatetruecolor(1500, 1000); for ($n = 0; $n < 1500000; $n++) imagesetpixel($i, $n % 1500, intdiv($n, 1500), mt_rand(0, 0xFFFFFF)); imagejpeg($i, null, 95);"], { maxBuffer: 20_000_000 });
  expect(photo.length).toBeGreaterThan(1024 * 1024); // au moins deux morceaux
  let chunks = 0;
  await agent.route("**/api/v1/media/*", (route) => (route.request().method() === "PATCH" && ++chunks === 2 ? route.abort() : route.continue()));
  const input = agent.locator("input[type=file]");
  await input.setInputFiles([
    { name: "registre.jpg", mimeType: "image/jpeg", buffer: photo },
    { name: "cas.csv", mimeType: "application/vnd.ms-excel", buffer: Buffer.from("centre;cas\nA;3\n") },
    { name: "film.mp4", mimeType: "video/mp4", buffer: Buffer.from("x") },
    { name: "faux.pdf", mimeType: "application/pdf", buffer: Buffer.from("pas un PDF") },
  ]);
  await expect(agent.getByText("« film.mp4 » : ce type de fichier n’est pas accepté.")).toBeVisible();
  await expect(agent.getByText("Connexion coupée. L’envoi reprendra seul.")).toBeVisible();
  await expect(agent.getByText("Fichier refusé au contrôle. Retirez-le.")).toBeVisible();
  await expect(agent.getByRole("button", { name: "Soumettre le rapport" })).toBeDisabled();
  await agent.getByRole("button", { name: "Retirer faux.pdf" }).click();
  await agent.getByLabel("Légende de registre.jpg").fill("Registre du centre A");
  await expect(agent.getByRole("button", { name: "Soumettre le rapport" })).toBeEnabled({ timeout: 15_000 });
  expect(chunks).toBeGreaterThan(2);
  await saved(agent);
  await agent.unroute("**/api/v1/media/*");

  await agent.reload();
  await expect(agent.getByLabel("Légende de registre.jpg")).toHaveValue("Registre du centre A");
  await expect(agent.getByLabel("Légende de cas.csv")).toBeVisible();
  await agent.locator("input[type=file]").setInputFiles({ name: "copie.jpg", mimeType: "image/jpeg", buffer: photo });
  await expect(agent.getByRole("button", { name: /^Retirer/ })).toHaveCount(2); // même contenu : pas de doublon
});

test("le rapport soumis ne se modifie plus, et un second du même jour ouvre le premier", async () => {
  await submit(agent);
  await expect(agent.getByText("Soumis", { exact: true })).toBeVisible();
  await expect(agent.getByText("Soumis par Aline Mbuyi")).toBeVisible();
  const url = agent.url();
  await agent.goto(`${url}/modifier`);
  await expect(agent.getByText("Ce rapport ne se modifie plus.")).toBeVisible();
  await agent.goto("/rapports/nouveau");
  await agent.getByLabel("Mission du jour").fill("Autre mission");
  await agent.getByRole("button", { name: "Commencer" }).click();
  await expect(agent).toHaveURL(url);
});

test("le chef d’équipe demande une correction, avec un motif obligatoire", async () => {
  await leader.goto("/validation");
  await leader.getByRole("link", { name: /Aline Mbuyi/ }).click();
  await expect(leader.getByText("Visite de trois centres.")).toBeVisible();
  await leader.getByRole("button", { name: "Ouvrir Registre du centre A" }).click();
  const photo = leader.getByRole("dialog").getByRole("img");
  await expect(photo).toBeVisible();
  expect(await photo.evaluate((image: HTMLImageElement) => image.decode().then(() => image.naturalWidth))).toBe(1500);
  await leader.getByRole("button", { name: "Fermer" }).click();
  await leader.getByRole("button", { name: "Demander une correction" }).click();
  await expect(leader.getByLabel("Observation pour l’agent")).toHaveAttribute("aria-invalid", "true");
  await leader.getByLabel("Observation pour l’agent").fill("Précisez le nombre de registres.");
  await leader.getByRole("button", { name: "Demander une correction" }).click();
  await expect(leader.getByText("Décision enregistrée.")).toBeVisible();
  await leader.getByRole("link", { name: "Rapports à valider" }).click();
  await expect(leader.getByText("Aucun rapport n’attend votre décision.")).toBeVisible();
});

test("l’agent corrige, puis le rapport est validé", async () => {
  await agent.reload();
  await expect(agent.getByText("Précisez le nombre de registres.").first()).toBeVisible();
  await agent.getByRole("link", { name: "Corriger le rapport" }).click();
  await agent.getByLabel("Résultats").fill("Douze registres à jour.");
  await submit(agent); // sans attendre l'enregistrement automatique
  await expect(agent.getByText("Soumis", { exact: true })).toBeVisible();
  await expect(agent.getByText("Douze registres à jour.")).toBeVisible();

  await leader.goto("/rapports");
  await leader.getByRole("row", { name: /Aline Mbuyi/ }).getByRole("link").click();
  await leader.getByRole("link", { name: "Traiter ce rapport" }).click();
  await leader.getByRole("button", { name: "Prendre en charge" }).click();
  await expect(leader.getByText("En cours de validation").first()).toBeVisible();
  await leader.getByRole("button", { name: "Valider le rapport" }).click();
  await expect(leader.getByText("Décision enregistrée.")).toBeVisible();
  await agent.reload();
  await expect(agent.getByText("Validé par Joël Kasongo")).toBeVisible();
});

test("la recherche et les filtres restent dans l’adresse", async () => {
  await leader.goto("/rapports");
  await leader.getByLabel("Rechercher").fill("registres");
  await expect(leader).toHaveURL(/q=registres/);
  await expect(leader.getByRole("row")).toHaveCount(2);
  await leader.getByLabel("Statut").selectOption({ label: "Rejeté" });
  await expect(leader.getByText("Aucun rapport ne correspond")).toBeVisible();
  await leader.getByLabel("Statut").selectOption({ label: "Validé" });
  await expect(leader.getByRole("row", { name: /Aline Mbuyi/ })).toBeVisible();
});

test("un rapport validé se rouvre avec un motif", async () => {
  await leader.getByRole("row", { name: /Aline Mbuyi/ }).getByRole("link").click();
  await leader.getByRole("button", { name: "Rouvrir le rapport" }).click();
  await leader.getByLabel("Motif, visible par l’agent").fill("Chiffres à revoir.");
  await leader.getByRole("dialog").getByRole("button", { name: "Rouvrir le rapport" }).click();
  await expect(leader.getByText("À corriger", { exact: true })).toBeVisible();
  await expect(leader.getByText("Chiffres à revoir.").first()).toBeVisible();
  await leader.goto("/rapports");
});

test("un brouillon se supprime", async () => {
  await leader.getByRole("link", { name: "Rédiger un rapport" }).click();
  await leader.getByLabel("Mission du jour").fill("Essai");
  await leader.getByRole("button", { name: "Commencer" }).click();
  await expect(leader).toHaveURL(/\/modifier$/);
  await leader.getByRole("link", { name: "Retour" }).click();
  await leader.getByRole("button", { name: "Supprimer le brouillon" }).click();
  await leader.getByRole("dialog").getByRole("button", { name: "Supprimer le brouillon" }).click();
  await expect(leader).toHaveURL(/\/rapports$/);
  await expect(leader.getByText("Brouillon", { exact: true }).and(leader.getByRole("link"))).toHaveCount(0);
});

test("aucune erreur de page ni de politique de sécurité", () => {
  expect(refused).toEqual([]);
});
