import { useRouter } from "expo-router";
import { Pressable, Text } from "react-native";
import { Icon } from "@/components/icon";
import { ReportRow } from "@/components/report";
import { Button, Card, Detail, List, Screen, styles } from "@/components/ui";
import { today, weekdayNames } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useReports } from "@/lib/reports";
import { useMe, useSession } from "@/lib/session";
import { colors, type } from "@/lib/theme";

export default function HomeScreen() {
  const { t, locale } = useI18n();
  const me = useMe();
  const { refresh } = useSession();
  const { store, reports } = useReports();
  const router = useRouter();
  const { assignment } = me;
  const day = today(me.active_organization.timezone);
  const current = reports.find((report) => report.report_date === day);
  const corrections = reports.filter((report) => report.server?.status === "correction_requested" && !report.submitted_at && report !== current);
  return (
    <Screen title={t("home.hello", { name: me.first_name })} subtitle={[me.job_title, assignment?.team?.name].filter(Boolean).join(" · ") || me.active_organization.name} onRefresh={() => Promise.all([refresh(), store.sync()])}
      action={
        <Pressable accessibilityRole="button" accessibilityLabel={t("profile.title")} onPress={() => router.push("/profil")} style={styles.round}>
          <Icon name="user" color={colors.body} />
        </Pressable>
      }>
      {me.permissions.includes("reports.write") && (current ? <List title={t("home.today")}>{[<ReportRow key={current.id} report={current} />]}</List> : (
        <Card title={t("home.today")}>
          <Text style={type.body}>{t("home.today.none")}</Text>
          <Button variant="primary" label={t("home.today.start")} onPress={() => {
            const id = store.create(day);
            router.push(id ? `/rapports/${id}` : "/rapports/nouveau");
          }} />
        </Card>
      ))}
      {corrections.length > 0 && <List title={t("home.corrections")}>{corrections.map((report) => <ReportRow key={report.id} report={report} />)}</List>}
      <Card title={t("home.assignment")}>
        {assignment ? (
          <>
            <Detail label={me.active_organization.name}>{[assignment.department.name, assignment.team?.name].filter(Boolean).join(", ")}</Detail>
            {assignment.zone && <Detail label={t("profile.zone")}>{assignment.zone.name}</Detail>}
            <Detail label={t("home.days")}>{weekdayNames(assignment.reporting_weekdays, locale) || t("home.no_days")}</Detail>
          </>
        ) : <Text style={type.body}>{t("home.no_assignment")}</Text>}
      </Card>
    </Screen>
  );
}
