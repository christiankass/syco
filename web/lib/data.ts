"use client";

import { useEffect, useState } from "react";
import useSWR from "swr";
import useSWRInfinite from "swr/infinite";
import { api, call, readAll, type Page } from "./api";

export const useMe = () => useSWR("me", () => call(api.GET("/me")));

export const useOrganizations = (enabled = true) =>
  useSWR(enabled ? "organizations" : null, () => readAll((query) => call(api.GET("/organizations", { params: { query } }))));

export const usePartnerships = () =>
  useSWR("partnerships", () => readAll((query) => call(api.GET("/partnerships", { params: { query } }))));

export const useDepartments = () =>
  useSWR("departments", () => readAll((query) => call(api.GET("/departments", { params: { query } }))));

export const useTeams = () => useSWR("teams", () => readAll((query) => call(api.GET("/teams", { params: { query } }))));

/** Partenaires liés au COUSP par un accord, avec leur nom. */
export const usePartners = (enabled: boolean) =>
  useSWR(enabled ? "partners" : null, async () => {
    const agreements = await readAll((query) => call(api.GET("/partnerships", { params: { query } })));
    const ids = [...new Set(agreements.map((agreement) => agreement.partner_organization_id))];
    return Promise.all(ids.map((organization_id) => call(api.GET("/organizations/{organization_id}", { params: { path: { organization_id } } }))));
  });

export const useZones = () => useSWR("zones", () => readAll((query) => call(api.GET("/zones", { params: { query } }))));

export const useReport = (id: string) =>
  useSWR(["report", id], () => call(api.GET("/reports/{report_id}", { params: { path: { report_id: id } } })), { revalidateOnFocus: false });

/** Liste longue, lue page par page avec le bouton « Afficher la suite ». */
export function usePages<T>(key: string, filters: object, read: (cursor?: string) => Promise<Page<T>>) {
  const { data, error, size, setSize, isLoading, isValidating, mutate } = useSWRInfinite(
    (index, previous: Page<T> | null) => (previous && !previous.next_cursor ? null : [key, filters, index === 0 ? undefined : previous?.next_cursor]),
    ([, , cursor]) => read(cursor ?? undefined),
    { revalidateFirstPage: false, keepPreviousData: true },
  );
  // SWR ne relit pas de lui-même une liste déjà vue
  const [seen] = useState(data !== undefined);
  useEffect(() => {
    if (seen) void mutate();
  }, [seen, mutate]);
  return {
    items: data?.flatMap((page) => page.data),
    error,
    isLoading,
    mutate,
    more: data?.at(-1)?.next_cursor ? () => setSize(size + 1) : null,
    isLoadingMore: isValidating && size > (data?.length ?? 0),
  };
}
