# `parrotrank` CLI — B2A SEO & AEO Command-Line Interface (MIT)

> **ParrotRank offers both [ParrotRank Cloud](https://parrotrank.com)** (managed Streamable HTTP MCP server at `https://mcp.parrotrank.com/mcp`, multi-source SEO/AEO data waterfall, and non-expiring PAYG credits) **and MIT open-source local/CLI tools** like this thin CLI and [`aeo-lint`](https://github.com/coduy96/aeo-lint).

`parrotrank` is a thin, agent-friendly CLI built for coding agents (Claude Code, Codex CLI, Grok Build, OpenClaw) and terminal workflows — featuring `--json`, `--max-credits` spend guardrails, offline `audit --local`, and automatic `402` Polar top-up links.

## Commands

```bash
# 1. Run 100% offline AEO audit (no login or API key needed)
npx parrotrank audit --local --dir ./dist --json

# 2. Authenticate with ParrotRank Cloud (20 free credits, no card)
npx parrotrank login

# 3. Live Cloud SEO & AEO commands
parrotrank audit https://example.com --json
parrotrank serp "best ai seo mcp" --domain example.com --max-credits 3 --json
parrotrank aeo "best seo mcp for claude code" --domain example.com --json
parrotrank gap example.com --competitors ahrefs.com semrush.com --json
parrotrank job <job_id> --json
```

## Remote MCP Server (1-Line Connect)
Prefer MCP over CLI? Connect directly to `https://mcp.parrotrank.com/mcp` via OAuth 2.1 (PKCE + DCR/CIMD) or `Authorization: Bearer pr_live_...`.

- Web Dashboard & 1-Click Connect: https://parrotrank.com
- Agent Skills (`SKILL.md`): https://github.com/coduy96/parrotrank-skills
- Offline Linter (`aeo-lint`): https://github.com/coduy96/aeo-lint
- n8n Community Node: https://github.com/coduy96/n8n-nodes-parrotrank

## License
MIT — see [LICENSE](./LICENSE).
