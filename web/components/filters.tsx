"use client";

import type { ReactNode } from "react";
import type { Ref } from "@/lib/api";
import { useZones } from "@/lib/data";
import type { useFilters } from "@/lib/filters";
import { useI18n } from "@/lib/i18n";
import { Field, Select } from "./form";

type Props = { filters: ReturnType<typeof useFilters> };

export const FilterBar = ({ children }: { children: ReactNode }) =>
  <div className="grid grid-cols-2 gap-3 lg:grid-cols-[repeat(auto-fit,minmax(150px,1fr))] print:hidden">{children}</div>;

export function OrganizationFilter({ filters: { value, set }, organizations }: Props & { organizations: Ref[] }) {
  const { t } = useI18n();
  return organizations.length > 1 && (
    <Select compact name="organisation" label={t("org.name")} value={value("organisation") ?? ""} onChange={(event) => set({ organisation: event.target.value })}>
      <option value="">{t("report.all_organizations")}</option>
      {organizations.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
    </Select>
  );
}

export function ZoneFilter({ filters: { value, set } }: Props) {
  const { t } = useI18n();
  const zones = useZones().data ?? [];
  return zones.length > 0 && (
    <Select compact name="zone" label={t("report.zone")} value={value("zone") ?? ""} onChange={(event) => set({ zone: event.target.value })}>
      <option value="">{t("report.all_organizations")}</option>
      {zones.map((zone) => <option key={zone.id} value={zone.id}>{zone.name}</option>)}
    </Select>
  );
}

export function DateFilters({ filters: { value, set } }: Props) {
  const { t } = useI18n();
  return (
    <>
      <Field compact name="du" type="date" label={t("audit.from")} max={value("au")} value={value("du") ?? ""} onChange={(event) => set({ du: event.target.value })} />
      <Field compact name="au" type="date" label={t("audit.to")} min={value("du")} value={value("au") ?? ""} onChange={(event) => set({ au: event.target.value })} />
    </>
  );
}
