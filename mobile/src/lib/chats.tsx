import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { AppState } from "react-native";
import { ChatStore } from "./chat-store";
import { useNotices } from "./notices";
import { listen } from "./realtime";
import { useReports } from "./reports";
import { useMe, useSession } from "./session";

const Context = createContext<ChatStore | null>(null);
const POLL = 15_000; // sans temps réel, ou avec des messages à envoyer
const POLL_LIVE = 120_000;

/** Messagerie de la personne connectée. Le temps réel ne marche que l'application ouverte. */
export function ChatsProvider({ children }: { children: ReactNode }) {
  const me = useMe();
  const { send, offline } = useSession();
  const { store: reports } = useReports();
  const { store: notices } = useNotices();
  const [store] = useState(() => new ChatStore(me, send, () => reports.read().wifiOnly));
  const { loaded } = useSyncExternalStore(store.subscribe, store.read);
  const [active, setActive] = useState(AppState.currentState !== "background");
  const [live, setLive] = useState(false);
  const organization = me.active_organization.id;

  useEffect(() => {
    store.load().catch((problem: unknown) => console.error("Messagerie illisible", problem));
    return () => store.stop();
  }, [store]);
  useEffect(() => {
    const change = AppState.addEventListener("change", (status) => setActive(status === "active"));
    return () => change.remove();
  }, []);
  useEffect(() => {
    if (loaded) void store.follow(me).then(() => { if (!offline && active) { void store.sync(); void notices.refresh(); } });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- le reste du profil ne change rien ici
  }, [store, notices, loaded, offline, active, organization]);

  useEffect(() => {
    if (!loaded || offline || !active) return;
    const close = listen(`presence-user.${me.id}.${organization}`, send, {
      onLive: (now) => {
        setLive(now);
        if (!now) return;
        void store.sync(); // rattrape ce qui est arrivé pendant la coupure
        void notices.refresh();
      },
      onSignal: (event, data) => {
        if (event === "receipts.updated") return store.receipt(data);
        if (event !== "notifications.updated") void store.sync();
        if (event === "message.created" || event === "notifications.updated") void notices.refresh();
      },
    });
    return () => { close(); setLive(false); };
  }, [store, notices, loaded, offline, active, me.id, organization, send]);

  useEffect(() => {
    if (!loaded || !active) return;
    let last = Date.now();
    const timer = setInterval(() => {
      if (live && !store.canSend() && Date.now() - last < POLL_LIVE) return;
      last = Date.now();
      void store.sync();
      void notices.refresh();
    }, POLL);
    return () => clearInterval(timer);
  }, [store, notices, loaded, active, live]);

  return <Context value={store}>{children}</Context>;
}

export function useChats() {
  const store = useContext(Context);
  if (!store) throw new Error("ChatsProvider manquant");
  return { store, ...useSyncExternalStore(store.subscribe, store.read) };
}
