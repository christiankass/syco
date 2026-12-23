"use client";

import { useSyncExternalStore } from "react";
import { api, ApiProblem, call, syncHeaders, type Media } from "./api";

const OFFICE = "application/vnd.openxmlformats-officedocument.";
const OPEN = "application/vnd.oasis.opendocument.";
/** Type annoncé d'après l'extension : les navigateurs ne donnent pas tous le même. */
const TYPES: Record<string, [Media["kind"], string]> = {
  jpg: ["image", "image/jpeg"], jpeg: ["image", "image/jpeg"], png: ["image", "image/png"], webp: ["image", "image/webp"],
  m4a: ["audio", "audio/mp4"], aac: ["audio", "audio/aac"], mp3: ["audio", "audio/mpeg"], ogg: ["audio", "audio/ogg"], wav: ["audio", "audio/wav"],
  pdf: ["document", "application/pdf"], docx: ["document", `${OFFICE}wordprocessingml.document`], xlsx: ["document", `${OFFICE}spreadsheetml.sheet`],
  odt: ["document", `${OPEN}text`], ods: ["document", `${OPEN}spreadsheet`], txt: ["document", "text/plain"], csv: ["document", "text/csv"],
};
export const ACCEPTED = Object.keys(TYPES).map((extension) => `.${extension}`).join(",");
export const typeOf = (file: File) => TYPES[file.name.split(".").pop()?.toLowerCase() ?? ""];

const CHUNK = 1024 * 1024;
const RETRY = 5_000;

export type Upload = { media: Media; waiting?: boolean; problem?: unknown };

// Hors de React : un envoi continue quand la personne change de page dans le site
let uploads: ReadonlyMap<string, Upload> = new Map();
const none: typeof uploads = new Map();
const listeners = new Set<() => void>();

function publish(id: string, upload: Upload) {
  uploads = new Map(uploads).set(id, upload);
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useUploads = () => useSyncExternalStore(subscribe, () => uploads, () => none);

const running = new Set<string>();
export const isRunning = (id: string) => running.has(id);

export async function digest(file: File) {
  const hash = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function declare(file: File, sha256: string): Promise<Media> {
  const [kind, mime_type] = typeOf(file)!;
  return call(api.POST("/media", { body: { id: crypto.randomUUID(), kind, original_name: file.name.slice(-255), mime_type, byte_size: file.size, sha256, captured_at: new Date(file.lastModified).toISOString() } }));
}

export const pause = (ms: number) => new Promise<void>((resolve) => {
  const done = () => { clearTimeout(timer); window.removeEventListener("online", done); resolve(); };
  const timer = setTimeout(done, ms);
  window.addEventListener("online", done);
});

/** Envoie ce qui manque, morceau par morceau, puis attend le contrôle du serveur. Une coupure fait patienter, sans rien perdre. */
export async function upload(media: Media, file: File) {
  const { id } = media;
  if (running.has(id)) return;
  running.add(id);
  const params = { path: { media_id: id } };
  // Un onglet fermé perd la fin d'un envoi : le navigateur demande confirmation
  const warn = (event: BeforeUnloadEvent) => event.preventDefault();
  window.addEventListener("beforeunload", warn);
  publish(id, { media });
  try {
    for (let wait = 1000; media.upload_status !== "ready" && media.upload_status !== "rejected";) {
      try {
        if (media.upload_status === "verifying") {
          await pause(wait);
          wait = Math.min(wait * 1.5, 15_000);
          media = await call(api.GET("/media/{media_id}", { params }));
        } else if (media.received_bytes < media.byte_size) {
          const from = media.received_bytes;
          media = await call(api.PATCH("/media/{media_id}", {
            params: { ...params, header: { "Upload-Offset": from } }, headers: { "Content-Type": "application/offset+octet-stream" },
            body: file.slice(from, from + CHUNK) as unknown as string, bodySerializer: (body: unknown) => body as Blob,
          }));
        } else {
          media = await call(api.POST("/media/{media_id}/complete", { params: { ...params, header: syncHeaders() } }));
        }
        publish(id, { media });
      } catch (problem) {
        if (!(problem instanceof ApiProblem)) throw problem;
        if (problem.conflict.received_bytes !== undefined) {
          // Le serveur dit où reprendre
          media = await call(api.GET("/media/{media_id}", { params }));
        } else if (problem.code === "NETWORK" || problem.status === 429 || problem.status >= 500) {
          publish(id, { media, waiting: true });
          await pause((problem.retryAfter ?? 0) * 1000 || RETRY);
        } else {
          throw problem;
        }
      }
    }
  } catch (problem) {
    publish(id, { media, problem });
  } finally {
    running.delete(id);
    window.removeEventListener("beforeunload", warn);
  }
}
