"use client";

import { useSyncExternalStore } from "react";
import useSWR, { mutate } from "swr";
import { api, ApiProblem, call, readAll, syncHeaders, type Conversation, type Media, type Message } from "./api";
import { useLive } from "./realtime";
import { pause } from "./uploads";

/** Les conversations, la plus active en premier. Cette liste fait foi : la conversation ouverte la suit pour savoir quand relire. */
export function useConversations() {
  const live = useLive();
  return useSWR("conversations", () => readAll<Conversation>((query) => call(api.GET("/conversations", { params: { query } }))), {
    refreshInterval: live ? 120_000 : 15_000, dedupingInterval: 0, onSuccess: acknowledge,
  });
}

export const useConversation = (id: string) =>
  useSWR(["conversation", id], () => call(api.GET("/conversations/{conversation_id}", { params: { path: { conversation_id: id } } })), { refreshInterval: 30_000 });

export const isMuted = ({ muted_until }: Conversation) => muted_until !== null && new Date(muted_until) > new Date();

const received = new Map<string, number>();
/** Dit au serveur que les nouveaux messages sont arrivés jusqu'ici, sans les dire lus. */
function acknowledge(conversations: Conversation[]) {
  for (const { id, last_message_seq, unread_count } of conversations) {
    if (unread_count === 0 || (received.get(id) ?? 0) >= last_message_seq) continue;
    received.set(id, last_message_seq);
    void sendReceipt(id, { last_delivered_seq: last_message_seq }).catch(() => received.delete(id));
  }
}

const sendReceipt = (conversation_id: string, body: { last_delivered_seq: number; last_read_seq?: number }) =>
  call(api.PUT("/conversations/{conversation_id}/receipts", { params: { path: { conversation_id } }, body }));

export async function markRead(id: string, seq: number) {
  await sendReceipt(id, { last_delivered_seq: seq, last_read_seq: seq });
  void mutate<Conversation[]>("conversations", (list) => list?.map((item) => (item.id === id ? { ...item, last_read_seq: seq, unread_count: Math.max(0, item.last_message_seq - seq) } : item)), { revalidate: false });
}

export const readMessages = (conversation_id: string, query: { before_seq?: number; after_seq?: number; q?: string }) =>
  call(api.GET("/conversations/{conversation_id}/messages", { params: { path: { conversation_id }, query: { ...query, limit: 50 } } }));

// ── Envoi. Hors de React : un message écrit part même si la personne change de page.

export type Draft = Pick<Message, "body" | "priority" | "reply_to"> & { reply_to_id: string | null; media: Media[] };
export type Outgoing = Draft & { id: string; conversationId: string; created_at: string; waiting?: boolean; problem?: unknown; sent?: Message };

let outgoing: readonly Outgoing[] = [];
const none: typeof outgoing = [];
const listeners = new Set<() => void>();
function publish(next: typeof outgoing) {
  outgoing = next;
  listeners.forEach((listener) => listener());
}
const change = (id: string, values: Partial<Outgoing>) => publish(outgoing.map((item) => (item.id === id ? { ...item, ...values } : item)));
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useOutgoing = () => useSyncExternalStore(subscribe, () => outgoing, () => none);
export const discard = (id: string) => publish(outgoing.filter((item) => item.id !== id));

/** Un message à la fois et dans l'ordre, dans chaque conversation. */
const queues = new Map<string, Promise<void>>();
function enqueue(item: Outgoing) {
  queues.set(item.conversationId, (queues.get(item.conversationId) ?? Promise.resolve()).then(() => deliver(item)));
}

export function send(conversationId: string, draft: Draft) {
  const item = { ...draft, id: crypto.randomUUID(), conversationId, created_at: new Date().toISOString() };
  publish([...outgoing.filter((other) => !other.sent || other.conversationId === conversationId), item]);
  enqueue(item);
}

export function resend(item: Outgoing) {
  change(item.id, { problem: undefined });
  enqueue(item);
}

async function deliver({ id, conversationId, body, priority, reply_to_id, media, created_at }: Outgoing) {
  const warn = (event: BeforeUnloadEvent) => event.preventDefault();
  window.addEventListener("beforeunload", warn);
  try {
    for (;;) {
      try {
        const sent = await call(api.POST("/conversations/{conversation_id}/messages", {
          params: { path: { conversation_id: conversationId }, header: syncHeaders() },
          body: { id, priority, reply_to_id, client_sent_at: created_at, ...(body && { body }), ...(media.length > 0 && { media_ids: media.map((file) => file.id) }) },
        }));
        change(id, { sent, waiting: false });
        void mutate("conversations");
        return;
      } catch (problem) {
        // Le même identifiant repart : un message déjà reçu n'est pas enregistré deux fois
        if (!(problem instanceof ApiProblem) || !(problem.code === "NETWORK" || problem.status === 429 || problem.status >= 500)) throw problem;
        change(id, { waiting: true });
        await pause((problem.retryAfter ?? 0) * 1000 || 5_000);
      }
    }
  } catch (problem) {
    change(id, { problem, waiting: false });
  } finally {
    window.removeEventListener("beforeunload", warn);
  }
}
