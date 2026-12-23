import { Text } from "react-native";
import { ReportRow } from "@/components/report";
import { Button, List, Notice, Screen } from "@/components/ui";
import { formatMoment } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { isUnsent, type LocalReport } from "@/lib/report-store";
import { useReports } from "@/lib/reports";
import { useMe } from "@/lib/session";
import { type } from "@/lib/theme";

export default function OutboxScreen() {
  const { t, locale } = useI18n();
  const me = useMe();
  const { store, reports, settings, syncing } = useReports();
  const unsent = reports.filter(isUnsent).sort((a, b) => a.report_date.localeCompare(b.report_date));
  const { id, timezone } = me.active_organization;
  const explain = (report: LocalReport) => {
    if (report.organization.id !== id) return t("outbox.other", { organization: report.organization.name });
    return report.problem?.text ?? t(report.submitted_at ? "outbox.submit" : "outbox.draft");
  };
  return (
    <Screen title={t("tab.outbox")} subtitle={settings ? t("outbox.last", { date: formatMoment(settings.synced_at, timezone, locale, t) }) : t("outbox.never")} onRefresh={() => store.sync()}>
      {unsent.length === 0 ? <Notice tone="ok">{t("outbox.none")}</Notice> : (
        <>
          <List title={t("outbox.unsent")}>{unsent.map((report) => <ReportRow key={report.id} report={report} subtitle={explain(report)} />)}</List>
          <Text style={type.small}>{t("outbox.warning")}</Text>
          <Button label={t("outbox.send")} pending={syncing} onPress={() => void store.sync()} />
        </>
      )}
    </Screen>
  );
}
