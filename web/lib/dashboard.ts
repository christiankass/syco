"use client";

import useSWR from "swr";
import { api, call, type Schemas } from "./api";
import { useFilters, useReadable } from "./filters";
import { addDays, formatDay, today } from "./format";
import { useI18n } from "./i18n";
import { useSession } from "./session";

export type Counts = Schemas["ReportCounts"];
export const PERIODS = ["today", "week", "month", "custom"] as const;
export type Period = (typeof PERIODS)[number];

const REFRESH = 60_000;

/** Part des rapports attendus qui sont transmis, de 0 à 1. */
export const rate = ({ expected, missing }: Counts) => (expected === 0 ? undefined : (expected - missing) / expected);

/** Indicateurs selon les filtres de l'adresse. */
export function useDashboard(standard: Period) {
  const { me } = useSession();
  const { locale, t } = useI18n();
  const filters = useFilters();
  const { crossing, organizations } = useReadable();
  const now = today(me.active_organization.timezone);
  const asked = filters.value("periode");
  const period = PERIODS.find((item) => item === asked) ?? standard;
  const [from, to] = {
    today: [now, now], week: [addDays(now, -6), now], month: [`${now.slice(0, 8)}01`, now],
    custom: [filters.value("du") ?? now, filters.value("au") ?? now],
  }[period];
  const [kind, id] = (filters.value("equipe") ?? "").split(":");
  const query = {
    from, to, organization_id: filters.value("organisation"), zone_id: filters.value("zone"), include_partners: crossing || undefined,
    department_id: kind === "service" ? id : undefined, team_id: kind === "equipe" ? id : undefined,
  };
  const reading = useSWR(["dashboard", query], () => call(api.GET("/dashboard", { params: { query } })), { keepPreviousData: true, refreshInterval: REFRESH });
  const label = from === to ? formatDay(from, locale) : t("stats.period", { from: formatDay(from, locale), to: formatDay(to, locale) });
  return { ...reading, filters, organizations, period, query, label };
}
