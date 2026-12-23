import * as Crypto from "expo-crypto";
import type { SQLiteDatabase } from "expo-sqlite";
import { ApiProblem, type Me, type Report, type ReportTemplate, type Schemas, type Zone } from "./api";
import { database } from "./database";
import { addDays, today } from "./format";
import { blocks, toContent, toText } from "./rich-text";
import type { useSession } from "./session";
import { deviceId } from "./vault";

/** Ce que la personne a écrit et que le serveur n'a pas encore. Seules les rubriques modifiées y figurent. */
export type Draft = { mission_title: string; zone_id: string | null; location_name: string; sections: Record<string, string> };

/** Envoi commencé, gardé tel quel : sans réponse du serveur, la même demande repart avec la même clé. */
type Operation = { key: string; kind: "save" | "submit"; body: object; revision: number };

export type LocalReport = {
  id: string;
  user_id: string;
  organization: { id: string; name: string };
  report_date: string;
  template_id: string;
  /** Dernière version reçue du serveur. */
  server: Report | null;
  draft: Draft | null;
  /** Augmente à chaque modification : dit si le texte a changé pendant un envoi. */
  revision: number;
  /** Heure à laquelle la personne a soumis, tant que le serveur ne l'a pas confirmé. */
  submitted_at: string | null;
  pending: Operation | null;
  /** Refus du serveur qui demande une décision. */
  problem: { code: string; text: string } | null;
  edited_at: string;
};

type Settings = { cursor: string; template: ReportTemplate; zones: Zone[]; synced_at: string };
export type Snapshot = { reports: LocalReport[]; settings: Settings | null; syncing: boolean };
type Send = ReturnType<typeof useSession>["send"];
type Bootstrap = { cursor: string; report_template: ReportTemplate; zones: Zone[]; reports: Report[] };
type Changes = { cursor: string; has_more: boolean; reports: Report[]; report_template?: ReportTemplate | null };

const KEPT_DAYS = 30;

export const isEditable = (report: LocalReport) => !report.submitted_at && (!report.server || report.server.status === "draft" || report.server.status === "correction_requested");
export const isUnsent = (report: LocalReport) => report.draft !== null || report.submitted_at !== null;

/** Refus que seule la personne peut trancher, en choisissant un texte. */
export const isConflict = ({ problem }: LocalReport) => problem !== null && ["REPORT_VERSION_CONFLICT", "REPORT_LOCKED", "REPORT_DUPLICATE_DATE"].includes(problem.code);

export const textOf = (report: LocalReport, key: string): string => {
  const written = report.draft?.sections[key];
  if (written !== undefined) return written;
  const section = report.server?.sections.find((item) => item.section_key === key);
  return section ? toText(section.content) : "";
};

export const headOf = ({ draft, server }: LocalReport) => ({
  mission_title: draft ? draft.mission_title : server?.mission_title ?? "",
  zone_id: draft ? draft.zone_id : server?.zone?.id ?? null,
  location_name: draft ? draft.location_name : server?.location_name ?? "",
});

/** Un rapport commencé avec un ancien modèle garde ses rubriques. */
export function sectionsOf(report: LocalReport, template: ReportTemplate | undefined, locale: string) {
  if (template && template.id === report.template_id) {
    return template.sections.map((section) => ({ key: section.section_key, label: locale === "en" ? section.label_en : section.label_fr, required: section.is_required }));
  }
  return (report.server?.sections ?? []).map((section) => ({ key: section.section_key, label: section.title ?? section.section_key, required: false }));
}

/** Efface les copies d'une autre personne qui a utilisé ce téléphone, sauf ses rapports non envoyés. */
const forgetOthers = "DELETE FROM reports WHERE user_id <> ? AND json_extract(value, '$.draft') IS NULL AND json_extract(value, '$.submitted_at') IS NULL";

/**
 * Rapports d'une personne sur ce téléphone. La mémoire sert l'écran, et chaque changement est aussitôt écrit dans la base.
 * `sync()` envoie d'abord ce qui attend, puis lit ce qui a changé sur le serveur.
 */
