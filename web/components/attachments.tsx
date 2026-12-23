"use client";

import { useRef, useState } from "react";
import useSWR from "swr";
import { api, ApiProblem, call, type Attachment, type Media } from "@/lib/api";
import { formatSize } from "@/lib/format";
import { problemText, useI18n } from "@/lib/i18n";
import { ACCEPTED, declare, digest, isRunning, typeOf, upload, useUploads } from "@/lib/uploads";
import { Icon } from "./icons";
import { Button, Card, Loading, Modal, Notice } from "./ui";

const MAX = 50;

/** Adresse du fichier, valable 5 minutes. On n'en garde que le chemin : le site et l'API ont la même origine. */
const useLink = (media: Media, variant: "original" | "thumbnail", enabled = true) =>
  useSWR(enabled ? ["media", media.id, variant] : null, async () => {
    const { url } = await call(api.GET("/media/{media_id}/content", { params: { path: { media_id: media.id }, query: { variant } } }));
    return new URL(url).pathname;
  }, { revalidateOnFocus: false, dedupingInterval: 240_000 });

function Preview({ media }: { media: Media }) {
  const { data } = useLink(media, "thumbnail", media.has_thumbnail && media.upload_status === "ready");
  return (
    <span className="flex size-14 flex-none items-center justify-center overflow-hidden rounded-lg bg-brand-tint text-brand-dark">
      {/* eslint-disable-next-line @next/next/no-img-element -- adresse privée et temporaire, déjà à la bonne taille */}
      {data ? <img src={data} alt="" className="size-full object-cover" /> : <Icon name={media.kind === "document" ? "report" : media.kind} size={24} />}
    </span>
  );
}

function Viewer({ item, onClose }: { item: Attachment; onClose: () => void }) {
  const { t } = useI18n();
  const { media } = item;
  const { data, error, mutate } = useLink(media, "original");
  return (
    <Modal title={item.caption || media.original_name} onClose={onClose}>
      {!data ? <Loading error={error} retry={() => void mutate()} /> : (
        <div className="flex flex-col items-start gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- adresse privée et temporaire */}
          {media.kind === "image" && <img src={data} alt={item.caption || media.original_name} className="max-h-[60vh] w-full object-contain" />}
          {media.kind === "audio" && <audio controls src={data} className="w-full" />}
          <p className="break-all text-muted">{media.original_name}</p>
          <a href={data} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center font-semibold text-brand hover:underline">{t("attachment.file")}</a>
        </div>
      )}
    </Modal>
  );
}

