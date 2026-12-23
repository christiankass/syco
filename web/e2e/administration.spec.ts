import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { choosePassword, code, enableTwoFactor, mailedLink, PASSWORD, readInstallLink, signIn } from "./helpers";

test.describe.configure({ mode: "serial" });

let admin: Page;
let agent: Page;
let secret: string;
const refused: string[] = [];

test.beforeAll(async ({ browser }) => {
  admin = await (await browser.newContext()).newPage();
  agent = await (await browser.newContext()).newPage();
  for (const page of [admin, agent]) {
    page.on("pageerror", (error) => refused.push(error.message));
    page.on("console", (message) => { if (/Content Security Policy|hydrat/i.test(message.text())) refused.push(message.text()); });
  }
});

test("le premier administrateur choisit son mot de passe et active le second facteur", async () => {
  await choosePassword(admin, readInstallLink());
  await signIn(admin, "admin@example.org", "mauvais mot de passe");
  await expect(admin.getByText("Adresse e-mail, mot de passe ou code incorrect")).toBeVisible();
  await signIn(admin, "admin@example.org");
  secret = await enableTwoFactor(admin);
  await expect(admin.getByRole("heading", { name: /^Situation/ })).toBeVisible();

  await choosePasswordTwice();
});

async function choosePasswordTwice() {
  await agent.goto(readInstallLink());
  await agent.getByLabel("Nouveau mot de passe").fill(PASSWORD);
  await agent.getByLabel("Confirmer le mot de passe").fill(PASSWORD);
  await agent.getByRole("button", { name: "Enregistrer le mot de passe" }).click();
  await expect(agent.getByText("Ce lien est expiré ou a déjà servi")).toBeVisible();
}

test("la connexion suivante demande un code, puis revient à la page voulue", async () => {
  await admin.getByRole("button", { name: "Se déconnecter" }).click();
  await expect(admin).toHaveURL(/\/connexion$/);
  await admin.goto("/audit");
  await expect(admin).toHaveURL(/\/connexion\?suite=%2Faudit/);
  await admin.getByLabel("Adresse électronique").fill("admin@example.org");
  await admin.getByLabel("Mot de passe", { exact: true }).fill(PASSWORD);
  await admin.getByRole("button", { name: "Se connecter" }).click();
  await admin.getByLabel("Code à 6 chiffres").fill(code(secret, 1));
  await admin.getByRole("button", { name: "Vérifier" }).click();
  await expect(admin.getByRole("heading", { name: "Journal d’audit" })).toBeVisible();
  await expect(admin.getByRole("cell", { name: "Second facteur activé" })).toBeVisible();
});

test("un partenaire est créé avec son accord et son premier administrateur", async () => {
  await admin.getByRole("link", { name: "Organisations" }).click();
  await admin.getByRole("button", { name: "Ajouter une organisation" }).click();
  const dialog = admin.getByRole("dialog");
  await dialog.getByRole("button", { name: "Ajouter une organisation" }).click();
  await expect(dialog.getByText("Ce champ est obligatoire.").first()).toBeVisible();
  await dialog.getByLabel("Nom complet").fill("Partenaire A");
  await dialog.getByLabel("Sigle").fill("parta");
  await dialog.getByRole("button", { name: "Ajouter une organisation" }).click();

  await expect(admin.getByText("Organisation créée.")).toBeVisible();
  await admin.getByLabel("Un rapport est partagé").selectOption("validated");
  await admin.getByRole("button", { name: "Créer l’accord" }).click();
  await expect(admin.getByText("sans date de fin")).toBeVisible();

  await admin.getByRole("link", { name: "Inviter une personne" }).click();
  await admin.getByLabel("Adresse électronique").fill("samuel@example.org");
  await admin.getByLabel("Prénom").fill("Samuel");
  await admin.getByLabel("Nom", { exact: true }).fill("Okito");
  await expect(admin.getByLabel("Rôle", { exact: true })).toHaveValue("partner_admin");
  await admin.getByRole("button", { name: "Inviter une personne" }).click();
  await expect(admin.getByText("Invitation envoyée à samuel@example.org.")).toBeVisible();

  await admin.getByRole("link", { name: "Organisations" }).click();
  const row = admin.getByRole("row", { name: /Partenaire A/ });
  await expect(row).toContainText("PARTA");
  await expect(row).toContainText("Rapports partagés et groupes communs");
  await expect(row).toContainText("Actif");
});

