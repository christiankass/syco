import * as Crypto from "expo-crypto";
import * as Network from "expo-network";
import type { SQLiteDatabase } from "expo-sqlite";
import { ApiProblem, type Attachment, type Me, type Media, type Report, type ReportTemplate, type Schemas, type Zone } from "./api";
import { database } from "./database";
import { forget, readChunk, sweep, type LocalFile } from "./files";
import { addDays, today } from "./format";
import { blocks, toContent, toText } from "./rich-text";
import type { useSession } from "./session";
import { deviceId } from "./vault";

/** Ce que la personne a écrit et que le serveur n'a pas encore. Seules les rubriques modifiées y figurent. */
export type Draft = { mission_title: string; zone_id: string | null; location_name: string; sections: Record<string, string>; attachments?: Attachment[] };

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
  /** Fichiers de ce téléphone, jusqu'à leur vérification par le serveur. */
  files: LocalFile[];
  edited_at: string;
};

type Settings = { cursor: string; template: ReportTemplate; zones: Zone[]; synced_at: string };
export type Snapshot = { reports: LocalReport[]; settings: Settings | null; syncing: boolean; wifiOnly: boolean };
type Send = ReturnType<typeof useSession>["send"];
type Bootstrap = { cursor: string; report_template: ReportTemplate; zones: Zone[]; reports: Report[] };
type Changes = { cursor: string; has_more: boolean; reports: Report[]; report_template?: ReportTemplate | null };

const KEPT_DAYS = 30;
export const MAX_FILES = 50;
const CHUNK = 256 * 1024; // une coupure ne fait perdre que peu
const CHECKS = 5;
const CHECK_EVERY = 1500;

export const isEditable = (report: LocalReport) => !report.submitted_at && (!report.server || report.server.status === "draft" || report.server.status === "correction_requested");
export const isUnsent = (report: LocalReport) => report.draft !== null || report.submitted_at !== null || report.files.length > 0;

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

/** Pièces jointes voulues par la personne, y compris celles que le serveur ne connaît pas encore ou a refusées. */
export function attachmentsOf({ draft, server, files }: LocalReport): Attachment[] {
  const listed = draft?.attachments ?? server?.attachments ?? [];
  return [...listed, ...files.map(({ attachment }) => attachment).filter(({ id }) => !listed.some((item) => item.id === id))];
}

/** Un rapport commencé avec un ancien modèle garde ses rubriques. */
export function sectionsOf(report: LocalReport, template: ReportTemplate | undefined, locale: string) {
  if (template && template.id === report.template_id) {
    return template.sections.map((section) => ({ key: section.section_key, label: locale === "en" ? section.label_en : section.label_fr, required: section.is_required }));
  }
  return (report.server?.sections ?? []).map((section) => ({ key: section.section_key, label: section.title ?? section.section_key, required: false }));
}

/** Efface les copies d'une autre personne qui a utilisé ce téléphone, sauf ses rapports non envoyés. */
const forgetOthers = "DELETE FROM reports WHERE user_id <> ? AND json_extract(value, '$.draft') IS NULL AND json_extract(value, '$.submitted_at') IS NULL AND COALESCE(json_array_length(value, '$.files'), 0) = 0";

/**
 * Rapports d'une personne sur ce téléphone. La mémoire sert l'écran, et chaque changement est aussitôt écrit dans la base.
 * `sync()` envoie d'abord ce qui attend, puis lit ce qui a changé sur le serveur.
 */
export class ReportStore {
  private snapshot: Snapshot = { reports: [], settings: null, syncing: false, wifiOnly: false };
  private listeners = new Set<() => void>();
  private writes: Promise<unknown> = Promise.resolve();
  private running: Promise<unknown> | null = null;
  /** Gardée telle quelle : après un effacement, une réponse tardive ne doit pas recréer la base. */
  private db!: SQLiteDatabase;
  private again = false;
  /** Une action attend la fin de la synchronisation : l'envoi d'un gros fichier s'arrête au prochain morceau. */
  private hurried = false;
  private needsWifi = false;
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
    const names = await this.db.getAllAsync<{ name: string }>("SELECT json_extract(file.value, '$.name') AS name FROM reports, json_each(reports.value, '$.files') AS file");
    sweep(new Set(names.map(({ name }) => name)));
    const wifi = await this.db.getFirstAsync("SELECT value FROM settings WHERE key = ?", this.wifiKey());
    // Un rapport gardé par une version précédente n'a pas de liste de fichiers
    this.publish({ reports: rows.map((row) => ({ files: [], ...JSON.parse(row.value) }) as LocalReport), settings: await this.settings(), wifiOnly: wifi !== null });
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
      revision: 1, submitted_at: null, pending: null, problem: null, files: [], edited_at: new Date().toISOString(),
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

