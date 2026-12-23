import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Attachments } from "@/components/attachments";
import { Capture } from "@/components/capture";
import { Button, Card, Field, Notice, Screen } from "@/components/ui";
import { formatDay } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { attachmentsOf, isEditable, MAX_FILES, type LocalReport } from "@/lib/report-store";
import { useReports } from "@/lib/reports";

export default function AttachmentsScreen() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const report = useReports().reports.find((item) => item.id === id);
  if (!report || !isEditable(report)) return <Screen back title={t("report.attachments")}>{report ? <Attachments items={attachmentsOf(report)} files={report.files} /> : null}</Screen>;
  return <Editor report={report} />;
}

function Editor({ report }: { report: LocalReport }) {
  const { t, locale } = useI18n();
  const { store } = useReports();
  const [recording, setRecording] = useState(false);
  const items = attachmentsOf(report);
  const room = MAX_FILES - items.length;

  return (
    <Screen back={!recording} title={t("report.attachments")} subtitle={t("report.title", { date: formatDay(report.report_date, locale) })}>
      {room > 0 || recording ? <Capture room={room} onAdd={(files) => store.addFiles(report.id, files)} onRecording={setRecording} /> : <Notice tone="info">{t("attachment.full", { count: MAX_FILES })}</Notice>}
      {items.length > 0 && (
        <Card>
          <Attachments items={items} files={report.files} footer={(item) => (
            <>
              <Field name={item.id} label={t("attachment.caption")} accessibilityLabel={t("attachment.caption_of", { name: item.media.original_name })} maxLength={500} value={item.caption ?? ""}
                onChangeText={(caption) => store.changeAttachments(report.id, (all) => all.map((other) => (other.id === item.id ? { ...other, caption } : other)))} />
              <Button variant="danger" label={t("attachment.remove")} accessibilityLabel={t("attachment.remove_of", { name: item.media.original_name })}
                onPress={() => store.changeAttachments(report.id, (all) => all.filter((other) => other.id !== item.id))} />
            </>
          )} />
        </Card>
      )}
    </Screen>
  );
}
