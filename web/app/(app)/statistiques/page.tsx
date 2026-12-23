"use client";

import { BarList, DayChart } from "@/components/chart";
import { DashboardFilters, Tile, Tiles } from "@/components/dashboard";
import { ExportButtons } from "@/components/export";
import { Guard } from "@/components/guard";
import { Button, Card, Loading, PageHeader, Table } from "@/components/ui";
import { rate, useDashboard, type Counts } from "@/lib/dashboard";
import { formatDay } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

export default function StatisticsPage() {
  return <Guard permission="dashboard.view"><Statistics /></Guard>;
}

function Statistics() {
  const { t, locale } = useI18n();
  const board = useDashboard("month");
  const { data, error, mutate } = board;
  const percent = (part?: number) => (part === undefined ? "–" : new Intl.NumberFormat(locale, { style: "percent" }).format(part));
  const short = new Intl.DateTimeFormat(locale === "fr" ? "fr" : "en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  const detail = (counts: Counts) => t("stats.day", { expected: counts.expected, missing: counts.missing });
  const most = Math.max(1, ...(data?.by_zone.map((row) => row.submitted) ?? []));
  return (
    <>
      <PageHeader title={t("nav.statistics")} subtitle={board.label}>
        <span className="print:hidden"><Button icon="print" onClick={() => window.print()}>{t("stats.print")}</Button></span>
        <ExportButtons kind="statistics" filters={board.query} />
      </PageHeader>
      <DashboardFilters board={board} />
      {error && <Loading error={error} retry={() => void mutate()} />}
      {!data ? !error && <Loading /> : (
        <>
          <Tiles>
            {data.users !== null && <Tile label={t("stats.users")} value={data.users} />}
            {data.partner_organizations !== null && <Tile label={t("stats.partners")} value={data.partner_organizations} />}
            <Tile label={t("stats.agents")} value={data.active_agents} hint={t("stats.agents.hint")} />
            <Tile label={t("stats.online")} value={data.online_agents} hint={t("stats.online.hint")} />
          </Tiles>
          <Card title={t("stats.by_day")}>
            {data.by_day.length === 0 ? <p className="py-6 text-center text-muted">{t("stats.empty")}</p> : (
              <DayChart caption={t("stats.by_day")} value={t("counts.submitted")} days={data.by_day.map(({ date, counts }) => ({
                key: date, short: short.format(new Date(`${date}T00:00:00Z`)), long: `${formatDay(date, locale)}, ${t("stats.sent", { count: counts.submitted })}`, value: counts.submitted, detail: detail(counts),
              }))} />
            )}
          </Card>
          <Card title={t("stats.delays")} hint={t("stats.delays.hint")} flush>
            <Table caption={t("stats.delays")} columns={[{ label: t("org.name") }, { label: t("counts.submitted"), numeric: true }, { label: t("stats.rate"), numeric: true }, { label: t("stats.delay"), numeric: true }, { label: t("stats.corrected"), numeric: true }]}
              rows={data.by_organization.map((row) => ({ key: row.organization.id, cells: [
                row.organization.name, row.counts.submitted, percent(rate(row.counts)), row.median_review_hours === null ? "–" : t("stats.hours", { hours: new Intl.NumberFormat(locale).format(row.median_review_hours) }),
                percent(row.counts.submitted ? row.corrected / row.counts.submitted : undefined),
              ] }))} />
          </Card>
          <div className="grid items-start gap-5 xl:grid-cols-2">
            <Card title={t("stats.by_department")} flush>
              <Table caption={t("stats.by_department")} columns={[{ label: t("structure.type.service") }, { label: t("counts.expected"), numeric: true }, { label: t("counts.missing"), numeric: true }, { label: t("stats.rate"), numeric: true }]}
                rows={data.by_department.map((row) => ({ key: row.department.id, cells: [row.department.name, row.counts.expected, row.counts.missing, percent(rate(row.counts))] }))} />
            </Card>
            <Card title={t("stats.by_zone")} hint={t("counts.submitted")}>
              {data.by_zone.length === 0 ? <p className="py-6 text-center text-muted">{t("stats.empty")}</p>
                : <BarList items={data.by_zone.map((row) => ({ key: row.zone?.id ?? "", label: row.zone?.name ?? t("stats.no_zone"), value: row.submitted / most, text: String(row.submitted) }))} />}
            </Card>
          </div>
        </>
      )}
    </>
  );
}
