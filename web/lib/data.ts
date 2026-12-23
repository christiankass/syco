"use client";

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

/** Liste longue, lue page par page avec le bouton « Afficher la suite ». */
export function usePages<T>(key: string, filters: object, read: (cursor?: string) => Promise<Page<T>>) {
  const { data, error, size, setSize, isLoading, isValidating, mutate } = useSWRInfinite(
    (index, previous: Page<T> | null) => (previous && !previous.next_cursor ? null : [key, filters, index === 0 ? undefined : previous?.next_cursor]),
    ([, , cursor]) => read(cursor ?? undefined),
    { revalidateFirstPage: false, keepPreviousData: true },
  );
  return {
    items: data?.flatMap((page) => page.data),
    error,
    isLoading,
    mutate,
    more: data?.at(-1)?.next_cursor ? () => setSize(size + 1) : null,
    isLoadingMore: isValidating && size > (data?.length ?? 0),
  };
}
