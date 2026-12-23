import * as Crypto from "expo-crypto";
import * as Network from "expo-network";
import type { SQLiteDatabase } from "expo-sqlite";
import { ApiProblem, type Conversation, type ConversationMember, type Me, type Message, type Priority } from "./api";
import { database } from "./database";
import { forget, type LocalFile } from "./files";
import { declare, isRefusal, sendNext, syncHeaders, type Send } from "./upload";

/** Conversation gardée sur le téléphone, avec ses derniers messages. */
export type Chat = {
  id: string;
  user_id: string;
  organization_id: string;
  conversation: Conversation;
  members: ConversationMember[];
  /** Du plus ancien au plus récent, sans trou. */
  messages: Message[];
  /** Le serveur a des messages plus anciens. */
  older: boolean;
  /** Dernier message lu ici, même si le serveur ne le sait pas encore. */
  read: number;
};

/** Message écrit sur ce téléphone, que le serveur n'a pas encore. Brouillon tant que `written_at` est vide. */
export type Outgoing = {
  id: string;
  user_id: string;
  organization: { id: string; name: string };
  conversation_id: string;
  body: string;
  priority: Priority;
  reply: Pick<Message, "id" | "seq" | "sender" | "body"> | null;
  files: LocalFile[];
  written_at: string | null;
  problem: string | null;
};

export type ChatSnapshot = { chats: Chat[]; outgoing: Outgoing[]; loaded: boolean };
type Page<T> = { data: T[]; next_cursor: string | null };
type History = { data: Message[]; has_more: boolean };

export const MAX_MESSAGE_FILES = 10;
const KEPT = 200; // messages gardés par conversation
const PRELOADED = 30; // conversations lisibles hors ligne sans avoir été ouvertes
const CHECKS = 5;

export const unreadOf = ({ conversation, read }: Chat) => Math.max(0, conversation.last_message_seq - Math.max(read, conversation.last_read_seq));
export const isMuted = ({ muted_until }: Conversation) => muted_until !== null && new Date(muted_until) > new Date();
export const isEmpty = ({ body, files }: Outgoing) => body.trim() === "" && files.length === 0;

/** Message en cours d'écriture dans une conversation. */
export const draftOf = (outgoing: Outgoing[], id: string) => outgoing.find((item) => item.conversation_id === id && !item.written_at);

/**
 * Messagerie d'une personne sur ce téléphone. Tout s'écrit d'abord dans la base locale.
 * `sync()` envoie ce qui attend, dans l'ordre de chaque conversation, puis lit les nouveaux messages.
 */
export class ChatStore {
  private snapshot: ChatSnapshot = { chats: [], outgoing: [], loaded: false };
  private listeners = new Set<() => void>();
  private writes: Promise<unknown> = Promise.resolve();
  private running: Promise<unknown> | null = null;
  private db!: SQLiteDatabase;
  private again = false;
  private stopped = false;

  constructor(private me: Me, private readonly send: Send, private readonly wifiOnly: () => boolean) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  read = () => this.snapshot;

  async load() {
    this.db = await database();
    // Une autre personne a pu utiliser ce téléphone : ses messages non envoyés restent, pas ses conversations
    await this.db.runAsync("DELETE FROM chats WHERE user_id <> ?", this.me.id);
    const outgoing = await this.db.getAllAsync<{ value: string }>("SELECT value FROM outgoing WHERE user_id = ?", this.me.id);
    this.publish({ chats: await this.stored(), outgoing: outgoing.map((row) => JSON.parse(row.value) as Outgoing), loaded: true });
  }

  private async stored() {
    const rows = await this.db.getAllAsync<{ value: string }>("SELECT value FROM chats WHERE user_id = ? AND organization_id = ?", this.me.id, this.me.active_organization.id);
    return rows.map((row) => JSON.parse(row.value) as Chat);
  }

  async follow(me: Me) {
    const moved = me.active_organization.id !== this.me.active_organization.id;
    this.me = me;
    if (moved) this.publish({ chats: await this.stored() });
  }

  stop() {
    this.stopped = true;
  }

  // ── Écriture

  /** Le brouillon commence au premier changement. */

