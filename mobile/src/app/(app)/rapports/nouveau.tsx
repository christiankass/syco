import { useRouter } from "expo-router";
import { ReportBadge } from "@/components/report";
import { Button, List, Notice, Row, Screen } from "@/components/ui";
import { addDays, formatDay, today } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useReports } from "@/lib/reports";
import { useMe } from "@/lib/session";

const DAYS = 7;

export default function NewReportScreen() {
  const { t, locale } = useI18n();
  const me = useMe();
  const { store, reports, settings, syncing } = useReports();
  const router = useRouter();
  const now = today(me.active_organization.timezone);
  if (!settings) {
    return <Screen back title={t("reports.new")}><Notice tone="info">{t("reports.new.first")}</Notice><Button label={t("app.retry")} pending={syncing} onPress={() => void store.sync()} /></Screen>;
  }
  return (
    <Screen back title={t("reports.new")}>
      <List title={t("reports.new.day")}>
        {Array.from({ length: DAYS }, (_, index) => {
          const day = addDays(now, -index);
          const known = reports.find((report) => report.report_date === day);
          const label = formatDay(day, locale, true);
          return (
            <Row key={day} title={index === 0 ? t("app.today") : index === 1 ? t("app.yesterday") : label.charAt(0).toUpperCase() + label.slice(1)} subtitle={index < 2 ? label : undefined} aside={known && <ReportBadge report={known} />}
              onPress={() => { const id = store.create(day); if (id) router.replace(`/rapports/${id}`); }} />
          );
        })}
      </List>
    </Screen>
  );
}
