export interface QuotaWindow {
  label: string;
  usedPct: number;
  resetAt?: string;
}

export interface QuotaCredits {
  remaining: number;
  currency: string;
  total?: number;
}

export interface Quota {
  source: string;
  plan?: string;
  windows?: QuotaWindow[];
  credits?: QuotaCredits;
  error?: string;
}

export interface Deps {
  fetch: typeof fetch;
  env: Record<string, string | undefined>;
  now: () => number;
  timeoutMs: number;
}

export interface Adapter {
  id: string;
  name: string;
  detect(home: string, deps?: Partial<Deps>): boolean;
  read(home: string, deps?: Partial<Deps>): Promise<Quota>;
}
