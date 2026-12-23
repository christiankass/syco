"use client";

import { useEffect } from "react";
import useSWR, { mutate } from "swr";
import { api, call, type Notification } from "./api";
import { useLive } from "./realtime";

const SUMMARY = "notifications";
const CHANGED = "syco:notifications";

/** Nombre de non lues, et alertes de la coordination pas encore lues. */
export function useUnread() {
  const live = useLive();
  return useSWR(SUMMARY, () => call(api.GET("/notifications", { params: { query: { unread: true, category: "alerts", limit: 25 } } })), { refreshInterval: live ? 120_000 : 30_000 });
}

/** Relit le nombre de non lues et la liste ouverte. */
export function refreshNotifications() {
  void mutate(SUMMARY);
  window.dispatchEvent(new Event(CHANGED));
}

export function useNotificationsChanged(listener: () => void) {
  useEffect(() => {
    window.addEventListener(CHANGED, listener);
    return () => window.removeEventListener(CHANGED, listener);
  }, [listener]);
}

export async function markRead(body: { ids: string[] } | { all: true } | { entity_id: string }) {
  await call(api.POST("/notifications/read", { body }));
  refreshNotifications();
}

/** Ouvrir un rapport suffit : sa notification n'a plus d'objet. */
export function useSeen(entity_id: string, ready: boolean) {
  const unread = useUnread().data?.unread_count ?? 0;
  useEffect(() => {
    if (ready && unread > 0) void markRead({ entity_id }).catch(() => {}); // sans gravité : elle reste non lue
    // eslint-disable-next-line react-hooks/exhaustive-deps -- une fois par rapport ouvert
  }, [entity_id, ready, unread > 0]);
}

/** Écran concerné. Une instruction ou une alerte se lit sur place. */
export function linkOf({ type, entity_id }: Notification): string | null {
  if (type === "message.new") return `/messagerie/${entity_id}`;
  if (type === "report.submitted") return `/validation?rapport=${entity_id}`;
  if (type === "report.reminder") return entity_id ? "/rapports" : "/rapports/nouveau";
  return type.startsWith("report.") ? `/rapports/${entity_id}` : null;
}
