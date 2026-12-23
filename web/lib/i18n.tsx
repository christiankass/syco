"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { en } from "@/messages/en";
import { fr, type MessageKey } from "@/messages/fr";
import { ApiProblem } from "./api";

export type Locale = "fr" | "en";
export type { MessageKey };

const catalogs: Record<Locale, Record<MessageKey, string>> = { fr, en };

function translator(locale: Locale) {
  return (key: MessageKey, values: Record<string, string | number> = {}) =>
    catalogs[locale][key].replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? ""));
}

export type Translate = ReturnType<typeof translator>;

const I18n = createContext<{ locale: Locale; t: Translate; setLocale: (locale: Locale) => void } | null>(null);

export function I18nProvider({ initial, children }: { initial: Locale; children: ReactNode }) {
  const [locale, setLocale] = useState(initial);
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  const value = useMemo(() => ({ locale, t: translator(locale), setLocale }), [locale]);
  return <I18n value={value}>{children}</I18n>;
}

export function useI18n() {
  const value = useContext(I18n);
  if (!value) throw new Error("I18nProvider manquant");
  return value;
}

export const isMessage = (key: string): key is MessageKey => key in fr;

/** Texte d'une erreur. Le serveur traduit déjà les siennes. */
export function problemText(problem: unknown, t: Translate): string {
  if (!(problem instanceof ApiProblem)) return t("error.UNKNOWN");
  if (problem.code === "NETWORK") return t("error.NETWORK");
  const text = problem.detail ?? (problem.message || t("error.UNKNOWN"));
  return problem.retryAfter ? `${text} ${t("error.retry_after", { minutes: Math.ceil(problem.retryAfter / 60) })}` : text;
}
