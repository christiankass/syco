"use client";

import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Loading } from "@/components/ui";
import { SIGNED_OUT, type Me } from "./api";
import { useMe } from "./data";
import { useI18n } from "./i18n";

const Session = createContext<{ me: Me; can: (permission: string) => boolean; setMe: (me: Me) => void } | null>(null);

/** Charge le compte connecté. Sans session valable, renvoie à la page de connexion. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const { data: me, error, mutate } = useMe();
  const { setLocale } = useI18n();
  const path = usePathname();

  useEffect(() => {
    const leave = () => window.location.replace(`/connexion?${new URLSearchParams({ suite: path, expiree: "1" })}`);
    window.addEventListener(SIGNED_OUT, leave);
    return () => window.removeEventListener(SIGNED_OUT, leave);
  }, [path]);

  useEffect(() => {
    if (me) setLocale(me.language);
  }, [me, setLocale]);

  const value = useMemo(
    () => me && { me, can: (permission: string) => me.permissions.includes(permission), setMe: (next: Me) => void mutate(next, { revalidate: false }) },
    [me, mutate],
  );
  if (!value) {
    const waiting = !error || error.status === 401;
    return <div className="mx-auto max-w-lg p-8"><Loading error={waiting ? undefined : error} retry={() => void mutate()} /></div>;
  }
  return <Session value={value}>{children}</Session>;
}

export function useSession() {
  const value = useContext(Session);
  if (!value) throw new Error("SessionProvider manquant");
  return value;
}

/** Destination après la connexion : seulement une page de ce site. */
export function safeDestination(path: string | null): string {
  return path && /^\/(?![/\\])/.test(path) ? path : "/";
}
