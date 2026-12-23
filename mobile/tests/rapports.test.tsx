import { act, cleanup, screen, waitFor } from "@testing-library/react-native";
import { Alert } from "react-native";
import type { Report } from "@/lib/api";
import { artisan, password } from "./environment";
import { clearPhone, elsewhere, files, fill, goOffline, goOnline, network, press, see, signIn, start, vault, wait } from "./helpers";

const alert = () => jest.mocked(Alert.alert);
const confirm = async (text: string) => {
  await waitFor(() => expect(alert()).toHaveBeenCalled(), wait);
  await act(async () => alert().mock.lastCall?.[2]?.find((button) => button.text === text)?.onPress?.());
  alert().mockClear();
};
const reports = async (): Promise<Report[]> => {
  const { data } = await elsewhere("GET", "/reports");
  return Promise.all(data.map(({ id }: Report) => elsewhere("GET", `/reports/${id}`)));
};
const textIn = (report: Report, key: string) => JSON.stringify(report.sections.find((section) => section.section_key === key)?.content);
const sendNow = () => press("Envoyer maintenant");

async function open() {
  await start();
  await signIn("grace@example.org");
  await see("Rédiger le rapport du jour");
  await press("Envois");
  await see(/^Dernier échange/); // modèle et zones reçus
  await press("Accueil");
}

async function write() {
  await press("Rédiger le rapport du jour");
  await fill("Mission du jour", "Supervision des centres");
  await press(/^Zone/);
  await fill("Rechercher", "fictive 1");
  await press(/^Zone fictive 1/);
  await press(/^Objectif de la mission/);
  await fill("Objectif de la mission", "Vérifier les registres.");
  await press("Continuer : Activités réalisées");
  await fill("Activités réalisées", "Visite de trois centres.");
  await press("Retour");
  await press(/^Résultats obtenus/);
  await fill("Résultats obtenus", "Registres à jour.");
  await press("Retour");
}

async function submit() {
  await press("Soumettre le rapport");
  await confirm("Soumettre le rapport");
}

beforeEach(async () => {
  await clearPhone();
  artisan("tinker", "--execute", "DB::connection('owner')->unprepared('TRUNCATE daily_reports, sync_operations CASCADE'); Cache::flush();");
  jest.spyOn(Alert, "alert").mockImplementation(() => {});
});
afterEach(async () => {
  await cleanup();
  goOnline();
  jest.restoreAllMocks();
});

test("un rapport écrit hors ligne survit à la fermeture, puis part seul au retour du réseau", async () => {
  await open();
  goOffline();
  await write();
  await submit();
  await see(/^Ce rapport partira/);
  await cleanup();

  await start();
  await see("À envoyer");
  expect(await reports()).toHaveLength(0);
  await cleanup();

  goOnline();
  await start();
  await see("Soumis");
  const [report] = await reports();
  expect(report).toMatchObject({ status: "submitted", mission_title: "Supervision des centres", zone: { name: "Zone fictive 1" } });
  expect(textIn(report, "activities")).toContain("Visite de trois centres.");
});

test("une réponse perdue ne crée ni doublon ni conflit", async () => {
  await open();
  await write();
  let lost = 0;
  globalThis.fetch = async (...request) => {
    const response = await network(...request);
    if (request[1]?.method === "GET" || lost >= 2) return response;
    lost += 1;
    throw new TypeError("Network request failed"); // le serveur a enregistré, le téléphone ne le sait pas
  };
  await submit();
  await press("Retour");
  await press(/^Envois/);
  for (let i = 1; i <= 2; i++) {
    await waitFor(() => expect(lost).toBe(i), wait);
    await see("Encore sur ce téléphone");
    await sendNow();
  }
  await see("Tout est envoyé.");
  expect(await reports()).toMatchObject([{ status: "submitted" }]);
});

test("les rubriques obligatoires sont signalées sans réseau", async () => {
  await open();
  await press("Rédiger le rapport du jour");
  goOffline();
  await press("Soumettre le rapport");
  await see("À compléter avant de soumettre : Mission du jour, Objectif de la mission, Activités réalisées, Résultats obtenus.");
  expect(alert()).not.toHaveBeenCalled();
});

