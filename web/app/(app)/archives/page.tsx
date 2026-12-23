"use client";

import { ExportButtons } from "@/components/export";
import { DateFilters, FilterBar, OrganizationFilter } from "@/components/filters";
import { Field } from "@/components/form";
import { Guard } from "@/components/guard";
import { StatusBadge } from "@/components/report";
import { Button, Card, Loading, PageHeader, Table, TextLink } from "@/components/ui";
import { api, call, type ReportStatus } from "@/lib/api";
import { usePages } from "@/lib/data";
import { useFilters, useReadable, useSearch } from "@/lib/filters";
import { formatDay } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";

export default function ArchivesPage() {
  return <Guard permission="reports.view"><Archives /></Guard>;
}

const CLOSED: ReportStatus[] = ["validated", "rejected", "archived"];

function Archives() {
  const { t, locale } = useI18n();
  const exporting = useSession().can("reports.export");
  const { crossing, organizations } = useReadable();
  const filters = useFilters();
  const [text, setText] = useSearch(filters);
  const query = { q: filters.value("q"), status: CLOSED, organization_id: filters.value("organisation"), from: filters.value("du"), to: filters.value("au"), include_partners: crossing || undefined };
  const { items, error, mutate, more, isLoadingMore } = usePages("archives", query, (cursor) => call(api.GET("/reports", { params: { query: { ...query, cursor } } })));
  return (
    <>
      <PageHeader title={t("nav.archives")} subtitle={t("archives.subtitle")}>
        <ExportButtons kind="report_list" filters={query} />
      </PageHeader>
      <FilterBar>
        <div className="col-span-2"><Field compact name="q" type="search" label={t("report.search")} placeholder={t("report.search.placeholder")} value={text} onChange={(event) => setText(event.target.value)} /></div>
        <OrganizationFilter filters={filters} organizations={organizations} />
        <DateFilters filters={filters} />
      </FilterBar>
      {!items || error ? <Loading error={error} retry={() => void mutate()} /> : (
        <Card flush>
          {items.length === 0 ? <p className="px-4 py-8 text-center text-muted">{t("report.empty")}</p> : (
            <Table caption={t("nav.archives")} columns={[
              { label: t("report.reference") }, { label: t("report.agent") }, ...(organizations.length > 1 ? [{ label: t("org.name") }] : []), { label: t("report.date") }, { label: t("report.status") },
              { label: t("report.attachments"), numeric: true }, ...(exporting ? [{ label: t("app.actions") }] : []),
            ]} rows={items.map((report) => ({ key: report.id, cells: [
              <TextLink key="reference" href={`/rapports/${report.id}`}>{report.reference}</TextLink>, report.author.name, ...(organizations.length > 1 ? [report.organization.name] : []),
              formatDay(report.report_date, locale), <StatusBadge key="status" status={report.status} />, report.attachment_count,
              ...(exporting ? [<ExportButtons key="download" kind="report" formats={["pdf"]} reportId={report.id} label={t("archives.download")} />] : []),
            ] }))} />
          )}
          {more && <div className="border-t border-line p-3"><Button onClick={more} pending={isLoadingMore}>{t("app.more")}</Button></div>}
        </Card>
      )}
      {exporting && <p className="text-[13px] text-muted">{t("archives.note")}</p>}
    </>
  );
}
