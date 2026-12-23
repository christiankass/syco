import { REALTIME } from "./api";
import type { Send } from "./upload";

type Handlers = { onSignal: (event: string, data: never) => void; onLive: (live: boolean) => void };

/**
 * Écoute son canal sur Reverb (protocole Pusher 7). Écrit ici, car la bibliothèque officielle demande un module natif de plus.
 * Un signal ne contient jamais de message. Renvoie de quoi se déconnecter.
 */
export function listen(channel: string, send: Send, { onSignal, onLive }: Handlers): () => void {
  let socket: WebSocket | undefined;
  let closed = false;
  let failures = 0;
  let retry: ReturnType<typeof setTimeout>;
  let silence: ReturnType<typeof setTimeout>;

  function connect() {
    const current = new WebSocket(`${REALTIME}?protocol=7&client=syco&version=1`);
    socket = current;
    const emit = (event: string, data: object) => { if (current.readyState === 1) current.send(JSON.stringify({ event, data })); };
    let idle = 30_000;
    // Un réseau mobile coupé ne ferme pas toujours la connexion : sans réponse, on la refait
    const alive = () => {
      clearTimeout(silence);
      silence = setTimeout(() => {
        emit("pusher:ping", {});
        silence = setTimeout(() => current.close(), 10_000);
      }, idle);
    };
    current.onmessage = ({ data: text }) => {
      alive();
      const { event, data: raw } = JSON.parse(String(text)) as { event: string; data?: unknown };
      const data = typeof raw === "string" ? JSON.parse(raw) : raw;
      if (event === "pusher:connection_established") {
        idle = data.activity_timeout * 1000;
        send<object>("POST", "/broadcasting/auth", { socket_id: data.socket_id, channel_name: channel })
          .then((signature) => emit("pusher:subscribe", { channel, ...signature }), () => current.close());
      } else if (event === "pusher:ping") emit("pusher:pong", {});
      else if (event === "pusher_internal:subscription_succeeded") {
        failures = 0;
        onLive(true);
      } else if (!event.startsWith("pusher")) onSignal(event, data as never);
    };
    current.onclose = () => {
      clearTimeout(silence);
      if (closed || current !== socket) return;
      onLive(false);
      failures += 1;
      retry = setTimeout(connect, Math.min(60_000, 1000 * 2 ** failures) * (0.5 + Math.random() / 2));
    };
    current.onerror = () => {}; // suivi d'une fermeture
  }
  connect();
  return () => {
    closed = true;
    clearTimeout(retry);
    clearTimeout(silence);
    socket?.close();
  };
}