test("une direction, un service et une équipe sont créés", async () => {
  await admin.getByRole("link", { name: "Directions et équipes" }).click();
  for (const [type, name] of [["direction", "Direction de la surveillance"], ["service", "Alerte précoce"]]) {
    await admin.getByRole("button", { name: "Ajouter une direction ou un service" }).click();
    const dialog = admin.getByRole("dialog");
    await dialog.getByLabel("Type").selectOption(type);
    await dialog.getByLabel("Nom").fill(name);
    if (type === "service") await dialog.getByLabel("Rattachement").selectOption({ label: "Direction de la surveillance" });
    await dialog.getByRole("button", { name: "Enregistrer" }).click();
    await expect(dialog).toBeHidden();
  }
  await admin.getByRole("button", { name: "Ajouter une équipe" }).click();
  const dialog = admin.getByRole("dialog");
  await dialog.getByLabel("Nom").fill("Surveillance 2");
  await dialog.getByLabel("Direction ou service").selectOption({ label: "Alerte précoce" });
  await dialog.getByRole("combobox", { name: /Chef d’équipe/ }).fill("dup");
  await expect(dialog.getByRole("option", { name: "Marc Dupont" })).toBeVisible();
  await dialog.getByRole("combobox", { name: /Chef d’équipe/ }).press("Enter");
  await dialog.getByRole("button", { name: "Enregistrer" }).click();
  await expect(admin.getByRole("row", { name: /Surveillance 2/ })).toContainText("Marc Dupont");
});

test("un agent est invité, affecté, puis se connecte sans droit d’administration", async () => {
  await admin.getByRole("link", { name: "Utilisateurs" }).click();
  await admin.getByRole("link", { name: "Inviter une personne" }).click();
  await admin.getByLabel("Adresse électronique").fill("grace@example.org");
  await admin.getByLabel("Prénom").fill("Grâce");
  await admin.getByLabel("Nom", { exact: true }).fill("Ngoma");
  await admin.getByLabel("Affecter cette personne").check();
  await admin.getByRole("button", { name: "Inviter une personne" }).click();
  await expect(admin.getByText("Ce champ est obligatoire.")).toBeVisible();
  await admin.getByLabel("Direction ou service").selectOption({ label: "Alerte précoce" });
  await admin.getByRole("combobox", { name: /^Équipe/ }).selectOption({ label: "Surveillance 2" });
  await admin.getByRole("button", { name: "Inviter une personne" }).click();
  await expect(admin.getByText("Invitation envoyée à grace@example.org.")).toBeVisible();

  await choosePassword(agent, mailedLink("grace@example.org"));
  await signIn(agent, "grace@example.org");
  await expect(agent.getByRole("heading", { name: "Mes rapports" })).toBeVisible();
  await expect(agent.getByRole("link", { name: "Utilisateurs" })).toHaveCount(0);
  await agent.goto("/utilisateurs");
  await expect(agent.getByText("vous n’y avez pas accès")).toBeVisible();
});

test("une liste d’utilisateurs est contrôlée, corrigée, puis importée", async () => {
  await admin.goto("/parametres");
  await admin.getByRole("link", { name: "Zones de santé" }).click();
  const zones = (text: string) => admin.getByLabel("Fichier CSV").setInputFiles({ name: "liste.csv", mimeType: "text/csv", buffer: Buffer.from(text, "latin1") });
  await zones("Code;Nom;Type;Province\r\nKG;Kongo é;Province;\r\n");
  await admin.getByRole("button", { name: "Vérifier la liste" }).click();
  await expect(admin.getByText("Zones à ajouter : 1.")).toBeVisible();
  await admin.getByRole("button", { name: "Importer la liste" }).click();
  await admin.getByRole("dialog").getByRole("button", { name: "Importer la liste" }).click();
  await expect(admin.getByRole("row", { name: /Kongo é/ })).toBeVisible();

  await admin.getByRole("link", { name: "Utilisateurs" }).click();
  await admin.getByRole("link", { name: "Importer une liste" }).click();
  const [model] = await Promise.all([admin.waitForEvent("download"), admin.getByRole("button", { name: "Télécharger le modèle" }).click()]);
  const titles = readFileSync(await model.path(), "utf8").split("\r\n")[0];
  const choose = (line: string) => admin.getByLabel("Fichier CSV").setInputFiles({ name: "liste.csv", mimeType: "text/csv", buffer: Buffer.from(`${titles}\r\n${line}\r\n`) });
  await choose("Hervé;Mukendi;;herve@example.org;;;;;;Équipe inconnue;Kongo é");
  await admin.getByRole("button", { name: "Vérifier la liste" }).click();
  await expect(admin.getByRole("row", { name: /^2 Équipe/ })).toContainText("introuvable");
  await choose("Hervé;Mukendi;;herve@example.org;;;;;;Surveillance 2;Kongo é");
  await admin.getByRole("button", { name: "Vérifier la liste" }).click();
  await admin.getByRole("button", { name: "Importer la liste" }).click();
  await admin.getByRole("dialog").getByRole("button", { name: "Importer la liste" }).click();
  await expect(admin.getByText("Comptes créés : 1.")).toBeVisible();
  expect(mailedLink("herve@example.org")).toContain("token");
});

