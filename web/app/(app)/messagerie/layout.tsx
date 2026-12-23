"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { mutate } from "swr";
import { Field, Form } from "@/components/form";
import { Icon } from "@/components/icons";
import { PeopleSearch } from "@/components/people-search";
import { Button, Loading, Modal, Notice, PageHeader } from "@/components/ui";
import { api, call, type Conversation, type Person } from "@/lib/api";
import { isMuted, useConversations } from "@/lib/chat";
import { formatDate, formatTime } from "@/lib/format";
import { problemText, useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";

export default function ChatLayout({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const { can } = useSession();
  const { id } = useParams<{ id?: string }>();
  const [creating, setCreating] = useState<"direct" | "group">();
  const { data, error, mutate: reload } = useConversations();
  return (
    <div className="flex h-[calc(100dvh-5.5rem)] min-h-105 flex-col gap-4 sm:h-[calc(100dvh-6.5rem)] lg:h-[calc(100dvh-3rem)]">
      <div className={id ? "max-lg:hidden" : ""}>
        <PageHeader title={t("nav.chat")} subtitle={t("chat.subtitle")}>
          {can("conversations.create_group") && <Button icon="users" onClick={() => setCreating("group")}>{t("chat.new_group")}</Button>}
          <Button variant="primary" icon="plus" onClick={() => setCreating("direct")}>{t("chat.new")}</Button>
        </PageHeader>
      </div>
      <div className="flex min-h-0 flex-1 overflow-hidden rounded-2xl border border-line bg-white">
        <nav aria-label={t("chat.subtitle")} className={`w-full overflow-y-auto border-line lg:w-72 lg:flex-none lg:border-r ${id ? "max-lg:hidden" : ""}`}>
          {!data ? <Loading error={error} retry={() => void reload()} />
            : data.length === 0 ? <p className="p-4 leading-normal text-muted">{t("chat.none")}</p>
            : <ul>{data.map((item) => <li key={item.id}><Row item={item} current={item.id === id} /></li>)}</ul>}
        </nav>
        <div className={`min-w-0 flex-1 ${id ? "" : "max-lg:hidden"}`}>{children}</div>
      </div>
      {creating && <NewConversation type={creating} onClose={() => setCreating(undefined)} />}
    </div>
  );
}

function Row({ item, current }: { item: Conversation; current: boolean }) {
  const { t, locale } = useI18n();
  const { me } = useSession();
  const zone = me.active_organization.timezone;
  const last = item.last_message;
  const day = last && formatDate(last.created_at, zone, locale, t);
  const author = last && (last.sender.id === me.id ? t("chat.you") : item.type === "group" ? last.sender.name : null);
  return (
    <Link href={`/messagerie/${item.id}`} aria-current={current ? "page" : undefined} className={`flex min-h-16 flex-col gap-0.5 border-b border-line px-4 py-3 ${current ? "bg-brand-tint" : "hover:bg-canvas"}`}>
      <span className="flex items-baseline gap-2">
        {item.person?.is_online && <span role="img" aria-label={t("chat.online")} className="size-2 flex-none self-center rounded-full bg-ok" />}
        <span className="min-w-0 flex-1 truncate font-semibold text-ink">{item.name}</span>
        {isMuted(item) && <span role="img" aria-label={t("chat.muted")} className="self-center text-muted"><Icon name="bell_off" size={14} /></span>}
        {last && <time dateTime={last.created_at} className="text-xs text-muted">{day === t("app.today") ? formatTime(last.created_at, zone, locale) : day}</time>}
      </span>
      <span className="flex items-start gap-2 text-[13px] leading-snug">
        <span className={`line-clamp-2 min-w-0 flex-1 break-words ${item.unread_count > 0 ? "font-semibold text-ink" : "text-muted"}`}>
          {last && (last.priority === "urgent" || last.priority === "critical") && <span className="font-semibold text-bad">{t(`chat.priority.${last.priority}`)} · </span>}
          {author && `${author} : `}{last ? last.body || t("chat.file") : t("chat.start")}
        </span>
        {item.unread_count > 0 && <span aria-label={t("chat.unread", { count: item.unread_count })} className="rounded-full bg-brand px-2 text-xs leading-5 font-semibold text-white">{item.unread_count > 99 ? "99+" : item.unread_count}</span>}
      </span>
    </Link>
  );
}

function NewConversation({ type, onClose }: { type: "direct" | "group"; onClose: () => void }) {
  const { t } = useI18n();
  const { me } = useSession();
  const router = useRouter();
  const [people, setPeople] = useState<Person[]>([]);
  const [problem, setProblem] = useState<unknown>();
  const [id] = useState(() => crypto.randomUUID());

  async function create(member_ids: string[], name?: string) {
    const conversation = await call(api.POST("/conversations", { body: { id, type, member_ids, name } }));
    await mutate("conversations");
    onClose();
    router.push(`/messagerie/${conversation.id}`);
  }

  if (type === "direct") {
    return (
      <Modal title={t("chat.new")} onClose={onClose}>
        {Boolean(problem) && <Notice tone="bad">{problemText(problem, t)}</Notice>}
        <PeopleSearch exclude={[me.id]} onChoose={(person) => void create([person.id]).catch(setProblem)} />
      </Modal>
    );
  }
  return (
    <Modal title={t("chat.new_group")} onClose={onClose}>
      <Form submitLabel={t("chat.new_group")} onCancel={onClose} onSave={(values) => create(people.map((person) => person.id), values.text("name"))}>
        <Field name="name" label={t("chat.name")} maxLength={150} />
        {people.length > 0 && (
          <ul aria-label={t("chat.person.selected")} className="flex flex-wrap gap-2">
            {people.map((person) => (
              <li key={person.id}>
                <button type="button" aria-label={t("chat.member.remove", { name: person.name })} onClick={() => setPeople(people.filter((other) => other !== person))}
                  className="flex min-h-11 items-center gap-2 rounded-full bg-brand-tint px-4 font-semibold text-brand-dark">{person.name}<Icon name="cross" size={14} /></button>
              </li>
            ))}
          </ul>
        )}
        <PeopleSearch exclude={[me.id, ...people.map((person) => person.id)]} onChoose={(person) => setPeople([...people, person])} />
      </Form>
    </Modal>
  );
}
