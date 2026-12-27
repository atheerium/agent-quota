import { existsSync } from "node:fs";
import path from "node:path";
import type { Adapter, Quota, QuotaWindow } from "../types.js";
import { asNumber, asString, isRecord, isoFromUnixSeconds } from "../util.js";
import { fileProblem, readJsonFile } from "./files.js";
import { getJson, resolveDeps } from "./http.js";

const SOURCE = "chatgpt.com /backend-api/wham/usage";
const URL = "https://chatgpt.com/backend-api/wham/usage";
const REL = ".codex/auth.json";

interface CodexCreds {
  token: string;
  accountId?: string;
}

function credsPath(home: string): string {
  return path.join(home, ".codex", "auth.json");
}

function windowLabel(seconds: number | undefined): string {
  if (seconds === 18000) return "5h";
  if (seconds === 604800) return "week";
  if (seconds !== undefined && seconds > 0) {
    if (seconds % 86400 === 0) return `${seconds / 86400}d`;
    if (seconds % 3600 === 0) return `${seconds / 3600}h`;
  }
  return "window";
}

export const codexAdapter: Adapter = {
  id: "codex",
  name: "Codex",

  detect(home) {
    return existsSync(credsPath(home));
  },

  async read(home, partial): Promise<Quota> {
    const deps = resolveDeps(partial);
    const creds = await readCreds(home);
    if ("error" in creds) return { source: SOURCE, error: creds.error };

    const headers: Record<string, string> = { Authorization: `Bearer ${creds.token}` };
    if (creds.accountId) headers["ChatGPT-Account-Id"] = creds.accountId;

    const res = await getJson(URL, headers, deps);
    if (!res.ok) return { source: SOURCE, error: res.error };

    const body = isRecord(res.body) ? res.body : undefined;
    const rateLimit = isRecord(body?.rate_limit) ? body.rate_limit : undefined;
    const windows: QuotaWindow[] = [];

    const addWindow = (key: string): void => {
      const bucket = rateLimit?.[key];
      if (!isRecord(bucket)) return;
      const usedPct = asNumber(bucket.used_percent);
      if (usedPct === undefined) return;
      const window: QuotaWindow = {
        label: windowLabel(asNumber(bucket.limit_window_seconds)),
        usedPct,
      };
      const resetAt = isoFromUnixSeconds(asNumber(bucket.reset_at));
      if (resetAt) window.resetAt = resetAt;
      windows.push(window);
    };

    addWindow("primary_window");
    addWindow("secondary_window");

    const quota: Quota = { source: SOURCE };
    const plan = asString(body?.plan_type);
    if (plan) quota.plan = plan;
    if (windows.length) quota.windows = windows;

    const credits = isRecord(body?.credits) ? body.credits : undefined;
    const balance = asNumber(credits?.balance);
    if (credits?.has_credits !== false && balance !== undefined) {
      quota.credits = { remaining: balance, currency: "USD" };
    }

    if (!quota.windows && !quota.credits) {
      return { source: SOURCE, error: "no usage data in response" };
    }
    return quota;
  },
};

async function readCreds(home: string): Promise<CodexCreds | { error: string }> {
  const file = await readJsonFile(credsPath(home));
  if (!file.ok) return { error: fileProblem(file.kind, `~/${REL}`) };

  const tokens = isRecord(file.value) && isRecord(file.value.tokens)
    ? file.value.tokens
    : undefined;
  const token = asString(tokens?.access_token)?.trim();
  if (!token) {
    return { error: "no OAuth token in credentials (API key mode is unsupported)" };
  }
  const accountId = asString(tokens?.account_id)?.trim();
  return accountId ? { token, accountId } : { token };
}
