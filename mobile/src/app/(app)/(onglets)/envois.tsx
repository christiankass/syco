import { Switch, Text, View } from "react-native";
import { ReportRow } from "@/components/report";
import { Button, Card, List, Notice, Screen, styles } from "@/components/ui";
import { formatMoment } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { isUnsent, type LocalReport } from "@/lib/report-store";
import { useReports } from "@/lib/reports";
import { useMe } from "@/lib/session";
import { colors, type } from "@/lib/theme";

export default function OutboxScreen() {
  const { t, locale } = useI18n();
  const me = useMe();
  const { store, reports, settings, syncing, wifiOnly } = useReports();
  const unsent = reports.filter(isUnsent).sort((a, b) => a.report_date.localeCompare(b.report_date));
  const { id, timezone } = me.active_organization;
  const explain = (report: LocalReport) => {
    if (report.organization.id !== id) return t("outbox.other", { organization: report.organization.name });
    if (report.problem) return report.problem.text;
    const files = report.files.length > 0 && t("outbox.files", { count: report.files.length });
    return [report.submitted_at ? t("outbox.submit") : report.draft && t("outbox.draft"), files].filter(Boolean).join(", ");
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
      <Card>
        <View style={[styles.row, { paddingVertical: 0 }]}>
          <View style={styles.fill}><Text style={type.strong}>{t("outbox.wifi")}</Text><Text style={type.small}>{t("outbox.wifi.hint")}</Text></View>
          <Switch accessibilityLabel={t("outbox.wifi")} value={wifiOnly} onValueChange={(value) => void store.setWifiOnly(value)} trackColor={{ true: colors.brand }} />
        </View>
      </Card>
    </Screen>
  );
}
