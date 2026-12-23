"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { AttachmentList } from "@/components/attachments";
import { Icon } from "@/components/icons";
import { Badge, Button, Loading, Modal, Notice, type Tone } from "@/components/ui";
import { ApiProblem, type ConversationMember, type Message, type Priority } from "@/lib/api";
import { discard, markRead, readMessages, resend, useConversation, useConversations, useOutgoing, type Outgoing } from "@/lib/chat";
import { formatDate, formatTime } from "@/lib/format";
import { problemText, useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { Composer } from "./composer";
import { Members } from "./members";

type Quote = Pick<Message, "id" | "seq" | "sender" | "body">;

/** Les messages lus jusqu'ici, sans trou : on remonte par le début, on rattrape par la fin. */
function useMessages(id: string, lastSeq: number | undefined) {
  const [messages, setMessages] = useState<Message[]>();
  const [older, setOlder] = useState(false);
  const [error, setError] = useState<unknown>();
  const busy = useRef(false);
  const known = messages?.at(-1)?.seq;

  const catchUp = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      let after = known;
      for (let more = true; more;) {
        const page = await readMessages(id, after === undefined ? {} : { after_seq: after });
        if (after === undefined) setOlder(page.has_more);
        setMessages((current = []) => [...current, ...page.data]);
        more = after !== undefined && page.has_more;
        after = page.data.at(-1)?.seq ?? after ?? 0;
      }
      setError(undefined);
    } catch (problem) {
      setError(problem);
    } finally {
      busy.current = false;
    }
  }, [id, known]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lecture du serveur
    if (messages === undefined || (lastSeq ?? 0) > (known ?? 0)) void catchUp();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- la liste des conversations dit quand relire
  }, [lastSeq, known]);

  useEffect(() => {
    if (!error || !messages) return;
    const timer = setTimeout(() => void catchUp(), 5_000);
    return () => clearTimeout(timer);
  }, [error, messages, catchUp]);

  async function loadOlder() {
    const page = await readMessages(id, { before_seq: messages![0].seq });
    setMessages((current = []) => [...page.data, ...current]);
    setOlder(page.has_more);
  }
  return { messages, error, retry: catchUp, loadOlder: older ? loadOlder : null };
}

