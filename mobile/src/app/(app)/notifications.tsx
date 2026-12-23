import { useRouter } from "expo-router";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { Icon, type IconName } from "@/components/icon";
import { PriorityBadge } from "@/components/message";
import { PushCard } from "@/components/push";
import { Button, List, Screen, styles as ui, useSubmit } from "@/components/ui";
import type { Notification } from "@/lib/api";
import { formatDate, formatTime } from "@/lib/format";
import { problemText, useI18n } from "@/lib/i18n";
import { isAlert } from "@/lib/notice-store";
import { linkOf, useNotices } from "@/lib/notices";
import { useMe } from "@/lib/session";
import { colors, font, type } from "@/lib/theme";

const looks: Record<Notification["type"], [IconName, string, string]> = {
  "message.new": ["chat", colors.brandTint, colors.brandDark],
  "report.submitted": ["report", colors.brandTint, colors.brandDark],
  "report.validated": ["check", colors.okTint, colors.ok],
  "report.returned": ["edit", colors.warnTint, colors.warn],
  "report.rejected": ["cross", colors.badTint, colors.bad],
  "report.reminder": ["clock", colors.warnTint, colors.warn],
  "instruction.new": ["report", colors.line, colors.body],
  "alert.operational": ["warning", colors.badTint, colors.bad],
};

export default function NotificationsScreen() {
  const { t, locale } = useI18n();
  const zone = useMe().active_organization.timezone;
  const { store, notices, unread, cursor } = useNotices();
  const more = useSubmit();
  const days = new Map<string, Notification[]>();
  for (const item of notices) {
    const day = formatDate(item.created_at, zone, locale, t);
    days.set(day, [...(days.get(day) ?? []), item]);
  }
  return (
    <Screen back title={t("notifications.title")} subtitle={unread === 0 ? t("notifications.none_unread") : unread === 1 ? t("notifications.unread.one") : t("notifications.unread", { count: unread })} onRefresh={() => store.refresh()}
      action={unread > 0 && (
        <Pressable accessibilityRole="button" onPress={() => void store.markAll().catch((problem: unknown) => Alert.alert(t("notifications.title"), problemText(problem, t)))} style={({ pressed }) => [styles.all, pressed && ui.dim]}>
          <Text style={[type.strong, { color: colors.brand }]}>{t("notifications.read_all")}</Text>
        </Pressable>
      )}>
      <PushCard />
      {notices.length === 0 && <Text style={type.body}>{t("notifications.empty")}</Text>}
      {[...days].map(([day, items]) => <List key={day} title={day}>{items.map((item) => <Item key={item.id} item={item} time={formatTime(item.created_at, zone, locale)} />)}</List>)}
      {cursor && <Button label={t("notifications.more")} pending={more.pending} onPress={() => void more.run(() => store.more())} />}
    </Screen>
  );
}

function Item({ item, time }: { item: Notification; time: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const { store } = useNotices();
  const [icon, background, color] = looks[item.type];
  const unread = item.read_at === null;
  const href = linkOf(item);
  const read = () => store.markRead([item.id]);
  const alert = isAlert(item);
  const content = (
    <>
      <View style={[styles.icon, { backgroundColor: background }]}><Icon name={icon} size={20} color={color} /></View>
      <View style={ui.fill}>
        {alert && <View style={styles.kind}><Text style={type.small}>{t(item.type === "alert.operational" ? "alert.type.alert" : "alert.type.instruction")}</Text><PriorityBadge priority={item.priority} /></View>}
        <Text style={[type.body, { color: colors.ink }, unread && { fontFamily: font.bold }]}>{item.title}</Text>
        {item.body ? <Text selectable={alert} style={alert ? type.body : type.small}>{item.body}</Text> : null}
        {item.sender ? <Text style={type.small}>{item.sender}</Text> : null}
        {!href && unread && (
          <Pressable accessibilityRole="button" onPress={read} style={styles.read}><Text style={[type.strong, { color: colors.brand }]}>{t("notifications.read")}</Text></Pressable>
        )}
      </View>
      <View style={styles.aside}>
        <Text style={type.small}>{time}</Text>
        {unread && <View accessible accessibilityLabel={t("notifications.is_unread")} style={styles.dot} />}
      </View>
    </>
  );
  if (!href) return <View style={styles.item}>{content}</View>;
  return <Pressable accessibilityRole="button" onPress={() => { read(); router.push(href); }} style={({ pressed }) => [styles.item, pressed && ui.dim]}>{content}</Pressable>;
}

const styles = StyleSheet.create({
  all: { minHeight: 48, justifyContent: "center" },
  item: { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingVertical: 12 },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  kind: { flexDirection: "row", alignItems: "center", gap: 8 },
  read: { minHeight: 48, justifyContent: "center", alignSelf: "flex-start" },
  aside: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.brand },
});