  edit(conversation_id: string, change: (draft: Outgoing) => Partial<Outgoing>) {
    const { id, name } = this.me.active_organization;
    const draft = draftOf(this.snapshot.outgoing, conversation_id) ?? { id: Crypto.randomUUID(), user_id: this.me.id, organization: { id, name }, conversation_id, body: "", priority: "normal", reply: null, files: [], written_at: null, problem: null };
    const next = { ...draft, ...change(draft) };
    this.put(next);
    draft.files.filter((file) => !next.files.some((kept) => kept.name === file.name)).forEach((file) => void this.writes.then(() => forget(file)));
  }

  post(conversation_id: string) {
    const draft = draftOf(this.snapshot.outgoing, conversation_id);
    if (!draft || isEmpty(draft)) return;
    this.put({ ...draft, body: draft.body.trim(), written_at: new Date().toISOString() });
    void this.sync();
  }

  retry(id: string) {
    this.change(id, (item) => ({ problem: null, files: item.files.map((file) => ({ ...file, problem: null })) }));
    void this.sync();
  }

  discard(id: string) {
    const item = this.snapshot.outgoing.find((other) => other.id === id);
    this.publish({ outgoing: this.snapshot.outgoing.filter((other) => other.id !== id) });
    void this.write("DELETE FROM outgoing WHERE id = ?", id).then(() => item?.files.forEach(forget));
  }

  markRead(id: string) {
    const chat = this.find(id);
    const last = chat?.messages.at(-1)?.seq ?? 0; // ce qui n'est pas encore arrivé ici n'est pas lu
    if (!chat || last <= chat.read) return;
    this.keep({ ...chat, read: last });
    void this.sync();
  }

  canSend = () => this.snapshot.outgoing.some((item) => item.written_at && !item.problem && item.organization.id === this.me.active_organization.id);

  // ── Actions qui demandent Internet

  async create(type: "direct" | "group", member_ids: string[], name?: string): Promise<string> {
    const conversation = await this.send<Conversation>("POST", "/conversations", { id: Crypto.randomUUID(), type, member_ids, name });
    this.receive(conversation);
    return conversation.id;
  }

  /** Relit une conversation et ses membres. */
  async refresh(id: string) {
    try {
      const { members, ...conversation } = await this.send<Conversation & { members: ConversationMember[] }>("GET", `/conversations/${id}`);
      this.receive(conversation, members);
    } catch (problem) {
      if (!(problem instanceof ApiProblem && problem.status === 404)) throw problem;
      this.drop(id);
    }
  }

  async loadOlder(id: string) {
    const first = this.find(id)?.messages[0];
    if (!first) return;
    const page = await this.send<History>("GET", `/conversations/${id}/messages?before_seq=${first.seq}&limit=50`);
    const chat = this.find(id);
    if (chat && chat.messages[0]?.seq === first.seq) this.keep({ ...chat, messages: [...page.data, ...chat.messages], older: page.has_more });
  }

  /** Accusé reçu en temps réel. */
  receipt({ conversation_id, user_id, last_delivered_seq, last_read_seq }: { conversation_id: string; user_id: string; last_delivered_seq: number; last_read_seq: number }) {
    const chat = this.find(conversation_id);
    if (!chat) return;
    this.keep({
      ...chat, read: user_id === this.me.id ? Math.max(chat.read, last_read_seq) : chat.read,
      members: chat.members.map((member) => (member.person.id === user_id ? { ...member, last_delivered_seq, last_read_seq } : member)),
    });
  }

  // ── Synchronisation

  /** Fait patienter les envois pendant un changement d'organisation. */
  async alone(action: () => Promise<void>) {
    this.again = true; // arrête un gros fichier au prochain morceau
    while (this.running) await this.running.catch(() => {});
    const running = action().finally(() => { this.running = null; });
    this.running = running;
    await running;
  }

