import { useLocalSearchParams, useRouter } from "expo-router";
import { Button, Field, Screen } from "@/components/ui";
import { formatDay } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { isEditable, sectionsOf, textOf } from "@/lib/report-store";
import { useReports } from "@/lib/reports";

/** Une rubrique à la fois. Chaque frappe est gardée sur le téléphone. */
export default function SectionScreen() {
  const { t, locale } = useI18n();
  const { id, section: key } = useLocalSearchParams<{ id: string; section: string }>();
  const { store, reports, settings } = useReports();
  const router = useRouter();
  const report = reports.find((item) => item.id === id);
  if (!report) return <Screen back title={t("tab.reports")}>{null}</Screen>;
  const sections = sectionsOf(report, settings?.template, locale);
  const position = sections.findIndex((section) => section.key === key);
  const next = sections[position + 1];
  const label = sections[position]?.label ?? "";
  return (
    <Screen back title={label} subtitle={t("report.title", { date: formatDay(report.report_date, locale) })}
      footer={<Button label={next ? t("report.next", { section: next.label }) : t("report.done")} onPress={() => (next ? router.replace(`/rapports/${id}/${next.key}`) : router.back())} />}>
      <Field key={key} name={key} label={label} multiline autoFocus editable={isEditable(report)} value={textOf(report, key)} onChangeText={(text) => store.edit(id, { sections: { [key]: text } })} />
    </Screen>
  );
}
