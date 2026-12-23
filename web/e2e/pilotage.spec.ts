import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { artisan, code, PASSWORD, signIn } from "./helpers";

test.describe.configure({ mode: "serial" });

const SECRET = "JBSWY3DPEHPK3PXP";
let manager: Page;
let reference: string;
const refused: string[] = [];

test.beforeAll(async ({ browser }) => {
  // Un service, un responsable, deux agents : un rapport validé, un rapport manquant
  const output = artisan("tinker", "--execute", `
    $db = DB::connection('owner');
    $cousp = App\\Models\\Organization::where('kind', 'coordinator')->value('id');
    $db->table('departments')->insert(['id' => $service = (string) Str::uuid7(), 'organization_id' => $cousp, 'type' => 'service', 'name' => 'Logistique']);
    $ids = [];
    foreach ([['ruth', 'Ruth', 'Ilunga', 'service_manager'], ['david', 'David', 'Mbala', 'field_agent'], ['claire', 'Claire', 'Ngoy', 'field_agent']] as [$mail, $first, $last, $role]) {
      $user = new App\\Models\\User(['email' => "$mail@example.org", 'first_name' => $first, 'last_name' => $last, 'password' => '${PASSWORD}']);
      $user->forceFill(['activated_at' => now(), 'two_factor_secret' => '${SECRET}', 'two_factor_confirmed_at' => now()])->save();
      $db->table('organization_members')->insert(['organization_id' => $cousp, 'user_id' => $user->id]);
      $db->table('user_roles')->insert(['organization_id' => $cousp, 'user_id' => $user->id, 'department_id' => $role === 'service_manager' ? $service : null, 'role_id' => $db->table('roles')->where('code', $role)->value('id')]);
      if ($role === 'field_agent') $db->table('user_assignments')->insert(['organization_id' => $cousp, 'user_id' => $user->id, 'department_id' => $service, 'starts_on' => '2026-01-01', 'reporting_weekdays' => '{1,2,3,4,5,6,7}']);
      $ids[$mail] = $user->id;
    }
    $db->statement("SELECT set_config('app.user_id', ?, false), set_config('app.organization_id', ?, false)", [$ids['david'], $cousp]);
    $report = ['id' => (string) Str::uuid7(), 'organization_id' => $cousp, 'author_id' => $ids['david'], 'author_name' => 'David Mbala', 'department_id' => $service, 'department_name' => 'Logistique', 'mission_title' => 'Livraison fictive',
      'template_id' => $db->table('report_templates')->value('id'), 'report_date' => App\\Models\\Organization::find($cousp)->today()];
    $db->table('daily_reports')->insert($report);
    $db->table('daily_reports')->where('id', $report['id'])->update(['status' => 'submitted']);
    $db->statement("SELECT set_config('app.user_id', ?, false)", [$ids['ruth']]);
    $db->table('daily_reports')->where('id', $report['id'])->update(['status' => 'validated']);
    echo 'REF:'.$db->table('daily_reports')->where('id', $report['id'])->value('reference');
  `);
  reference = output.match(/REF:(\S+)/)?.[1] ?? "";
  expect(reference).toContain("COUSP-RJ-");
  manager = await (await browser.newContext()).newPage();
  manager.on("pageerror", (error) => refused.push(error.message));
  manager.on("console", (message) => { if (/Content Security Policy|hydrat/i.test(message.text())) refused.push(message.text()); });
  await signIn(manager, "ruth@example.org");
  await manager.getByLabel("Code à 6 chiffres").fill(code(SECRET));
  await manager.getByRole("button", { name: "Vérifier" }).click();
});

const tile = (label: string) => manager.getByRole("main").locator("dl > div").filter({ has: manager.getByText(label, { exact: true }) }).getByRole("definition").first();

async function saved(button: string) {
  const download = manager.waitForEvent("download");
  await manager.getByRole("button", { name: button }).first().click();
  const file = await download;
  return { name: file.suggestedFilename(), start: readFileSync(await file.path()).subarray(0, 4).toString("latin1") };
}

test("le responsable arrive sur la situation de son service", async () => {
  await expect(manager).toHaveURL(/\/tableau-de-bord$/);
  await expect(tile("Attendus")).toHaveText("2");
  await expect(tile("Transmis")).toHaveText("1");
  await expect(tile("Non transmis")).toHaveText("1");
  await expect(tile("Validés")).toHaveText("1");
  await expect(manager.getByText(/1 \/ 2 · 50/)).toBeVisible();
  await expect(manager.getByText("Aucun rapport n’attend de validation.")).toBeVisible();
});

test("les filtres restent dans l’adresse", async () => {
  await manager.getByLabel("Période").selectOption({ label: "Période précise" });
  await expect(manager.getByLabel("Au", { exact: true })).toBeVisible();
  // Coup sur coup, sans attendre que la page se redessine
  await manager.evaluate(() => {
    for (const [name, value] of [["du", "2025-12-01"], ["au", "2025-12-05"]]) {
      const input = document.querySelector<HTMLInputElement>(`input[name=${name}]`)!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
  await expect(manager).toHaveURL(/du=2025-12-01&au=2025-12-05/);
  await expect(tile("Attendus")).toHaveText("0");
  await manager.reload();
  await expect(tile("Attendus")).toHaveText("0");
  await expect(manager.getByText("Aucun rapport n’est attendu sur cette période.")).toBeVisible();
});

test("les statistiques se lisent au clavier et s’exportent", async () => {
  await manager.getByRole("link", { name: "Statistiques" }).click();
  await expect(manager.getByRole("heading", { name: "Statistiques" })).toBeVisible();
  await manager.getByLabel("Période").selectOption({ label: "Aujourd’hui" });
  await manager.getByRole("img", { name: "Rapports transmis par jour" }).focus();
  await manager.keyboard.press("ArrowRight");
  await expect(manager.getByText("2 attendus, 1 non transmis").first()).toBeVisible();
  await expect(manager.getByText("Utilisateurs enregistrés")).toHaveCount(0);   // réservé à la coordination
  const excel = await saved("Exporter en Excel");
  expect(excel.name).toMatch(/^statistiques-.*\.xlsx$/);
  expect(excel.start.slice(0, 2)).toBe("PK");
});

test("les archives se cherchent et se téléchargent", async () => {
  await manager.getByRole("link", { name: "Archives" }).click();
  await expect(manager.getByRole("link", { name: reference })).toBeVisible();
  expect(await saved("Télécharger")).toEqual({ name: `${reference}.pdf`, start: "%PDF" });
  expect((await saved("Exporter en PDF")).start).toBe("%PDF");
  await manager.getByLabel("Rechercher").fill("introuvable");
  await expect(manager.getByText("Aucun rapport ne correspond à cette recherche.")).toBeVisible();
});

test("aucune erreur de page ni ressource refusée", () => expect(refused).toEqual([]));
