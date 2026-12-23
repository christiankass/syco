import type { Locale, Translate } from "./i18n";

const dayOf = (date: Date, timezone: string) => {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date).split("/");
  return `${parts[2]}-${parts[1]}-${parts[0]}`;
};

/** « Aujourd’hui, 15 h 07 », dans le fuseau de l'organisation. */
export const formatMoment = (iso: string, timezone: string, locale: Locale, t: Translate) => `${formatDate(iso, timezone, locale, t)}, ${formatTime(iso, timezone, locale)}`;

/** « 15 h 07 ». */
export function formatTime(iso: string, timezone: string, locale: Locale): string {
  const [hours, minutes] = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit" }).format(new Date(iso)).split(":");
  return locale === "fr" ? `${hours}\u00a0h\u00a0${minutes}` : `${hours}:${minutes}`;
}

/** « Aujourd’hui », « Hier » ou « 21 décembre 2026 ». */
export function formatDate(iso: string, timezone: string, locale: Locale, t: Translate): string {
  const date = new Date(iso);
  const day = dayOf(date, timezone);
  const now = Date.now();
  if (day === dayOf(new Date(now), timezone)) return t("app.today");
  if (day === dayOf(new Date(now - 86_400_000), timezone)) return t("app.yesterday");
  return new Intl.DateTimeFormat(locale === "fr" ? "fr-FR" : "en-GB", { timeZone: timezone, day: "numeric", month: "long", year: "numeric" }).format(date);
}

export const today = (timezone: string) => dayOf(new Date(), timezone);

export function addDays(day: string, count: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

/** Lundi de la semaine de ce jour. */
export const weekOf = (day: string) => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));

/** « 23 décembre », ou « mercredi 23 décembre ». */
export const formatDay = (day: string, locale: Locale, weekday = false) =>
  new Intl.DateTimeFormat(locale === "fr" ? "fr-FR" : "en-GB", { timeZone: "UTC", day: "numeric", month: "long", weekday: weekday ? "long" : undefined }).format(new Date(`${day}T00:00:00Z`));

/** Jours de lundi (1) à dimanche (7), en abrégé. */
export const weekdayNames = (days: number[], locale: Locale) =>
  [...days].sort().map((day) => new Intl.DateTimeFormat(locale === "fr" ? "fr-FR" : "en-GB", { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, day)))).join(", ");

/** « 1,2 Mo ». */
export function formatSize(bytes: number, locale: Locale): string {
  const mega = bytes >= 1024 * 1024;
  const value = String(mega ? Math.round((bytes / 1024 / 1024) * 10) / 10 : Math.max(1, Math.round(bytes / 1024)));
  return locale === "fr" ? `${value.replace(".", ",")}\u00a0${mega ? "Mo" : "Ko"}` : `${value}\u00a0${mega ? "MB" : "KB"}`;
}