export function Thread({ id }: { id: string }) {
  const { t, locale } = useI18n();
  const { me } = useSession();
  const { data: list, error: listError } = useConversations();
  const { data: details, error: detailsError, mutate } = useConversation(id);
  const conversation = list?.find((item) => item.id === id) ?? details;
  const { messages, error, retry, loadOlder } = useMessages(id, conversation?.last_message_seq);
  const outgoing = useOutgoing();
  const [reply, setReply] = useState<Quote>();
  const [panel, setPanel] = useState(false);
  const [searching, setSearching] = useState(false);
  const [atEnd, setAtEnd] = useState(true);
  const [loading, setLoading] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const zone = me.active_organization.timezone;

  const known = messages?.at(-1)?.seq ?? 0;
  const read = conversation?.last_read_seq ?? known;
  useEffect(() => {
    const confirm = () => {
      if (known > read && atEnd && !searching && document.visibilityState === "visible") void markRead(id, known).catch(() => {});
    };
    confirm();
    document.addEventListener("visibilitychange", confirm);
    return () => document.removeEventListener("visibilitychange", confirm);
  }, [id, known, read, atEnd, searching]);

  const items = useMemo(() => {
    const seen = new Set(messages?.map((message) => message.id));
    return outgoing.filter((item) => item.conversationId === id && !seen.has(item.id));
  }, [messages, outgoing, id]);

  const fatal = detailsError ?? (messages ? undefined : error);
  if (fatal instanceof ApiProblem && fatal.status === 404) return <div className="p-4"><Notice tone="info"><p>{t("chat.gone")}</p><Link href="/messagerie" className="font-semibold underline">{t("app.back")}</Link></Notice></div>;
  if (!conversation || !messages) return <div className="p-4"><Loading error={fatal ?? listError} retry={() => { void retry(); void mutate(); }} /></div>;

  const members = details?.members ?? [];
  const group = conversation.type === "group";
  const online = members.filter(({ person }) => person.is_online || person.id === me.id).length;
  const others = members.filter((member) => member.person.id !== me.id);
  const subtitle = group ? t("chat.count", { count: members.length, online })
    : [t(conversation.person?.is_online ? "chat.online" : "chat.offline"), conversation.person?.job_title, conversation.person?.organization.name].filter(Boolean).join(" · ");

  return (
    <div className="flex h-full">
      <section aria-label={conversation.name} className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-2 border-b border-line px-4 py-2.5">
          <Link href="/messagerie" aria-label={t("app.back")} className="-ml-2 flex size-11 flex-none items-center justify-center rounded-lg hover:bg-canvas lg:hidden"><Icon name="back" /></Link>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-base">{conversation.name}</h2>
            <p className="truncate text-[13px] text-muted">{subtitle}</p>
          </div>
          <button type="button" aria-label={t("chat.search")} aria-pressed={searching} onClick={() => setSearching(!searching)} className="flex size-11 flex-none items-center justify-center rounded-lg hover:bg-canvas aria-pressed:bg-brand-tint"><Icon name="search" /></button>
          <button type="button" aria-label={t("chat.info")} onClick={() => setPanel(true)} className="flex size-11 flex-none items-center justify-center rounded-lg hover:bg-canvas xl:hidden"><Icon name={group ? "users" : "user"} /></button>
        </header>
        {searching ? <Search id={id} /> : (
          <div className="relative flex min-h-0 flex-1 flex-col">
            {/* L'ordre inversé garde la vue calée sur la fin, même quand un message arrive ou qu'on remonte l'historique */}
            <div ref={scroller} tabIndex={0} role="log" aria-label={t("chat.subtitle")} onScroll={(event) => setAtEnd(event.currentTarget.scrollTop > -80)}
              className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto bg-canvas">
              <div className="mb-auto flex flex-col gap-3 p-4 sm:px-5">
                {loadOlder && <Button className="self-center" pending={loading} onClick={() => { setLoading(true); void loadOlder().catch(() => {}).finally(() => setLoading(false)); }}>{t("chat.older")}</Button>}
                {messages.length + items.length === 0 && <p className="py-8 text-center text-muted">{t("chat.start")}</p>}
                {messages.map((message, index) => {
                  const day = formatDate(message.created_at, zone, locale, t);
                  const previous = messages[index - 1];
                  return (
                    <Fragment key={message.id}>
                      {(!previous || formatDate(previous.created_at, zone, locale, t) !== day) && <p className="py-1 text-center text-[13px] text-muted">{day}</p>}
                      <Bubble message={message} group={group} members={others} onReply={conversation.can_write ? () => setReply(message) : undefined} />
                    </Fragment>
                  );
                })}
                {items.map((item) => item.sent ? <Bubble key={item.id} message={item.sent} group={group} members={others} /> : <Pending key={item.id} item={item} />)}
              </div>
            </div>
            {!atEnd && known > read && (
              <Button variant="primary" className="absolute bottom-3 left-1/2 -translate-x-1/2" onClick={() => scroller.current?.scrollTo({ top: 0 })}>{t("chat.newer")}</Button>
            )}
          </div>
        )}
        {conversation.can_write ? <Composer conversationId={id} reply={reply} onReplyChange={setReply} onSent={() => scroller.current?.scrollTo({ top: 0 })} />
          : <div className="border-t border-line p-4"><Notice tone="info">{t("chat.closed")}</Notice></div>}
      </section>
      {details && (
        <aside className="hidden w-64 flex-none overflow-y-auto border-l border-line p-4 xl:block"><Members conversation={{ ...details, ...conversation }} members={members} /></aside>
      )}
      {panel && details && <Modal title={group ? t("chat.members") : conversation.name} onClose={() => setPanel(false)}><Members conversation={{ ...details, ...conversation }} members={members} inDialog /></Modal>}
    </div>
  );
}

const priorityTone: Record<Exclude<Priority, "normal">, Tone> = { important: "warn", urgent: "bad", critical: "bad" };

function PriorityBadge({ priority }: { priority: Priority }) {
  const { t } = useI18n();
  if (priority === "normal") return null;
  if (priority === "critical") return <span className="inline-flex items-center gap-1 rounded-full bg-bad px-2 py-0.5 text-xs font-semibold text-white"><Icon name="warning" size={12} />{t("chat.priority.critical")}</span>;
  return <Badge tone={priorityTone[priority]} icon="warning">{t(`chat.priority.${priority}`)}</Badge>;
}

