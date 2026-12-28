# agent-quota

Part of the [Atheerium](https://atheerium.com) toolkit.

See what is left on every coding plan you pay for: Claude, Codex, OpenRouter, GLM,
Kimi. One command, one table, and a `--short` line for your statusline.

Read-only. No tokens are printed, stored, refreshed, or sent anywhere except the
provider's own usage endpoint.

```bash
npx @atheerium/agent-quota
```

## Usage

```bash
npx @atheerium/agent-quota                        # table: provider | plan | window | used | resets in
npx @atheerium/agent-quota --json                 # machine-readable report
npx @atheerium/agent-quota --short                # one line, statusline-ish
npx @atheerium/agent-quota --provider openrouter  # only one provider
npx @atheerium/agent-quota --home /tmp/fake-home  # override $HOME (for tests)
```

Sample output:

```
provider    plan  window   used                             resets in
claude      max   session  42%                              2h10m
claude      max   week     18%                              -
openrouter  -     credits  $3.40 left of $10                -
codex       plus  5h       63%                              1h05m
codex       plus  week     24%                              -
glm         lite  5h       1%                               5h00m
glm         lite  week     37%                              5d0h
moonshot    -     credits  $49.59 left                      -
```

`--short` output:

```
claude 42% 2h10m wk 18% | openrouter $3.40 left | codex 63% 1h05m wk 24%
```

If a provider's credentials are missing or its API fails, that row shows
`unavailable` with a short reason (for example `unauthorized (401)` or
`request timed out`) and the rest of the command still works.

`--json` shape:

```json
{
  "version": 1,
  "generatedAt": "2026-12-27T12:00:00.000Z",
  "providers": [
    {
      "id": "openrouter",
      "name": "OpenRouter",
      "source": "openrouter.ai /api/v1/credits",
      "status": "ok",
      "credits": { "remaining": 3.4, "currency": "USD", "total": 10 }
    }
  ]
}
```

## Supported matrix

| Adapter | Status | Source | Credentials |
|---|---|---|---|
| `openrouter` | Supported, documented | `GET https://openrouter.ai/api/v1/credits` | `OPENROUTER_API_KEY` |
| `claude` | Supported (undocumented endpoint used by Claude Code `/usage`) | `GET https://api.anthropic.com/api/oauth/usage` | `~/.claude/.credentials.json` OAuth token, or `CLAUDE_CODE_OAUTH_TOKEN` |
| `codex` | Supported (undocumented endpoint used by Codex CLI) | `GET https://chatgpt.com/backend-api/wham/usage` | `~/.codex/auth.json` OAuth token |
| `glm` | Supported (undocumented endpoint used by the official Z.ai plugin) | `GET https://api.z.ai/api/monitor/usage/quota/limit` (or `open.bigmodel.cn`) | `ZAI_API_KEY`, or `ANTHROPIC_AUTH_TOKEN` + `ANTHROPIC_BASE_URL` pointing at Z.ai / BigModel |
| `moonshot` | Supported, documented (API balance only) | `GET https://api.moonshot.ai/v1/users/me/balance` | `MOONSHOT_API_KEY` |
| Cerebras, Chutes, Copilot, MiniMax, Kimi Code, Moonshot CN | Unsupported in v0.1 | no verified read-only endpoint | - |

Details and verification notes for every endpoint are in [docs/SOURCES.md](docs/SOURCES.md).

## Statusline snippet

Claude Code (`~/.claude/settings.json`):

```json
{
  "statusLine": {
    "type": "command",
    "command": "npx -y agent-quota --short"
  }
}
```

Shell prompt, tmux, or any status bar that runs a command:

```bash
npx -y agent-quota --short 2>/dev/null
```

Each invocation makes one read-only request per detected provider (5 second timeout,
no disk cache, no background process). Some providers rate-limit usage endpoints, so
avoid putting it in a prompt that redraws many times per second.

## How it works

- Node >= 18, ESM, zero runtime dependencies (Node `fetch` and `AbortController`).
- Adapters live in `src/adapters/<id>.ts` and are registered in `src/adapters/index.ts`.
- No credential is ever written back. OAuth tokens are not refreshed, so Claude Code
  and Codex CLI keep ownership of their login state.
- No disk caching and no background process.
- 5 second request timeout per provider; failures degrade to `unavailable`.

## Development

```bash
npm install
npm run typecheck
npm test          # builds, then runs node --test against recorded JSON fixtures
npm run build
npm run gate      # typecheck && test && build
```

Tests never hit the network.
