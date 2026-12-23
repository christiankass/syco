"use client";

import type { ReactNode } from "react";
import { useDepartments, useTeams } from "@/lib/data";
import { PERIODS, type useDashboard } from "@/lib/dashboard";
import { useI18n } from "@/lib/i18n";
import { DateFilters, FilterBar, OrganizationFilter, ZoneFilter } from "./filters";
import { Select } from "./form";

export function DashboardFilters({ board: { filters, organizations, period } }: { board: ReturnType<typeof useDashboard> }) {
  const { t } = useI18n();
  const departments = useDepartments().data ?? [];
  const teams = useTeams().data ?? [];
  return (
    <FilterBar>
      <Select compact name="periode" label={t("stats.period.label")} value={period} onChange={(event) => filters.set({ periode: event.target.value, du: "", au: "" })}>
        {PERIODS.map((item) => <option key={item} value={item}>{t(`stats.period.${item}`)}</option>)}
      </Select>
      {period === "custom" && <DateFilters filters={filters} />}
      <OrganizationFilter filters={filters} organizations={organizations} />
      <Select compact name="equipe" label={t("stats.unit")} value={filters.value("equipe") ?? ""} onChange={(event) => filters.set({ equipe: event.target.value })}>
        <option value="">{t("report.all_organizations")}</option>
        {departments.length > 0 && <optgroup label={t("stats.departments")}>{departments.map((item) => <option key={item.id} value={`service:${item.id}`}>{item.name}</option>)}</optgroup>}
        {teams.length > 0 && <optgroup label={t("stats.teams")}>{teams.map((item) => <option key={item.id} value={`equipe:${item.id}`}>{item.name}</option>)}</optgroup>}
      </Select>
      <ZoneFilter filters={filters} />
    </FilterBar>
  );
}

export const Tiles = ({ children }: { children: ReactNode }) => <dl className="grid grid-cols-2 gap-3 lg:grid-cols-[repeat(auto-fit,minmax(150px,1fr))] print:grid-cols-3">{children}</dl>;

export function Tile({ label, value, hint, tone = "text-ink" }: { label: string; value: number; hint?: string; tone?: string }) {
  const { locale } = useI18n();
  return (
    <div className="flex flex-col rounded-2xl border border-line bg-white p-4">
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className={`mt-1 text-[28px] leading-tight font-bold ${value === 0 ? "text-ink" : tone}`}>{new Intl.NumberFormat(locale).format(value)}</dd>
      {hint && <dd className="mt-1 text-xs text-muted">{hint}</dd>}
    </div>
  );
}