test("un rôle change de portée, et la recherche retrouve la personne", async () => {
  await admin.getByRole("link", { name: "Utilisateurs", exact: true }).first().click();
  await admin.getByLabel("Rechercher").fill("ngo");
  await expect(admin).toHaveURL(/q=ngo/);
  await expect(admin.getByRole("row")).toHaveCount(2);
  await admin.getByRole("link", { name: "Grâce Ngoma" }).click();
  await admin.getByRole("button", { name: "Ajouter un rôle" }).click();
  await admin.getByLabel("Rôle", { exact: true }).nth(1).selectOption("team_leader");
  await admin.getByLabel("Portée").nth(1).selectOption({ label: "Surveillance 2" });
  await admin.getByRole("button", { name: "Enregistrer", exact: true }).nth(1).click();
  await expect(admin.getByText("Modifications enregistrées.")).toBeVisible();
  await admin.reload();
  await expect(admin.getByLabel("Portée").locator("option:checked")).toHaveText(["Toute l’organisation", "Surveillance 2"]);
});

test("un compte suspendu perd l’accès tout de suite", async () => {
  await admin.getByRole("button", { name: "Suspendre le compte" }).click();
  await admin.getByRole("dialog").getByRole("button", { name: "Suspendre le compte" }).click();
  await expect(admin.getByText("Suspendu", { exact: true })).toBeVisible();
  await agent.goto("/profil");
  await expect(agent).toHaveURL(/\/connexion\?suite/);
  await signIn(agent, "grace@example.org");
  await expect(agent.getByText("Compte suspendu.")).toBeVisible();
  await admin.getByRole("button", { name: "Réactiver le compte" }).click();
  await expect(admin.getByText("Actif", { exact: true })).toBeVisible();
});

test("l’administrateur partenaire ne voit que son organisation", async () => {
  await choosePassword(agent, mailedLink("samuel@example.org"));
  await signIn(agent, "samuel@example.org");
  await enableTwoFactor(agent);
  await expect(agent.getByRole("heading", { name: /^Situation/ })).toBeVisible();
  await agent.getByRole("link", { name: "Utilisateurs" }).click();
  await expect(agent.getByRole("heading", { name: "Utilisateurs" })).toBeVisible();
  await expect(agent.getByRole("row")).toHaveCount(2);
  await expect(agent.getByRole("link", { name: "Organisations" })).toHaveCount(0);
  await agent.getByRole("link", { name: "Paramètres" }).click();
  await expect(agent.getByText("Après sa validation par le partenaire")).toBeVisible();
  await agent.getByLabel("Heure limite").fill("17:30");
  await agent.getByRole("button", { name: "Enregistrer" }).click();
  await expect(agent.getByText("Modifications enregistrées.")).toBeVisible();
});

test("le mot de passe oublié et l’anglais fonctionnent", async () => {
  await agent.getByRole("link", { name: "Mon profil" }).click();
  await agent.getByLabel("Langue").selectOption("en");
  await agent.getByRole("button", { name: "Enregistrer" }).click();
  await expect(agent.getByRole("heading", { name: "My profile" })).toBeVisible();
  await agent.getByRole("button", { name: "Sign out" }).last().click();

  await agent.getByRole("link", { name: "Mot de passe oublié" }).click();
  await expect(agent.getByRole("heading", { name: "Mot de passe oublié" })).toBeVisible();
  await agent.getByLabel("Adresse électronique").fill("grace@example.org");
  await agent.getByRole("button", { name: "Envoyer le lien" }).click();
  await expect(agent.getByText("Si un compte existe pour grace@example.org")).toBeVisible();
  await choosePassword(agent, mailedLink("grace@example.org"));
});

test("une adresse extérieure n’est jamais suivie après la connexion", async () => {
  await agent.goto("/connexion?suite=//example.com");
  await agent.getByLabel("Adresse électronique").fill("grace@example.org");
  await agent.getByLabel("Mot de passe", { exact: true }).fill(PASSWORD);
  await agent.getByRole("button", { name: "Se connecter" }).click();
  await expect(agent).toHaveURL(/localhost:\d+\/(tableau-de-bord|rapports|validation)?$/);
});

test("aucune erreur de page ni de politique de sécurité", () => {
  expect(refused).toEqual([]);
});
