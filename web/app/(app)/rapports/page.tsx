"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Field, Select } from "@/components/form";
import { NoAccess } from "@/components/guard";
import { StatusBadge } from "@/components/report";
import { Button, ButtonLink, Card, Loading, PageHeader, Table, TextLink } from "@/components/ui";
import { api, call, type ReportStatus } from "@/lib/api";
import { usePages, usePartners, useZones } from "@/lib/data";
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
  const { me, can } = useSession();
  const router = useRouter();
  const query = useSearchParams();
  const others = can("reports.view") || can("reports.validate");
  const crossing = can("reports.view_partners");
  const partners = usePartners(crossing).data ?? [];
  const zones = useZones().data ?? [];

  // Les filtres vivent dans l'adresse : le bouton Retour du navigateur les retrouve
  function filter(name: string, value: string) {
    const next = new URLSearchParams(window.location.search);
    if (value) next.set(name, value);
    else next.delete(name);
    router.replace(`/rapports?${next}`, { scroll: false });
  }

  const [text, setText] = useState(query.get("q") ?? "");
  useEffect(() => {
    const timer = setTimeout(() => {
      const wanted = text.trim().length >= 2 ? text.trim() : "";
      if (wanted !== (new URLSearchParams(window.location.search).get("q") ?? "")) filter("q", wanted);
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seule la saisie relance la recherche
  }, [text]);

  const value = (name: string) => query.get(name) ?? undefined;
  const status = value("statut") as ReportStatus | undefined;
  const filters = {
    q: value("q"), status: status && [status], organization_id: value("organisation"), zone_id: value("zone"),
    from: value("du"), to: value("au"), include_partners: crossing || undefined,
  };
  const { items, error, mutate, more, isLoadingMore } = usePages("reports", filters, (cursor) => call(api.GET("/reports", { params: { query: { ...filters, cursor } } })));
  const title = t(others ? "nav.reports" : "report.mine");

  return (
    <>
      <PageHeader title={title} subtitle={t(others ? "report.subtitle" : "report.mine.subtitle")}>
        {can("reports.write") && <ButtonLink href="/rapports/nouveau" variant="primary" icon="plus">{t("report.new")}</ButtonLink>}
      </PageHeader>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]">
        <div className="col-span-2"><Field compact name="q" type="search" label={t("report.search")} placeholder={t("report.search.placeholder")} value={text} onChange={(event) => setText(event.target.value)} /></div>
        {partners.length > 0 && (
          <Select compact name="organisation" label={t("org.name")} value={filters.organization_id ?? ""} onChange={(event) => filter("organisation", event.target.value)}>
            <option value="">{t("report.all_organizations")}</option>
            {[me.active_organization, ...partners].map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </Select>
        )}
        {others && zones.length > 0 && (
          <Select compact name="zone" label={t("report.zone")} value={filters.zone_id ?? ""} onChange={(event) => filter("zone", event.target.value)}>
            <option value="">{t("report.all_organizations")}</option>
            {zones.map((zone) => <option key={zone.id} value={zone.id}>{zone.name}</option>)}
          </Select>
        )}
        <Select compact name="statut" label={t("report.status")} value={status ?? ""} onChange={(event) => filter("statut", event.target.value)}>
          <option value="">{t("app.all")}</option>
          {STATUSES.map((item) => <option key={item} value={item}>{t(`status.${item}`)}</option>)}
        </Select>
        <Field compact name="du" type="date" label={t("audit.from")} max={filters.to} value={filters.from ?? ""} onChange={(event) => filter("du", event.target.value)} />
        <Field compact name="au" type="date" label={t("audit.to")} min={filters.from} value={filters.to ?? ""} onChange={(event) => filter("au", event.target.value)} />
      </div>
      {!items || error ? <Loading error={error} retry={() => void mutate()} /> : (
        <Card flush>
          {items.length === 0 ? <p className="px-4 py-8 text-center text-muted">{t("report.empty")}</p> : (
            <Table caption={title} columns={[
              { label: t("report.reference") }, ...(others ? [{ label: t("report.agent") }] : [{ label: t("report.mission") }]), ...(partners.length > 0 ? [{ label: t("org.name") }] : []),
              ...(others ? [{ label: t("users.team") }] : []), { label: t("report.date") }, { label: t("report.status") },
            ]} rows={items.map((report) => ({ key: report.id, cells: [
              <TextLink key="reference" href={`/rapports/${report.id}`}>{report.reference ?? t("report.draft_name")}</TextLink>,
              others ? report.author.name : report.mission_title || "–", ...(partners.length > 0 ? [report.organization.name] : []),
              ...(others ? [report.team?.name ?? report.department?.name ?? "–"] : []), formatDay(report.report_date, locale), <StatusBadge key="status" status={report.status} />,
            ] }))} />
          )}
          {more && <div className="border-t border-line p-3"><Button onClick={more} pending={isLoadingMore}>{t("app.more")}</Button></div>}
        </Card>
      )}
    </>
  );
}
