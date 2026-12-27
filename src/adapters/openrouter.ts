import type { Adapter, Quota } from "../types.js";
import { asNumber, asString, isRecord } from "../util.js";
import { getJson, resolveDeps } from "./http.js";

const SOURCE = "openrouter.ai /api/v1/credits";
const URL = "https://openrouter.ai/api/v1/credits";

export const openrouterAdapter: Adapter = {
  id: "openrouter",
  name: "OpenRouter",

  detect(_home, partial) {
    const deps = resolveDeps(partial);
    return Boolean(asString(deps.env.OPENROUTER_API_KEY)?.trim());
  },

  async read(_home, partial): Promise<Quota> {
    const deps = resolveDeps(partial);
    const key = asString(deps.env.OPENROUTER_API_KEY)?.trim();
    if (!key) return { source: SOURCE, error: "no credentials found (set OPENROUTER_API_KEY)" };

    const res = await getJson(URL, { Authorization: `Bearer ${key}` }, deps);
    if (!res.ok) return { source: SOURCE, error: res.error };

    const data = isRecord(res.body) && isRecord(res.body.data) ? res.body.data : undefined;
    const total = asNumber(data?.total_credits);
    const usage = asNumber(data?.total_usage);
    if (total === undefined || usage === undefined) {
      return { source: SOURCE, error: "unexpected response shape" };
    }

    const remaining = Math.round((total - usage) * 1e6) / 1e6;
    return {
      source: SOURCE,
      credits: { remaining, currency: "USD", total },
    };
  },
};