test("un conflit avec un autre appareil attend le choix de la personne", async () => {
  await open();
  await write();
  await press("Retour");
  await press(/^Envois/);
  await sendNow();
  await see("Tout est envoyé.");

  const [before] = await reports();
  const change = (location_name: string, { version }: Report) => elsewhere("PUT", `/reports/${before.id}`, {
    base_version: version, report_date: before.report_date, template_id: before.template_id, mission_title: before.mission_title, zone_id: before.zone?.id, location_name,
    sections: before.sections.map(({ section_key, content }) => ({ section_key, content })), attachments: [],
  });
  await change("Centre du site web", before);
  await press(/^Accueil/);
  await press(/Brouillon$/);
  await fill("Lieu", "Centre du téléphone");
  await see(/^Ce rapport a été modifié sur un autre appareil/);
  await press("Garder mon texte");
  await waitFor(async () => expect((await reports())[0].location_name).toBe("Centre du téléphone"), wait);

  await see("Enregistré sur le serveur");
  await change("Centre final", (await reports())[0]);
  await fill("Lieu", "Centre refusé");
  await press("Reprendre l’autre version");
  expect(await screen.findByLabelText("Lieu", {}, wait)).toHaveDisplayValue("Centre final");
});

test("une correction demandée arrive sur le téléphone et garde la mise en forme des autres rubriques", async () => {
  await open();
  await write();
  await submit();
  await see("Soumis");
  const [sent] = await reports();
  const { token } = await elsewhere("POST", "/auth/token", { email: "joel@example.org", password, device: { id: crypto.randomUUID(), platform: "android", app_version: "1" } });
  await elsewhere("POST", `/reports/${sent.id}/reviews`, { decision: "return", version: sent.version, comment: "Précisez le nombre." }, token);
  await cleanup();

  await start();
  await press(/À corriger$/);
  await see("Correction demandée : Précisez le nombre.");
  await press(/^Résultats obtenus/);
  await fill("Résultats obtenus", "Douze registres à jour.");
  await press("Retour");
  await submit();
  await see("Soumis");
  const [corrected] = await reports();
  expect(corrected).toMatchObject({ status: "submitted" });
  expect(textIn(corrected, "results")).toContain("Douze registres");
  expect(textIn(corrected, "objective")).toBe(textIn(sent, "objective"));
});

test("se déconnecter prévient des rapports non envoyés, puis efface la base", async () => {
  await open();
  goOffline();
  await press("Rédiger le rapport du jour");
  await fill("Mission du jour", "Mission perdue");
  await press("Retour");
  await press("Profil");
  await press("Se déconnecter");
  await waitFor(() => expect(alert().mock.lastCall?.[1]).toMatch(/^Attention : 1 élément/), wait);
  await confirm("Se déconnecter");
  await see("Mot de passe oublié");
  expect([...vault.keys()]).toEqual(["device"]);
  expect(files.size).toBe(0);
});

test("une session expirée garde les rapports en attente", async () => {
  await open();
  goOffline();
  await press("Rédiger le rapport du jour");
  await fill("Mission du jour", "Mission gardée");
  await cleanup();

  goOnline();
  await elsewhere("DELETE", "/auth/token");
  await start();
  await see("Votre session a pris fin. Connectez-vous de nouveau.");
  await signIn("grace@example.org");
  await waitFor(async () => expect(await reports()).toMatchObject([{ mission_title: "Mission gardée", status: "draft" }]), wait);
});

test("un brouillon se supprime aussi du serveur", async () => {
  await open();
  await press("Rédiger le rapport du jour");
  await fill("Mission du jour", "Essai");
  await waitFor(async () => expect(await reports()).toHaveLength(1), { timeout: 8_000 });
  await press("Supprimer le brouillon");
  await confirm("Supprimer le brouillon");
  await see("Rédiger le rapport du jour");
  expect(await reports()).toHaveLength(0);
});