  /** Une seule à la fois. Une demande faite entre-temps en relance une. */
  sync(): Promise<unknown> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    const run = async () => {
      try {
        do {
          this.again = false;
          await this.push();
          await this.pull();
        } while (this.again && !this.stopped);
      } catch {
        // Réseau coupé ou panne : tout reste en attente
      } finally {
        this.running = null;
      }
    };
    this.running = run();
    return this.running;
  }

  private async push() {
    const waiting = () => this.snapshot.outgoing.filter((item) => item.written_at && !item.problem && item.organization.id === this.me.active_organization.id)
      .sort((a, b) => a.written_at!.localeCompare(b.written_at!));
    // Les textes d'abord, mais un texte écrit après un fichier dans la même conversation attend son tour
    const behind = new Set<string>();
    for (const item of waiting()) {
      if (item.files.length > 0) behind.add(item.conversation_id);
      if (!behind.has(item.conversation_id)) await this.deliver(item.id);
    }
    if (behind.size === 0) return;
    const held = new Set<string>();
    const needsWifi = this.wifiOnly() && (await Network.getNetworkStateAsync()).type !== Network.NetworkStateType.WIFI;
    for (const { id, conversation_id, files } of waiting()) {
      if (this.again || this.stopped) return;
      if (needsWifi && files.length > 0) continue; // attend le Wi-Fi, sans retenir la suite
      if (held.has(conversation_id)) continue;
      if (!(await this.deliver(id))) held.add(conversation_id);
    }
  }

  /** Vrai si le message est parti ou refusé : la suite peut partir. */
  private async deliver(id: string): Promise<boolean> {
    const current = () => this.snapshot.outgoing.find((item) => item.id === id);
    try {
      for (const { attachment: { media_id } } of current()?.files ?? []) {
        if (!(await this.upload(id, media_id))) return current() === undefined;
      }
      const item = current();
      if (!item || this.stopped) return true;
      await this.writes; // gardé avant de partir
      const message = await this.send<Message>("POST", `/conversations/${item.conversation_id}/messages`, {
        id, priority: item.priority, reply_to_id: item.reply?.id ?? null, client_sent_at: item.written_at, ...(item.body && { body: item.body }),
        ...(item.files.length > 0 && { media_ids: item.files.map((file) => file.attachment.media_id) }),
      }, await syncHeaders(id));
      const chat = this.find(item.conversation_id);
      // Reçu dans l'ordre : il s'affiche aussitôt. Sinon, la lecture qui suit l'apportera avec ceux d'avant
      if (chat && message.seq === (chat.messages.at(-1)?.seq ?? 0) + 1) {
        this.keep({ ...chat, messages: [...chat.messages, message], read: message.seq, conversation: { ...chat.conversation, last_message: message, last_message_seq: message.seq } });
      }
      this.discard(id);
      return true;
    } catch (problem) {
      if (!isRefusal(problem)) throw problem;
      this.change(id, () => ({ problem: Object.values(problem.errors)[0]?.[0] ?? problem.detail ?? problem.message }));
      return true;
    }
  }

  private async upload(id: string, media_id: string): Promise<boolean> {
    const current = () => this.snapshot.outgoing.find((item) => item.id === id)?.files.find((file) => file.attachment.media_id === media_id);
    for (let checks = 0; checks < CHECKS;) {
      const file = current();
      if (!file || this.stopped) return false;
      if (file.attachment.media.upload_status === "ready") return true;
      if (this.again) return false; // laisse passer un texte
      if (file.attachment.media.upload_status === "verifying") checks += 1;
      const media = await (file.declared ? sendNext(file, this.send) : declare(file.attachment.media, this.send));
      this.change(id, ({ files }) => ({ files: files.map((other) => (other.attachment.media_id === media_id ? { ...other, declared: true, attachment: { ...other.attachment, media } } : other)) }));
    }
    return false;
  }

  private async pull() {
    const organization = this.me.active_organization.id;
    const moved = () => this.stopped || this.me.active_organization.id !== organization;
    const list: Conversation[] = [];
    for (let cursor: string | null = ""; cursor !== null;) {
      const page: Page<Conversation> = await this.send<Page<Conversation>>("GET", `/conversations?limit=100${cursor && `&cursor=${encodeURIComponent(cursor)}`}`);
      list.push(...page.data);
      cursor = page.next_cursor;
    }
    if (moved()) return;
    const known = new Set(list.map(({ id }) => id));
    this.snapshot.chats.filter(({ id }) => !known.has(id)).forEach(({ id }) => this.drop(id));
    list.forEach((conversation) => this.receive(conversation));

    for (const [index, { id, last_message_seq, last_read_seq }] of list.entries()) {
      const before = this.find(id);
      const last = before?.messages.at(-1)?.seq ?? 0;
      let delivered = 0;
      if (last_message_seq > last && (last > 0 || index < PRELOADED)) {
        const page = await this.send<History>("GET", `/conversations/${id}/messages?limit=50`);
        if (moved()) return;
        const chat = this.find(id);
        if (!chat || page.data.length === 0) continue;
        // Trop de messages d'un coup : on repart des derniers, le reste se relit en remontant
        const joined = page.data[0].seq <= last + 1;
        this.keep({ ...chat, messages: joined ? [...chat.messages, ...page.data.filter(({ seq }) => seq > last)] : page.data, older: joined ? chat.older || (last === 0 && page.has_more) : page.has_more });
        delivered = page.data.at(-1)!.seq;
      }
      const read = this.find(id)?.read ?? 0;
      if (delivered > last_read_seq || read > last_read_seq) {
        await this.writes;
        await this.send("PUT", `/conversations/${id}/receipts`, { last_delivered_seq: Math.max(delivered, read), ...(read > last_read_seq && { last_read_seq: read }) });
        const chat = this.find(id);
        if (chat && read > last_read_seq) this.keep({ ...chat, conversation: { ...chat.conversation, last_read_seq: read } });
      }
    }
  }

  private receive(conversation: Conversation, members?: ConversationMember[]) {
    const chat = this.find(conversation.id) ?? { id: conversation.id, user_id: this.me.id, organization_id: this.me.active_organization.id, conversation, members: [], messages: [], older: false, read: 0 };
    const next = { ...chat, conversation, members: members ?? chat.members, read: Math.max(chat.read, conversation.last_read_seq) };
    if (JSON.stringify(next) !== JSON.stringify(chat) || !this.find(chat.id)) this.keep(next);
  }

  private find = (id: string) => this.snapshot.chats.find((chat) => chat.id === id);

  private keep(chat: Chat) {
    if (this.stopped) return;
    this.publish({ chats: [...this.snapshot.chats.filter((item) => item.id !== chat.id), chat] });
    const cut = chat.messages.length > KEPT;
    void this.write("INSERT OR REPLACE INTO chats (id, user_id, organization_id, value) VALUES (?, ?, ?, ?)", chat.id, chat.user_id, chat.organization_id,
      JSON.stringify(cut ? { ...chat, messages: chat.messages.slice(-KEPT), older: true } : chat));
  }

  /** La personne ne fait plus partie de la conversation : rien n'en reste ici, sauf un message écrit qu'elle peut copier. */
  private drop(id: string) {
    this.publish({ chats: this.snapshot.chats.filter((chat) => chat.id !== id) });
    void this.write("DELETE FROM chats WHERE id = ? AND user_id = ?", id, this.me.id);
    const draft = draftOf(this.snapshot.outgoing, id);
    if (draft) this.discard(draft.id);
  }

  private change(id: string, change: (item: Outgoing) => Partial<Outgoing>) {
    const item = this.snapshot.outgoing.find((other) => other.id === id);
    if (item) this.put({ ...item, ...change(item) });
  }

  private put(item: Outgoing) {
    if (this.stopped) return;
    this.publish({ outgoing: [...this.snapshot.outgoing.filter((other) => other.id !== item.id), item] });
    void this.write("INSERT OR REPLACE INTO outgoing (id, user_id, value) VALUES (?, ?, ?)", item.id, item.user_id, JSON.stringify(item));
  }

  private write(sql: string, ...values: string[]) {
    if (this.stopped) return this.writes;
    this.writes = this.writes.then(async () => {
      if (!this.stopped) await this.db.runAsync(sql, values);
    }).catch((problem: unknown) => { if (!this.stopped) console.error("Écriture locale impossible", problem); });
    return this.writes;
  }

  private publish(change: Partial<ChatSnapshot>) {
    this.snapshot = { ...this.snapshot, ...change };
    this.listeners.forEach((listener) => listener());
  }
}
