import * as Crypto from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";
import type { Attachment, Media } from "./api";

/**
 * Pièces jointes en attente d'envoi, dans le dossier privé de l'application.
 * Seul leur nom est gardé dans la base : iOS change l'adresse du dossier à chaque mise à jour.
 */
const waiting = () => new Directory(Paths.document, "pieces");
const opened = () => new Directory(Paths.cache, "ouverts");
const MAX_BYTES = 100 * 1024 * 1024; // limite la plus haute qu'une organisation puisse régler

const OFFICE = "application/vnd.openxmlformats-officedocument.";
const OPEN = "application/vnd.oasis.opendocument.";
export const TYPES: Record<string, [Media["kind"], string]> = {
  jpg: ["image", "image/jpeg"], jpeg: ["image", "image/jpeg"], png: ["image", "image/png"], webp: ["image", "image/webp"],
  m4a: ["audio", "audio/mp4"], aac: ["audio", "audio/aac"], mp3: ["audio", "audio/mpeg"], ogg: ["audio", "audio/ogg"], wav: ["audio", "audio/wav"],
  pdf: ["document", "application/pdf"], docx: ["document", `${OFFICE}wordprocessingml.document`], xlsx: ["document", `${OFFICE}spreadsheetml.sheet`],
  odt: ["document", `${OPEN}text`], ods: ["document", `${OPEN}spreadsheet`], txt: ["document", "text/plain"], csv: ["document", "text/csv"],
};
const extensionOf = (name: string) => name.split(".").pop()?.toLowerCase() ?? "";

/** Fichier de ce téléphone que le serveur n'a pas encore vérifié. */
export type LocalFile = {
  attachment: Attachment;
  /** Nom dans le dossier privé. */
  name: string;
  /** Le serveur connaît le fichier : le rapport peut le citer. */
  declared: boolean;
  /** Refus du serveur. Le fichier est à retirer. */
  problem: string | null;
};

export class UnusableFile extends Error {
  constructor(readonly reason: "type" | "size", readonly file: string) {
    super(reason);
  }
}

type Source = { uri: string; name: string; captured_at?: string; duration_ms?: number };

/** Copie un fichier dans le dossier privé et calcule son empreinte. */
export async function keep({ uri, name, captured_at, duration_ms }: Source): Promise<LocalFile> {
  const type = TYPES[extensionOf(name)];
  if (!type) throw new UnusableFile("type", name);
  const source = new File(uri);
  if (source.size > MAX_BYTES) throw new UnusableFile("size", name);
  const id = Crypto.randomUUID();
  const stored = `${id}.${extensionOf(name)}`;
  waiting().create({ intermediates: true, idempotent: true });
  const file = new File(waiting(), stored);
  await source.copy(file);
  const digest = await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, await file.bytes());
  const media: Media = {
    id, kind: type[0], original_name: name.slice(-255), mime_type: type[1], byte_size: file.size, received_bytes: 0, upload_status: "pending", has_thumbnail: false,
    sha256: [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join(""), duration_ms: duration_ms ?? null, captured_at: captured_at ?? new Date().toISOString(),
  };
  return { attachment: { id: Crypto.randomUUID(), media_id: id, section_key: null, caption: null, position: 0, media }, name: stored, declared: false, problem: null };
}

export const uriOf = ({ name }: LocalFile) => new File(waiting(), name).uri;

/** Morceau à envoyer, ou null si le fichier n'est plus sur le téléphone. */
export async function readChunk({ name }: LocalFile, offset: number, length: number): Promise<Uint8Array | null> {
  const file = new File(waiting(), name);
  if (!file.exists) return null;
  const handle = file.open();
  try {
    handle.offset = offset;
    return await handle.readBytes(length);
  } finally {
    handle.close();
  }
}

export function forget({ name }: LocalFile) {
  const file = new File(waiting(), name);
  if (file.exists) file.delete();
}

/** Ouvre un fichier avec une application du téléphone. Celui du serveur est d'abord copié dans un dossier temporaire. */
export async function openFile(media: Media, from: { local: LocalFile } | { url: string }) {
  let file: File;
  if ("local" in from) file = new File(waiting(), from.local.name);
  else {
    opened().create({ intermediates: true, idempotent: true });
    file = new File(opened(), `${media.id}.${extensionOf(media.original_name)}`);
    if (!file.exists) file = await File.downloadFileAsync(from.url, file);
  }
  await file.preview({ mimeType: media.mime_type, title: media.original_name });
}

/** Au démarrage : efface les fichiers ouverts la dernière fois, et ceux qu'aucun rapport ni message ne cite plus. */
export function sweep(kept: Set<string>) {
  if (opened().exists) opened().delete();
  if (waiting().exists) waiting().list().filter(({ name }) => !kept.has(name)).forEach((file) => file.delete());
}

export const eraseFiles = () => [waiting(), opened()].forEach((directory) => { if (directory.exists) directory.delete(); });
