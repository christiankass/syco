import type { components } from "../../../web/lib/api-types"; // types seuls : rien n'est ajouté à l'application

export type Schemas = components["schemas"];
export type Me = Schemas["Me"];
export type Report = Schemas["Report"];
export type Attachment = Schemas["ReportAttachment"];
export type Media = Schemas["Media"];
export type ReportStatus = Schemas["ReportStatus"];
export type ReportTemplate = Schemas["ReportTemplate"];
export type Zone = Schemas["Zone"];
export type Person = Schemas["Person"];
export type Conversation = Schemas["Conversation"];
export type ConversationMember = Schemas["ConversationMember"];
export type Message = Schemas["Message"];
export type Notification = Schemas["Notification"];
export type Priority = Message["priority"];
export type SignInResult = Schemas["TokenResponse"] | Schemas["TwoFactorChallenge"];

/** Erreur du serveur au format RFC 9457, ou absence de réponse (code NETWORK). */
export class ApiProblem extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    title = "",
    readonly detail?: string,
    readonly errors: Record<string, string[]> = {},
    readonly retryAfter?: number,
    /** Version du serveur, jointe à un conflit sur un rapport. */
    readonly current?: Report,
  ) {
    super(title);
  }
}

const BASE = `${(process.env.EXPO_PUBLIC_API_URL ?? "").replace(/\/$/, "")}/api/v1`;
/** Temps réel : la même adresse que l'API, sauf réglage contraire. */
export const REALTIME = `${(process.env.EXPO_PUBLIC_REALTIME_URL || process.env.EXPO_PUBLIC_API_URL || "").replace(/\/$/, "").replace(/^http/, "ws")}/app/${process.env.EXPO_PUBLIC_REVERB_KEY || "syco"}`;
const TIMEOUT = 20_000; // réseaux lents : au-delà, l'application se considère hors ligne
const CHUNK_TIMEOUT = 60_000;

/** L'API donne l'adresse complète d'un fichier : on garde celle du serveur réglé dans l'application. */
export const fileUrl = (url: string) => BASE + url.slice(url.indexOf("/files/"));

type Options = { token?: string | null; body?: object; language?: string; headers?: Record<string, string> };

export async function request<T = void>(method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", path: string, { token, body, language, headers: extra }: Options = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json", ...extra };
  const chunk = ArrayBuffer.isView(body);
  if (body) headers["Content-Type"] = chunk ? "application/offset+octet-stream" : "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  if (language) headers["Accept-Language"] = language;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), chunk ? CHUNK_TIMEOUT : TIMEOUT);
  let response: Response;
  let text: string;
  try {
    response = await fetch(BASE + path, { method, headers, body: chunk ? (body as Uint8Array<ArrayBuffer>) : body && JSON.stringify(body), signal: controller.signal });
    text = await response.text();
  } catch {
    throw new ApiProblem(0, "NETWORK");
  } finally {
    clearTimeout(timer);
  }

  const data = parse(text);
  if (response.ok) {
    // Un portail Wi-Fi peut répondre 200 avec sa propre page
    if (data === undefined && text !== "") throw new ApiProblem(0, "NETWORK");
    return data as T;
  }
  const problem = (data ?? {}) as Partial<Schemas["Problem"]> & { errors?: Record<string, string[]>; current?: Report };
  throw new ApiProblem(response.status, problem.code ?? "SERVER_ERROR", problem.title, problem.detail, problem.errors, Number(response.headers.get("Retry-After")) || undefined, problem.current);
}

function parse(text: string): unknown {
  try {
    return text === "" ? undefined : JSON.parse(text);
  } catch {
    return undefined;
  }
}
