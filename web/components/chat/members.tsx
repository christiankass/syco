"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { mutate } from "swr";
import { Confirm, Field, Form } from "@/components/form";
import { Icon } from "@/components/icons";
import { PeopleSearch } from "@/components/people-search";
import { Button, Modal, Notice } from "@/components/ui";
import { api, call, type Conversation, type ConversationMember } from "@/lib/api";
import { isMuted } from "@/lib/chat";
import { problemText, useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";

const farAway = () => new Date(Date.now() + 10 * 365 * 86_400_000).toISOString();

/** Personnes de la conversation, et réglages du groupe pour ses administrateurs. */
export function Members({ conversation, members, inDialog }: { conversation: Conversation; members: ConversationMember[]; inDialog?: boolean }) {
  const { t } = useI18n();
  const { me } = useSession();
  const router = useRouter();
  const [dialog, setDialog] = useState<"add" | "rename" | "leave" | ConversationMember>();
  const [problem, setProblem] = useState<unknown>();
  const { id } = conversation;
  const group = conversation.type === "group";
  const admin = group && conversation.role === "admin";
  const close = () => setDialog(undefined);
  const refresh = () => Promise.all([mutate("conversations"), mutate(["conversation", id])]);
  const path = { conversation_id: id };

  async function put(user_id: string, role: "admin" | "member") {
    setProblem(undefined);
    try {
      await call(api.PUT("/conversations/{conversation_id}/members/{user_id}", { params: { path: { ...path, user_id } }, body: { role } }));
      await refresh();
      close();
    } catch (error) {
      setProblem(error);
    }
  }
  const remove = async (user_id: string) => {
    await call(api.DELETE("/conversations/{conversation_id}/members/{user_id}", { params: { path: { ...path, user_id } } }));
    if (user_id === me.id) router.replace("/messagerie");
    await refresh();
  };
  const mute = async () => {
    const muted_until = isMuted(conversation) ? null : farAway();
    await call(api.PUT("/conversations/{conversation_id}/mute", { params: { path }, body: { muted_until } })).then(refresh, setProblem);
  };

  return (
    <div className="flex flex-col gap-4">
      {!inDialog && <h2 className="text-base">{t(group ? "chat.members" : "chat.info")}</h2>}
      {Boolean(problem) && <Notice tone="bad">{problemText(problem, t)}</Notice>}
      <ul className="flex flex-col gap-3">
        {members.map((member) => {
          const { person, role } = member;
          const name = person.id === me.id ? t("chat.you") : person.name;
          return (
            <li key={person.id} className="flex items-center gap-2">
              <div className="min-w-0 flex-1 leading-snug">
                <p className="font-semibold break-words text-ink">{name}{(person.is_online || person.id === me.id) && <span role="img" aria-label={t("chat.online")} className="ml-1.5 inline-block size-2 rounded-full bg-ok" />}</p>
                <p className="text-xs text-muted">{[role === "admin" && group && t("chat.admin"), person.organization.name].filter(Boolean).join(" · ")}</p>
              </div>
              {admin && person.id !== me.id && (
                <>
                  <button type="button" aria-label={t(role === "admin" ? "chat.member.demote" : "chat.member.promote", { name })} title={t(role === "admin" ? "chat.member.demote" : "chat.member.promote", { name })}
                    onClick={() => void put(person.id, role === "admin" ? "member" : "admin")} className={`flex size-9 flex-none items-center justify-center rounded-lg hover:bg-canvas ${role === "admin" ? "text-brand" : "text-muted"}`}><Icon name="shield" size={18} /></button>
                  <button type="button" aria-label={t("chat.member.remove", { name })} onClick={() => setDialog(member)} className="flex size-9 flex-none items-center justify-center rounded-lg hover:bg-canvas"><Icon name="cross" size={18} /></button>
                </>
              )}
            </li>
          );
        })}
      </ul>
      <div className="flex flex-col gap-2">
        {admin && <Button icon="plus" onClick={() => setDialog("add")}>{t("chat.member.add")}</Button>}
        {admin && <Button icon="edit" onClick={() => setDialog("rename")}>{t("chat.rename")}</Button>}
        <Button icon="bell_off" onClick={() => void mute()}>{t(isMuted(conversation) ? "chat.unmute" : "chat.mute")}</Button>
        {group && <Button variant="danger" onClick={() => setDialog("leave")}>{t("chat.leave")}</Button>}
      </div>
      {dialog === "add" && (
        <Modal title={t("chat.member.add")} onClose={close}>
          <PeopleSearch exclude={members.map(({ person }) => person.id)} onChoose={(person) => void put(person.id, "member")} />
          {Boolean(problem) && <Notice tone="bad">{problemText(problem, t)}</Notice>}
        </Modal>
      )}
      {dialog === "rename" && (
        <Modal title={t("chat.rename")} onClose={close}>
          <Form onCancel={close} onSave={async (values) => {
            await call(api.PATCH("/conversations/{conversation_id}", { params: { path }, body: { name: values.text("name") } }));
            await refresh();
            close();
          }}>
            <Field name="name" label={t("chat.name")} defaultValue={conversation.name} maxLength={150} />
          </Form>
        </Modal>
      )}
      {dialog === "leave" && <Confirm title={t("chat.leave")} text={t("chat.leave.text")} onConfirm={() => remove(me.id)} onClose={close} />}
      {typeof dialog === "object" && (
        <Confirm title={t("chat.member.remove", { name: dialog.person.name })} text={t("chat.member.remove.text")} onConfirm={() => remove(dialog.person.id)} onClose={close} />
      )}
    </div>
  );
}
