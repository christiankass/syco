"use client";

import { useState } from "react";
import { ExportButtons } from "@/components/export";
import { Field, Select } from "@/components/form";
import { Guard } from "@/components/guard";
import { Button, Card, Loading, PageHeader, Table } from "@/components/ui";
import { api, call, type RoleAssignment, type Schemas } from "@/lib/api";
import { usePages } from "@/lib/data";
import { formatDay, formatMoment } from "@/lib/format";
import { isMessage, useI18n, type Locale, type Translate } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { fr } from "@/messages/fr";

export default function AuditPage() {
  return <Guard permission="audit.view"><Audit /></Guard>;
}

const ACTIONS = Object.keys(fr).filter((key) => key.startsWith("action.")).map((key) => key.slice("action.".length));

function Audit() {
  const { t, locale } = useI18n();
  const { me } = useSession();
  const [filters, setFilters] = useState<{ action?: string; from?: string; to?: string }>({});
  const set = (name: string, value: string) => setFilters({ ...filters, [name]: value || undefined });
  const { items, error, mutate, more, isLoadingMore } = usePages("audit", filters, (cursor) => call(api.GET("/audit-logs", { params: { query: { ...filters, cursor } } })));
  return (
    <>
      <PageHeader title={t("nav.audit")} subtitle={t("audit.subtitle")}><ExportButtons kind="audit_log" filters={filters} /></PageHeader>
      <div className="grid gap-3 sm:grid-cols-3">
        <Select compact name="action" label={t("audit.action")} value={filters.action ?? ""} onChange={(event) => set("action", event.target.value)}>
          <option value="">{t("audit.all")}</option>
          {ACTIONS.map((action) => <option key={action} value={action}>{actionName(action, t)}</option>)}
        </Select>
        <Field compact name="from" type="date" label={t("audit.from")} max={filters.to} onChange={(event) => set("from", event.target.value)} />
        <Field compact name="to" type="date" label={t("audit.to")} min={filters.from} onChange={(event) => set("to", event.target.value)} />
      </div>
      {!items || error ? <Loading error={error} retry={() => void mutate()} /> : (
        <Card flush>
          {items.length === 0 ? <p className="px-4 py-8 text-center text-muted">{t("audit.empty")}</p> : (
            <Table caption={t("nav.audit")} columns={[{ label: t("audit.date") }, { label: t("audit.person") }, { label: t("audit.action") }, { label: t("audit.object") }, { label: t("audit.changes") }, { label: t("audit.ip") }]}
              rows={items.map((log, index) => ({ key: `${log.created_at}-${index}`, cells: [
                formatMoment(log.created_at, me.active_organization.timezone, locale, t), log.user?.name ?? t("audit.system"), actionName(log.action, t),
                log.entity_name ?? "–", <Changes key="changes" log={log} />, log.ip_address ?? "–",
              ] }))} />
          )}
          {more && <div className="border-t border-line p-3"><Button onClick={more} pending={isLoadingMore}>{t("app.more")}</Button></div>}
        </Card>
      )}
    </>
  );
}

function actionName(action: string, t: Translate) {
  const key = `action.${action}`;
  return isMessage(key) ? t(key) : action;
}

/** Champs modifiés. Les identifiants internes, sans intérêt à la lecture, sont écartés. */
function Changes({ log }: { log: Schemas["AuditLog"] }) {
  const { t, locale } = useI18n();
  const before: Record<string, unknown> = log.old_values ?? {};
  const after: Record<string, unknown> = log.new_values ?? {};
  const fields = Object.keys({ ...before, ...after }).flatMap((name) => {
    const key = `field.${name}`;
    const empty = !(name in before) && (after[name] === null || after[name] === "");
    return isMessage(key) && !empty ? [{ name, label: t(key) }] : [];
  });
  if (fields.length === 0) return "–";
  return (
    <ul className="max-w-80 text-[13px] leading-normal break-words">
      {fields.map(({ name, label }) => (
        <li key={name}>
          <span className="text-muted">{label} :</span>{" "}
          {name in before ? t("audit.change", { before: show(name, before[name], t, locale), after: show(name, after[name], t, locale) }) : show(name, after[name], t, locale)}
        </li>
      ))}
    </ul>
  );
}

function show(name: string, value: unknown, t: Translate, locale: Locale): string {
  if (value === null || value === undefined || value === "") return "–";
  if (typeof value === "boolean") return t(value ? "app.yes" : "app.no");
  if (name === "starts_on" || name === "ends_on") return formatDay(String(value), locale);
  if (name === "roles" && Array.isArray(value)) return (value as RoleAssignment[]).map(({ role }) => t(`role.${role}`)).join(", ") || t("app.none");
  if (name === "shared_from_status") return t(value === "validated" ? "agreement.from.validated" : "agreement.from.submitted");
  if (name === "kind") return t(`export.kind.${value as "report"}`);
  if (name === "type") return t(value === "service" ? "structure.type.service" : "structure.type.direction");
  return String(value);
}
