import type { Deps } from "../types.js";

export const DEFAULT_TIMEOUT_MS = 5000;

export function resolveDeps(partial: Partial<Deps> = {}): Deps {
  return {
    fetch: partial.fetch ?? ((input, init) => globalThis.fetch(input, init)),
    env: partial.env ?? process.env,
    now: partial.now ?? (() => Date.now()),
    timeoutMs: partial.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  };
}

export type HttpJsonResult =
  | { ok: true; body: unknown }
  | { ok: false; error: string };

function statusReason(status: number): string {
  switch (status) {
    case 401:
      return "unauthorized (401)";
    case 403:
      return "forbidden (403)";
    case 404:
      return "endpoint not found (404)";
    case 429:
      return "rate limited (429)";
    default:
      if (status >= 500) return `server error (${status})`;
      return `request failed (${status})`;
  }
}

// Error strings never include URLs, headers, response bodies or tokens.
export async function getJson(
  url: string,
  headers: Record<string, string>,
  deps: Deps,
): Promise<HttpJsonResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs);
  try {
    let response: Response;
    try {
      response = await deps.fetch(url, {
        method: "GET",
        headers: {
          Accept: "application/json",
          "User-Agent": "agent-quota/0.1.2",
          ...headers,
        },
        signal: controller.signal,
      });
    } catch {
      return {
        ok: false,
        error: controller.signal.aborted ? "request timed out" : "network error",
      };
    }

    if (!response.ok) {
      try {
        await response.body?.cancel();
      } catch {
        // ignore
      }
      return { ok: false, error: statusReason(response.status) };
    }

    try {
      const body: unknown = await response.json();
      return { ok: true, body };
    } catch {
      return {
        ok: false,
        error: controller.signal.aborted ? "request timed out" : "invalid JSON response",
      };
    }
  } finally {
    clearTimeout(timer);
  }
}
