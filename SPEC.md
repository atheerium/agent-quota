# agent-quota — spec

**Mission.** `npx @atheerium/agent-quota` shows what is left on every coding plan you pay for —
Claude, Codex, OpenRouter, GLM, Kimi, MiniMax, Copilot… — one command, one table, and
a `--short` line you can put in a statusline.

- npm name: `agent-quota` (free, checked 2026-12-27)
- Idea rank: **8 of 10** in the npm lane (index: `~/dev/personal/NPM-LANE.md`)
- Repo: local-only, single package, Node >= 18, TypeScript, ESM

## Why this exists

People now pay for 2–4 coding plans and cannot see what remains without opening each
app. The existing attempts are small or closed: `@slkiser/opencode-quota` 32k/mo, a
handful of forks at 0.5–1.5k, `ai-gauge` ~0.5k/mo, and `magpie quota` lives inside a
desktop app (52.7k stars). Nobody owns the standalone cross-provider quota CLI
(2026-12-27). If it works, it is also the natural companion to `add-provider`.

## Step 0 — research first (60 min)

For each provider, find ONE read-only endpoint or local signal that reports usage:
- Anthropic / Claude Code: the OAuth token in the local credential store + the same
  usage endpoint the Claude Code `/usage` command uses.
- OpenAI / Codex: `~/.codex/auth.json` + the codex usage endpoint.
- OpenRouter: `GET https://openrouter.ai/api/v1/credits` (simple, documented).
- Others (z.ai GLM, Moonshot Kimi, MiniMax, Cerebras, Chutes, Copilot): only if a
  documented, read-only way exists.
Write `docs/SOURCES.md` with: the signal, the endpoint, whether it is documented, and
how you verified it. **Do not invent endpoints.** If a provider cannot be verified
without spending quota, mark it "unsupported".

## v0.1 — build exactly this

### CLI

    npx @atheerium/agent-quota                   # table: provider | plan | window | used | resets in
    npx @atheerium/agent-quota --json
    npx @atheerium/agent-quota --short            # one line, statusline-ish
    npx @atheerium/agent-quota --provider openrouter
    npx @atheerium/agent-quota --home <dir>       # override $HOME for tests

Output example (illustrative):

    openrouter   credits    $3.40 left of $10
    claude       session    42% used, resets 2h10m    week 18% used
    codex        5h         63% used, resets 1h05m

### Core

    interface QuotaAdapter {
      id: string
      detect(home): boolean
      read(home): Promise<Quota>      // {source, plan?, windows?: [{label, usedPct, resetAt}], credits?: {remaining, currency}}
    }

- Adapters live in `src/adapters/<id>.ts`, registered in `src/adapters/index.ts`.
- Each adapter fails soft: on 401/404/timeout return `{error}` and the table shows
  `unavailable` with the reason.
- No caching to disk, no background process. `--watch` out of scope for v0.1.
- Never prints tokens or headers. Requests time out at 5 s.

### Tests (`node --test`)

- Adapter tests against recorded JSON fixtures (no live network).
- A missing/corrupt credential file must not throw.
- `--json` shape snapshot.

## Out of scope for v0.1

No sending keys anywhere, no key management, no plan switching, no alerts, no
proxy, no bypassing limits or resets. This is a read-only display.

## Rules (non-negotiable)

- **Read-only and never print credentials.** No token in logs, errors or `--json`.
- Respect provider terms: only documented endpoints or the exact endpoint the official
  client uses; note in `docs/SOURCES.md` when something is undocumented, and if it is
  clearly against ToS, leave that adapter out.
- No dependency beyond an arg parser / colour helper. Node `fetch`.
- Local only: no push, no npm publish, no repo creation, no posts.
- Gate: `npm run typecheck && npm test && npm run build` before each commit.
- Git: local `main`, Conventional Commits. Stay inside this directory.

## Definition of done (v0.1)

- 3 working adapters (OpenRouter + two others you could verify), graceful errors for
  missing creds, `--json` and `--short`.
- README: install line, sample table, the supported matrix (adapter | status |
  source), statusline snippet.
- `docs/SOURCES.md` complete.

## How this wins

It gets into statuslines, dotfiles and "how do I see my limits" threads. Cross-link
from `add-provider`. The download ceiling is lower than ideas 1–5 (the niche's best is
32k/mo) — build it only after the top picks are moving.

## Status (update after each working session)

### 2026-12-27 — v0.1 complete (local only; not pushed or published)

- Built: zero-runtime-dependency TypeScript ESM CLI (`npx @atheerium/agent-quota`, `--json`,
  `--short`, `--provider <id>`, `--home <dir>`), 5 read-only adapters
  (`openrouter`, `claude`, `codex`, `glm`, `moonshot`), 5 s timeout, soft failures,
  no token printing/storage/refresh, no disk cache, no background process.
- Tests: 19 `node --test` tests against recorded JSON fixtures (no live network):
  adapter parsing, missing/corrupt credential files, 401 error redaction, timeout,
  table/short snapshots, `--json` shape snapshot, CLI arg handling.
- Docs: `README.md` (install line, sample table, supported matrix, statusline
  snippet), `docs/SOURCES.md` (signal, endpoint, documented yes/no, verification,
  unsupported list).
- Gate: `npm run typecheck && npm test && npm run build` green before each commit.
- Unverified: no live provider calls were made (no real credentials used).
  Response parsing is verified against documented/recorded JSON shapes only.
- Next: owner live smoke test with real credentials, then publish to npm and
  create remote repo when ready (all deliberately not done per the rules).
