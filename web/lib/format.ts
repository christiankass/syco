import type { Me, Partnership, User } from "./api";
import type { Locale, Translate } from "./i18n";

/** Date du jour (AAAA-MM-JJ) dans le fuseau de l'organisation. */
export const today = (timezone: string) => dayOf(new Date(), timezone);

const dayOf = (date: Date, timezone: string) => new Intl.DateTimeFormat("en-CA", { timeZone: timezone, dateStyle: "short" }).format(date);

export function addDays(day: string, count: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

/** « 10 janvier 2027 », pour une date sans heure. */
export const formatDay = (day: string, locale: Locale) =>
  new Intl.DateTimeFormat(locale === "fr" ? "fr" : "en-GB", { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));

/** « Aujourd’hui, 15 h 07 », dans le fuseau de l'organisation. */
export function formatMoment(iso: string | null | undefined, timezone: string, locale: Locale, t: Translate): string {
  if (!iso) return t("app.never");
  return `${formatDate(iso, timezone, locale, t)}, ${formatTime(iso, timezone, locale)}`;
}

/** « 15 h 07 ». */
export function formatTime(iso: string, timezone: string, locale: Locale): string {
  const [hours, minutes] = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit" }).format(new Date(iso)).split(":");
  return locale === "fr" ? `${hours}\u00a0h\u00a0${minutes}` : `${hours}:${minutes}`;
}

/** « Aujourd’hui », « Hier » ou « 21 déc. ». */
export function formatDate(iso: string, timezone: string, locale: Locale, t: Translate): string {
  const date = new Date(iso);
  const day = dayOf(date, timezone);
  const now = today(timezone);
  if (day === now) return t("app.today");
  if (day === addDays(now, -1)) return t("app.yesterday");
  return new Intl.DateTimeFormat(locale === "fr" ? "fr" : "en-GB", { timeZone: timezone, day: "numeric", month: "short", year: day.slice(0, 4) === now.slice(0, 4) ? undefined : "numeric" }).format(date);
}

/** Noms courts des jours, de lundi (1) à dimanche (7). */
export const weekdays = (locale: Locale) =>
  [1, 2, 3, 4, 5, 6, 7].map((day) => ({
    day,
    label: new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, day))), // le 1er janvier 2024 est un lundi
  }));

export const fullName = (person: Pick<User | Me, "first_name" | "last_name">) => `${person.first_name} ${person.last_name}`;

export type AgreementState = "none" | "active" | "expiring" | "upcoming" | "ended";

const EXPIRING_DAYS = 30;

export function agreementState(agreement: Partnership | undefined, now: string): AgreementState {
  if (!agreement) return "none";
  if (agreement.starts_on > now) return "upcoming";
  if (agreement.ends_on && agreement.ends_on < now) return "ended";
  return agreement.ends_on && agreement.ends_on <= addDays(now, EXPIRING_DAYS) ? "expiring" : "active";
}

const REGIONS = ["Africa/Kinshasa", "Africa/Lubumbashi"];

/** Fuseaux proposés : ceux de la RDC d'abord. */
export const timezones = () => [...REGIONS, ...Intl.supportedValuesOf("timeZone").filter((zone) => !REGIONS.includes(zone))];

/** « 1,2 Mo ». */
export function formatSize(bytes: number, locale: Locale): string {
  const [value, unit] = bytes < 1024 * 1024 ? [Math.max(1, Math.round(bytes / 1024)), locale === "fr" ? "Ko" : "KB"] : [bytes / 1024 / 1024, locale === "fr" ? "Mo" : "MB"];
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value)}\u00a0${unit}`;
}