  addFiles(id: string, added: LocalFile[]) {
    this.update(id, (report) => ({ files: [...report.files, ...added] }));
    this.changeAttachments(id, (items) => items);
  }

  /** Légende ou retrait. Un fichier retiré quitte aussi le téléphone. */
  changeAttachments(id: string, change: (items: Attachment[]) => Attachment[]) {
    const report = this.find(id);
    if (!report) return;
    const attachments = change(attachmentsOf(report));
    const files = report.files.flatMap((file) => {
      const attachment = attachments.find((item) => item.id === file.attachment.id);
      return attachment ? [{ ...file, attachment }] : [];
    });
    this.edit(id, { attachments });
    this.keepOnly(id, files);
  }

  async setWifiOnly(wifiOnly: boolean) {
    this.publish({ wifiOnly });
    if (wifiOnly) await this.write("INSERT OR REPLACE INTO settings (key, value) VALUES (?, '1')", this.wifiKey());
    else {
      await this.write("DELETE FROM settings WHERE key = ?", this.wifiKey());
      void this.sync();
    }
  }

  /** Un envoi peut aboutir maintenant. Des fichiers qui attendent le Wi-Fi n'en font pas partie. */
  canSend = () => this.snapshot.reports.some((report) => !report.problem && (report.draft !== null || (report.submitted_at !== null && report.files.length === 0)
    || (!this.needsWifi && report.files.some((file) => !file.problem))));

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
    if (report?.server) {
      const kept = new Set(report.server.attachments.map((item) => item.id));
      this.update(id, () => ({ draft: null, submitted_at: null, problem: null }));
      this.keepOnly(id, report.files.filter((file) => kept.has(file.attachment.id)));
    } else this.drop(id);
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
    this.hurried = true;
    while (this.running) await this.running.catch(() => {});
    this.hurried = false;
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
        } while (this.again && !this.stopped && !this.hurried);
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
    const waiting = () => this.snapshot.reports.filter((report) => report.organization.id === organization && isUnsent(report) && !report.problem);
    // Tous les textes d'abord : un gros fichier ne les retarde pas
    for (const { id } of waiting()) await this.pushText(id);
    this.needsWifi = this.snapshot.wifiOnly && (await Network.getNetworkStateAsync()).type !== Network.NetworkStateType.WIFI;
    if (this.needsWifi) return;
    for (const { id, files } of waiting()) {
      for (const { attachment } of files) await this.pushFile(id, attachment.media_id);
      if (files.length > 0) await this.pushText(id);
    }
  }

  /** Déclare les nouveaux fichiers, que le texte cite, puis envoie le texte et la soumission. */
  private async pushText(id: string) {
    for (const { attachment } of this.find(id)?.files.filter((file) => !file.declared && !file.problem) ?? []) {
      const { id: media, kind, original_name, mime_type, byte_size, sha256, duration_ms, captured_at } = attachment.media;
      await this.fileStep(id, media, async () => {
        const known = await this.send<Media>("POST", "/media", { id: media, kind, original_name, mime_type, byte_size, sha256, duration_ms, captured_at });
        this.updateFile(id, known, { declared: true });
      });
    }
    let operation = this.next(id);
    while (operation && !this.stopped) {
      try {
        await this.deliver(id, operation);
      } catch (problem) {
        if (!isRefusal(problem)) throw problem;
        this.refuse(id, problem);
        break;
      }
      operation = this.next(id);
    }
  }

  /** Envoie ce qui manque d'un fichier. S'arrête entre deux morceaux si un texte attend, pour le laisser passer. */
  private async pushFile(id: string, media_id: string) {
    const current = () => this.find(id)?.files.find((file) => file.attachment.media_id === media_id && file.declared && !file.problem);
    let checks = 0;
    for (let file = current(); file && !this.stopped && !this.again && !this.hurried; file = current()) {
      const { media } = file.attachment;
      const sent = file;
      const done = await this.fileStep(id, media_id, async () => {
        const path = `/media/${media_id}`;
        let next: Media;
        if (media.upload_status === "verifying") {
          await new Promise((resolve) => setTimeout(resolve, CHECK_EVERY));
          next = await this.send<Media>("GET", path);
          checks += 1;
        } else if (media.received_bytes < media.byte_size) {
          const chunk = await readChunk(sent, media.received_bytes, CHUNK);
          if (!chunk?.length) throw new ApiProblem(410, "FILE_LOST", "Fichier absent du téléphone");
          next = await this.send<Media>("PATCH", path, chunk, { "Upload-Offset": String(media.received_bytes) }).catch((problem: unknown) => {
            // Le serveur dit où reprendre
            if (problem instanceof ApiProblem && problem.code === "MEDIA_OFFSET_MISMATCH") return this.send<Media>("GET", path);
            throw problem;
          });
        } else {
          next = await this.send<Media>("POST", `${path}/complete`, undefined, await this.headers(Crypto.randomUUID())).catch((problem: unknown) => {
            if (problem instanceof ApiProblem && problem.code === "MEDIA_INCOMPLETE") return this.send<Media>("GET", path);
            throw problem;
          });
        }
        if (next.upload_status === "rejected") throw new ApiProblem(409, "MEDIA_REJECTED", "Fichier refusé au contrôle");
        this.updateFile(id, next, {});
      });
      if (!done || checks >= CHECKS) return;
    }
  }

  /** Un refus du serveur ne bloque que ce fichier, et la soumission qui le citait. */
  private async fileStep(id: string, media_id: string, step: () => Promise<void>): Promise<boolean> {
    try {
      await step();
      return true;
    } catch (problem) {
      if (!isRefusal(problem)) throw problem;
      const text = Object.values(problem.errors)[0]?.[0] ?? problem.detail ?? problem.message;
      this.update(id, (report) => ({
        files: report.files.map((file) => (file.attachment.media_id === media_id ? { ...file, problem: text } : file)),
        submitted_at: null, problem: report.submitted_at ? { code: "FILE", text } : report.problem,
      }));
      return false;
    }
  }

  /** Reporte l'état donné par le serveur. Un fichier vérifié quitte le téléphone. */
  private updateFile(id: string, media: Media, change: Partial<LocalFile>) {
    const follow = (item: Attachment) => (item.media_id === media.id ? { ...item, media } : item);
    this.update(id, ({ files, draft, server }) => ({
      files: files.map((file) => (file.attachment.media_id === media.id ? { ...file, ...change, attachment: follow(file.attachment) } : file)),
      draft: draft?.attachments ? { ...draft, attachments: draft.attachments.map(follow) } : draft,
      server: server && { ...server, attachments: server.attachments.map(follow) },
    }));
    if (media.upload_status === "ready") this.keepOnly(id, this.find(id)?.files.filter((file) => file.attachment.media_id !== media.id) ?? []);
  }

  private keepOnly(id: string, files: LocalFile[]) {
    const removed = this.find(id)?.files.filter((file) => !files.some((kept) => kept.name === file.name)) ?? [];
    this.update(id, () => ({ files }));
    void this.writes.then(() => removed.forEach(forget));
  }

  /** Prochain envoi : celui resté sans réponse, sinon le texte, sinon la soumission quand tous les fichiers sont arrivés. */
  private next(id: string): Operation | null {
    const report = this.find(id);
    if (!report || report.problem) return null;
    if (report.pending) return report.pending;
    if (!report.draft && (!report.submitted_at || report.files.length > 0)) return null;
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
    if (known && (known.draft || known.submitted_at)) return;
    if (known?.server && known.server.version > server.version) return;
    this.put({
      ...(known ?? { id: server.id, user_id: this.me.id, revision: 0, draft: null, submitted_at: null, pending: null, files: [] }),
      organization: server.organization, report_date: server.report_date, template_id: server.template_id, server, problem: null, edited_at: server.updated_at,
    });
  }

  private async settings(): Promise<Settings | null> {
    const row = await this.db.getFirstAsync<{ value: string }>("SELECT value FROM settings WHERE key = ?", this.settingsKey());
    return row && (JSON.parse(row.value) as Settings);
  }

  private settingsKey = () => `${this.me.id}:${this.me.active_organization.id}`;
  private wifiKey = () => `wifi:${this.me.id}`;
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
    this.keepOnly(id, []);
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

/** Le serveur a répondu non. Le reste, réseau coupé ou panne, se réessaie. */
const isRefusal = (problem: unknown): problem is ApiProblem => problem instanceof ApiProblem && problem.code !== "NETWORK" && problem.status !== 401 && problem.status !== 429 && problem.status < 500;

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
    // Le serveur refuserait un fichier qu'il ne connaît pas
    attachments: attachmentsOf(report).filter(({ id }) => report.files.every((file) => file.attachment.id !== id || file.declared))
      .map(({ id, media_id, section_key, caption }, position) => ({ id, media_id, section_key, caption: caption || null, position })),
  };
}
