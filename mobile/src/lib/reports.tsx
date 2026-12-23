import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { AppState } from "react-native";
import * as Network from "expo-network";
import { ReportStore, type LocalReport } from "./report-store";
import { useMe, useSession } from "./session";

const Context = createContext<ReportStore | null>(null);
const RETRY = 30_000;
const PAUSE = 3_000; // laisse finir la phrase avant d'envoyer

/** Rapports locaux de la personne connectée. Ils partent seuls dès que le réseau le permet, tant que l'application est ouverte. */
export function ReportsProvider({ fallback, children }: { fallback: (retry: () => void) => ReactNode; children: ReactNode }) {
  const me = useMe();
  const { send, offline } = useSession();
  const [store] = useState(() => new ReportStore(me, send));
  const [loaded, setLoaded] = useState<"no" | "yes" | "failed">("no");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    store.load().then(() => setLoaded("yes"), () => setLoaded("failed"));
  }, [store, attempt]);
  useEffect(() => () => store.stop(), [store]);

  // Au démarrage, au retour du réseau, au changement d'organisation
  const organization = me.active_organization.id;
  useEffect(() => {
    if (loaded === "yes") void store.follow(me).then(() => { if (!offline) void store.sync(); });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- le reste du profil ne relance pas d'envoi
  }, [store, loaded, offline, organization]);

  useEffect(() => {
    if (loaded !== "yes") return;
    let pause: ReturnType<typeof setTimeout>;
    // Seul ce que la personne écrit relance l'attente, pas l'avancée d'un envoi
    const written = (reports: LocalReport[]) => reports.map((report) => report.revision).join();
    let seen = written(store.read().reports);
    const changed = store.subscribe(() => {
      const now = written(store.read().reports);
      if (now === seen) return;
      seen = now;
      clearTimeout(pause);
      if (store.canSend()) pause = setTimeout(() => void store.sync(), PAUSE);
    });
    const retry = setInterval(() => { if (store.canSend()) void store.sync(); }, RETRY);
    const wifi = Network.addNetworkStateListener(({ type }) => { if (type === Network.NetworkStateType.WIFI && store.read().wifiOnly) void store.sync(); });
    const active = AppState.addEventListener("change", (status) => { if (status === "active") void store.sync(); });
    return () => { changed(); clearTimeout(pause); clearInterval(retry); active.remove(); wifi.remove(); };
  }, [store, loaded]);

  if (loaded === "failed") return fallback(() => setAttempt(attempt + 1));
  return loaded === "yes" ? <Context value={store}>{children}</Context> : null;
}

export function useReports() {
  const store = useContext(Context);
  if (!store) throw new Error("ReportsProvider manquant");
  return { store, ...useSyncExternalStore(store.subscribe, store.read) };
}
