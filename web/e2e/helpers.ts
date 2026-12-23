import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import * as OTPAuth from "otpauth";
import { apiEnv } from "./environment";

export const mailLog = "../api/storage/logs/laravel.log";
export const PASSWORD = "une phrase facile à retenir";

export const artisan = (...args: string[]) =>
  execFileSync("php", ["artisan", ...args], { cwd: "../api", env: { ...process.env, ...apiEnv }, encoding: "utf8" });

const installLink = "test-results/lien-installation.txt";
export function saveInstallLink(link: string) {
  mkdirSync("test-results", { recursive: true });
  writeFileSync(installLink, link);
}
export const readInstallLink = () => readFileSync(installLink, "utf8");

/** Dernier lien envoyé par e-mail à cette adresse. */
export function mailedLink(email: string): string {
  const links = readFileSync(mailLog, "utf8").match(/https?:\/\/[^\s"<>)\]]+\/mot-de-passe#[^\s"<>)\]]+/g) ?? [];
  const link = links.map((item) => item.replaceAll("&amp;", "&")).findLast((item) => item.includes(encodeURIComponent(email)));
  if (!link) throw new Error(`Aucun e-mail pour ${email}`);
  return link;
}

/** Un code ne sert qu'une fois : « step » avance d'une période de 30 secondes, tolérée par le serveur. */
export const code = (secret: string, step = 0) => new OTPAuth.TOTP({ secret }).generate({ timestamp: Date.now() + step * 30_000 });

export async function choosePassword(page: Page, link: string) {
  await page.goto(link);
  await page.getByLabel("Nouveau mot de passe").fill(PASSWORD);
  await page.getByLabel("Confirmer le mot de passe").fill(PASSWORD);
  await page.getByRole("button", { name: "Enregistrer le mot de passe" }).click();
  await expect(page.getByText("Votre mot de passe est enregistré")).toBeVisible();
  expect(page.url()).not.toContain("token");
}

export async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.goto("/connexion");
  await page.getByLabel("Adresse électronique").fill(email);
  await page.getByLabel("Mot de passe", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Se connecter" }).click();
}

/** Active le second facteur imposé aux administrateurs, et renvoie son secret. */
export async function enableTwoFactor(page: Page): Promise<string> {
  await expect(page.getByRole("heading", { name: "Protégez votre compte" })).toBeVisible();
  await page.getByLabel("Mot de passe actuel").fill(PASSWORD);
  await page.getByRole("button", { name: "Continuer" }).click();
  const secret = (await page.locator("code").innerText()).replaceAll(" ", "");
  await page.getByLabel("Code affiché par l’application").fill(code(secret));
  await page.getByRole("button", { name: "Activer" }).click();
  return secret;
}
