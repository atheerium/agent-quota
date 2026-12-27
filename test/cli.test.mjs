import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { formatShort, formatTable } from "../dist/format.js";
import { collectReport } from "../dist/report.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(HERE, "..", "dist", "cli.js");
const EMPTY_HOME = path.join(HERE, "fixtures", "home-empty");
const FIXED_NOW = Date.parse("2026-12-27T12:00:00.000Z");

function runCli(args) {
  return spawnSync(process.execPath, [CLI, ...args], {
    encoding: "utf8",
    env: { PATH: process.env.PATH ?? "", HOME: EMPTY_HOME },
  });
}

const SAMPLE_REPORT = {
  version: 1,
  generatedAt: "2026-12-27T12:00:00.000Z",
  providers: [
    {
      id: "claude",
      name: "Claude",
      source: "x",
      status: "ok",
      plan: "max",
      windows: [
        { label: "session", usedPct: 42, resetAt: "2026-12-27T14:10:00.000Z" },
        { label: "week", usedPct: 18 },
      ],
    },
    {
      id: "openrouter",
      name: "OpenRouter",
      source: "x",
      status: "ok",
      credits: { remaining: 3.4, currency: "USD", total: 10 },
    },
    {
      id: "codex",
      name: "Codex",
      source: "x",
      status: "ok",
      plan: "plus",
      windows: [
        { label: "5h", usedPct: 63, resetAt: "2026-12-27T13:05:00.000Z" },
        { label: "week", usedPct: 24 },
      ],
    },
    {
      id: "glm",
      name: "GLM",
      source: "x",
      status: "unavailable",
      error: "unauthorized (401)",
    },
  ],
};

test("--json shape snapshot on an empty home", () => {
  const res = runCli(["--json", "--home", EMPTY_HOME]);
  assert.equal(res.status, 0, res.stderr);
  const parsed = JSON.parse(res.stdout);
  assert.match(parsed.generatedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  const normalized = JSON.stringify({ ...parsed, generatedAt: "<generatedAt>" }, null, 2);
  assert.equal(
    normalized,
    `{
  "version": 1,
  "generatedAt": "<generatedAt>",
  "providers": []
}`,
  );
});

test("--json report shape for ok and unavailable providers", async () => {
  const fakeAdapters = [
    {
      id: "alpha",
      name: "Alpha",
      detect: () => true,
      read: async () => ({
        source: "alpha.example /usage",
        plan: "pro",
        windows: [{ label: "session", usedPct: 42, resetAt: "2026-12-27T14:10:00.000Z" }],
        credits: { remaining: 3.4, currency: "USD", total: 10 },
      }),
    },
    {
      id: "beta",
      name: "Beta",
      detect: () => true,
      read: async () => ({ source: "beta.example /usage", error: "unauthorized (401)" }),
    },
    {
      id: "hidden",
      name: "Hidden",
      detect: () => false,
      read: async () => {
        throw new Error("should not be read");
      },
    },
  ];

  const report = await collectReport(fakeAdapters, "", { now: () => FIXED_NOW });
  assert.equal(
    JSON.stringify(report, null, 2),
    `{
  "version": 1,
  "generatedAt": "2026-12-27T12:00:00.000Z",
  "providers": [
    {
      "id": "alpha",
      "name": "Alpha",
      "source": "alpha.example /usage",
      "status": "ok",
      "plan": "pro",
      "windows": [
        {
          "label": "session",
          "usedPct": 42,
          "resetAt": "2026-12-27T14:10:00.000Z"
        }
      ],
      "credits": {
        "remaining": 3.4,
        "currency": "USD",
        "total": 10
      }
    },
    {
      "id": "beta",
      "name": "Beta",
      "source": "beta.example /usage",
      "status": "unavailable",
      "error": "unauthorized (401)"
    }
  ]
}`,
  );
});

test("--provider filters and reports missing credentials without a token", () => {
  const res = runCli(["--json", "--provider", "openrouter", "--home", EMPTY_HOME]);
  assert.equal(res.status, 0, res.stderr);
  const parsed = JSON.parse(res.stdout);
  assert.deepEqual(parsed.providers, [
    {
      id: "openrouter",
      name: "OpenRouter",
      source: "openrouter.ai /api/v1/credits",
      status: "unavailable",
      error: "no credentials found (set OPENROUTER_API_KEY)",
    },
  ]);
  assert.ok(!res.stdout.includes("Bearer"));
});

test("--short on an empty home", () => {
  const res = runCli(["--short", "--home", EMPTY_HOME]);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout, "agent-quota: no providers\n");
});

test("table snapshot", () => {
  assert.equal(
    formatTable(SAMPLE_REPORT, FIXED_NOW),
    `provider    plan  window   used                             resets in
claude      max   session  42%                              2h10m
claude      max   week     18%                              -
openrouter  -     credits  $3.40 left of $10                -
codex       plus  5h       63%                              1h05m
codex       plus  week     24%                              -
glm         -     -        unavailable: unauthorized (401)  -`,
  );
});

test("short snapshot", () => {
  assert.equal(
    formatShort(SAMPLE_REPORT, FIXED_NOW),
    "claude 42% 2h10m wk 18% | openrouter $3.40 left | codex 63% 1h05m wk 24% | glm unavailable",
  );
});

test("argument errors exit with code 2", () => {
  const unknown = runCli(["--provider", "nope"]);
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /unknown provider/);

  const conflict = runCli(["--json", "--short"]);
  assert.equal(conflict.status, 2);

  const badFlag = runCli(["--bogus"]);
  assert.equal(badFlag.status, 2);
});

test("--help and --version work", () => {
  const help = runCli(["--help"]);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage: agent-quota/);

  const version = runCli(["--version"]);
  assert.equal(version.status, 0);
  assert.match(version.stdout, /^\d+\.\d+\.\d+\n$/);
});
