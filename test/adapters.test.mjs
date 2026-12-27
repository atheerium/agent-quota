import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { claudeAdapter } from "../dist/adapters/claude.js";
import { codexAdapter } from "../dist/adapters/codex.js";
import { glmAdapter } from "../dist/adapters/glm.js";
import { moonshotAdapter } from "../dist/adapters/moonshot.js";
import { openrouterAdapter } from "../dist/adapters/openrouter.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(HERE, "fixtures");
const FIXED_NOW = Date.parse("2026-12-27T12:00:00.000Z");

const tempDirs = [];
after(async () => {
  await Promise.all(tempDirs.map((dir) => rm(dir, { recursive: true, force: true })));
});

async function loadFixture(name) {
  const raw = await import("node:fs/promises").then((fs) =>
    fs.readFile(path.join(FIXTURES, name), "utf8"),
  );
  return JSON.parse(raw);
}

function fixtureHome(name) {
  return path.join(FIXTURES, name);
}

function fixtureFetch(body, options = {}) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    if (options.throwError) throw new Error("network down");
    if (options.hang) {
      return new Promise((_, reject) => {
        init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });
    }
    if (options.status && options.status !== 200) {
      return {
        ok: false,
        status: options.status,
        body: null,
        json: async () => ({}),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => body,
    };
  };
  fn.calls = calls;
  return fn;
}

function deps(extra = {}) {
  return {
    env: {},
    now: () => FIXED_NOW,
    timeoutMs: 100,
    ...extra,
  };
}

test("openrouter reads credits from the documented endpoint", async () => {
  const body = await loadFixture("openrouter-credits.json");
  const fetch = fixtureFetch(body);
  const d = deps({ fetch, env: { OPENROUTER_API_KEY: "fixture-openrouter-key" } });

  assert.equal(openrouterAdapter.detect("", d), true);
  assert.equal(openrouterAdapter.detect("", deps()), false);

  const quota = await openrouterAdapter.read("", d);
  assert.deepEqual(quota, {
    source: "openrouter.ai /api/v1/credits",
    credits: { remaining: 3.4, currency: "USD", total: 10 },
  });
  assert.equal(fetch.calls[0].url, "https://openrouter.ai/api/v1/credits");
  assert.equal(fetch.calls[0].init.headers.Authorization, "Bearer fixture-openrouter-key");
  assert.ok(!JSON.stringify(quota).includes("fixture-openrouter-key"));
});

test("claude reads session and week windows using the Claude Code usage endpoint", async () => {
  const body = await loadFixture("claude-usage.json");
  const fetch = fixtureFetch(body);
  const home = fixtureHome("home-claude");
  const d = deps({ fetch, env: {} });

  assert.equal(claudeAdapter.detect(home, d), true);
  assert.equal(claudeAdapter.detect(fixtureHome("home-empty"), d), false);

  const quota = await claudeAdapter.read(home, d);
  assert.deepEqual(quota, {
    source: "api.anthropic.com /api/oauth/usage",
    plan: "max",
    windows: [
      { label: "session", usedPct: 42, resetAt: "2026-12-27T14:11:00.000Z" },
      { label: "week", usedPct: 18, resetAt: "2027-01-01T00:00:00.000Z" },
    ],
  });
  assert.equal(fetch.calls[0].url, "https://api.anthropic.com/api/oauth/usage");
  assert.equal(fetch.calls[0].init.headers.Authorization, "Bearer fixture-claude-token");
  assert.equal(fetch.calls[0].init.headers["anthropic-beta"], "oauth-2025-04-20");
  assert.ok(!JSON.stringify(quota).includes("fixture-claude-token"));
});

