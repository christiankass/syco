import { getLocales } from "expo-localization";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { en } from "@/messages/en";
import { fr, type MessageKey } from "@/messages/fr";
import { ApiProblem } from "./api";

export type Locale = "fr" | "en";
const catalogs: Record<Locale, Record<MessageKey, string>> = { fr, en };

export const phoneLocale = (): Locale => (getLocales()[0]?.languageCode === "en" ? "en" : "fr");

const translator = (locale: Locale) => (key: MessageKey, values: Record<string, string | number> = {}) =>
  catalogs[locale][key].replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? ""));

export type Translate = ReturnType<typeof translator>;

const I18n = createContext({ locale: "fr" as Locale, t: translator("fr") });

export function I18nProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  const value = useMemo(() => ({ locale, t: translator(locale) }), [locale]);
  return <I18n value={value}>{children}</I18n>;
}

export const useI18n = () => useContext(I18n);

/** Texte d'une erreur. Le serveur traduit déjà les siennes. */
export function problemText(problem: unknown, t: Translate): string {
  if (!(problem instanceof ApiProblem)) return t("error.UNKNOWN");
  if (problem.code === "NETWORK") return t("error.NETWORK");
  const text = problem.detail ?? (problem.message || t("error.UNKNOWN"));
  return problem.retryAfter ? `${text} ${t("error.retry_after", { minutes: Math.ceil(problem.retryAfter / 60) })}` : text;
}
