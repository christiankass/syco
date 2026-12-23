"use client";

import { ExportButtons } from "@/components/export";
import { DateFilters, FilterBar, OrganizationFilter, ZoneFilter } from "@/components/filters";
import { Field, Select } from "@/components/form";
import { NoAccess } from "@/components/guard";
import { StatusBadge } from "@/components/report";
import { Button, ButtonLink, Card, Loading, PageHeader, Table, TextLink } from "@/components/ui";
import { api, call, type ReportStatus } from "@/lib/api";
import { usePages } from "@/lib/data";
import { useFilters, useReadable, useSearch } from "@/lib/filters";
import { formatDay } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";

const STATUSES: ReportStatus[] = ["draft", "submitted", "in_review", "correction_requested", "validated", "rejected", "archived"];

export default function ReportsPage() {
  const { can } = useSession();
  return ["reports.write", "reports.view", "reports.validate"].some(can) ? <Reports /> : <NoAccess />;
}

function Reports() {
  const { t, locale } = useI18n();
  const { can } = useSession();
  const others = can("reports.view") || can("reports.validate");
  const { crossing, organizations } = useReadable();
  const filters = useFilters();
  const [text, setText] = useSearch(filters);
  const { value, set } = filters;
  const status = value("statut") as ReportStatus | undefined;
  const query = {
    q: value("q"), status: status && [status], organization_id: value("organisation"), zone_id: value("zone"),
    from: value("du"), to: value("au"), include_partners: crossing || undefined,
  };
  const { items, error, mutate, more, isLoadingMore } = usePages("reports", query, (cursor) => call(api.GET("/reports", { params: { query: { ...query, cursor } } })));
  const title = t(others ? "nav.reports" : "report.mine");

  return (
    <>
      <PageHeader title={title} subtitle={t(others ? "report.subtitle" : "report.mine.subtitle")}>
        {others && <ExportButtons kind="report_list" filters={query} />}
        {can("reports.write") && <ButtonLink href="/rapports/nouveau" variant="primary" icon="plus">{t("report.new")}</ButtonLink>}
      </PageHeader>
      <FilterBar>
        <div className="col-span-2"><Field compact name="q" type="search" label={t("report.search")} placeholder={t("report.search.placeholder")} value={text} onChange={(event) => setText(event.target.value)} /></div>
        <OrganizationFilter filters={filters} organizations={organizations} />
        {others && <ZoneFilter filters={filters} />}
        <Select compact name="statut" label={t("report.status")} value={status ?? ""} onChange={(event) => set({ statut: event.target.value })}>
          <option value="">{t("app.all")}</option>
          {STATUSES.map((item) => <option key={item} value={item}>{t(`status.${item}`)}</option>)}
        </Select>
        <DateFilters filters={filters} />
      </FilterBar>
      {!items || error ? <Loading error={error} retry={() => void mutate()} /> : (
        <Card flush>
          {items.length === 0 ? <p className="px-4 py-8 text-center text-muted">{t("report.empty")}</p> : (
            <Table caption={title} columns={[
              { label: t("report.reference") }, ...(others ? [{ label: t("report.agent") }] : [{ label: t("report.mission") }]), ...(organizations.length > 1 ? [{ label: t("org.name") }] : []),
              ...(others ? [{ label: t("users.team") }] : []), { label: t("report.date") }, { label: t("report.status") },
            ]} rows={items.map((report) => ({ key: report.id, cells: [
              <TextLink key="reference" href={`/rapports/${report.id}`}>{report.reference ?? t("report.draft_name")}</TextLink>,
              others ? report.author.name : report.mission_title || "–", ...(organizations.length > 1 ? [report.organization.name] : []),
              ...(others ? [report.team?.name ?? report.department?.name ?? "–"] : []), formatDay(report.report_date, locale), <StatusBadge key="status" status={report.status} />,
            ] }))} />
          )}
          {more && <div className="border-t border-line p-3"><Button onClick={more} pending={isLoadingMore}>{t("app.more")}</Button></div>}
        </Card>
      )}
    </>
  );
}
