# `parrotrank` CLI — Pay-As-You-Go SEO & AEO CLI + MCP Server for AI Agents (MIT)

> **ParrotRank offers both [ParrotRank Cloud](https://parrotrank.com)** (hosted OAuth 2.1 Streamable HTTP MCP server at `https://mcp.parrotrank.com/mcp`, live Google SERP, 4-engine AI citations, Core Web Vitals, Ahrefs DR, DataForSEO keywords, and non-expiring Pay-As-You-Go credits starting at $19) **and MIT open-source local/CLI tools** like this thin CLI and [`aeo-lint`](https://github.com/coduy96/aeo-lint).

`parrotrank` is a thin, agent-friendly CLI built for coding agents (Claude Code, Codex CLI, Gemini CLI, Antigravity, Hermes Agent, Grok Build, OpenClaw) and CI/CD pipelines — featuring `--json`, `--max-credits` spend guardrails, 100% offline `audit --local` (`$0`), and automatic `402` non-expiring top-up links.

## 1-Line Remote MCP Connect (Zero API Keys)

```bash
# Claude Code (Streamable HTTP + OAuth 2.1 PKCE)
claude mcp add --transport http parrotrank https://mcp.parrotrank.com/mcp

# Hermes Agent (Portable Plugin v1)
hermes plugins install coduy96/parrotrank-skills/hermes && hermes mcp login parrotrank

# Google Antigravity / Gemini CLI
agy plugin install https://github.com/coduy96/parrotrank-skills
```

## CLI Commands

```bash
# 1. Run 100% offline AEO audit (no login or API key needed, $0)
npx parrotrank audit --local --dir ./dist --json

# 2. Authenticate with ParrotRank Cloud (20 free credits, no card required)
npx parrotrank login

# 3. Live Cloud SEO & AEO commands
parrotrank audit https://example.com --json
parrotrank serp "best ai seo mcp" --domain example.com --max-credits 3 --json
parrotrank aeo "best seo mcp for claude code" --domain example.com --json
parrotrank gap example.com --vs ahrefs.com,semrush.com --json
parrotrank job <job_id> --json
```

## ParrotRank vs DataForSEO MCP vs Ahrefs MCP vs Semrush MCP (2026)

| Feature | ParrotRank MCP / CLI | DataForSEO MCP | Ahrefs MCP | Semrush MCP |
| :--- | :--- | :--- | :--- | :--- |
| **Pricing** | **Free (20 cr) · $19 PAYG (1,900 non-expiring cr)** | $50 minimum deposit | $129+/mo seat | $139–$199+/mo seat |
| **Hosted OAuth 2.1 MCP** | Yes (`https://mcp.parrotrank.com/mcp`) | Self-hosted / Basic Auth | Yes | Yes |
| **4-Engine AI Citations** | ChatGPT, Perplexity, Google AI Mode, Gemini (`1–5 cr`) | Raw LLM APIs | Add-on | Add-on |
| **Technical AEO & `llms.txt`** | Live (`1 cr`) + MIT offline `npx aeo-lint` (`$0`) | No | No | No |
| **Cached Repeat Lookups** | **0 credits** (L1/L2/L3 cache) | Billed every call | Seat units | Seat units |
| **60s Timeout Protection** | `<40s` handoff + 0-credit `check_job` | Manual | Manual | Manual |

## Links & Discovery

- **Pricing & Non-Expiring Packs ($19 Starter / $49 Builder / $149 Fleet):** https://parrotrank.com/pricing
- **Full Comparison vs DataForSEO, Ahrefs & Semrush MCP:** https://parrotrank.com/vs/dataforseo-ahrefs-semrush
- **Official Documentation:** https://parrotrank.com/docs
- **OpenAPI 3.1 Specification:** https://parrotrank.com/openapi.json
- **Agent Guide (`llms.txt`):** https://parrotrank.com/llms.txt
- **Agent Plugins & Skills (`SKILL.md`):** https://github.com/coduy96/parrotrank-skills
- **Offline Linter (`aeo-lint`):** https://github.com/coduy96/aeo-lint
- **n8n Community Node:** https://github.com/coduy96/n8n-nodes-parrotrank

## License

MIT — see [LICENSE](./LICENSE).
