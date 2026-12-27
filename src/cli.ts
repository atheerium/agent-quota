#!/usr/bin/env node
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { adapters, adapterIds } from "./adapters/index.js";
import { formatShort, formatTable } from "./format.js";
import { collectReport } from "./report.js";

interface CliOptions {
  json: boolean;
  short: boolean;
  provider?: string;
  home?: string;
  help: boolean;
  version: boolean;
}

type ParseResult = { ok: true; options: CliOptions } | { ok: false; error: string };

export function parseArgs(argv: string[]): ParseResult {
  const options: CliOptions = {
    json: false,
    short: false,
    help: false,
    version: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? "";
    if (arg === "--json") {
      options.json = true;
    } else if (arg === "--short") {
      options.short = true;
    } else if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg === "--version" || arg === "-v") {
      options.version = true;
    } else if (arg === "--no-color") {
      // no colour output in v0.1; accepted for compatibility
    } else if (arg === "--provider" || arg === "--home") {
      const value = argv[i + 1];
      if (!value || value.startsWith("-")) {
        return { ok: false, error: `missing value for ${arg}` };
      }
      if (arg === "--provider") options.provider = value;
      else options.home = value;
      i += 1;
    } else if (arg.startsWith("--provider=")) {
      const value = arg.slice("--provider=".length);
      if (!value) return { ok: false, error: "missing value for --provider" };
      options.provider = value;
    } else if (arg.startsWith("--home=")) {
      const value = arg.slice("--home=".length);
      if (!value) return { ok: false, error: "missing value for --home" };
      options.home = value;
    } else if (arg.startsWith("-")) {
      return { ok: false, error: `unknown option: ${arg}` };
    } else {
      return { ok: false, error: `unexpected argument: ${arg}` };
    }
  }

  if (options.json && options.short) {
    return { ok: false, error: "use either --json or --short, not both" };
  }
  return { ok: true, options };
}

function version(): string {
  try {
    const raw = readFileSync(new URL("../package.json", import.meta.url), "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "object" && parsed !== null && "version" in parsed) {
      const v = (parsed as { version?: unknown }).version;
      if (typeof v === "string") return v;
    }
  } catch {
    // fall through
  }
  return "0.0.0";
}

const HELP = `Usage: agent-quota [options]

Shows what is left on every coding plan detected on this machine.

Options:
  --json             Print machine-readable JSON
  --short            Print a single statusline line
  --provider <id>    Only query one provider (${adapterIds.join(", ")})
  --home <dir>       Use <dir> instead of $HOME when looking for credentials
  -h, --help         Show this help
  -v, --version      Show version

Read-only. Tokens are never printed, stored, or refreshed.`;

async function main(argv: string[]): Promise<number> {
  const parsed = parseArgs(argv);
  if (!parsed.ok) {
    console.error(`agent-quota: ${parsed.error}`);
    console.error("Run agent-quota --help for usage.");
    return 2;
  }
  const options = parsed.options;

  if (options.help) {
    console.log(HELP);
    return 0;
  }
  if (options.version) {
    console.log(version());
    return 0;
  }
  if (options.provider && !adapterIds.includes(options.provider)) {
    console.error(
      `agent-quota: unknown provider "${options.provider}". Supported: ${adapterIds.join(", ")}`,
    );
    return 2;
  }

  const home = path.resolve(options.home ?? os.homedir());
  const now = Date.now();
  const report = await collectReport(adapters, home, { now: () => now }, options.provider);

  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
    return 0;
  }
  if (options.short) {
    console.log(formatShort(report, now));
    return 0;
  }
  if (!report.providers.length) {
    console.log("No supported providers detected.");
    console.log(`Checked: ${adapterIds.join(", ")}. Set credentials for one, or pass --provider <id>.`);
    return 0;
  }
  console.log(formatTable(report, now));
  return 0;
}

main(process.argv.slice(2))
  .then((code) => {
    process.exitCode = code;
  })
  .catch(() => {
    console.error("agent-quota: unexpected error");
    process.exitCode = 1;
  });
