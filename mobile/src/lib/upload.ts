import * as Crypto from "expo-crypto";
import { ApiProblem, type Media } from "./api";
import { readChunk, type LocalFile } from "./files";
import type { useSession } from "./session";
import { deviceId } from "./vault";

export type Send = ReturnType<typeof useSession>["send"];

const CHUNK = 256 * 1024; // une coupure ne fait perdre que peu
const CHECK_EVERY = 1500;

/** Le serveur a répondu non. Le reste, réseau coupé ou panne, se réessaie. */
export const isRefusal = (problem: unknown): problem is ApiProblem => problem instanceof ApiProblem && problem.code !== "NETWORK" && problem.status !== 401 && problem.status !== 429 && problem.status < 500;

/** Le serveur reconnaît un envoi répété à sa clé. */
export const syncHeaders = async (key: string) => ({ "Idempotency-Key": key, "X-Device-Id": await deviceId() });

/** Annonce un fichier au serveur, avant son contenu. */
export const declare = ({ id, kind, original_name, mime_type, byte_size, sha256, duration_ms, captured_at }: Media, send: Send) =>
  send<Media>("POST", "/media", { id, kind, original_name, mime_type, byte_size, sha256, duration_ms, captured_at });

/** Fait avancer un fichier annoncé : le morceau suivant, la fin, ou l'attente du contrôle. Renvoie son état. */
export async function sendNext(file: LocalFile, send: Send): Promise<Media> {
  const { media } = file.attachment;
  const path = `/media/${media.id}`;
  const again = (code: string) => (problem: unknown) => {
    if (problem instanceof ApiProblem && problem.code === code) return send<Media>("GET", path); // le serveur dit où reprendre
    throw problem;
  };
  let next: Media;
  if (media.upload_status === "verifying") {
    await new Promise((resolve) => setTimeout(resolve, CHECK_EVERY));
    next = await send<Media>("GET", path);
  } else if (media.received_bytes < media.byte_size) {
    const chunk = await readChunk(file, media.received_bytes, CHUNK);
    if (!chunk?.length) throw new ApiProblem(410, "FILE_LOST", "Fichier absent du téléphone");
    next = await send<Media>("PATCH", path, chunk, { "Upload-Offset": String(media.received_bytes) }).catch(again("MEDIA_OFFSET_MISMATCH"));
  } else {
    next = await send<Media>("POST", `${path}/complete`, undefined, await syncHeaders(Crypto.randomUUID())).catch(again("MEDIA_INCOMPLETE"));
  }
  if (next.upload_status === "rejected") throw new ApiProblem(409, "MEDIA_REJECTED", "Fichier refusé au contrôle");
  return next;
}