export class ReportStore {
  private snapshot: Snapshot = { reports: [], settings: null, syncing: false };
  private listeners = new Set<() => void>();
  private writes: Promise<unknown> = Promise.resolve();
  private running: Promise<unknown> | null = null;
  /** Gardée telle quelle : après un effacement, une réponse tardive ne doit pas recréer la base. */
  private db!: SQLiteDatabase;
  private again = false;
  private stopped = false;

  constructor(private me: Me, private readonly send: Send) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  read = () => this.snapshot;

  async load() {
    this.db = await database();
    await this.db.runAsync(forgetOthers, this.me.id);
    const rows = await this.db.getAllAsync<{ value: string }>("SELECT value FROM reports WHERE user_id = ?", this.me.id);
    this.publish({ reports: rows.map((row) => JSON.parse(row.value) as LocalReport), settings: await this.settings() });
  }

  /** Suit un changement d'organisation ou de profil. */
  async follow(me: Me) {
    const moved = me.active_organization.id !== this.me.active_organization.id;
    this.me = me;
    if (moved) this.publish({ settings: await this.settings() });
  }

  /** La session est finie : plus rien ne s'écrit, même si une réponse arrive. */
  stop() {
    this.stopped = true;
  }

  /** Ouvre le rapport de ce jour, ou le commence. */
  create(day: string): string | null {
    const known = this.snapshot.reports.find((report) => report.report_date === day);
    if (known) return known.id;
    const { settings } = this.snapshot;
    if (!settings) return null;
    const { id, name } = this.me.active_organization;
    const report: LocalReport = {
      id: Crypto.randomUUID(), user_id: this.me.id, organization: { id, name }, report_date: day, template_id: settings.template.id, server: null,
      draft: { mission_title: "", zone_id: this.me.assignment?.zone?.id ?? null, location_name: "", sections: {} },
      revision: 1, submitted_at: null, pending: null, problem: null, edited_at: new Date().toISOString(),
    };
    this.put(report);
    return report.id;
  }

  edit(id: string, change: Partial<Omit<Draft, "sections">> & { sections?: Record<string, string> }) {
    this.update(id, (report) => {
      const draft = report.draft ?? { ...headOf(report), sections: {} };
      return { draft: { ...draft, ...change, sections: { ...draft.sections, ...change.sections } }, revision: report.revision + 1, edited_at: new Date().toISOString(), problem: isConflict(report) ? report.problem : null };
    });
  }

  submit(id: string) {
    this.update(id, () => ({ submitted_at: new Date().toISOString(), problem: null }));
    void this.sync();
  }

  /** Reprend la rédaction, si la soumission n'est pas déjà partie. */
  cancelSubmit(id: string) {
    this.update(id, (report) => (report.pending?.kind === "submit" ? {} : { submitted_at: null }));
  }

  /** Conflit : le texte de ce téléphone remplace celui du serveur. */
  keepMine(id: string) {
    this.update(id, () => ({ problem: null }));
    void this.sync();
  }

  /** Conflit : reprend la version du serveur. Un rapport que le serveur ne connaît pas est supprimé. */
  discard(id: string) {
    const report = this.find(id);
    if (report?.server) this.update(id, () => ({ draft: null, submitted_at: null, problem: null }));
    else this.drop(id);
  }

  /** Supprime un brouillon. Demande Internet s'il est déjà sur le serveur. */
  remove(id: string) {
    return this.alone(async () => {
      const report = this.find(id);
      if (!report) return;
      if (report.server || report.pending) {
        await this.send("DELETE", `/reports/${id}`, undefined, await this.headers(Crypto.randomUUID())).catch((problem: unknown) => {
          if (!(problem instanceof ApiProblem && problem.status === 404)) throw problem;
        });
      }
      this.drop(id);
    });
  }

