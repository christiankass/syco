import { useRouter } from "expo-router";
import type { ReportStatus } from "@/lib/api";
import { formatDay } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { LocalReport } from "@/lib/report-store";
import type { IconName } from "./icon";
import { Badge, Row, type Tone } from "./ui";

const looks: Record<ReportStatus, [Tone, IconName?]> = {
  draft: ["neutral", "edit"], submitted: ["info"], in_review: ["info"], correction_requested: ["warn", "edit"], validated: ["ok"], rejected: ["bad"], archived: ["neutral", "check"],
};

export function ReportBadge({ report }: { report: LocalReport }) {
  const { t } = useI18n();
  if (report.problem) return <Badge tone="bad" icon="warning">{t("status.choice")}</Badge>;
  if (report.submitted_at) return <Badge tone="warn" icon="upload">{t("status.waiting")}</Badge>;
  const status = report.server?.status ?? "draft";
  const [tone, icon] = looks[status];
  return <Badge tone={tone} icon={icon}>{t(`status.${status}`)}</Badge>;
}

export function ReportRow({ report, subtitle }: { report: LocalReport; subtitle?: string }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const day = formatDay(report.report_date, locale, true);
  return (
    <Row title={day.charAt(0).toUpperCase() + day.slice(1)} subtitle={subtitle ?? (report.draft || report.files.length > 0 ? t("reports.local") : report.server?.reference ?? undefined)} aside={<ReportBadge report={report} />}
      onPress={() => router.push(`/rapports/${report.id}`)} />
  );
}