test("claude accepts an env token and rejects an expired token without a request", async () => {
  const body = await loadFixture("claude-usage.json");
  const fetch = fixtureFetch(body);
  const envDeps = deps({
    fetch,
    env: { CLAUDE_CODE_OAUTH_TOKEN: "fixture-env-token" },
  });
  const quota = await claudeAdapter.read(fixtureHome("home-empty"), envDeps);
  assert.equal(quota.error, undefined);
  assert.equal(fetch.calls[0].init.headers.Authorization, "Bearer fixture-env-token");

  const dir = await mkdtemp(path.join(os.tmpdir(), "agent-quota-expired-"));
  tempDirs.push(dir);
  await mkdir(path.join(dir, ".claude"), { recursive: true });
  await writeFile(
    path.join(dir, ".claude", ".credentials.json"),
    JSON.stringify({
      claudeAiOauth: {
        accessToken: "fixture-expired-token",
        expiresAt: FIXED_NOW - 1000,
      },
    }),
  );
  const noFetch = fixtureFetch(body, { throwError: true });
  const expired = await claudeAdapter.read(dir, deps({ fetch: noFetch, env: {} }));
  assert.match(expired.error ?? "", /expired/);
  assert.equal(noFetch.calls.length, 0);
});

test("codex reads 5h, week windows and credits from auth.json", async () => {
  const body = await loadFixture("codex-usage.json");
  const fetch = fixtureFetch(body);
  const home = fixtureHome("home-codex");
  const d = deps({ fetch, env: {} });

  assert.equal(codexAdapter.detect(home, d), true);
  assert.equal(codexAdapter.detect(fixtureHome("home-empty"), d), false);

  const quota = await codexAdapter.read(home, d);
  assert.deepEqual(quota, {
    source: "chatgpt.com /backend-api/wham/usage",
    plan: "plus",
    windows: [
      { label: "5h", usedPct: 63, resetAt: "2026-12-27T13:05:00.000Z" },
      { label: "week", usedPct: 24, resetAt: "2027-01-01T00:00:00.000Z" },
    ],
    credits: { remaining: 5.39, currency: "USD" },
  });
  assert.equal(fetch.calls[0].url, "https://chatgpt.com/backend-api/wham/usage");
  assert.equal(fetch.calls[0].init.headers.Authorization, "Bearer fixture-codex-token");
  assert.equal(fetch.calls[0].init.headers["ChatGPT-Account-Id"], "fixture-account-id");
  assert.ok(!JSON.stringify(quota).includes("fixture-codex-token"));
});

test("glm reads quota from z.ai settings and picks the matching host", async () => {
  const body = await loadFixture("glm-quota.json");
  const fetch = fixtureFetch(body);
  const home = fixtureHome("home-glm");
  const d = deps({ fetch, env: {} });

  assert.equal(glmAdapter.detect(home, d), true);
  assert.equal(glmAdapter.detect(fixtureHome("home-empty"), d), false);

  const quota = await glmAdapter.read(home, d);
  assert.deepEqual(quota, {
    source: "api.z.ai /api/monitor/usage/quota/limit",
    plan: "lite",
    windows: [
      { label: "5h", usedPct: 1, resetAt: "2026-12-27T17:00:00.000Z" },
      { label: "week", usedPct: 37, resetAt: "2027-01-01T12:00:00.000Z" },
      {
        label: "month (tools)",
        usedPct: 12,
        resetAt: "2027-01-01T12:00:00.000Z",
      },
    ],
  });
  assert.equal(fetch.calls[0].url, "https://api.z.ai/api/monitor/usage/quota/limit");
  assert.equal(fetch.calls[0].init.headers.Authorization, "fixture-glm-key");
  assert.ok(!JSON.stringify(quota).includes("fixture-glm-key"));

  const cnFetch = fixtureFetch(body);
  const cnDeps = deps({
    fetch: cnFetch,
    env: {
      ANTHROPIC_AUTH_TOKEN: "fixture-cn-key",
      ANTHROPIC_BASE_URL: "https://open.bigmodel.cn/api/anthropic",
    },
  });
  await glmAdapter.read(fixtureHome("home-empty"), cnDeps);
  assert.equal(cnFetch.calls[0].url, "https://open.bigmodel.cn/api/monitor/usage/quota/limit");
  assert.equal(cnFetch.calls[0].init.headers.Authorization, "fixture-cn-key");
});

test("glm never sends an Anthropic token to z.ai", async () => {
  const fetch = fixtureFetch({}, { throwError: true });
  const d = deps({
    fetch,
    env: {
      ANTHROPIC_AUTH_TOKEN: "fixture-real-anthropic-token",
      ANTHROPIC_BASE_URL: "https://api.anthropic.com",
    },
  });
  assert.equal(glmAdapter.detect(fixtureHome("home-empty"), d), false);
  const quota = await glmAdapter.read(fixtureHome("home-empty"), d);
  assert.match(quota.error ?? "", /no credentials found/);
  assert.equal(fetch.calls.length, 0);
});