function Content({ message, mine }: { message: Pick<Message, "body" | "priority" | "reply_to" | "media">; mine: boolean }) {
  const border = message.priority === "critical" ? "border-2 border-bad" : message.priority === "urgent" ? "border-bad-edge" : mine ? "border-brand/25" : "border-line";
  return (
    <div className={`flex flex-col items-start gap-1.5 rounded-2xl border px-3.5 py-2.5 text-[15px] leading-normal text-ink ${border} ${mine ? "bg-brand-tint" : "bg-white"}`}>
      <PriorityBadge priority={message.priority} />
      {message.reply_to && (
        <blockquote className="max-w-full border-l-2 border-brand pl-2.5 text-[13px] text-muted">
          <span className="font-semibold">{message.reply_to.sender.name}</span>
          <span className="line-clamp-2 break-words">{message.reply_to.body || "…"}</span>
        </blockquote>
      )}
      {message.body && <p className="max-w-full break-words whitespace-pre-wrap">{message.body}</p>}
      {message.media.length > 0 && <div className="w-72 max-w-full"><AttachmentList narrow items={message.media.map((media, position) => ({ id: media.id, media_id: media.id, section_key: null, caption: null, position, media }))} /></div>}
    </div>
  );
}

function Bubble({ message, group, members, onReply }: { message: Message; group: boolean; members: ConversationMember[]; onReply?: () => void }) {
  const { t, locale } = useI18n();
  const { me } = useSession();
  const mine = message.sender.id === me.id;
  const readers = members.filter((member) => member.last_read_seq >= message.seq).length;
  const received = members.some((member) => member.last_delivered_seq >= message.seq);
  const state = !mine || members.length === 0 ? "" : group && readers > 0 ? t("chat.read_by", { count: readers, total: members.length }) : t(readers > 0 ? "chat.read" : received ? "chat.delivered" : "chat.sent");
  return (
    <article className={`flex max-w-[85%] flex-col gap-1 sm:max-w-[70%] ${mine ? "items-end self-end" : "items-start self-start"}`}>
      {!mine && group && <p className="text-xs font-semibold text-muted">{message.sender.name}</p>}
      <Content message={message} mine={mine} />
      <p className="flex items-center gap-1 text-xs text-muted">
        <time dateTime={message.created_at}>{formatTime(message.created_at, me.active_organization.timezone, locale)}</time>
        {state && <span>· {state}</span>}
        {onReply && <button type="button" onClick={onReply} aria-label={t("chat.reply", { name: message.sender.name })} className="-my-2 flex size-9 items-center justify-center rounded-lg hover:bg-neutral-tint"><Icon name="reply" size={16} /></button>}
      </p>
    </article>
  );
}

function Pending({ item }: { item: Outgoing }) {
  const { t } = useI18n();
  const reasons = item.problem instanceof ApiProblem ? Object.values(item.problem.errors).flat() : [];
  return (
    <article className="flex max-w-[85%] flex-col items-end gap-1 self-end sm:max-w-[70%]">
      <Content message={item} mine />
      {item.problem ? (
        <div role="alert" className="text-right text-[13px] text-bad">
          <p>{t("chat.failed", { reason: reasons[0] ?? problemText(item.problem, t) })}</p>
          <button type="button" onClick={() => resend(item)} className="min-h-11 px-2 font-semibold underline">{t("app.retry")}</button>
          <button type="button" onClick={() => discard(item.id)} className="min-h-11 px-2 font-semibold underline">{t("chat.discard")}</button>
        </div>
      ) : <p className="text-xs text-muted">{t(item.waiting ? "chat.waiting" : "chat.sending")}</p>}
    </article>
  );
}

function Search({ id }: { id: string }) {
  const { t, locale } = useI18n();
  const { me } = useSession();
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text]);
  const { data, error } = useSWR(query.length < 2 ? null : ["search", id, query], () => readMessages(id, { q: query }));
  const zone = me.active_organization.timezone;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto bg-canvas p-4">
      <input type="search" autoFocus value={text} onChange={(event) => setText(event.target.value)} aria-label={t("chat.search")} placeholder={t("chat.search.hint")} className="h-11 w-full flex-none rounded-lg border border-edge bg-white px-3 text-[15px]" />
      {query.length >= 2 && !data && <Loading error={error} />}
      {data?.data.length === 0 && <p className="text-muted">{t("chat.search.none")}</p>}
      <ul className="flex flex-col gap-3">
        {data?.data.toReversed().map((message) => (
          <li key={message.id}>
            <p className="mb-1 text-xs text-muted">{message.sender.name} · {formatDate(message.created_at, zone, locale, t)}, {formatTime(message.created_at, zone, locale)}</p>
            <Content message={message} mine={message.sender.id === me.id} />
          </li>
        ))}
      </ul>
    </div>
  );
}
