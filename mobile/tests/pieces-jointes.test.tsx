import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react-native";
import * as Audio from "expo-audio";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import * as Network from "expo-network";
import { Alert } from "react-native";
import type { Report } from "@/lib/api";
import { artisan } from "./environment";
import { audio, image, source, stored } from "./samples";
import { clearPhone, elsewhere, fill, goOffline, goOnline, network, press, see, signIn, start, wait } from "./helpers";

const { File } = FileSystem as unknown as { File: { previews: { mimeType: string; bytes: Uint8Array }[] } };
const photos = (ImagePicker as unknown as { picked: { photos: object[]; camera: boolean } }).picked;
const documents = (DocumentPicker as unknown as { picked: { documents: object[] } }).picked;
const { recorder } = Audio as unknown as { recorder: { uri: string | null } };
const phoneNetwork = (Network as unknown as { network: { type: string } }).network;

const report = async (): Promise<Report> => {
  const { data } = await elsewhere("GET", "/reports");
  return elsewhere("GET", `/reports/${data[0].id}`);
};
const later = { timeout: 12_000 };

async function open() {
  await start();
  await signIn("grace@example.org");
  await see("Rédiger le rapport du jour");
  await press("Envois");
  await see(/^Dernier échange/);
  await press("Accueil");
  await press("Rédiger le rapport du jour");
}
async function write() {
  await fill("Mission du jour", "Supervision des centres");
  for (const [row, label] of [[/^Objectif de la mission/, "Objectif de la mission"], [/^Activités réalisées/, "Activités réalisées"], [/^Résultats obtenus/, "Résultats obtenus"]] as const) {
    await press(row);
    await fill(label, "Texte de la rubrique.");
    await press("Retour");
  }
}
async function submit() {
  await press("Soumettre le rapport");
  await waitFor(() => expect(Alert.alert).toHaveBeenCalled(), wait);
  await act(async () => jest.mocked(Alert.alert).mock.lastCall?.[2]?.find((button) => button.text === "Soumettre le rapport")?.onPress?.());
}

beforeEach(async () => {
  await clearPhone();
  artisan("tinker", "--execute", "DB::connection('owner')->unprepared('TRUNCATE daily_reports, media_files, sync_operations CASCADE'); Cache::flush();");
  jest.spyOn(Alert, "alert").mockImplementation(() => {});
  photos.photos = [{ uri: source("IMG_1.HEIC", image), fileName: "IMG_1.HEIC", width: 4000, height: 3000 }];
  photos.camera = true;
  phoneNetwork.type = "CELLULAR";
  File.previews.length = 0;
});
afterEach(async () => {
  await cleanup();
  goOnline();
  jest.restoreAllMocks();
});

test("photo et audio pris hors ligne survivent à la fermeture, partent par morceaux, puis le rapport est soumis", async () => {
  await open();
  goOffline();
  await write();
  await press(/^Pièces jointes/);
  await press("Prendre une photo");
  await fill(/^Légende de photo-/, "Registre du centre A");
  recorder.uri = source("voix.m4a", audio);
  await press("Enregistrer un audio");
  await see("1:05");
  await press("Terminer l’enregistrement");
  await see(/^audio-/);
  expect(stored()).toHaveLength(2);
  await press("Retour");
  await submit();
  await see(/^Ce rapport partira/);
  await cleanup();

  // Une réponse perdue au milieu de l'envoi : le serveur a le morceau, le téléphone l'apprend et continue
  const chunks: number[] = [];
  globalThis.fetch = async (...request) => {
    const response = await network(...request);
    if (request[1]?.method === "PATCH") {
      chunks.push((request[1].body as Uint8Array).length);
      if (chunks.length === 2) throw new TypeError("Network request failed");
    }
    return response;
  };
  await start();
  await waitFor(() => expect(chunks).toHaveLength(2), later);
  await press(/^Envois/);
  await see(/Rapport à soumettre, 2 fichier/);
  await press("Envoyer maintenant");
  await screen.findByText("Tout est envoyé.", {}, later);

  const sent = await report();
  expect(sent).toMatchObject({ status: "submitted", attachments: [
    { caption: "Registre du centre A", media: { kind: "image", upload_status: "ready", byte_size: image.length, has_thumbnail: true } },
    { media: { kind: "audio", upload_status: "ready", duration_ms: 65_000 } },
  ] });
  expect(Math.max(...chunks)).toBe(256 * 1024);
  expect(stored()).toHaveLength(0); // le téléphone ne garde pas ce que le serveur a vérifié

  await press(/^Accueil/);
  await press(/Soumis$/);
  await press("Ouvrir Registre du centre A");
  await waitFor(() => expect(File.previews).toHaveLength(1), wait);
  expect(image.equals(File.previews[0].bytes)).toBe(true);
});

test("un fichier refusé n’empêche pas le texte de partir, mais bloque la soumission", async () => {
  await open();
  await write();
  await press(/^Pièces jointes/);
  documents.documents = [{ uri: source("film.mp4", "x"), name: "film.mp4" }];
  await press("Joindre un document");
  await see("« film.mp4 » : ce type de fichier n’est pas accepté.");
  documents.documents = [{ uri: source("faux.pdf", "pas un PDF"), name: "faux.pdf" }];
  await press("Joindre un document");
  await screen.findByText(/^Refusé :/, {}, later);
  await press("Retour");
  await press("Soumettre le rapport");
  await see("Retirez les fichiers refusés avant de soumettre.");
  expect(Alert.alert).not.toHaveBeenCalled();
  expect((await report()).mission_title).toBe("Supervision des centres");

  await press(/^Pièces jointes/);
  await press("Retirer faux.pdf");
  await press("Retour");
  await submit();
  await screen.findByText("Soumis", {}, later);
  expect((await report()).attachments).toHaveLength(0);
  expect(stored()).toHaveLength(0);
});

test("avec l’option Wi-Fi, le texte part et les fichiers attendent", async () => {
  await open();
  await write();
  await press("Retour");
  await press(/^Envois/);
  await act(async () => fireEvent(await screen.findByLabelText("Envoyer les fichiers en Wi-Fi seulement", {}, wait), "valueChange", true));
  await press(/^Accueil/);
  await press(/Brouillon$/);
  await press(/^Pièces jointes/);
  await press("Choisir des photos");
  await see(/attend le Wi-Fi$/);
  await press("Retour");
  await submit();
  await waitFor(async () => expect(await report()).toMatchObject({ status: "draft", attachments: [{ media: { original_name: "IMG_1.jpg", upload_status: "pending" } }] }), later);

  phoneNetwork.type = "WIFI";
  await press("Retour");
  await press(/^Envois/);
  await press("Envoyer maintenant");
  await screen.findByText("Tout est envoyé.", {}, later);
  expect(await report()).toMatchObject({ status: "submitted", attachments: [{ media: { upload_status: "ready" } }] });
});

test("sans accès à l’appareil photo, l’écran dit quoi faire ; la déconnexion efface les fichiers", async () => {
  await open();
  goOffline();
  await press(/^Pièces jointes/);
  photos.camera = false;
  await press("Prendre une photo");
  await see("Autorisez l’appareil photo pour SYCO dans les réglages du téléphone.");
  await press("Choisir des photos");
  await see("IMG_1.jpg");
  expect(stored()).toHaveLength(1);
  await cleanup();
  await clearPhone();
  expect(stored()).toHaveLength(0);
});
