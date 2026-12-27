import { readFileSync } from "node:fs";
import path from "node:path";
import type { Adapter, Deps, Quota, QuotaWindow } from "../types.js";
import { asNumber, asString, isRecord, isoFromEpochMs } from "../util.js";
import { getJson, resolveDeps } from "./http.js";

const SOURCE = "api.z.ai /api/monitor/usage/quota/limit";
const ZAI_HOST = "https://api.z.ai";
const BIGMODEL_HOST = "https://open.bigmodel.cn";

interface GlmCreds {
  key: string;
  host: string;
}

function hostForBaseUrl(baseUrl: string | undefined): string | undefined {
  if (!baseUrl) return undefined;
  try {
    const parsed = new URL(baseUrl);
    if (parsed.protocol !== "https:") return undefined;
    if (parsed.hostname === "api.z.ai") return ZAI_HOST;
    if (parsed.hostname === "open.bigmodel.cn" || parsed.hostname === "bigmodel.cn") {
      return BIGMODEL_HOST;
    }
  } catch {
    // invalid URL
  }
  return undefined;
}

function resolveCreds(home: string, env: Record<string, string | undefined>): GlmCreds | undefined {
  const zaiKey = asString(env.ZAI_API_KEY)?.trim();
  if (zaiKey) return { key: zaiKey, host: ZAI_HOST };

  const envToken = asString(env.ANTHROPIC_AUTH_TOKEN)?.trim();
  const envHost = hostForBaseUrl(asString(env.ANTHROPIC_BASE_URL));
  if (envToken && envHost) return { key: envToken, host: envHost };

  try {
    const raw = readFileSync(path.join(home, ".claude", "settings.json"), "utf8");
    const parsed: unknown = JSON.parse(raw);
    const settingsEnv = isRecord(parsed) && isRecord(parsed.env) ? parsed.env : undefined;
    const token = asString(settingsEnv?.ANTHROPIC_AUTH_TOKEN)?.trim();
    const host = hostForBaseUrl(asString(settingsEnv?.ANTHROPIC_BASE_URL));
    if (token && host) return { key: token, host };
  } catch {
    // missing or invalid settings file
  }
  return undefined;
}

function limitWindowLabel(type: string | undefined, unit: number | undefined): string | undefined {
  if (type === "TOKENS_LIMIT") {
    if (unit === 3) return "5h";
    if (unit === 6) return "week";
  }
  if (type === "TIME_LIMIT" && unit === 5) return "month (tools)";
  return undefined;
}

export const glmAdapter: Adapter = {
  id: "glm",
  name: "GLM",

  detect(home, partial) {
    const deps = resolveDeps(partial);
    return Boolean(resolveCreds(home, deps.env));
  },

  async read(home, partial): Promise<Quota> {
    const deps: Deps = resolveDeps(partial);
    const creds = resolveCreds(home, deps.env);
    if (!creds) {
      return {
        source: SOURCE,
        error:
          "no credentials found (set ZAI_API_KEY, or point ANTHROPIC_BASE_URL at api.z.ai / bigmodel.cn)",
      };
    }

    // Official plugin sends the API key as-is in Authorization (no Bearer prefix).
    const res = await getJson(
      `${creds.host}/api/monitor/usage/quota/limit`,
      { Authorization: creds.key },
      deps,
    );
    if (!res.ok) return { source: SOURCE, error: res.error };

    const body = isRecord(res.body) ? res.body : undefined;
    const data = body && isRecord(body.data) ? body.data : body;
    const limits = data && Array.isArray(data.limits) ? data.limits : [];

    const windows: QuotaWindow[] = [];
    for (const item of limits) {
      if (!isRecord(item)) continue;
      const label = limitWindowLabel(asString(item.type), asNumber(item.unit));
      if (!label) continue;
      const usedPct = asNumber(item.percentage);
      if (usedPct === undefined) continue;
      const window: QuotaWindow = { label: label === "week" ? "week" : label, usedPct };
      const resetAt = isoFromEpochMs(asNumber(item.nextResetTime));
      if (resetAt) window.resetAt = resetAt;
      windows.push(window);
    }

    if (!windows.length) return { source: SOURCE, error: "no coding plan quota in response" };

    const quota: Quota = { source: SOURCE, windows };
    const plan = asString(data?.level);
    if (plan) quota.plan = plan;
    return quota;
  },
};
