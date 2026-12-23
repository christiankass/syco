import { useRouter } from "expo-router";
import { Pressable, StyleSheet, Text } from "react-native";
import { useI18n } from "@/lib/i18n";
import { isAlert } from "@/lib/notice-store";
import { useNotices } from "@/lib/notices";
import { colors, type } from "@/lib/theme";
import { Icon } from "./icon";
import { styles as ui } from "./ui";

/** Une alerte critique reste en tête de chaque écran tant qu'elle n'est pas lue. */
export function CriticalAlert() {
  const { t } = useI18n();
  const { notices } = useNotices();
  const router = useRouter();
  const alert = notices.find((item) => isAlert(item) && item.priority === "critical" && item.read_at === null);
  if (!alert) return null;
  return (
    <Pressable accessibilityRole="button" accessibilityLiveRegion="assertive" accessibilityLabel={t("alert.critical", { title: alert.title })} onPress={() => router.push("/notifications")} style={({ pressed }) => [styles.bar, pressed && ui.dim]}>
      <Icon name="warning" size={20} color={colors.white} />
      <Text numberOfLines={2} style={[type.strong, ui.fill, { color: colors.white }]}>{alert.title}</Text>
      <Icon name="right" size={18} color={colors.white} />
    </Pressable>
  );
}

const styles = StyleSheet.create({ bar: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: colors.bad } });
