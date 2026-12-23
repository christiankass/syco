import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ReportRow } from "@/components/report";
import { Button, List, Screen } from "@/components/ui";
import { formatDay, today, weekOf } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { isEditable, type LocalReport } from "@/lib/report-store";
import { useReports } from "@/lib/reports";
import { useMe } from "@/lib/session";
import { colors, type } from "@/lib/theme";

const filters = { "app.all": () => true, "reports.drafts": isEditable, "reports.sent": (report: LocalReport) => !isEditable(report) } as const;
type Filter = keyof typeof filters;

export default function ReportsScreen() {
  const { t, locale } = useI18n();
  const { store, reports } = useReports();
  const me = useMe();
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>("app.all");

  const weeks = new Map<string, LocalReport[]>();
  for (const report of reports.filter(filters[filter]).sort((a, b) => b.report_date.localeCompare(a.report_date))) {
    const week = weekOf(report.report_date);
    weeks.set(week, [...(weeks.get(week) ?? []), report]);
  }
  const current = weekOf(today(me.active_organization.timezone));
  return (
    <Screen title={t("reports.title")} onRefresh={() => store.sync()} footer={<Button variant="primary" label={t("reports.new")} onPress={() => router.push("/rapports/nouveau")} />}>
      <View accessibilityRole="tablist" style={styles.tabs}>
        {(Object.keys(filters) as Filter[]).map((name) => (
          <Pressable key={name} accessibilityRole="tab" accessibilityState={{ selected: name === filter }} onPress={() => setFilter(name)} style={[styles.tab, name === filter && styles.selected]}>
            <Text style={[type.strong, { color: name === filter ? colors.brand : colors.muted }]}>{t(name)}</Text>
          </Pressable>
        ))}
      </View>
      {weeks.size === 0 && <Text style={type.body}>{t("reports.empty")}</Text>}
      {[...weeks].map(([week, items]) => (
        <List key={week} title={week === current ? t("reports.this_week") : t("reports.week", { date: formatDay(week, locale) })}>{items.map((report) => <ReportRow key={report.id} report={report} />)}</List>
      ))}
      <Text style={type.small}>{t("reports.limit")}</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  tabs: { flexDirection: "row", borderBottomWidth: 1, borderColor: colors.line },
  tab: { flex: 1, minHeight: 48, alignItems: "center", justifyContent: "center" },
  selected: { borderBottomWidth: 2, borderColor: colors.brand },
});
