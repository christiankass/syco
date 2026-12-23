import { useRouter } from "expo-router";
import { Pressable, Text } from "react-native";
import { Icon } from "@/components/icon";
import { Card, Detail, Screen, styles } from "@/components/ui";
import { weekdayNames } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useMe, useSession } from "@/lib/session";
import { colors, type } from "@/lib/theme";

export default function HomeScreen() {
  const { t, locale } = useI18n();
  const me = useMe();
  const { refresh } = useSession();
  const router = useRouter();
  const { assignment } = me;
  return (
    <Screen title={t("home.hello", { name: me.first_name })} subtitle={[me.job_title, assignment?.team?.name].filter(Boolean).join(" · ") || me.active_organization.name} onRefresh={refresh}
      action={
        <Pressable accessibilityRole="button" accessibilityLabel={t("profile.title")} onPress={() => router.push("/profil")} style={styles.round}>
          <Icon name="user" color={colors.body} />
        </Pressable>
      }>
      <Card title={t("home.assignment")}>
        {assignment ? (
          <>
            <Detail label={me.active_organization.name}>{[assignment.department.name, assignment.team?.name].filter(Boolean).join(", ")}</Detail>
            {assignment.zone && <Detail label={t("profile.zone")}>{assignment.zone.name}</Detail>}
            <Detail label={t("home.days")}>{weekdayNames(assignment.reporting_weekdays, locale) || t("home.no_days")}</Detail>
          </>
        ) : <Text style={type.body}>{t("home.no_assignment")}</Text>}
      </Card>
      <Card title={t("home.next")}><Text style={type.body}>{t("home.next.text")}</Text></Card>
    </Screen>
  );
}