test("moonshot reads the documented balance endpoint", async () => {
  const body = await loadFixture("moonshot-balance.json");
  const fetch = fixtureFetch(body);
  const d = deps({ fetch, env: { MOONSHOT_API_KEY: "fixture-moonshot-key" } });

  assert.equal(moonshotAdapter.detect("", d), true);
  assert.equal(moonshotAdapter.detect("", deps()), false);

  const quota = await moonshotAdapter.read("", d);
  assert.deepEqual(quota, {
    source: "api.moonshot.ai /v1/users/me/balance",
    credits: { remaining: 49.58894, currency: "USD" },
  });
  assert.equal(fetch.calls[0].url, "https://api.moonshot.ai/v1/users/me/balance");
  assert.equal(fetch.calls[0].init.headers.Authorization, "Bearer fixture-moonshot-key");
  assert.ok(!JSON.stringify(quota).includes("fixture-moonshot-key"));
});

test("missing credentials fail soft without a request", async () => {
  const fetch = fixtureFetch({}, { throwError: true });
  const empty = fixtureHome("home-empty");
  const d = deps({ fetch, env: {} });

  const results = [
    await openrouterAdapter.read(empty, d),
    await claudeAdapter.read(empty, d),
    await codexAdapter.read(empty, d),
    await glmAdapter.read(empty, d),
    await moonshotAdapter.read(empty, d),
  ];
  for (const result of results) {
    assert.match(result.error ?? "", /no credentials found/);
  }
  assert.equal(fetch.calls.length, 0);
});

test("corrupt credential files fail soft and never throw", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "agent-quota-corrupt-"));
  tempDirs.push(dir);
  await mkdir(path.join(dir, ".claude"), { recursive: true });
  await mkdir(path.join(dir, ".codex"), { recursive: true });
  await writeFile(path.join(dir, ".claude", ".credentials.json"), "{not json");
  await writeFile(path.join(dir, ".codex", "auth.json"), "");
  await writeFile(path.join(dir, ".claude", "settings.json"), "null");

  const fetch = fixtureFetch({}, { throwError: true });
  const d = deps({ fetch, env: {} });

  const claude = await claudeAdapter.read(dir, d);
  assert.match(claude.error ?? "", /corrupt credentials file/);

  const codex = await codexAdapter.read(dir, d);
  assert.match(codex.error ?? "", /corrupt credentials file/);

  const glm = await glmAdapter.read(dir, d);
  assert.match(glm.error ?? "", /no credentials found/);

  assert.equal(fetch.calls.length, 0);
});

test("http errors are reported without leaking tokens", async () => {
  const cases = [
    [openrouterAdapter, "fixture-openrouter-key", { OPENROUTER_API_KEY: "fixture-openrouter-key" }],
    [claudeAdapter, "fixture-claude-token", {}],
    [codexAdapter, "fixture-codex-token", {}],
    [glmAdapter, "fixture-glm-key", {}],
    [moonshotAdapter, "fixture-moonshot-key", { MOONSHOT_API_KEY: "fixture-moonshot-key" }],
  ];
  const homes = {
    claude: fixtureHome("home-claude"),
    codex: fixtureHome("home-codex"),
    glm: fixtureHome("home-glm"),
  };

  for (const [adapter, token, env] of cases) {
    const fetch = fixtureFetch({}, { status: 401 });
    const home = homes[adapter.id] ?? fixtureHome("home-empty");
    const quota = await adapter.read(home, deps({ fetch, env }));
    assert.equal(quota.error, "unauthorized (401)");
    assert.ok(!JSON.stringify(quota).includes(token));
    assert.equal(fetch.calls.length, 1);
  }
});

test("requests time out via AbortController", async () => {
  const fetch = fixtureFetch({}, { hang: true });
  const quota = await claudeAdapter.read(
    fixtureHome("home-claude"),
    deps({ fetch, env: {}, timeoutMs: 10 }),
  );
  assert.equal(quota.error, "request timed out");
});
