import { useRouter } from "expo-router";
import { Switch, Text, View } from "react-native";
import { ReportRow } from "@/components/report";
import { Button, Card, List, Notice, Row, Screen, styles } from "@/components/ui";
import { useChats } from "@/lib/chats";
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
  const { store: chatStore, outgoing, chats } = useChats();
  const router = useRouter();
  const messages = outgoing.filter((item) => item.written_at).sort((a, b) => a.written_at!.localeCompare(b.written_at!));
  const sync = () => Promise.all([store.sync(), chatStore.sync()]);
  const { id, timezone } = me.active_organization;
  const explain = (report: LocalReport) => {
    if (report.organization.id !== id) return t("outbox.other", { organization: report.organization.name });
    if (report.problem) return report.problem.text;
    const files = report.files.length > 0 && t("outbox.files", { count: report.files.length });
    return [report.submitted_at ? t("outbox.submit") : report.draft && t("outbox.draft"), files].filter(Boolean).join(", ");
  };
  return (
    <Screen title={t("tab.outbox")} subtitle={settings ? t("outbox.last", { date: formatMoment(settings.synced_at, timezone, locale, t) }) : t("outbox.never")} onRefresh={sync}>
      {unsent.length + messages.length === 0 ? <Notice tone="ok">{t("outbox.none")}</Notice> : (
        <>
          {unsent.length > 0 && <List title={t("outbox.unsent")}>{unsent.map((report) => <ReportRow key={report.id} report={report} subtitle={explain(report)} />)}</List>}
          {messages.length > 0 && (
            <List title={t("outbox.messages")}>{messages.map((item) => (
              <Row key={item.id} title={chats.find((chat) => chat.id === item.conversation_id)?.conversation.name ?? t("tab.chat")} onPress={() => router.push(`/messages/${item.conversation_id}`)}
                subtitle={item.organization.id !== id ? t("outbox.other", { organization: item.organization.name }) : item.problem ? t("chat.failed", { reason: item.problem }) : item.body || t("chat.file")} />
            ))}</List>
          )}
          <Text style={type.small}>{t("outbox.warning")}</Text>
          <Button label={t("outbox.send")} pending={syncing} onPress={() => void sync()} />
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
