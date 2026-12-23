import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Alert, Text } from "react-native";
import { Attachments } from "@/components/attachments";
import { Icon } from "@/components/icon";
import { ReportBadge } from "@/components/report";
import { Button, Card, Detail, Field, List, Notice, Row, Screen, useSubmit } from "@/components/ui";
import { formatDay } from "@/lib/format";
import { problemText, useI18n } from "@/lib/i18n";
import { attachmentsOf, headOf, isConflict, isEditable, sectionsOf, textOf, type LocalReport } from "@/lib/report-store";
import { useSeen } from "@/lib/notices";
import { useReports } from "@/lib/reports";
import { colors, type } from "@/lib/theme";

export default function ReportScreen() {
  const { t, locale } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { store, reports } = useReports();
  useSeen(id);
  const report = reports.find((item) => item.id === id);
  if (!report) return <Screen back title={t("tab.reports")}><Text style={type.body}>{t("reports.empty")}</Text></Screen>;
  const saved = t(report.draft || !report.server ? "report.saved" : "report.synced");
  return isEditable(report) ? <Editor report={report} subtitle={saved} /> : (
    <Screen back title={t("report.title", { date: formatDay(report.report_date, locale) })} subtitle={report.server?.reference ?? saved} action={<ReportBadge report={report} />} onRefresh={() => store.sync()}>
      <Alerts report={report} />
      {report.submitted_at && (
        <>
          <Notice tone="info">{t("report.waiting")}</Notice>
          {report.pending?.kind !== "submit" && <Button label={t("report.resume")} onPress={() => store.cancelSubmit(report.id)} />}
        </>
      )}
      <Content report={report} />
    </Screen>
  );
}

function Alerts({ report }: { report: LocalReport }) {
  const { t } = useI18n();
  const { store } = useReports();
  const { server, problem } = report;
  const reason = server?.status_reason;
  const changed = problem?.code === "REPORT_VERSION_CONFLICT";
  return (
    <>
      {reason && server.status === "correction_requested" ? <Notice tone="warn">{t("report.correction", { text: reason })}</Notice> : null}
      {reason && server.status === "rejected" ? <Notice tone="bad">{t("report.rejection", { text: reason })}</Notice> : null}
      {problem && <Notice tone="bad">{changed ? t(server ? "report.conflict" : "report.conflict.deleted") : problem.text}</Notice>}
      {changed && isEditable(report) && <Button label={t("report.keep")} onPress={() => store.keepMine(report.id)} />}
      {isConflict(report) && <Button variant={server ? "secondary" : "danger"} label={t(server ? "report.take" : "report.drop")} onPress={() => store.discard(report.id)} />}
    </>
  );
}

function Content({ report }: { report: LocalReport }) {
  const { t, locale } = useI18n();
  const { settings } = useReports();
  const { mission_title, zone_id, location_name } = headOf(report);
  const zone = settings?.zones.find((item) => item.id === zone_id)?.name ?? report.server?.zone?.name;
  return (
    <>
    <Card>
      <Detail label={t("report.mission")}>{mission_title}</Detail>
      {zone || location_name ? <Detail label={t("report.location")}>{[zone, location_name].filter(Boolean).join(", ")}</Detail> : null}
      {sectionsOf(report, settings?.template, locale).map(({ key, label }) => {
        const text = textOf(report, key);
        return text ? <Detail key={key} label={label}>{text}</Detail> : null;
      })}
    </Card>
    {attachmentsOf(report).length > 0 && <Card title={t("report.attachments")}><Attachments items={attachmentsOf(report)} files={report.files} /></Card>}
    </>
  );
}

function Editor({ report, subtitle }: { report: LocalReport; subtitle: string }) {
  const { t, locale } = useI18n();
  const { store, settings } = useReports();
  const router = useRouter();
  const removal = useSubmit();
  const [missing, setMissing] = useState<string[]>([]);
  const [blocked, setBlocked] = useState(false);
  const files = attachmentsOf(report);
  const refused = report.files.some((file) => file.problem) || files.some(({ media }) => media.upload_status === "rejected");
  const { mission_title, zone_id, location_name } = headOf(report);
  const zones = settings?.zones ?? [];
  const sections = sectionsOf(report, settings?.template, locale).map((section) => ({ ...section, filled: textOf(report, section.key).trim() !== "" }));

  function submit() {
    const gaps = [!mission_title.trim() && t("report.mission"), ...sections.map((section) => section.required && !section.filled && section.label)].filter((gap) => gap !== false);
    setMissing(gaps);
    setBlocked(refused);
    if (gaps.length > 0 || refused) return;
    Alert.alert(t("report.submit"), t("report.submit.confirm"), [{ text: t("app.cancel"), style: "cancel" }, { text: t("report.submit"), onPress: () => store.submit(report.id) }]);
  }

  return (
    <Screen back title={t("report.title", { date: formatDay(report.report_date, locale) })} subtitle={subtitle} action={<ReportBadge report={report} />}
      footer={!isConflict(report) && <Button variant="primary" label={t("report.submit")} onPress={submit} />}>
      <Alerts report={report} />
      {missing.length > 0 && <Notice tone="bad">{t("report.missing", { list: missing.join(", ") })}</Notice>}
      {blocked && refused && <Notice tone="bad">{t("attachment.blocked")}</Notice>}
      <Field name="mission_title" label={t("report.mission")} maxLength={255} value={mission_title} onChangeText={(text) => store.edit(report.id, { mission_title: text })} />
      {zones.length > 0 && <List>{[<Row key="zone" title={t("report.zone")} subtitle={zones.find((zone) => zone.id === zone_id)?.name ?? t("report.no_zone")} aside={<Icon name="right" size={18} color={colors.muted} />} onPress={() => router.push(`/rapports/${report.id}/zone`)} />]}</List>}
      <Field name="location_name" label={t("report.location")} maxLength={255} value={location_name} onChangeText={(text) => store.edit(report.id, { location_name: text })} />
      <List title={t("report.sections")}>
        {sections.map(({ key, label, required, filled }) => (
          <Row key={key} title={label} onPress={() => router.push(`/rapports/${report.id}/${key}`)}
            aside={<Text style={[type.small, filled ? { color: colors.ok } : required ? { color: colors.warn } : null]}>{t(filled ? "report.filled" : required ? "report.required" : "report.empty")}</Text>} />
        ))}
      </List>
      <List>{[<Row key="files" title={t("report.attachments")} subtitle={files.length > 0 ? t("attachment.count", { count: files.length }) : t("attachment.none")}
        aside={<Icon name="right" size={18} color={colors.muted} />} onPress={() => router.push(`/rapports/${report.id}/pieces`)} />]}</List>
      {(report.server?.status ?? "draft") === "draft" && (
        <>
          {removal.problem ? <Notice tone="bad">{problemText(removal.problem, t)}</Notice> : null}
          <Button variant="danger" label={t("report.delete")} pending={removal.pending} onPress={() => Alert.alert(t("report.delete"), t("report.delete.confirm"), [
            { text: t("app.cancel"), style: "cancel" },
            { text: t("report.delete"), style: "destructive", onPress: () => void removal.run(async () => { await store.remove(report.id); router.back(); }) },
          ])} />
        </>
      )}
    </Screen>
  );
}
