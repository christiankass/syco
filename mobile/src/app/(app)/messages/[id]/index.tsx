import { useIsFocused, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Icon, type IconName } from "@/components/icon";
import { Bubble, PriorityBadge } from "@/components/message";
import { Notice, Screen, styles as ui } from "@/components/ui";
import type { Message } from "@/lib/api";
import { draftOf, isEmpty, type Chat, type Outgoing } from "@/lib/chat-store";
import { useChats } from "@/lib/chats";
import { formatDate, formatTime } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useReports } from "@/lib/reports";
import { useMe, useSession } from "@/lib/session";
import { colors, font, type } from "@/lib/theme";

type Item = { id: string; at: string; message?: Message; outgoing?: Outgoing };

export default function ChatScreen() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { chats, outgoing } = useChats();
  const chat = chats.find((item) => item.id === id);
  if (chat) return <Thread chat={chat} outgoing={outgoing.filter((item) => item.conversation_id === id && item.written_at)} />;
  const unsent = outgoing.filter((item) => item.conversation_id === id && item.body);
  return (
    <Screen back title={t("chat.title")}>
      <Notice tone="info">{t("chat.gone")}</Notice>
      {unsent.map((item) => <Text key={item.id} selectable style={type.body}>{t("chat.gone.text", { text: item.body })}</Text>)}
    </Screen>
  );
}

function Tool({ icon, label, onPress, color = colors.body, disabled }: { icon: IconName; label: string; onPress: () => void; color?: string; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.tool, (pressed || disabled) && { opacity: 0.4 }]}>
      <Icon name={icon} color={color} />
    </Pressable>
  );
}

function Thread({ chat, outgoing }: { chat: Chat; outgoing: Outgoing[] }) {
  const { t, locale } = useI18n();
  const me = useMe();
  const { offline } = useSession();
  const { store } = useChats();
  const { wifiOnly } = useReports();
  const router = useRouter();
  const focused = useIsFocused();
  const loading = useRef(false);
  const { id, conversation, members, messages } = chat;
  const zone = me.active_organization.timezone;
  const group = conversation.type === "group";
  const others = members.filter(({ person }) => person.id !== me.id);

  useEffect(() => {
    if (!offline && focused) void store.refresh(id).catch(() => {});
  }, [store, id, offline, focused]);
  const last = messages.at(-1)?.seq ?? 0;
  useEffect(() => {
    if (focused && last > chat.read) store.markRead(id);
  }, [store, id, focused, last, chat.read]);

  async function older() {
    if (!chat.older || offline || loading.current) return;
    loading.current = true;
    await store.loadOlder(id).catch(() => {});
    loading.current = false;
  }

  const items: Item[] = [
    ...messages.map((message) => ({ id: message.id, at: message.created_at, message })),
    ...[...outgoing].sort((a, b) => a.written_at!.localeCompare(b.written_at!)).map((item) => ({ id: item.id, at: item.written_at!, outgoing: item })),
  ].reverse();
  const online = members.filter(({ person }) => person.is_online || person.id === me.id).length;
  const subtitle = group ? (members.length > 0 ? t("chat.count", { count: members.length, online }) : undefined)
    : [!offline && t(conversation.person?.is_online ? "chat.online" : "chat.offline"), conversation.person?.job_title, conversation.person?.organization.name].filter(Boolean).join(" · ");

  function state(message: Message) {
    if (message.sender.id !== me.id || others.length === 0) return "";
    const readers = others.filter((member) => member.last_read_seq >= message.seq).length;
    if (group && readers > 0) return ` · ${t("chat.read_by", { count: readers, total: others.length })}`;
    return ` · ${t(readers > 0 ? "chat.read" : others.some((member) => member.last_delivered_seq >= message.seq) ? "chat.delivered" : "chat.sent")}`;
  }

  return (
    <Screen fixed back title={conversation.name} subtitle={subtitle || undefined} action={(
      <View style={styles.tools}>
        <Tool icon="search" label={t("chat.search")} onPress={() => router.push(`/messages/${id}/recherche`)} />
        <Tool icon={group ? "users" : "user"} label={t("chat.info")} onPress={() => router.push(`/messages/${id}/infos`)} />
      </View>
    )} footer={conversation.can_write ? <Composer id={id} /> : <Notice tone="info">{t("chat.closed")}</Notice>}>
      {items.length === 0 ? <Text style={[type.body, styles.empty]}>{t("chat.start")}</Text> : (
        <FlatList inverted data={items} keyExtractor={(item) => item.id} initialNumToRender={20} onEndReached={() => void older()} onEndReachedThreshold={0.5}
          keyboardShouldPersistTaps="handled" contentContainerStyle={styles.list} renderItem={({ item: { at, message, outgoing: sending }, index }) => {
            const day = formatDate(at, zone, locale, t);
            const previous = items[index + 1];
            const mine = !message || message.sender.id === me.id;
            return (
              <View style={styles.item}>
                {(!previous || formatDate(previous.at, zone, locale, t) !== day) && <Text style={[type.small, ui.center]}>{day}</Text>}
                {message && (
                  <Bubble message={{ ...message, quote: message.reply_to }} mine={mine} author={group && !mine ? message.sender.name : undefined} footer={(
                    <View style={styles.meta}>
                      <Text style={type.small}>{formatTime(at, zone, locale)}{state(message)}</Text>
                      {conversation.can_write && (
                        <Pressable accessibilityRole="button" accessibilityLabel={t("chat.reply", { name: message.sender.name })} hitSlop={10} onPress={() => store.edit(id, () => ({ reply: message }))}>
                          <Icon name="reply" size={18} color={colors.muted} />
                        </Pressable>
                      )}
                    </View>
                  )} />
                )}
                {sending && (
                  <Bubble message={{ ...sending, quote: sending.reply }} mine footer={sending.problem ? (
                    <View style={styles.failed}>
                      <Text style={[type.small, { color: colors.bad }]}>{t("chat.failed", { reason: sending.problem })}</Text>
                      <View style={styles.meta}>
                        <Pressable accessibilityRole="button" onPress={() => store.retry(sending.id)} style={styles.action}><Text style={[type.strong, { color: colors.brand }]}>{t("app.retry")}</Text></Pressable>
                        <Pressable accessibilityRole="button" onPress={() => store.discard(sending.id)} style={styles.action}><Text style={[type.strong, { color: colors.bad }]}>{t("chat.discard")}</Text></Pressable>
                      </View>
                    </View>
                  ) : <Text style={type.small}>{formatTime(at, zone, locale)} · {t(offline || (wifiOnly && sending.files.length > 0) ? "chat.waiting" : "chat.sending")}</Text>} />
                )}
              </View>
            );
          }} />
      )}
    </Screen>
  );
}

