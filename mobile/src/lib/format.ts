import type { Locale, Translate } from "./i18n";

const dayOf = (date: Date, timezone: string) => {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date).split("/");
  return `${parts[2]}-${parts[1]}-${parts[0]}`;
};

/** « Aujourd’hui, 15 h 07 », dans le fuseau de l'organisation. */
export function formatMoment(iso: string, timezone: string, locale: Locale, t: Translate): string {
  const date = new Date(iso);
  const [hours, minutes] = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit" }).format(date).split(":");
  const time = locale === "fr" ? `${hours}\u00a0h\u00a0${minutes}` : `${hours}:${minutes}`;
  const day = dayOf(date, timezone);
  const now = Date.now();
  if (day === dayOf(new Date(now), timezone)) return `${t("app.today")}, ${time}`;
  if (day === dayOf(new Date(now - 86_400_000), timezone)) return `${t("app.yesterday")}, ${time}`;
  return `${new Intl.DateTimeFormat(locale === "fr" ? "fr-FR" : "en-GB", { timeZone: timezone, day: "numeric", month: "long", year: "numeric" }).format(date)}, ${time}`;
}

/** Jours de lundi (1) à dimanche (7), en abrégé. */
export const weekdayNames = (days: number[], locale: Locale) =>
  [...days].sort().map((day) => new Intl.DateTimeFormat(locale === "fr" ? "fr-FR" : "en-GB", { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, day)))).join(", ");
