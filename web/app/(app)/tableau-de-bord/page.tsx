"use client";

import { BarList } from "@/components/chart";
import { DashboardFilters, Tile, Tiles } from "@/components/dashboard";
import { ExportButtons } from "@/components/export";
import { Guard } from "@/components/guard";
import { Card, Loading, PageHeader, Table, TextLink } from "@/components/ui";
import { rate, useDashboard } from "@/lib/dashboard";
import { formatMoment } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";

export default function DashboardPage() {
  return <Guard permission="dashboard.view"><Dashboard /></Guard>;
}

function Dashboard() {
  const { t, locale } = useI18n();
  const { me, can } = useSession();
  const board = useDashboard("today");
  const { data, error, mutate } = board;
  const moment = (iso: string | null | undefined) => formatMoment(iso, me.active_organization.timezone, locale, t);
  const percent = (part: number) => new Intl.NumberFormat(locale, { style: "percent" }).format(part);
  const sent = data && rate(data.totals);
  return (
    <>
      <PageHeader title={t("dashboard.title", { period: board.label })} subtitle={data && t("dashboard.read_at", { time: moment(data.generated_at) })}>
        <ExportButtons kind="statistics" filters={board.query} />
      </PageHeader>
      <DashboardFilters board={board} />
      {error && <Loading error={error} retry={() => void mutate()} />}
      {!data ? !error && <Loading /> : (
        <>
          <Tiles>
            <Tile label={t("counts.expected")} value={data.totals.expected} />
            <Tile label={t("counts.submitted")} value={data.totals.submitted} hint={sent === undefined ? undefined : t("counts.rate", { rate: percent(sent) })} />
            <Tile label={t("counts.missing")} value={data.totals.missing} tone="text-bad" />
            <Tile label={t("counts.pending")} value={data.totals.pending} tone="text-warn" />
            <Tile label={t("counts.validated")} value={data.totals.validated} tone="text-ok" />
            <Tile label={t("counts.correction_requested")} value={data.totals.correction_requested} tone="text-warn" />
          </Tiles>
          <div className="grid items-start gap-5 xl:grid-cols-2">
            <Card title={t(data.by_organization.length > 1 ? "dashboard.by_organization" : "dashboard.by_department")} hint={t("dashboard.by.hint")}>
              {data.totals.expected === 0 ? <Empty text={t("dashboard.nothing_expected")} /> : (
                <BarList items={(data.by_organization.length > 1 ? data.by_organization.map((row) => ({ ...row.organization, counts: row.counts })) : data.by_department.map((row) => ({ ...row.department, counts: row.counts })))
                  .filter((row) => row.counts.expected > 0).map((row) => {
                    const part = rate(row.counts) ?? 0;
                    return { key: row.id, label: row.name, value: part, text: `${row.counts.expected - row.counts.missing} / ${row.counts.expected} · ${percent(part)}` };
                  })} />
              )}
            </Card>
            <Card title={t("dashboard.teams")} flush>
              {data.teams_to_remind.length === 0 ? <Empty text={t("dashboard.teams.empty")} /> : (
                <Table caption={t("dashboard.teams")} columns={[{ label: t("users.team") }, { label: t("org.name") }, { label: t("counts.missing"), numeric: true }, { label: t("dashboard.last") }]}
                  rows={data.teams_to_remind.map((row) => ({ key: `${row.organization.id}-${row.team?.id}`, cells: [row.team?.name ?? t("dashboard.no_team"), row.organization.name, row.missing, moment(row.last_submitted_at)] }))} />
              )}
            </Card>
          </div>
          <Card title={t("dashboard.waiting")} flush aside={<span className="print:hidden"><TextLink href={can("reports.validate") ? "/validation" : "/rapports?statut=submitted"}>{t("dashboard.see_all")}</TextLink></span>}>
            {data.oldest_pending.length === 0 ? <Empty text={t("dashboard.waiting.empty")} /> : (
              <Table caption={t("dashboard.waiting")} columns={[{ label: t("report.reference") }, { label: t("report.agent") }, { label: t("org.name") }, { label: t("report.received") }]}
                rows={data.oldest_pending.map((report) => ({ key: report.id, cells: [<TextLink key="reference" href={`/rapports/${report.id}`}>{report.reference}</TextLink>, report.author.name, report.organization.name, moment(report.submitted_at)] }))} />
            )}
          </Card>
        </>
      )}
    </>
  );
}

const Empty = ({ text }: { text: string }) => <p className="px-4 py-6 text-center text-muted">{text}</p>;
