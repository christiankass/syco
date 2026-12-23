import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Alert, Text, View } from "react-native";
import { describe, PeopleSearch } from "@/components/people";
import { Button, Card, Field, Fields, List, Notice, Row, Screen, useSubmit } from "@/components/ui";
import type { ConversationMember } from "@/lib/api";
import { isMuted, type Chat } from "@/lib/chat-store";
import { useChats } from "@/lib/chats";
import { useI18n } from "@/lib/i18n";
import { useMe, useSession } from "@/lib/session";
import { type } from "@/lib/theme";

const farAway = () => new Date(Date.now() + 10 * 365 * 86_400_000).toISOString();

export default function ChatInfoScreen() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const chat = useChats().chats.find((item) => item.id === id);
  return chat ? <Info chat={chat} /> : <Screen back title={t("chat.info")}><Notice tone="info">{t("chat.gone")}</Notice></Screen>;
}

function Info({ chat: { id, conversation, members } }: { chat: Chat }) {
  const { t } = useI18n();
  const me = useMe();
  const { send } = useSession();
  const { store } = useChats();
  const router = useRouter();
  const { pending, problem, run } = useSubmit();
  const [name, setName] = useState(conversation.name);
  const [selected, setSelected] = useState<string>();
  const [adding, setAdding] = useState(false);
  const group = conversation.type === "group";
  const admin = group && conversation.role === "admin";
  const path = `/conversations/${id}`;

  const act = (action: () => Promise<unknown>) => run(async () => { await action(); await store.refresh(id); });
  const put = (user: string, role: "admin" | "member") => act(() => send("PUT", `${path}/members/${user}`, { role }));
  const confirm = (title: string, text: string, action: () => void) => Alert.alert(title, text, [{ text: t("app.cancel"), style: "cancel" }, { text: title, style: "destructive", onPress: action }]);
  const leave = () => run(async () => {
    await send("DELETE", `${path}/members/${me.id}`);
    router.dismissTo("/messages");
    await store.refresh(id);
  });

  const member = ({ person, role }: ConversationMember) => {
    const open = selected === person.id;
    return (
      <View key={person.id}>
        <Row title={person.id === me.id ? t("chat.you") : person.name} subtitle={[role === "admin" && group && t("chat.admin"), person.is_online && t("chat.online"), describe(person)].filter(Boolean).join(" · ")}
          selected={open} onPress={() => setSelected(admin && person.id !== me.id && !open ? person.id : undefined)} />
        {open && (
          <View style={{ gap: 8, paddingBottom: 12 }}>
            <Button label={t(role === "admin" ? "chat.demote" : "chat.promote")} pending={pending} onPress={() => void put(person.id, role === "admin" ? "member" : "admin")} />
            <Button variant="danger" label={t("chat.remove")} pending={pending} onPress={() => confirm(t("chat.remove"), t("chat.remove.confirm", { name: person.name }), () => void act(() => send("DELETE", `${path}/members/${person.id}`)))} />
          </View>
        )}
      </View>
    );
  };

  return (
    <Screen back title={conversation.name} subtitle={t("chat.info")} onRefresh={() => store.refresh(id).catch(() => {})}>
      <Fields problem={problem}>
        {admin && (
          <Card>
            <Field name="name" label={t("chat.name")} value={name} onChangeText={setName} maxLength={150} />
            {name.trim() !== conversation.name && <Button variant="primary" label={t("app.save")} pending={pending} onPress={() => void act(() => send("PATCH", path, { name: name.trim() }))} />}
          </Card>
        )}
      </Fields>
      {members.length > 0 && <List title={group ? t("chat.members") : undefined}>{members.map(member)}</List>}
      {admin && !adding && <Button label={t("chat.add")} onPress={() => setAdding(true)} />}
      {admin && adding && <PeopleSearch exclude={members.map(({ person }) => person.id)} onChoose={(person) => { setAdding(false); void put(person.id, "member"); }} />}
      <Button label={t(isMuted(conversation) ? "chat.unmute" : "chat.mute")} pending={pending} onPress={() => void act(() => send("PUT", `${path}/mute`, { muted_until: isMuted(conversation) ? null : farAway() }))} />
      {group && <Button variant="danger" label={t("chat.leave")} pending={pending} onPress={() => confirm(t("chat.leave"), t("chat.leave.confirm"), () => void leave())} />}
      <Text style={type.small}>{t("chat.notice")}</Text>
    </Screen>
  );
}
