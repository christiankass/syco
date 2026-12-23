import Constants from "expo-constants";
import * as Network from "expo-network";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AppState, Platform } from "react-native";
import { ApiProblem, request, type Me, type SignInResult } from "./api";
import { I18nProvider, phoneLocale } from "./i18n";
import { eraseDatabase } from "./database";
import { silence } from "./push";
import { clearSession, deviceId, loadSession, saveSession } from "./vault";

export type Ended = "expired" | "revoked" | "suspended";
type Send = <T = void>(method: Parameters<typeof request>[0], path: string, body?: object, headers?: Record<string, string>) => Promise<T>;

type Session = {
  me: Me | null;
  offline: boolean;
  /** Pourquoi la session précédente s'est arrêtée sans l'accord de la personne. */
  ended: Ended | null;
  /** Appel authentifié. Met à jour l'état hors ligne et ferme une session refusée. */
  send: Send;
  setMe: (me: Me) => Promise<void>;
  refresh: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<{ challenge: string } | null>;
  confirmCode: (challenge: string, code: string) => Promise<void>;
  signOut: () => Promise<void>;
};

const Context = createContext<Session | null>(null);

const ENDINGS: Record<string, Ended> = { UNAUTHENTICATED: "expired", DEVICE_REVOKED: "revoked", ACCOUNT_SUSPENDED: "suspended" };

export function SessionProvider({ onReady, children }: { onReady?: () => void; children: ReactNode }) {
  const [state, setState] = useState<{ ready: boolean; me: Me | null; ended: Ended | null }>({ ready: false, me: null, ended: null });
  const [offline, setOffline] = useState(false);
  const token = useRef<string | null>(null);

  const open = useCallback(async (next: { token: string; me: Me }) => {
    await saveSession(next);
    token.current = next.token;
    setOffline(false);
    setState({ ready: true, me: next.me, ended: null });
  }, []);

  const close = useCallback(async (ended: Ended | null) => {
    token.current = null;
    await clearSession();
    void silence(); // peut attendre le réseau
    // Session expirée ou compte suspendu : les rapports non envoyés attendent la prochaine connexion
    if (ended === null || ended === "revoked") await eraseDatabase();
    setState({ ready: true, me: null, ended });
  }, []);

  const send: Send = useCallback(async (method, path, body, headers) => {
    const used = token.current;
    try {
      const data = await request(method, path, { token: used, body, headers });
      setOffline(false);
      return data as never;
    } catch (problem) {
      if (problem instanceof ApiProblem) {
        setOffline(problem.code === "NETWORK");
        // Une réponse tardive ne ferme pas la session ouverte entre-temps
        if (problem.status === 401 && used !== null && used === token.current) await close(ENDINGS[problem.code] ?? "expired");
      }
      throw problem;
    }
  }, [close]);

  const setMe = useCallback(async (me: Me) => {
    if (!token.current) return;
    await saveSession({ token: token.current, me });
    setState({ ready: true, me, ended: null });
  }, []);

  const refresh = useCallback(async () => {
    if (!token.current) return;
    try {
      await setMe(await send<Me>("GET", "/me"));
    } catch {
      // Hors ligne ou session fermée : send() a déjà mis l'état à jour
    }
  }, [send, setMe]);

  // L'application s'ouvre avec les données du téléphone, puis les met à jour
  useEffect(() => {
    void loadSession().then((stored) => {
      token.current = stored?.token ?? null;
      setState({ ready: true, me: stored?.me ?? null, ended: null });
      onReady?.();
      void refresh();
    });
  }, [onReady, refresh]);

  useEffect(() => {
    const active = AppState.addEventListener("change", (status) => { if (status === "active") void refresh(); });
    const network = Network.addNetworkStateListener(({ isConnected }) => {
      if (isConnected === false) setOffline(true);
      else void refresh();
    });
    return () => { active.remove(); network.remove(); };
  }, [refresh]);

  const session = useMemo<Session>(() => {
    const language = phoneLocale();
    const complete = async (result: SignInResult) => {
      if ("challenge" in result) return result;
      await open(result);
      return null;
    };
    return {
      me: state.me, ended: state.ended, offline, send, setMe, refresh,
      signIn: async (email, password) => complete(await request<SignInResult>("POST", "/auth/token", { language, body: {
        email, password, device: { id: await deviceId(), platform: Platform.OS === "ios" ? "ios" : "android", app_version: Constants.expoConfig?.version ?? "0" },
      } })),
      confirmCode: async (challenge, code) => void (await complete(await request<SignInResult>("POST", "/auth/two-factor", { language, body: { challenge, code } }))),
      signOut: async () => {
        const used = token.current;
        await close(null);
        await request("DELETE", "/auth/token", { token: used }).catch(() => {}); // hors ligne : le téléphone est vidé quand même
      },
    };
  }, [state, offline, send, setMe, refresh, open, close]);

  if (!state.ready) return null;
  return (
    <Context value={session}>
      <I18nProvider locale={state.me?.language ?? phoneLocale()}>{children}</I18nProvider>
    </Context>
  );
}

export function useSession() {
  const value = useContext(Context);
  if (!value) throw new Error("SessionProvider manquant");
  return value;
}

/** Pour les écrans qui n'existent que connecté. */
export function useMe() {
  const { me } = useSession();
  if (!me) throw new Error("Aucune session");
  return me;
}
