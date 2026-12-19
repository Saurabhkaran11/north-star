/** The one place that talks HTTP. Everything else calls the typed functions in endpoints.ts. */

const KEY = "northstar-key"; // the same name the original app uses

export class ApiError extends Error {
  constructor(
    /** HTTP status, or 0 when the server never answered. */
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
  get needsSignIn() {
    return this.status === 401 || this.status === 403;
  }
}

/** The access key lives for this browser tab only and is never put in a URL. */
export const accessKey = {
  get: () => (typeof window === "undefined" ? null : window.sessionStorage.getItem(KEY)),
  set: (key: string) => window.sessionStorage.setItem(KEY, key),
  clear: () => window.sessionStorage.removeItem(KEY),
};

const FALLBACK: Record<number, string> = {
  401: "Sign in with an access key.",
  403: "Your role does not allow this.",
  404: "This server does not provide that.",
  429: "Too many requests. Wait a little and try again.",
  500: "The North Star server could not be reached. Check that it is running, then try again.",
};

interface Options {
  method?: "GET" | "POST";
  body?: unknown;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export async function request<T>(path: string, { method = "GET", body, signal, timeoutMs = 20_000 }: Options = {}): Promise<T> {
  const key = accessKey.get();
  const timeout = AbortSignal.timeout(timeoutMs);
  let response: Response;
  let text: string;
  try {
    response = await fetch(path, {
      method,
      cache: "no-store",
      headers: {
        // The server compares this value exactly, so no charset may be added.
        ...(method === "POST" ? { "Content-Type": "application/json" } : {}),
        ...(key ? { Authorization: `Bearer ${key}` } : {}),
      },
      body: method === "POST" ? JSON.stringify(body ?? {}) : undefined,
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    text = await response.text();
  } catch (error) {
    if (signal?.aborted) throw error; // the page moved on; not a failure
    throw new ApiError(0, "The server did not respond. Check that North Star is running, then try again.");
  }
  const payload = parse(text);
  if (!response.ok) {
    const reply = isRecord(payload) && typeof payload.reply === "string" ? payload.reply : undefined;
    throw new ApiError(response.status, reply ?? FALLBACK[response.status] ?? `The server answered ${response.status}.`);
  }
  if (payload === undefined) throw new ApiError(response.status, "The server sent something this page cannot read.");
  return payload as T;
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
