"use client";

import { useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { Button, Notice } from "@/components/ui";
import { ApiProblem, type Media, type Message, type Priority } from "@/lib/api";
import { send } from "@/lib/chat";
import { formatSize } from "@/lib/format";
import { problemText, useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { ACCEPTED, declare, digest, typeOf, upload, useUploads } from "@/lib/uploads";

const MAX = 10;
type Quote = Pick<Message, "id" | "seq" | "sender" | "body">;

// Un message commencé se retrouve en revenant dans la conversation
const drafts = new Map<string, { body: string; media: Media[] }>();

export function Composer({ conversationId, reply, onReplyChange, onSent }: { conversationId: string; reply?: Quote; onReplyChange: (reply?: Quote) => void; onSent: () => void }) {
  const { t, locale } = useI18n();
  const { can } = useSession();
  const uploads = useUploads();
  const [draft, setDraftState] = useState(() => drafts.get(conversationId) ?? { body: "", media: [] });
  const [priority, setPriority] = useState<Priority>("normal");
  const [refused, setRefused] = useState<string[]>([]);
  const [preparing, setPreparing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);

  const change = (edit: (current: typeof draft) => typeof draft) => setDraftState((current) => {
    const next = edit(current);
    drafts.set(conversationId, next);
    return next;
  });

  const files = draft.media.map((media) => ({ media, ...uploads.get(media.id) }));
  const ready = files.every(({ media }) => media.upload_status === "ready");
  const sendable = !preparing && ready && (draft.body.trim() !== "" || files.length > 0);

  function submit() {
    if (!sendable) return;
    send(conversationId, { body: draft.body.trim(), priority, reply_to_id: reply?.id ?? null, media: files.map(({ media }) => media),
      reply_to: reply ? { seq: reply.seq, sender: reply.sender, body: reply.body.slice(0, 200) } : null });
    change(() => ({ body: "", media: [] }));
    setPriority("normal");
    setRefused([]);
    onReplyChange(undefined);
    onSent();
    area.current?.focus();
  }

  async function add(chosen: File[]) {
    const problems: string[] = [];
    let count = draft.media.length;
    setPreparing(true);
    for (const file of chosen) {
      if (!typeOf(file)) {
        problems.push(t("attachment.type", { name: file.name }));
      } else if (count >= MAX) {
        problems.push(t("chat.too_many"));
        break;
      } else {
        try {
          const media = await declare(file, await digest(file));
          count += 1;
          change((current) => ({ ...current, media: [...current.media, media] }));
          void upload(media, file);
        } catch (problem) {
          const reasons = problem instanceof ApiProblem ? Object.values(problem.errors).flat() : [];
          problems.push(`« ${file.name} » : ${reasons[0] ?? problemText(problem, t)}`);
        }
      }
    }
    setRefused(problems);
    setPreparing(false);
  }

  const priorities: Priority[] = can("messages.send_urgent") ? ["normal", "important", "urgent", "critical"] : ["normal", "important"];
  return (
    <form onSubmit={(event) => { event.preventDefault(); submit(); }} className="flex flex-col gap-2 border-t border-line p-4">
      {reply && (
        <div className="flex items-center gap-2 border-l-2 border-brand pl-3 text-[13px] text-muted">
          <p className="min-w-0 flex-1"><span className="font-semibold">{t("chat.reply", { name: reply.sender.name })}</span><span className="line-clamp-1 break-words">{reply.body || t("chat.file")}</span></p>
          <button type="button" aria-label={t("chat.reply.cancel")} onClick={() => onReplyChange(undefined)} className="flex size-11 flex-none items-center justify-center rounded-lg hover:bg-canvas"><Icon name="cross" size={16} /></button>
        </div>
      )}
      {refused.length > 0 && <Notice tone="bad">{refused.map((text) => <p key={text}>{text}</p>)}</Notice>}
      <ul className="flex max-h-36 flex-col overflow-y-auto empty:hidden">
        {files.map(({ media, waiting, problem }) => (
          <li key={media.id} className="flex items-center gap-2 text-[13px]">
            <Icon name={media.kind === "document" ? "report" : media.kind} size={18} />
            <span className="min-w-0 flex-1 truncate text-ink">{media.original_name}</span>
            <span className={problem || media.upload_status === "rejected" ? "text-bad" : "text-muted"}>
              {problem ? problemText(problem, t) : media.upload_status === "ready" ? formatSize(media.byte_size, locale) : media.upload_status === "rejected" ? t("attachment.rejected")
                : waiting ? t("chat.waiting") : media.upload_status === "verifying" ? t("attachment.verifying") : t("attachment.sending", { percent: Math.floor((media.received_bytes / media.byte_size) * 100) })}
            </span>
            <button type="button" aria-label={t("attachment.remove", { name: media.original_name })} onClick={() => change((current) => ({ ...current, media: current.media.filter(({ id }) => id !== media.id) }))}
              className="flex size-11 flex-none items-center justify-center rounded-lg text-bad hover:bg-bad-tint"><Icon name="cross" size={16} /></button>
          </li>
        ))}
      </ul>
      <textarea ref={area} rows={2} maxLength={4000} value={draft.body} onChange={(event) => change((current) => ({ ...current, body: event.target.value }))} aria-label={t("chat.message")} placeholder={t("chat.message")}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || !window.matchMedia("(pointer: fine)").matches) return;
          event.preventDefault();
          submit();
        }}
        className="field-sizing-content max-h-40 min-h-11 w-full resize-none rounded-lg border border-edge bg-white px-3 py-2.5 text-[15px] leading-normal text-body sm:min-h-16" />
      <div className="flex items-center gap-2">
        <input ref={input} type="file" multiple accept={ACCEPTED} aria-label={t("chat.attach")} tabIndex={-1} className="hidden" onChange={(event) => { void add([...(event.target.files ?? [])]); event.target.value = ""; }} />
        <button type="button" aria-label={t("chat.attach")} disabled={preparing} onClick={() => input.current?.click()} className="flex size-11 flex-none items-center justify-center rounded-lg hover:bg-canvas"><Icon name="attach" /></button>
        <select aria-label={t("chat.priority")} value={priority} onChange={(event) => setPriority(event.target.value as Priority)} className="h-11 rounded-lg border border-edge bg-white px-3 text-body">
          {priorities.map((value) => <option key={value} value={value}>{t(`chat.priority.${value}`)}</option>)}
        </select>
        <Button type="submit" variant="primary" icon="send" disabled={!sendable} className="ml-auto">{t("chat.send")}</Button>
      </div>
      <p className="text-[13px] leading-snug text-muted">{t("chat.notice")}</p>
    </form>
  );
}