/** Pièces jointes en lecture. Celles qui ne sont pas arrivées ne s'ouvrent pas. */
export function AttachmentList({ items, narrow }: { items: Attachment[]; narrow?: boolean }) {
  const { t, locale } = useI18n();
  const [shown, setShown] = useState<Attachment>();
  return (
    <>
      <ul className={`grid gap-2 ${narrow ? "" : "mt-2 sm:grid-cols-2"}`}>
        {items.map((item) => {
          const { media } = item;
          const ready = media.upload_status === "ready";
          return (
            <li key={item.id}>
              <button type="button" disabled={!ready} onClick={() => setShown(item)} aria-label={ready ? t("attachment.open", { name: item.caption || media.original_name }) : undefined}
                className="flex w-full items-center gap-3 rounded-xl border border-line p-2 text-left enabled:hover:bg-canvas">
                <Preview media={media} />
                <span className="min-w-0 leading-snug">
                  <span className="line-clamp-2 font-semibold break-words text-ink">{item.caption || media.original_name}</span>
                  <span className="text-[13px] text-muted">{ready ? formatSize(media.byte_size, locale) : t("attachment.missing")}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {shown && <Viewer item={shown} onClose={() => setShown(undefined)} />}
    </>
  );
}

type EditorProps = {
  items: Attachment[];
  onChange: (edit: (items: Attachment[]) => Attachment[]) => void;
  /** Le serveur connaît le fichier : le rapport peut le citer aussitôt. */
  onAdded: () => void;
};

export function AttachmentEditor({ items, onChange, onAdded }: EditorProps) {
  const { t, locale } = useI18n();
  const uploads = useUploads();
  const input = useRef<HTMLInputElement>(null);
  const [refused, setRefused] = useState<string[]>([]);
  const [preparing, setPreparing] = useState(false);

  async function add(files: File[]) {
    const problems: string[] = [];
    const known = [...items];
    setRefused([]);
    setPreparing(true);
    for (const file of files) {
      if (!typeOf(file)) {
        problems.push(t("attachment.type", { name: file.name }));
        continue;
      }
      try {
        const sha256 = await digest(file);
        const same = known.find(({ media }) => media.sha256 === sha256 && uploads.get(media.id)?.media.upload_status !== "rejected" && media.upload_status !== "rejected");
        if (same) {
          // Déjà joint : un envoi inachevé repart d'où il s'est arrêté
          void upload(await call(api.GET("/media/{media_id}", { params: { path: { media_id: same.media_id } } })), file);
          continue;
        }
        if (known.length >= MAX) {
          problems.push(t("attachment.too_many"));
          break;
        }
        const media = await declare(file, sha256);
        const item: Attachment = { id: crypto.randomUUID(), media_id: media.id, section_key: null, caption: null, position: known.length, media };
        known.push(item);
        onChange((current) => [...current, item]);
        onAdded();
        void upload(media, file);
      } catch (problem) {
        const reasons = problem instanceof ApiProblem ? Object.values(problem.errors).flat() : [];
        problems.push(`« ${file.name} » : ${reasons[0] ?? problemText(problem, t)}`);
      }
    }
    setRefused(problems);
    setPreparing(false);
  }

  return (
    <Card title={t("report.attachments")} hint={t("attachment.hint")}
      aside={<Button icon="plus" pending={preparing} onClick={() => input.current?.click()}>{t("attachment.add")}</Button>}>
      <input ref={input} type="file" multiple accept={ACCEPTED} aria-label={t("attachment.add")} tabIndex={-1} className="hidden"
        onChange={(event) => { void add([...(event.target.files ?? [])]); event.target.value = ""; }} />
      <div className="flex flex-col gap-3">
        {refused.length > 0 && <Notice tone="bad">{refused.map((text) => <p key={text}>{text}</p>)}</Notice>}
        {items.length === 0 && <p className="text-muted">{t("attachment.none")}</p>}
        <ul className="flex flex-col gap-3 empty:hidden">
          {items.map((item) => {
            const { media, waiting, problem } = uploads.get(item.media_id) ?? { media: item.media };
            const name = media.original_name;
            const percent = Math.floor((media.received_bytes / media.byte_size) * 100);
            const state = problem ? problemText(problem, t)
              : media.upload_status === "ready" ? formatSize(media.byte_size, locale)
              : media.upload_status === "rejected" ? t("attachment.rejected")
              : waiting ? t("attachment.waiting")
              : media.upload_status === "verifying" ? t("attachment.verifying")
              : isRunning(media.id) ? t("attachment.sending", { percent }) : t("attachment.stopped");
            const bad = Boolean(problem) || media.upload_status === "rejected";
            return (
              <li key={item.id} className="flex items-start gap-3">
                <Preview media={media} />
                <div className="min-w-0 flex-1">
                  <input type="text" maxLength={500} value={item.caption ?? ""} placeholder={t("attachment.caption.placeholder")} aria-label={t("attachment.caption", { name })}
                    onChange={(event) => onChange((current) => current.map((other) => (other.id === item.id ? { ...other, caption: event.target.value } : other)))}
                    className="h-11 w-full rounded-lg border border-edge bg-white px-3 text-[15px] text-body" />
                  <p className="mt-1 text-[13px] leading-snug break-words text-muted">{name} · <span className={bad ? "text-bad" : ""}>{state}</span></p>
                </div>
                <button type="button" aria-label={t("attachment.remove", { name })} onClick={() => onChange((current) => current.filter(({ id }) => id !== item.id))}
                  className="flex size-11 flex-none items-center justify-center rounded-lg text-bad hover:bg-bad-tint"><Icon name="cross" /></button>
              </li>
            );
          })}
        </ul>
      </div>
    </Card>
  );
}
