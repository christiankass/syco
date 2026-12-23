"use client";

import { useEffect, useSyncExternalStore } from "react";
import { mutate } from "swr";
import type Pusher from "pusher-js";
import { api, call, type ConversationMember } from "./api";
import { refreshNotifications } from "./notifications";
import { useSession } from "./session";

let live = false;
const listeners = new Set<() => void>();
function setLive(next: boolean) {
  live = next;
  listeners.forEach((listener) => listener());
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
/** Vrai quand le serveur prévient ce navigateur. Sinon, les listes se relisent plus souvent. */
export const useLive = () => useSyncExternalStore(subscribe, () => live, () => false);

type Receipt = { conversation_id: string; user_id: string; last_delivered_seq: number; last_read_seq: number };
type Details = { members: ConversationMember[] };

/** Écoute son canal. Un signal ne contient jamais de message : il fait seulement relire l'API. */
export function useRealtime(enabled: boolean) {
  const { me } = useSession();
  const channelName = `presence-user.${me.id}.${me.active_organization.id}`;

  useEffect(() => {
    if (!enabled) return;
    let client: Pusher | undefined;
    let closed = false;
    void import("pusher-js").then(({ default: Client }) => {
      if (closed) return;
      const { hostname, port, protocol } = window.location;
      const secure = protocol === "https:";
      client = new Client(process.env.NEXT_PUBLIC_REVERB_KEY ?? "syco", {
        cluster: "", wsHost: hostname, wsPort: Number(port) || 80, wssPort: Number(port) || 443, forceTLS: secure, enabledTransports: ["ws", "wss"],
        channelAuthorization: {
          transport: "ajax", endpoint: "",
          customHandler: ({ socketId, channelName: channel_name }, done) => {
            call(api.POST("/broadcasting/auth", { body: { socket_id: socketId, channel_name } })).then((data) => done(null, data), (problem: Error) => done(problem, null));
          },
        },
      });
      client.connection.bind("state_change", ({ current }: { current: string }) => current !== "connected" && setLive(false));
      const channel = client.subscribe(channelName);
      channel.bind("pusher:subscription_succeeded", () => {
        setLive(true);
        void mutate("conversations"); // rattrape ce qui est arrivé pendant la coupure
        refreshNotifications();
      });
      channel.bind("message.created", () => {
        void mutate("conversations");
        refreshNotifications();
      });
      channel.bind("notifications.updated", () => {
        refreshNotifications();
        void mutate((key) => Array.isArray(key) && key[0] === "report"); // une décision vient peut-être de changer le rapport affiché
      });
      channel.bind("conversation.updated", ({ conversation_id }: { conversation_id: string }) => {
        void mutate("conversations");
        void mutate(["conversation", conversation_id]);
      });
      channel.bind("receipts.updated", ({ conversation_id, user_id, ...receipt }: Receipt) => {
        if (user_id === me.id) void mutate("conversations"); // lu sur un autre appareil
        void mutate<Details>(["conversation", conversation_id], (details) => details && {
          ...details, members: details.members.map((member) => (member.person.id === user_id ? { ...member, ...receipt } : member)),
        }, { revalidate: false });
      });
    });
    return () => {
      closed = true;
      client?.disconnect();
      setLive(false);
    };
  }, [enabled, channelName, me.id]);
}
