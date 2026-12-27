# Sources

Research date: 2026-12-27. Every adapter here is read-only. No adapter refreshes or
writes tokens, and no token, key or request header is ever printed, logged or put in
`--json`.

`agent-quota` only uses documented endpoints or the exact endpoint the official client
itself calls. Where that endpoint is undocumented, it is marked below.

## Supported in v0.1

| Adapter | Signal | Endpoint | Documented | Verified how |
|---|---|---|---|---|
| `openrouter` | API key from `OPENROUTER_API_KEY` | `GET https://openrouter.ai/api/v1/credits` | Yes | OpenRouter API reference page "Get remaining credits" (2026-12-27). Auth: `Authorization: Bearer <key>`. Response: `{data:{total_credits, total_usage}}`; remaining = total_credits - total_usage. |
| `claude` | Claude Code OAuth token from `~/.claude/.credentials.json` (`claudeAiOauth.accessToken`), or `CLAUDE_CODE_OAUTH_TOKEN` | `GET https://api.anthropic.com/api/oauth/usage` | **No** (undocumented, but it is the exact endpoint Claude Code's `/usage` command calls) | Community documentation of the `/usage` endpoint (claudeops-tui docs, caleb.software writeup, seatwise/livenerf source), cross-checked against `~/.claude/.credentials.json` shape. Headers: `Authorization: Bearer <token>` and `anthropic-beta: oauth-2025-04-20`. Response: `five_hour` / `seven_day` / `seven_day_opus` / `seven_day_sonnet`, each `{utilization, resets_at}` or `null`. |
| `codex` | Codex CLI OAuth token from `~/.codex/auth.json` (`tokens.access_token`, `tokens.account_id`) | `GET https://chatgpt.com/backend-api/wham/usage` | **No** (undocumented, but it is the route the open-source Codex client itself uses) | Codex source (`openai/codex` backend client) and community writeups (PaceBar docs, not-codex-micro RESEARCH.md, usage-monitor-cli source). Headers: `Authorization: Bearer <token>`, optional `ChatGPT-Account-Id: <account_id>`. Response: `rate_limit.primary_window` (5h, `limit_window_seconds: 18000`) and `rate_limit.secondary_window` (7d, `604800`), each `{used_percent, reset_at (unix seconds), limit_window_seconds}`; optional `credits.balance`. |
| `glm` | Z.ai / BigModel API key from `ZAI_API_KEY`; or Claude Code configured for Z.ai via `ANTHROPIC_AUTH_TOKEN` + `ANTHROPIC_BASE_URL` (env or `~/.claude/settings.json`), used only when the base URL host is `api.z.ai` or `bigmodel.cn` | `GET https://api.z.ai/api/monitor/usage/quota/limit` (or `https://open.bigmodel.cn/...`) | **No** (undocumented monitor endpoint, but it is the exact endpoint the official `zai-org/zai-coding-plugins` `glm-plan-usage` plugin queries) | Official plugin script `plugins/glm-plan-usage/skills/usage-query-skill/scripts/query-usage.mjs` (2026-12-27) and ZCode docs. Auth header is the raw API key (no `Bearer` prefix). Response: `data.level` plan and `data.limits[]` with `type: TOKENS_LIMIT` + `unit: 3, number: 5` (5h) and `unit: 6, number: 1` (week); `percentage` is % used; `nextResetTime` is epoch ms. `TIME_LIMIT` is the monthly tool/MCP quota. |
| `moonshot` | Moonshot / Kimi API key from `MOONSHOT_API_KEY` | `GET https://api.moonshot.ai/v1/users/me/balance` | Yes | Kimi API Platform docs "Check Balance" (2026-12-27). Auth: `Authorization: Bearer <key>`. Response: `{data:{available_balance, voucher_balance, cash_balance}}` in USD. This is the pay-as-you-go balance, not the Kimi Code subscription. CN keys need `api.moonshot.cn` and are not supported in v0.1. |

Notes:

- Claude: any bucket may be `null`; we only read `five_hour` (label `session`) and
  `seven_day` (label `week`). We never refresh tokens: refreshing can rotate the
  single-use refresh token and sign Claude Code out. An expired token is reported as
  unavailable with a "run claude to refresh" hint.
- Codex: the access token is rotated by Codex CLI; we do not refresh it. A 401 is
  reported as unavailable.
- GLM keys are account-wide API keys; `percentage` is the used percentage for the
  window. We never send a real Anthropic OAuth token to z.ai: the `ANTHROPIC_*` path
  is only used when `ANTHROPIC_BASE_URL` points at a z.ai / BigModel host.
- Request timeout is 5 seconds in every adapter. No disk caching, no background
  process, no retries.

## Unsupported in v0.1

| Provider | Status | Why |
|---|---|---|
| Cerebras | unsupported | No verified read-only usage or credits endpoint found. |
| Chutes | unsupported | No verified read-only usage endpoint found. |
| GitHub Copilot | unsupported | Usage is behind GitHub's own app/session auth; no documented read-only endpoint verified. |
| MiniMax | unsupported | No documented read-only usage/balance endpoint verified on 2026-12-27. |
| Moonshot CN (`api.moonshot.cn`) | unsupported | Same documented balance API but needs a separate host/key; global host only in v0.1. |
| Kimi Code subscription | unsupported | The API key endpoint above is the API balance, not the Kimi Code plan. |
| Anthropic / OpenAI API-key mode | unsupported | The OAuth usage endpoints only work with subscription OAuth tokens, not plain API keys. |
