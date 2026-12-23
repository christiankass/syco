import type { components } from "../../../web/lib/api-types"; // types seuls : rien n'est ajouté à l'application

export type Schemas = components["schemas"];
export type Me = Schemas["Me"];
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
  ) {
    super(title);
  }
}

const BASE = `${(process.env.EXPO_PUBLIC_API_URL ?? "").replace(/\/$/, "")}/api/v1`;
const TIMEOUT = 20_000; // réseaux lents : au-delà, l'application se considère hors ligne

type Options = { token?: string | null; body?: object; language?: string };

export async function request<T = void>(method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", path: string, { token, body, language }: Options = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  if (language) headers["Accept-Language"] = language;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT);
  let response: Response;
  let text: string;
  try {
    response = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body), signal: controller.signal });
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
  const problem = (data ?? {}) as Partial<Schemas["Problem"]> & { errors?: Record<string, string[]> };
  throw new ApiProblem(response.status, problem.code ?? "SERVER_ERROR", problem.title, problem.detail, problem.errors, Number(response.headers.get("Retry-After")) || undefined);
}

function parse(text: string): unknown {
  try {
    return text === "" ? undefined : JSON.parse(text);
  } catch {
    return undefined;
  }
}
