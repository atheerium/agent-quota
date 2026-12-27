import type { Adapter, Deps, Quota, QuotaCredits, QuotaWindow } from "./types.js";
import { resolveDeps } from "./adapters/http.js";

export interface ProviderReport {
  id: string;
  name: string;
  source: string;
  status: "ok" | "unavailable";
  plan?: string;
  windows?: QuotaWindow[];
  credits?: QuotaCredits;
  error?: string;
}

export interface Report {
  version: 1;
  generatedAt: string;
  providers: ProviderReport[];
}

export async function collectReport(
  adapters: Adapter[],
  home: string,
  deps: Partial<Deps> = {},
  providerFilter?: string,
): Promise<Report> {
  const resolved = resolveDeps(deps);
  const selected = providerFilter
    ? adapters.filter((adapter) => adapter.id === providerFilter)
    : adapters;

  const reports = await Promise.all(
    selected.map(async (adapter): Promise<ProviderReport | undefined> => {
      if (!providerFilter && !adapter.detect(home, resolved)) return undefined;

      let quota: Quota;
      try {
        quota = await adapter.read(home, resolved);
      } catch {
        quota = { source: adapter.id, error: "adapter failed" };
      }
      return toProviderReport(adapter, quota);
    }),
  );

  return {
    version: 1,
    generatedAt: new Date(resolved.now()).toISOString(),
    providers: reports.filter((report): report is ProviderReport => report !== undefined),
  };
}

function toProviderReport(adapter: Adapter, quota: Quota): ProviderReport {
  const base: ProviderReport = {
    id: adapter.id,
    name: adapter.name,
    source: quota.source,
    status: quota.error ? "unavailable" : "ok",
  };

  if (quota.error) return { ...base, error: quota.error };

  if (quota.plan) base.plan = quota.plan;
  if (quota.windows && quota.windows.length) base.windows = quota.windows;
  if (quota.credits) base.credits = quota.credits;
  return base;
}
