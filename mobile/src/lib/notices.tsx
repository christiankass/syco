import { useIsFocused } from "expo-router";
import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import type { Notification } from "./api";
import { NoticeStore } from "./notice-store";
import { useReports } from "./reports";
import { useMe, useSession } from "./session";

const Context = createContext<NoticeStore | null>(null);

/** Notifications de la personne connectée. La messagerie dit quand les relire : elle tient la connexion temps réel. */
export function NoticesProvider({ children }: { children: ReactNode }) {
  const me = useMe();
  const { send } = useSession();
  const { store: reports } = useReports();
  const [store] = useState(() => new NoticeStore(me, send, () => void reports.sync()));
  const [loaded, setLoaded] = useState(false);
  const organization = me.active_organization.id;
  useEffect(() => {
    store.load().then(() => setLoaded(true), (problem: unknown) => console.error("Notifications illisibles", problem));
  }, [store]);
  useEffect(() => {
    if (loaded) void store.follow(me).then(() => store.refresh());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- la langue change le texte, le reste du profil ne change rien ici
  }, [store, loaded, organization, me.language]);
  return loaded ? <Context value={store}>{children}</Context> : null;
}

export function useNotices() {
  const store = useContext(Context);
  if (!store) throw new Error("NoticesProvider manquant");
  return { store, ...useSyncExternalStore(store.subscribe, store.read) };
}

/** À l'ouverture d'un rapport, et si une notification arrive pendant sa lecture. */
export function useSeen(entity: string) {
  const { store, notices } = useNotices();
  const focused = useIsFocused();
  useEffect(() => {
    if (focused) store.markSeen(entity);
  }, [store, entity, focused, notices]);
}

/** Écran concerné. Le reste se lit sur place : la validation se fait sur le site. */
export function linkOf({ type, entity_id }: Pick<Notification, "type" | "entity_id">) {
  if (type === "message.new") return `/messages/${entity_id}` as const;
  if (type === "report.reminder" && !entity_id) return "/rapports/nouveau" as const;
  return ["report.validated", "report.returned", "report.rejected"].includes(type) ? (`/rapports/${entity_id}` as const) : null;
}