  /** Fait patienter la synchronisation : un rapport ne doit pas partir pendant un changement d'organisation. */
  async alone(action: () => Promise<void>) {
    while (this.running) await this.running.catch(() => {});
    const running = action().finally(() => { this.running = null; });
    this.running = running;
    await running;
  }

  /** Une seule synchronisation à la fois. Une demande faite entre-temps en relance une. */
  sync(): Promise<unknown> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    const run = async () => {
      this.publish({ syncing: true });
      try {
        do {
          this.again = false;
          await this.push();
          await this.pull();
        } while (this.again && !this.stopped);
      } catch {
        // Réseau coupé, serveur en panne ou session fermée : tout reste en attente
      } finally {
        this.running = null;
        this.publish({ syncing: false });
      }
    };
    this.running = run();
    return this.running;
  }

  private async push() {
    const organization = this.me.active_organization.id;
    for (const { id } of this.snapshot.reports.filter((report) => report.organization.id === organization && isUnsent(report) && !report.problem)) {
      let operation = this.next(id);
      while (operation && !this.stopped) {
        try {
          await this.deliver(id, operation);
        } catch (problem) {
          if (!(problem instanceof ApiProblem) || problem.code === "NETWORK" || problem.status === 401 || problem.status === 429 || problem.status >= 500) throw problem;
          this.refuse(id, problem);
          break;
        }
        operation = this.next(id);
      }
    }
  }

  /** Prochain envoi : celui resté sans réponse, sinon le texte, sinon la soumission. */
  private next(id: string): Operation | null {
    const report = this.find(id);
    if (!report || report.problem) return null;
    if (report.pending) return report.pending;
    if (!isUnsent(report)) return null;
    const kind = report.draft ? "save" : "submit";
    const pending: Operation = { key: Crypto.randomUUID(), kind, revision: report.revision, body: kind === "save" ? saveBody(report) : { version: report.server?.version, client_submitted_at: report.submitted_at } };
    this.update(id, () => ({ pending }));
    return pending;
  }

  private async deliver(id: string, { key, kind, body, revision }: Operation) {
    await this.writes; // la demande est gardée avant de partir
    const headers = await this.headers(key);
    const server = await (kind === "save" ? this.send<Report>("PUT", `/reports/${id}`, body, headers) : this.send<Report>("POST", `/reports/${id}/submit`, body, headers));
    this.update(id, (report) => ({
      server, pending: null,
      draft: kind === "save" && report.revision === revision ? null : report.draft,
      submitted_at: kind === "submit" ? null : report.submitted_at,
    }));
  }

  private refuse(id: string, problem: ApiProblem) {
    this.update(id, (report) => {
      const base = { pending: null, submitted_at: null, problem: { code: problem.code, text: problem.detail ?? problem.message } };
      // Sans version jointe à un conflit, le rapport a été supprimé ailleurs : le garder le recrée
      if (problem.code === "REPORT_VERSION_CONFLICT") return { ...base, server: problem.current ?? null, draft: report.draft ?? { ...headOf(report), sections: {} } };
      return { ...base, server: problem.current ?? report.server };
    });
  }

  private async pull() {
    if (this.stopped) return;
    let { settings } = this.snapshot;
    const organization = this.me.active_organization;
    const moved = () => this.stopped || this.me.active_organization.id !== organization.id;
    for (let more = true; more;) {
      let reports: Report[];
      more = false;
      try {
        if (settings) {
          const changes: Changes = await this.send<Changes>("GET", `/sync/changes?cursor=${encodeURIComponent(settings.cursor)}`);
          ({ reports, has_more: more } = changes);
          settings = { ...settings, cursor: changes.cursor, template: changes.report_template ?? settings.template, synced_at: new Date().toISOString() };
        } else {
          const start = await this.send<Bootstrap>("GET", "/sync/bootstrap");
          reports = start.reports;
          settings = { cursor: start.cursor, template: start.report_template, zones: start.zones, synced_at: new Date().toISOString() };
          // La liste reçue est complète : une copie qui n'y est plus a été supprimée ailleurs
          const kept = new Set(reports.map((report) => report.id));
          if (moved()) return;
          this.snapshot.reports.filter((report) => report.organization.id === organization.id && !isUnsent(report) && !kept.has(report.id)).forEach((report) => this.drop(report.id));
        }
      } catch (problem) {
        if (!(problem instanceof ApiProblem && problem.code === "SYNC_CURSOR_EXPIRED")) throw problem;
        settings = null;
        more = true;
        continue;
      }
      if (moved()) return;
      reports.forEach((report) => this.receive(report));
      this.publish({ settings });
      await this.write("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", this.settingsKey(), JSON.stringify(settings));
    }
    const oldest = addDays(today(organization.timezone), -KEPT_DAYS);
    this.snapshot.reports.filter((report) => report.report_date < oldest && !isUnsent(report)).forEach((report) => this.drop(report.id));
  }

  private receive(server: Report) {
    const known = this.find(server.id);
    // Un texte non envoyé garde sa version de départ : le serveur signalera le conflit
    if (known && isUnsent(known)) return;
    if (known?.server && known.server.version > server.version) return;
    this.put({
      ...(known ?? { id: server.id, user_id: this.me.id, revision: 0, draft: null, submitted_at: null, pending: null }),
      organization: server.organization, report_date: server.report_date, template_id: server.template_id, server, problem: null, edited_at: server.updated_at,
    });
  }

  private async settings(): Promise<Settings | null> {
    const row = await this.db.getFirstAsync<{ value: string }>("SELECT value FROM settings WHERE key = ?", this.settingsKey());
    return row && (JSON.parse(row.value) as Settings);
  }

  private settingsKey = () => `${this.me.id}:${this.me.active_organization.id}`;
  private headers = async (key: string) => ({ "Idempotency-Key": key, "X-Device-Id": await deviceId() });
  private find = (id: string) => this.snapshot.reports.find((report) => report.id === id);

  private update(id: string, change: (report: LocalReport) => Partial<LocalReport>) {
    const report = this.find(id);
    if (report) this.put({ ...report, ...change(report) });
  }

  private put(report: LocalReport) {
    if (this.stopped) return;
    this.publish({ reports: [...this.snapshot.reports.filter((item) => item.id !== report.id), report] });
    void this.write("INSERT OR REPLACE INTO reports (id, user_id, value) VALUES (?, ?, ?)", report.id, report.user_id, JSON.stringify(report));
  }

  private drop(id: string) {
    this.publish({ reports: this.snapshot.reports.filter((report) => report.id !== id) });
    void this.write("DELETE FROM reports WHERE id = ?", id);
  }

  /** Les écritures se suivent dans l'ordre des modifications. */
  private write(sql: string, ...values: string[]) {
    if (this.stopped) return this.writes;
    this.writes = this.writes.then(async () => {
      if (!this.stopped) await this.db.runAsync(sql, values);
    }).catch((problem: unknown) => { if (!this.stopped) console.error("Écriture locale impossible", problem); });
    return this.writes;
  }

  private publish(change: Partial<Snapshot>) {
    this.snapshot = { ...this.snapshot, ...change };
    this.listeners.forEach((listener) => listener());
  }
}

/** Une rubrique non modifiée repart telle quelle, avec sa mise en forme. */
function saveBody(report: LocalReport): Schemas["ReportInput"] {
  const { server } = report;
  const keys = new Set([...(server?.sections ?? []).map((section) => section.section_key), ...Object.keys(report.draft?.sections ?? {})]);
  return {
    ...headOf(report), base_version: server?.version ?? null, report_date: report.report_date, template_id: report.template_id,
    sections: [...keys].map((section_key) => {
      const original = server?.sections.find((section) => section.section_key === section_key)?.content;
      const text = textOf(report, section_key);
      return { section_key, content: original && blocks(original).length > 0 && toText(original) === text ? original : toContent(text) };
    }),
    attachments: (server?.attachments ?? []).map(({ id, media_id, section_key, caption, position }) => ({ id, media_id, section_key, caption, position })),
  };
}
