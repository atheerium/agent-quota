import type { Adapter, Quota } from "../types.js";
import { asNumber, asString, isRecord } from "../util.js";
import { getJson, resolveDeps } from "./http.js";

const SOURCE = "api.moonshot.ai /v1/users/me/balance";
const URL = "https://api.moonshot.ai/v1/users/me/balance";

export const moonshotAdapter: Adapter = {
  id: "moonshot",
  name: "Moonshot",

  detect(_home, partial) {
    const deps = resolveDeps(partial);
    return Boolean(asString(deps.env.MOONSHOT_API_KEY)?.trim());
  },

  async read(_home, partial): Promise<Quota> {
    const deps = resolveDeps(partial);
    const key = asString(deps.env.MOONSHOT_API_KEY)?.trim();
    if (!key) return { source: SOURCE, error: "no credentials found (set MOONSHOT_API_KEY)" };

    const res = await getJson(URL, { Authorization: `Bearer ${key}` }, deps);
    if (!res.ok) return { source: SOURCE, error: res.error };

    const data = isRecord(res.body) && isRecord(res.body.data) ? res.body.data : undefined;
    const available = asNumber(data?.available_balance);
    if (available === undefined) return { source: SOURCE, error: "unexpected response shape" };

    return {
      source: SOURCE,
      credits: { remaining: available, currency: "USD" },
    };
  },
};
