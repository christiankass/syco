import { Tabs } from "expo-router/js-tabs";
import { Icon, type IconName } from "@/components/icon";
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
  const waiting = reports.filter(isUnsent).length;
  const hidden = writer ? undefined : null;
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: colors.brand, tabBarInactiveTintColor: colors.muted, tabBarLabelStyle: { fontFamily: font.semibold, fontSize: 12 }, tabBarHideOnKeyboard: true }}>
      <Tabs.Screen name="index" options={{ title: t("tab.home"), tabBarAccessibilityLabel: t("tab.home"), tabBarIcon: icon("home") }} />
      <Tabs.Screen name="rapports" options={{ title: t("tab.reports"), tabBarAccessibilityLabel: t("tab.reports"), tabBarIcon: icon("report"), href: hidden }} />
      <Tabs.Screen name="envois" options={{ title: t("tab.outbox"), tabBarAccessibilityLabel: waiting ? t("tab.outbox.waiting", { count: waiting }) : t("tab.outbox"), tabBarIcon: icon("upload"), href: hidden, tabBarBadge: waiting || undefined, tabBarBadgeStyle: { backgroundColor: colors.warn, color: colors.white } }} />
    </Tabs>
  );
}
