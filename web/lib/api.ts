import createClient, { type Middleware } from "openapi-fetch";
import type { components, paths } from "./api-types";

export type Schemas = components["schemas"];
export type Me = Schemas["Me"];
export type User = Schemas["User"];
export type Organization = Schemas["Organization"];
export type Partnership = Schemas["Partnership"];
export type Department = Schemas["Department"];
export type Team = Schemas["Team"];
export type RoleAssignment = Schemas["RoleAssignment"];
export type RoleCode = Schemas["RoleCode"];
export type Ref = Schemas["Ref"];
export type Report = Schemas["Report"];
export type ReportSummary = Schemas["ReportSummary"];
export type ReportStatus = Schemas["ReportStatus"];
export type ReportTemplate = Schemas["ReportTemplate"];
export type Attachment = Schemas["ReportAttachment"];
export type Media = Schemas["Media"];
export type Person = Schemas["Person"];
export type Conversation = Schemas["Conversation"];
export type ConversationMember = Schemas["ConversationMember"];
export type Message = Schemas["Message"];
export type Priority = Message["priority"];
export type Notification = Schemas["Notification"];

/** Erreur du serveur au format RFC 9457, ou panne de réseau (code NETWORK). */
export class ApiProblem extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    title: string,
    readonly detail?: string,
    readonly errors: Record<string, string[]> = {},
    readonly retryAfter?: number,
    /** Données jointes à un conflit sur un rapport ou un fichier. */
    readonly conflict: { current?: Report; existing_report_id?: string; received_bytes?: number } = {},
  ) {
    super(title);
  }
}

/** Émis quand le serveur ne reconnaît plus la session. */
export const SIGNED_OUT = "syco:signed-out";

const csrfToken = () => document.cookie.match(/(?:^|; )XSRF-TOKEN=([^;]+)/)?.[1];

const session: Middleware = {
  async onRequest({ request }) {
    if (request.method === "GET") return;
    if (!csrfToken()) await fetch("/sanctum/csrf-cookie");
    request.headers.set("X-XSRF-TOKEN", decodeURIComponent(csrfToken() ?? ""));
  },
  onResponse({ request, response }) {
    if (response.status === 401 && !new URL(request.url).pathname.startsWith("/api/v1/auth/")) {
      window.dispatchEvent(new Event(SIGNED_OUT));
    }
  },
};

/** Le jeton CSRF expire avec la session : une demande refusée pour cette raison est renvoyée une fois. */
async function send(request: Request): Promise<Response> {
  const retry = request.method === "GET" ? null : request.clone();
  const response = await fetch(request);
  if (response.status !== 419 || !retry) return response;
  await fetch("/sanctum/csrf-cookie");
  retry.headers.set("X-XSRF-TOKEN", decodeURIComponent(csrfToken() ?? ""));
  return fetch(retry);
}

export const api = createClient<paths>({ baseUrl: "/api/v1", fetch: send, headers: { Accept: "application/json" }, querySerializer: { array: { style: "form", explode: false } } });
api.use(session);

/** Renvoie les données, ou lève un ApiProblem. */
export async function call<T>(request: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  let result;
  try {
    result = await request;
  } catch {
    throw new ApiProblem(0, "NETWORK", "");
  }
  const { data, error, response } = result;
  if (response.ok) return data as T;
  const body = (typeof error === "object" && error !== null ? error : {}) as Partial<Schemas["Problem"]> & { errors?: Record<string, string[]>; current?: Report; existing_report_id?: string; received_bytes?: number };
  throw new ApiProblem(response.status, body.code ?? "SERVER_ERROR", body.title ?? "", body.detail, body.errors,
    Number(response.headers.get("Retry-After")) || undefined, { current: body.current, existing_report_id: body.existing_report_id, received_bytes: body.received_bytes });
}

const DEVICE = "syco:device";

/** En-têtes d'une écriture de rapport : le serveur reconnaît un envoi répété à sa clé. */
export function syncHeaders() {
  let device = localStorage.getItem(DEVICE);
  if (!device) localStorage.setItem(DEVICE, (device = crypto.randomUUID()));
  return { "Idempotency-Key": crypto.randomUUID(), "X-Device-Id": device };
}

export type Page<T> = { data: T[]; next_cursor: string | null };

/** Lit toutes les pages. Réservé aux listes courtes : organisations, services, équipes, accords. */
export async function readAll<T>(read: (page: { cursor?: string; limit: number }) => Promise<Page<T>>): Promise<T[]> {
  const all: T[] = [];
  let cursor: string | undefined;
  do {
    const page = await read({ cursor, limit: 100 });
    all.push(...page.data);
    cursor = page.next_cursor ?? undefined;
  } while (cursor);
  return all;
}
