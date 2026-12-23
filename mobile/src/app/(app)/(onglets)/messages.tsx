import { useRouter } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { Button, List, Row, Screen } from "@/components/ui";
import { isMuted, unreadOf, type Chat } from "@/lib/chat-store";
import { useChats } from "@/lib/chats";
import { formatDate, formatTime } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useMe } from "@/lib/session";
import { colors, type } from "@/lib/theme";

const activity = ({ conversation }: Chat) => conversation.last_message?.created_at ?? "";

export default function ChatsScreen() {
  const { t, locale } = useI18n();
  const me = useMe();
  const router = useRouter();
  const { store, chats } = useChats();
  const zone = me.active_organization.timezone;
  const sorted = [...chats].sort((a, b) => activity(b).localeCompare(activity(a)));

  const row = (chat: Chat) => {
    const { conversation } = chat;
    const last = conversation.last_message;
    const unread = unreadOf(chat);
    const day = last && formatDate(last.created_at, zone, locale, t);
    const author = last && (last.sender.id === me.id ? t("chat.you") : conversation.type === "group" ? last.sender.name : null);
    const alert = last && (last.priority === "urgent" || last.priority === "critical") ? `${t(`chat.priority.${last.priority}`)} · ` : "";
    const text = last ? `${alert}${author ? `${author} : ` : ""}${last.body || t("chat.file")}` : t("chat.start");
    return (
      <Row key={chat.id} title={conversation.name} subtitle={text.length > 90 ? `${text.slice(0, 90)}…` : text} onPress={() => router.push(`/messages/${chat.id}`)} aside={(
        <View style={styles.aside}>
          {last && <Text style={type.small}>{day === t("app.today") ? formatTime(last.created_at, zone, locale) : day}</Text>}
          {unread > 0 && <Text accessibilityLabel={t("chat.unread", { count: unread })} style={styles.count}>{unread > 99 ? "99+" : unread}</Text>}
          {isMuted(conversation) && <Text style={type.small}>{t("chat.muted")}</Text>}
        </View>
      )} />
    );
  };
  return (
    <Screen title={t("chat.title")} onRefresh={() => store.sync()} footer={(
      <>
        <Button variant="primary" label={t("chat.new")} onPress={() => router.push("/messages/nouveau")} />
        {me.permissions.includes("conversations.create_group") && <Button label={t("chat.new_group")} onPress={() => router.push("/messages/groupe")} />}
      </>
    )}>
      {sorted.length === 0 ? <Text style={type.body}>{t("chat.none")}</Text> : <List>{sorted.map(row)}</List>}
      <Text style={type.small}>{t("chat.notice")}</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  aside: { alignItems: "flex-end", gap: 4, maxWidth: 110 },
  count: { ...type.small, color: colors.white, fontFamily: type.strong.fontFamily, backgroundColor: colors.brand, borderRadius: 999, overflow: "hidden", paddingHorizontal: 8 },
});
