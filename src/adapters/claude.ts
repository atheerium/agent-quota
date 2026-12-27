import { existsSync } from "node:fs";
import path from "node:path";
import type { Adapter, Deps, Quota, QuotaWindow } from "../types.js";
import { asNumber, asString, isRecord } from "../util.js";
import { fileProblem, readJsonFile } from "./files.js";
import { getJson, resolveDeps } from "./http.js";

const SOURCE = "api.anthropic.com /api/oauth/usage";
const URL = "https://api.anthropic.com/api/oauth/usage";
const REL = ".claude/.credentials.json";

interface ClaudeCreds {
  token: string;
  plan?: string;
}

function credsPath(home: string): string {
  return path.join(home, ".claude", ".credentials.json");
}

export const claudeAdapter: Adapter = {
  id: "claude",
  name: "Claude",

  detect(home, partial) {
    const deps = resolveDeps(partial);
    if (asString(deps.env.CLAUDE_CODE_OAUTH_TOKEN)?.trim()) return true;
    return existsSync(credsPath(home));
  },

  async read(home, partial): Promise<Quota> {
    const deps = resolveDeps(partial);
    const creds = await readCreds(home, deps);
    if ("error" in creds) return { source: SOURCE, error: creds.error };

    const res = await getJson(
      URL,
      {
        Authorization: `Bearer ${creds.token}`,
        "anthropic-beta": "oauth-2025-04-20",
      },
      deps,
    );
    if (!res.ok) return { source: SOURCE, error: res.error };

    const body = isRecord(res.body) ? res.body : undefined;
    const windows: QuotaWindow[] = [];

    const add = (key: string, label: string): void => {
      const bucket = body?.[key];
      if (!isRecord(bucket)) return;
      const usedPct = asNumber(bucket.utilization);
      if (usedPct === undefined) return;
      const resetAt = asString(bucket.resets_at);
      const window: QuotaWindow = { label, usedPct };
      if (resetAt) window.resetAt = resetAt;
      windows.push(window);
    };

    add("five_hour", "session");
    add("seven_day", "week");

    if (!windows.length) return { source: SOURCE, error: "no usage windows in response" };

    const quota: Quota = { source: SOURCE, windows };
    if (creds.plan) quota.plan = creds.plan;
    return quota;
  },
};

async function readCreds(
  home: string,
  deps: Deps,
): Promise<ClaudeCreds | { error: string }> {
  const file = await readJsonFile(credsPath(home));
  if (!file.ok) {
    if (file.kind === "missing") {
      const envToken = asString(deps.env.CLAUDE_CODE_OAUTH_TOKEN)?.trim();
      if (envToken) return { token: envToken };
    }
    return { error: fileProblem(file.kind, `~/${REL}`) };
  }

  const oauth = isRecord(file.value) && isRecord(file.value.claudeAiOauth)
    ? file.value.claudeAiOauth
    : undefined;
  const token = asString(oauth?.accessToken)?.trim();
  if (!token) {
    return { error: "no OAuth token in credentials (API key mode is unsupported)" };
  }

  const expiresAt = asNumber(oauth?.expiresAt);
  if (expiresAt !== undefined) {
    // Current Claude Code writes epoch ms; older builds wrote epoch seconds.
    const expiresMs = expiresAt < 1e11 ? expiresAt * 1000 : expiresAt;
    if (expiresMs <= deps.now()) {
      return { error: "OAuth token expired (run claude to refresh)" };
    }
  }

  const plan = asString(oauth?.subscriptionType);
  return plan ? { token, plan } : { token };
}