function Composer({ id }: { id: string }) {
  const { t } = useI18n();
  const { store, outgoing } = useChats();
  const router = useRouter();
  const [focused, setFocused] = useState(false);
  const draft = draftOf(outgoing, id);
  const files = draft?.files.length ?? 0;
  return (
    <View style={styles.composer}>
      {draft?.reply && (
        <View style={styles.reply}>
          <View style={ui.fill}>
            <Text style={[type.small, { fontFamily: font.semibold }]}>{t("chat.reply", { name: draft.reply.sender.name })}</Text>
            <Text style={type.small} numberOfLines={1}>{draft.reply.body || t("chat.file")}</Text>
          </View>
          <Tool icon="cross" label={t("chat.reply.cancel")} onPress={() => store.edit(id, () => ({ reply: null }))} />
        </View>
      )}
      {draft && (files > 0 || draft.priority !== "normal") && (
        <View style={styles.meta}><PriorityBadge priority={draft.priority} />{files > 0 && <Text style={type.small}>{t("chat.files.count", { count: files })}</Text>}</View>
      )}
      <View style={styles.line}>
        <Tool icon="attach" label={t("chat.options")} onPress={() => router.push(`/messages/${id}/options`)} />
        <TextInput multiline maxLength={4000} value={draft?.body ?? ""} onChangeText={(body) => store.edit(id, () => ({ body }))} accessibilityLabel={t("chat.message")} placeholder={t("chat.message")} placeholderTextColor={colors.muted}
          onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} style={[type.body, styles.input, focused && { borderColor: colors.brand }]} />
        <Tool icon="send" label={t("chat.send")} color={colors.brand} disabled={!draft || isEmpty(draft)} onPress={() => store.post(id)} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  tools: { flexDirection: "row" },
  tool: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  empty: { flex: 1, padding: 24, textAlign: "center" },
  list: { padding: 16, gap: 14 },
  item: { gap: 14 },
  meta: { flexDirection: "row", alignItems: "center", gap: 12 },
  failed: { alignItems: "flex-end" },
  action: { minHeight: 44, justifyContent: "center", paddingHorizontal: 4 },
  composer: { gap: 8, marginHorizontal: -8, marginVertical: -6 },
  reply: { flexDirection: "row", alignItems: "center", borderLeftWidth: 2, borderColor: colors.brand, paddingLeft: 10, marginLeft: 8 },
  line: { flexDirection: "row", alignItems: "flex-end" },
  input: { flex: 1, minHeight: 48, maxHeight: 130, borderWidth: 1, borderColor: colors.edge, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 11, backgroundColor: colors.white },
});
