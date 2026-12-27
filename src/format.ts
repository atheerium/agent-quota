import type { ProviderReport, Report } from "./report.js";
import type { QuotaCredits } from "./types.js";

export function formatPct(pct: number): string {
  const rounded = Math.round(pct * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}%` : `${rounded.toFixed(1)}%`;
}

export function formatMoney(
  amount: number,
  currency: string,
  options: { compact?: boolean } = {},
): string {
  const symbols: Record<string, string> = {
    USD: "$",
    EUR: "€",
    GBP: "£",
    CNY: "¥",
    JPY: "¥",
  };
  const symbol = symbols[currency.toUpperCase()];
  const abs = Math.abs(amount);
  const text = options.compact && Number.isInteger(abs) ? String(abs) : abs.toFixed(2);
  const signed = amount < 0 ? `-${text}` : text;
  return symbol ? `${symbol}${signed}` : `${signed} ${currency}`;
}

export function formatCredits(credits: QuotaCredits): string {
  const left = formatMoney(credits.remaining, credits.currency);
  if (credits.total !== undefined) {
    return `${left} left of ${formatMoney(credits.total, credits.currency, { compact: true })}`;
  }
  return `${left} left`;
}

export function formatReset(resetAt: string | undefined, nowMs: number): string {
  if (!resetAt) return "-";
  const target = Date.parse(resetAt);
  if (Number.isNaN(target)) return "-";
  const diff = target - nowMs;
  if (diff <= 0) return "now";
  const totalMinutes = Math.floor(diff / 60000);
  if (totalMinutes < 1) return "<1m";
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days}d${hours}h`;
  if (hours > 0) return `${hours}h${String(minutes).padStart(2, "0")}m`;
  return `${minutes}m`;
}

function shortWindowLabel(label: string): string {
  switch (label) {
    case "session":
      return "sess";
    case "week":
      return "wk";
    case "month (tools)":
      return "tools";
    default:
      return label;
  }
}

function providerRows(provider: ProviderReport, nowMs: number): string[][] {
  const plan = provider.plan ?? "-";
  if (provider.status === "unavailable") {
    const reason = provider.error ?? "unknown error";
    return [[provider.id, plan, "-", `unavailable: ${reason}`, "-"]];
  }

  const rows: string[][] = [];
  for (const window of provider.windows ?? []) {
    rows.push([
      provider.id,
      plan,
      window.label,
      formatPct(window.usedPct),
      formatReset(window.resetAt, nowMs),
    ]);
  }
  if (provider.credits) {
    rows.push([provider.id, plan, "credits", formatCredits(provider.credits), "-"]);
  }
  if (!rows.length) {
    rows.push([provider.id, plan, "-", "no usage data", "-"]);
  }
  return rows;
}

export function formatTable(report: Report, nowMs: number): string {
  const header = ["provider", "plan", "window", "used", "resets in"];
  const rows = report.providers.flatMap((provider) => providerRows(provider, nowMs));
  const allRows = [header, ...rows];
  const widths = header.map((_, index) =>
    Math.max(...allRows.map((row) => (row[index] ?? "").length)),
  );

  return allRows
    .map((row) =>
      row
        .map((cell, index) => (index === row.length - 1 ? cell : cell.padEnd(widths[index] ?? 0)))
        .join("  ")
        .trimEnd(),
    )
    .join("\n");
}

export function formatShort(report: Report, nowMs: number): string {
  if (!report.providers.length) return "agent-quota: no providers";

  const parts: string[] = [];
  for (const provider of report.providers) {
    if (provider.status === "unavailable") {
      parts.push(`${provider.id} unavailable`);
      continue;
    }

    const segments: string[] = [];
    const windows = provider.windows ?? [];
    if (windows.length) {
      const first = windows[0];
      if (first) {
        let segment = `${provider.id} ${formatPct(first.usedPct)}`;
        const reset = formatReset(first.resetAt, nowMs);
        if (reset !== "-") segment += ` ${reset}`;
        segments.push(segment);
      }
      for (const window of windows.slice(1)) {
        segments.push(`${shortWindowLabel(window.label)} ${formatPct(window.usedPct)}`);
      }
    }
    if (provider.credits) {
      const money = formatMoney(provider.credits.remaining, provider.credits.currency);
      segments.push(windows.length ? `${money} left` : `${provider.id} ${money} left`);
    }
    if (!segments.length) segments.push(`${provider.id} ok`);
    parts.push(segments.join(" "));
  }
  return parts.join(" | ");
}
