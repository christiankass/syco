import type { SQLiteDatabase } from "expo-sqlite";
import type { Me, Notification } from "./api";
import { database } from "./database";
import type { Send } from "./upload";

type Kept = {
  /** De la plus récente à la plus ancienne. */
  notices: Notification[];
  /** Non lues sur le serveur, au-delà de celles gardées ici. */
  unread: number;
  /** Lues ici, sans que le serveur le sache encore. */
  seen: string[];
};
export type NoticeSnapshot = Kept & { cursor: string | null };
type Page = { data: Notification[]; next_cursor: string | null; unread_count: number };

const EMPTY: NoticeSnapshot = { notices: [], unread: 0, seen: [], cursor: null };
const KEPT = 50;
const LIMIT = 200; // identifiants acceptés par envoi

export const isAlert = ({ type }: Notification) => type === "instruction.new" || type === "alert.operational";
const isUnread = ({ read_at }: Notification) => read_at === null;

/** Notifications de la personne dans son organisation active. Les dernières restent lisibles hors ligne. */
export class NoticeStore {
  private snapshot: NoticeSnapshot = EMPTY;
  private listeners = new Set<() => void>();
  private running: Promise<unknown> | null = null;
  private again = false;
  private db!: SQLiteDatabase;

  constructor(private me: Me, private readonly send: Send, private readonly onReport: () => void) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  read = () => this.snapshot;

  async load() {
    this.db = await database();
    await this.db.runAsync("DELETE FROM settings WHERE key LIKE 'notices:%' AND key NOT LIKE ?", `notices:${this.me.id}:%`);
    await this.stored();
  }

  private key = () => `notices:${this.me.id}:${this.me.active_organization.id}`;

  private async stored() {
    const row = await this.db.getFirstAsync<{ value: string }>("SELECT value FROM settings WHERE key = ?", this.key());
    this.snapshot = row ? { ...(JSON.parse(row.value) as Kept), cursor: null } : EMPTY;
    this.listeners.forEach((listener) => listener());
  }

  async follow(me: Me) {
    const moved = me.active_organization.id !== this.me.active_organization.id;
    this.me = me;
    if (moved) await this.stored();
  }

  markRead(ids: string[]) {
    const found = this.snapshot.notices.filter((item) => isUnread(item) && ids.includes(item.id)).map(({ id }) => id);
    if (found.length === 0) return;
    this.publish({ ...this.applied(this.snapshot.notices, found), unread: Math.max(0, this.snapshot.unread - found.length), seen: [...this.snapshot.seen, ...found] });
    void this.refresh();
  }

  /** Ouvrir un rapport suffit : sa notification n'a plus d'objet. */
  markSeen(entity: string) {
    this.markRead(this.snapshot.notices.filter((item) => item.entity_id === entity && !isAlert(item)).map(({ id }) => id));
  }

  /** Tout, y compris ce qui n'est pas affiché. Hors ligne, seulement ce que le téléphone connaît. */
  async markAll() {
    this.markRead(this.snapshot.notices.map(({ id }) => id));
    if (this.snapshot.unread === 0) return;
    await this.send("POST", "/notifications/read", { all: true });
    await this.refresh();
  }

  async more() {
    const { cursor, notices } = this.snapshot;
    if (!cursor || this.running) return;
    const page = await this.send<Page>("GET", `/notifications?limit=${KEPT}&cursor=${encodeURIComponent(cursor)}`);
    if (this.snapshot.cursor === cursor) this.publish({ ...this.applied([...notices, ...page.data]), cursor: page.next_cursor });
  }

  /** Fait patienter les lectures pendant un changement d'organisation. */
  async alone(action: () => Promise<void>) {
    while (this.running) await this.running;
    const running = action().finally(() => { this.running = null; });
    this.running = running.catch(() => {});
    await running;
  }

  /** Une seule à la fois. Une demande faite entre-temps en relance une. */
  refresh(): Promise<unknown> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    const run = async () => {
      try {
        do {
          this.again = false;
          await this.pull();
        } while (this.again);
      } catch {
        // Réseau coupé ou panne : la prochaine relecture rattrape
      }
    };
    this.running = run().finally(() => { this.running = null; });
    return this.running;
  }

  private async pull() {
    const told = this.snapshot.seen.slice(0, LIMIT);
    if (told.length > 0) {
      await this.send("POST", "/notifications/read", { ids: told });
      this.publish({ seen: this.snapshot.seen.filter((id) => !told.includes(id)) });
    }
    const page = await this.send<Page>("GET", `/notifications?limit=${KEPT}`);
    let notices = page.data;
    if (page.unread_count > notices.filter(isUnread).length) {
      // Une alerte non lue reste visible, même sous de nombreux messages plus récents
      const alerts = await this.send<Page>("GET", "/notifications?unread=true&category=alerts&limit=25");
      notices = [...notices, ...alerts.data.filter((item) => !notices.some(({ id }) => id === item.id))];
    }
    const known = new Set(this.snapshot.notices.map(({ id }) => id));
    const { seen } = this.snapshot;
    this.publish({ ...this.applied(notices), unread: Math.max(0, page.unread_count - seen.length), cursor: page.next_cursor });
    if (notices.some((item) => item.type.startsWith("report.") && isUnread(item) && !known.has(item.id))) this.onReport();
  }

  /** Une lecture faite ici compte tout de suite. */
  private applied(notices: Notification[], more: string[] = []) {
    const seen = new Set([...this.snapshot.seen, ...more]);
    return { notices: notices.map((item) => (isUnread(item) && seen.has(item.id) ? { ...item, read_at: new Date().toISOString() } : item)) };
  }

  private publish(change: Partial<NoticeSnapshot>) {
    this.snapshot = { ...this.snapshot, ...change };
    this.listeners.forEach((listener) => listener());
    const { notices, unread, seen } = this.snapshot;
    this.db.runAsync("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", this.key(), JSON.stringify({ notices: notices.slice(0, KEPT), unread, seen })).catch(() => {}); // téléphone vidé à la déconnexion
  }
}
