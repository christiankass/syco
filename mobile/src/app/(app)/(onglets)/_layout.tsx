import { Tabs } from "expo-router/js-tabs";
import { Icon, type IconName } from "@/components/icon";
import { isMuted, unreadOf } from "@/lib/chat-store";
import { useChats } from "@/lib/chats";
import { useI18n } from "@/lib/i18n";
import { isUnsent } from "@/lib/report-store";
import { useReports } from "@/lib/reports";
import { useMe } from "@/lib/session";
import { colors, font } from "@/lib/theme";

const icon = (name: IconName) => function TabIcon({ color }: { color: unknown }) {
  return <Icon name={name} color={color as string} />;
};

export default function TabsLayout() {
  const { t } = useI18n();
  const { reports } = useReports();
  const writer = useMe().permissions.includes("reports.write");
  const { chats, outgoing } = useChats();
  const waiting = reports.filter(isUnsent).length + outgoing.filter((item) => item.written_at).length;
  const unread = chats.reduce((sum, chat) => sum + (isMuted(chat.conversation) ? 0 : unreadOf(chat)), 0);
  const hidden = writer ? undefined : null;
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: colors.brand, tabBarInactiveTintColor: colors.muted, tabBarLabelStyle: { fontFamily: font.semibold, fontSize: 12 }, tabBarHideOnKeyboard: true }}>
      <Tabs.Screen name="index" options={{ title: t("tab.home"), tabBarAccessibilityLabel: t("tab.home"), tabBarIcon: icon("home") }} />
      <Tabs.Screen name="rapports" options={{ title: t("tab.reports"), tabBarAccessibilityLabel: t("tab.reports"), tabBarIcon: icon("report"), href: hidden }} />
      <Tabs.Screen name="messages" options={{ title: t("tab.chat"), tabBarAccessibilityLabel: unread ? t("tab.chat.unread", { count: unread }) : t("tab.chat"), tabBarIcon: icon("chat"), tabBarBadge: unread > 99 ? "99+" : unread || undefined, tabBarBadgeStyle: { backgroundColor: colors.brand, color: colors.white } }} />
      <Tabs.Screen name="envois" options={{ title: t("tab.outbox"), tabBarAccessibilityLabel: waiting ? t("tab.outbox.waiting", { count: waiting }) : t("tab.outbox"), tabBarIcon: icon("upload"), tabBarBadge: waiting || undefined, tabBarBadgeStyle: { backgroundColor: colors.warn, color: colors.white } }} />
    </Tabs>
  );
}
