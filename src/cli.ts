#!/usr/bin/env node
import { auditDirectory, auditUrlLocal } from 'aeo-lint';
import { loginWithApiKey, loginWithOAuth } from './auth.js';
import {
  callParrotRankTool,
  InsufficientCreditsError,
  MaxCreditsExceededError,
  ParrotRankApiError,
  waitForJobCompletion,
  type McpToolName,
} from './client.js';
import { formatJson, formatLocalAuditText, formatToolResponseText } from './format.js';

export interface CliDeps {
  stdout?: (chunk: string) => void;
  stderr?: (chunk: string) => void;
  stdin?: () => Promise<string>;
  fetchFn?: typeof fetch;
  env?: NodeJS.ProcessEnv;
  openBrowser?: boolean;
  onAuthorizeUrl?: (url: string) => void;
}

interface ParsedFlags {
  help: boolean;
  json: boolean;
  local: boolean;
  refresh: boolean;
  aio: boolean;
  wait: boolean;
  strictLighthouse: boolean;
  aiVol: boolean;
  watchdog: boolean;
  dir?: string;
  query?: string;
  domain?: string;
  brand?: string;
  engines?: string;
  gl?: string;
  hl?: string;
  device?: string;
  country?: string;
  vs?: string;
  mode?: string;
  strategy?: string;
  depth?: string;
  limit?: number;
  maxCredits?: number;
  apiKey?: string;
  apiKeyStdin: boolean;
  apiUrl?: string;
  keywords?: string;
  prompts?: string;
  webhookUrl?: string;
  intervalMs?: number;
  timeoutMs?: number;
  positionals: string[];
}

const COMMAND_HELP: Record<string, string> = {
  global: `parrotrank — B2A SEO & AEO Intelligence CLI (Cloud + 100% Offline aeo-lint)

Usage:
  parrotrank <command> [options]

Commands:
  login       Authenticate via OAuth 2.1 PKCE or --api-key <key>
  audit       Technical AEO audit (1 cr Cloud, or 0 cr offline with --local / --dir)
  serp        Google SERP rank & AI Overview check (1 cr)
  aeo         Live AI citation check across ChatGPT/Perplexity/Google AI Mode (1-5 cr)
  gap         Competitor keyword/page/offsite/AI-citation gap analysis (1-45 cr)
  job         Check or wait for an async job_id (0 cr)
  speed       Core Web Vitals via Google PSI v5 (1 cr) or Lighthouse (3 cr)
  keywords    Keyword metrics, suggestions, or autocomplete (1-14 cr)
  domain      Domain authority, backlinks, traffic & 8-engine AI profile (1-39 cr)
  extract     Extract clean Markdown or site map from a competitor URL (1 cr)
  track       Manage tracked domains, history & Watchdog checks

Global Options:
  --json               Output machine-readable JSON
  --max-credits <n>    Abort if estimated/server credit cost exceeds <n>
  --help, -h           Show global or per-command help

Examples:
  parrotrank audit --local --dir ./dist
  parrotrank login
  parrotrank serp "best mcp seo tool" --domain parrotrank.com --aio
  parrotrank aeo "best AEO audit tool" --domain parrotrank.com --engines chatgpt,perplexity
`,
  login: `parrotrank login — Authenticate with ParrotRank Cloud

Usage:
  parrotrank login [--api-key-stdin | --api-key <key>] [--url <api-url>]

Options:
  --api-key-stdin   Read a static pr_live_... API key from stdin (recommended over --api-key)
  --api-key <key>   Store a static pr_live_... API key directly (0600 credentials.json)
  --url <api-url>   Override ParrotRank base URL (https:// or loopback http://; default: https://parrotrank.com)
  --json            Output JSON result
  --help, -h        Show help
`,
  audit: `parrotrank audit — Technical AEO audit (robots.txt AI bots, llms.txt, JSON-LD, answer-first)

Usage:
  parrotrank audit <target> [--local] [--dir <path>] [--query <q>] [--refresh] [--json] [--max-credits <n>]

Options:
  --local              Run 100% offline/local via aeo-lint ($0 COGS, zero API key)
  --dir <path>         Audit local directory or HTML file offline (implies --local)
  --query <q>          Target query for answer-first copy analysis
  --refresh            Bypass L2 cache on ParrotRank Cloud
  --max-credits <n>    Maximum credits allowed (Cloud mode: 1 cr)
  --json               Output machine-readable JSON
  --help, -h           Show help
`,
  serp: `parrotrank serp — Google SERP rank & AI Overview check (1 credit)

Usage:
  parrotrank serp <keyword> [--domain <d>] [--gl <gl>] [--hl <hl>] [--device desktop|mobile] [--aio] [--json] [--max-credits <n>]
`,
  aeo: `parrotrank aeo — Live AI engine citation check (1-5 credits)

Usage:
  parrotrank aeo <prompt> --domain <d> [--brand <b>] [--engines chatgpt,perplexity,google_ai_mode,gemini] [--country US] [--json] [--max-credits <n>]
`,
  gap: `parrotrank gap — Competitor gap & off-site citation hunter (1 / 8 / 45 credits)

Usage:
  parrotrank gap <domain> [--vs <comp1,comp2>] [--mode keywords|pages|offsite_discussions|ai_citation_pages] [--limit <n>] [--query <q>] [--json] [--max-credits <n>]
`,
  job: `parrotrank job — Poll or wait for an async ParrotRank job (0 credits)

Usage:
  parrotrank job <job_id> [--wait] [--interval <ms>] [--timeout <ms>] [--json]
`,
  speed: `parrotrank speed — Core Web Vitals via Google PSI v5 (1 cr) or DataForSEO Lighthouse (3 cr)

Usage:
  parrotrank speed <url> [--strategy mobile|desktop] [--strict-lighthouse] [--json] [--max-credits <n>]
`,
  keywords: `parrotrank keywords — Keyword volume, KD, suggestions & autocomplete (1 / 8 / 14 credits)

Usage:
  parrotrank keywords <seeds...> [--mode metrics|suggestions|autocomplete] [--gl <gl>] [--hl <hl>] [--limit <n>] [--ai-vol] [--json] [--max-credits <n>]
`,
  domain: `parrotrank domain — Domain Rating, traffic & 8-engine AI profile (1 / 4 / 39 credits)

Usage:
  parrotrank domain <domain> [--depth light|standard|full_aeo] [--json] [--max-credits <n>]
`,
  extract: `parrotrank extract — Extract clean Markdown or site map from a URL (1 credit)

Usage:
  parrotrank extract <url> [--mode markdown|site_map] [--json] [--max-credits <n>]
`,
  track: `parrotrank track — Tracked domains, history snapshots & Watchdog (0 cr register/history)

Usage:
  parrotrank track <register|history|run_check> <domain> [--keywords k1,k2] [--prompts p1,p2] [--watchdog] [--webhook-url <url>] [--json] [--max-credits <n>]
`,
};

function parsePositiveNumber(value: string, flagName: string): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) {
    throw new Error(`${flagName} expects a non-negative number, got "${value}"`);
  }
  return num;
}

function parseArgs(argv: string[]): ParsedFlags {
  const parsed: ParsedFlags = {
    help: false,
    json: false,
    local: false,
    refresh: false,
    aio: false,
    wait: false,
    strictLighthouse: false,
    aiVol: false,
    watchdog: false,
    apiKeyStdin: false,
    positionals: [],
  };

  const takeNext = (i: number, flag: string): string => {
    const val = argv[i + 1];
    if (val === undefined) {
      throw new Error(`${flag} requires a value`);
    }
    return val;
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg) continue;

    if (arg === '--help' || arg === '-h') {
      parsed.help = true;
    } else if (arg === '--json') {
      parsed.json = true;
    } else if (arg === '--local') {
      parsed.local = true;
    } else if (arg === '--refresh') {
      parsed.refresh = true;
    } else if (arg === '--aio') {
      parsed.aio = true;
    } else if (arg === '--wait') {
      parsed.wait = true;
    } else if (arg === '--strict-lighthouse') {
      parsed.strictLighthouse = true;
    } else if (arg === '--ai-vol') {
      parsed.aiVol = true;
    } else if (arg === '--watchdog') {
      parsed.watchdog = true;
    } else if (arg === '--dir') {
      parsed.dir = takeNext(i, '--dir');
      i += 1;
    } else if (arg.startsWith('--dir=')) {
      parsed.dir = arg.slice('--dir='.length);
    } else if (arg === '--query') {
      parsed.query = takeNext(i, '--query');
      i += 1;
    } else if (arg.startsWith('--query=')) {
      parsed.query = arg.slice('--query='.length);
    } else if (arg === '--domain') {
      parsed.domain = takeNext(i, '--domain');
      i += 1;
    } else if (arg.startsWith('--domain=')) {
      parsed.domain = arg.slice('--domain='.length);
    } else if (arg === '--brand') {
      parsed.brand = takeNext(i, '--brand');
      i += 1;
    } else if (arg.startsWith('--brand=')) {
      parsed.brand = arg.slice('--brand='.length);
    } else if (arg === '--engines') {
      parsed.engines = takeNext(i, '--engines');
      i += 1;
    } else if (arg.startsWith('--engines=')) {
      parsed.engines = arg.slice('--engines='.length);
    } else if (arg === '--gl') {
      parsed.gl = takeNext(i, '--gl');
      i += 1;
    } else if (arg.startsWith('--gl=')) {
      parsed.gl = arg.slice('--gl='.length);
    } else if (arg === '--hl') {
      parsed.hl = takeNext(i, '--hl');
      i += 1;
    } else if (arg.startsWith('--hl=')) {
      parsed.hl = arg.slice('--hl='.length);
    } else if (arg === '--device') {
      parsed.device = takeNext(i, '--device');
      i += 1;
    } else if (arg.startsWith('--device=')) {
      parsed.device = arg.slice('--device='.length);
    } else if (arg === '--country') {
      parsed.country = takeNext(i, '--country');
      i += 1;
    } else if (arg.startsWith('--country=')) {
      parsed.country = arg.slice('--country='.length);
    } else if (arg === '--vs') {
      parsed.vs = takeNext(i, '--vs');
      i += 1;
    } else if (arg.startsWith('--vs=')) {
      parsed.vs = arg.slice('--vs='.length);
    } else if (arg === '--mode') {
      parsed.mode = takeNext(i, '--mode');
      i += 1;
    } else if (arg.startsWith('--mode=')) {
      parsed.mode = arg.slice('--mode='.length);
    } else if (arg === '--strategy') {
      parsed.strategy = takeNext(i, '--strategy');
      i += 1;
    } else if (arg.startsWith('--strategy=')) {
      parsed.strategy = arg.slice('--strategy='.length);
    } else if (arg === '--depth') {
      parsed.depth = takeNext(i, '--depth');
      i += 1;
    } else if (arg.startsWith('--depth=')) {
      parsed.depth = arg.slice('--depth='.length);
    } else if (arg === '--limit') {
      parsed.limit = parsePositiveNumber(takeNext(i, '--limit'), '--limit');
      i += 1;
    } else if (arg.startsWith('--limit=')) {
      parsed.limit = parsePositiveNumber(arg.slice('--limit='.length), '--limit');
    } else if (arg === '--max-credits') {
      parsed.maxCredits = parsePositiveNumber(takeNext(i, '--max-credits'), '--max-credits');
      i += 1;
    } else if (arg.startsWith('--max-credits=')) {
      parsed.maxCredits = parsePositiveNumber(
        arg.slice('--max-credits='.length),
        '--max-credits'
      );
    } else if (arg === '--api-key-stdin') {
      parsed.apiKeyStdin = true;
    } else if (arg === '--api-key') {
      parsed.apiKey = takeNext(i, '--api-key');
      i += 1;
    } else if (arg.startsWith('--api-key=')) {
      parsed.apiKey = arg.slice('--api-key='.length);
    } else if (arg === '--url') {
      parsed.apiUrl = takeNext(i, '--url');
      i += 1;
    } else if (arg.startsWith('--url=')) {
      parsed.apiUrl = arg.slice('--url='.length);
    } else if (arg === '--keywords') {
      parsed.keywords = takeNext(i, '--keywords');
      i += 1;
    } else if (arg.startsWith('--keywords=')) {
      parsed.keywords = arg.slice('--keywords='.length);
    } else if (arg === '--prompts') {
      parsed.prompts = takeNext(i, '--prompts');
      i += 1;
    } else if (arg.startsWith('--prompts=')) {
      parsed.prompts = arg.slice('--prompts='.length);
    } else if (arg === '--webhook-url') {
      parsed.webhookUrl = takeNext(i, '--webhook-url');
      i += 1;
    } else if (arg.startsWith('--webhook-url=')) {
      parsed.webhookUrl = arg.slice('--webhook-url='.length);
    } else if (arg === '--interval') {
      parsed.intervalMs = parsePositiveNumber(takeNext(i, '--interval'), '--interval');
      i += 1;
    } else if (arg.startsWith('--interval=')) {
      parsed.intervalMs = parsePositiveNumber(arg.slice('--interval='.length), '--interval');
    } else if (arg === '--timeout') {
      parsed.timeoutMs = parsePositiveNumber(takeNext(i, '--timeout'), '--timeout');
      i += 1;
    } else if (arg.startsWith('--timeout=')) {
      parsed.timeoutMs = parsePositiveNumber(arg.slice('--timeout='.length), '--timeout');
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      parsed.positionals.push(arg);
    }
  }

  return parsed;
}

function splitCsv(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function renderOutput(
  stdout: (chunk: string) => void,
  jsonMode: boolean,
  toolName: string,
  payload: Record<string, unknown>
): void {
  if (jsonMode) {
    stdout(formatJson(payload));
  } else {
    stdout(formatToolResponseText(toolName, payload));
  }
}

export async function runCli(argv: string[], deps: CliDeps = {}): Promise<number> {
  const stdout = deps.stdout ?? ((s: string) => process.stdout.write(s));
  const stderr = deps.stderr ?? ((s: string) => process.stderr.write(s));
  const env = deps.env ?? process.env;

  let flags: ParsedFlags;
  try {
    flags = parseArgs(argv);
  } catch (err) {
    stderr(`parrotrank error: ${err instanceof Error ? err.message : String(err)}\n`);
    return 1;
  }

  const command = flags.positionals[0];
  const args = flags.positionals.slice(1);

  if (!command || (flags.help && !COMMAND_HELP[command])) {
    stdout(COMMAND_HELP.global ?? '');
    return 0;
  }

  if (flags.help && COMMAND_HELP[command]) {
    stdout(COMMAND_HELP[command]);
    return 0;
  }

  try {
    switch (command) {
      case 'login': {
        let resolvedApiKey = flags.apiKey;
        if (flags.apiKeyStdin) {
          if (deps.stdin) {
            resolvedApiKey = (await deps.stdin()).trim();
          } else {
            const chunks: Buffer[] = [];
            for await (const chunk of process.stdin) {
              chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
            }
            resolvedApiKey = Buffer.concat(chunks).toString('utf8').trim();
          }
          if (!resolvedApiKey) {
            throw new Error('--api-key-stdin received an empty API key.');
          }
        }
        const result = resolvedApiKey
          ? await loginWithApiKey(resolvedApiKey, { apiUrl: flags.apiUrl, env })
          : await loginWithOAuth({
              apiUrl: flags.apiUrl,
              env,
              fetchFn: deps.fetchFn,
              openBrowser: deps.openBrowser,
              onAuthorizeUrl: deps.onAuthorizeUrl,
            });
        if (flags.json) {
          stdout(
            formatJson({
              ok: true,
              auth_method: result.credentials.auth_method,
              api_url: result.credentials.api_url,
              credentials_path: result.credentialsPath,
            })
          );
        } else {
          stdout(
            `Authenticated (${result.credentials.auth_method}) with ${result.credentials.api_url}\nSaved credentials (0600) to ${result.credentialsPath}\n`
          );
        }
        return 0;
      }

      case 'audit': {
        const target = args[0];
        if (flags.local || flags.dir) {
          const auditResult = flags.dir
            ? await auditDirectory(flags.dir, { targetQuery: flags.query })
            : target && (target.startsWith('http://') || target.startsWith('https://'))
              ? await auditUrlLocal(target, {
                  targetQuery: flags.query,
                  fetchFn: deps.fetchFn,
                })
              : await auditDirectory(target ?? '.', { targetQuery: flags.query });

          if (flags.json) {
            stdout(formatJson(auditResult));
          } else {
            stdout(formatLocalAuditText(auditResult));
          }
          return 0;
        }

        if (!target) {
          throw new Error('audit requires <target> URL (or pass --local --dir <path> for offline mode).');
        }

        const params: Record<string, unknown> = {
          url: target,
          ...(flags.query ? { target_query: flags.query } : {}),
          ...(flags.refresh ? { force_refresh: true } : {}),
          ...(flags.json ? { format: 'json' } : {}),
        };
        const res = await callParrotRankTool('audit_site_aeo', params, {
          maxCredits: flags.maxCredits,
          fetchFn: deps.fetchFn,
          env,
        });
        renderOutput(stdout, flags.json, 'audit_site_aeo', res);
        return 0;
      }

      case 'serp': {
        const keyword = args.join(' ').trim();
        if (!keyword) throw new Error('serp requires <keyword>.');
        const params: Record<string, unknown> = {
          keyword,
          ...(flags.domain ? { target_domain: flags.domain } : {}),
          ...(flags.gl ? { gl: flags.gl } : {}),
          ...(flags.hl ? { hl: flags.hl } : {}),
          ...(flags.device ? { device: flags.device } : {}),
          ...(flags.aio ? { include_aio: true } : {}),
        };
        const res = await callParrotRankTool('serp_rank_check', params, {
          maxCredits: flags.maxCredits,
          fetchFn: deps.fetchFn,
          env,
        });
        renderOutput(stdout, flags.json, 'serp_rank_check', res);
        return 0;
      }

      case 'aeo': {
        const prompt = args.join(' ').trim();
        if (!prompt) throw new Error('aeo requires <prompt>.');
        if (!flags.domain) throw new Error('aeo requires --domain <domain>.');
        const engines = splitCsv(flags.engines);
        const params: Record<string, unknown> = {
          prompt,
          target_domain: flags.domain,
          ...(flags.brand ? { brand_name: flags.brand } : {}),
          ...(engines.length > 0 ? { engines } : {}),
          ...(flags.country ? { country: flags.country } : {}),
        };
        const res = await callParrotRankTool('ai_citation_check', params, {
          maxCredits: flags.maxCredits,
          fetchFn: deps.fetchFn,
          env,
        });
        renderOutput(stdout, flags.json, 'ai_citation_check', res);
        return 0;
      }

      case 'gap': {
        const targetDomain = args[0] ?? flags.domain;
        if (!targetDomain) throw new Error('gap requires <domain>.');
        const competitors = splitCsv(flags.vs);
        const params: Record<string, unknown> = {
          target_domain: targetDomain,
          mode: flags.mode ?? 'keywords',
          ...(competitors.length > 0 ? { competitors } : {}),
          ...(flags.limit !== undefined ? { limit: flags.limit } : {}),
          ...(flags.query ? { query: flags.query } : {}),
        };
        const res = await callParrotRankTool('competitor_gap', params, {
          maxCredits: flags.maxCredits,
          fetchFn: deps.fetchFn,
          env,
        });
        renderOutput(stdout, flags.json, 'competitor_gap', res);
        return 0;
      }

      case 'job': {
        const jobId = args[0];
        if (!jobId) throw new Error('job requires <job_id>.');
        const res = flags.wait
          ? await waitForJobCompletion(jobId, {
              fetchFn: deps.fetchFn,
              env,
              intervalMs: flags.intervalMs,
              timeoutMs: flags.timeoutMs,
            })
          : await callParrotRankTool(
              'check_job',
              { job_id: jobId },
              { maxCredits: flags.maxCredits, fetchFn: deps.fetchFn, env }
            );
        renderOutput(stdout, flags.json, 'check_job', res);
        return 0;
      }

      case 'speed': {
        const targetUrl = args[0];
        if (!targetUrl) throw new Error('speed requires <url>.');
        const params: Record<string, unknown> = {
          url: targetUrl,
          ...(flags.strategy ? { strategy: flags.strategy } : {}),
          ...(flags.strictLighthouse ? { strict_lighthouse: true } : {}),
        };
        const res = await callParrotRankTool('check_page_speed', params, {
          maxCredits: flags.maxCredits,
          fetchFn: deps.fetchFn,
          env,
        });
        renderOutput(stdout, flags.json, 'check_page_speed', res);
        return 0;
      }

      case 'keywords': {
        if (args.length === 0) throw new Error('keywords requires one or more <seeds...>.');
        const params: Record<string, unknown> = {
          seeds: args,
          ...(flags.mode ? { mode: flags.mode } : {}),
          ...(flags.gl ? { gl: flags.gl } : {}),
          ...(flags.hl ? { hl: flags.hl } : {}),
          ...(flags.limit !== undefined ? { limit: flags.limit } : {}),
          ...(flags.aiVol ? { include_ai_volume: true } : {}),
        };
        const res = await callParrotRankTool('keyword_intel', params, {
          maxCredits: flags.maxCredits,
          fetchFn: deps.fetchFn,
          env,
        });
        renderOutput(stdout, flags.json, 'keyword_intel', res);
        return 0;
      }

      case 'domain': {
        const targetDomain = args[0] ?? flags.domain;
        if (!targetDomain) throw new Error('domain requires <domain>.');
        const params: Record<string, unknown> = {
          domain: targetDomain,
          ...(flags.depth ? { depth: flags.depth } : {}),
        };
        const res = await callParrotRankTool('domain_profile', params, {
          maxCredits: flags.maxCredits,
          fetchFn: deps.fetchFn,
          env,
        });
        renderOutput(stdout, flags.json, 'domain_profile', res);
        return 0;
      }

      case 'extract': {
        const targetUrl = args[0];
        if (!targetUrl) throw new Error('extract requires <url>.');
        const params: Record<string, unknown> = {
          url: targetUrl,
          ...(flags.mode ? { mode: flags.mode } : {}),
        };
        const res = await callParrotRankTool('extract_competitor_page', params, {
          maxCredits: flags.maxCredits,
          fetchFn: deps.fetchFn,
          env,
        });
        renderOutput(stdout, flags.json, 'extract_competitor_page', res);
        return 0;
      }

      case 'track': {
        const action = args[0];
        const domain = args[1] ?? flags.domain;
        if (!action || !['register', 'history', 'run_check'].includes(action)) {
          throw new Error('track requires action <register|history|run_check> and <domain>.');
        }
        if (!domain) {
          throw new Error('track requires <domain>.');
        }
        const keywords = splitCsv(flags.keywords);
        const prompts = splitCsv(flags.prompts);
        const params: Record<string, unknown> = {
          action,
          domain,
          ...(keywords.length > 0 ? { keywords } : {}),
          ...(prompts.length > 0 ? { prompts } : {}),
          ...(flags.watchdog ? { watchdog_enabled: true } : {}),
          ...(flags.webhookUrl ? { webhook_url: flags.webhookUrl } : {}),
        };
        const res = await callParrotRankTool('track_site_state' satisfies McpToolName, params, {
          maxCredits: flags.maxCredits,
          fetchFn: deps.fetchFn,
          env,
        });
        renderOutput(stdout, flags.json, 'track_site_state', res);
        return 0;
      }

      default:
        stderr(`Unknown command: ${command}\n\n${COMMAND_HELP.global ?? ''}`);
        return 1;
    }
  } catch (err) {
    if (err instanceof InsufficientCreditsError) {
      if (flags.json) {
        stdout(
          formatJson({
            error: 'INSUFFICIENT_CREDITS',
            credits_required: err.creditsRequired,
            credits_remaining: err.creditsRemaining,
            checkout_url: err.checkoutUrl,
          })
        );
      } else {
        stderr(
          `Insufficient credits (requires ${err.creditsRequired}, remaining ${err.creditsRemaining}).\nTop up instantly at: ${err.checkoutUrl}\n`
        );
      }
      return 2;
    }

    if (err instanceof MaxCreditsExceededError) {
      if (flags.json) {
        stdout(
          formatJson({
            error: 'MAX_CREDITS_EXCEEDED',
            estimated_credits: err.estimatedCredits,
            max_credits: err.maxCredits,
          })
        );
      } else {
        stderr(`parrotrank: ${err.message}\n`);
      }
      return 2;
    }

    if (err instanceof ParrotRankApiError) {
      if (flags.json) {
        stdout(
          formatJson({
            error: err.code,
            status: err.status,
            message: err.message,
          })
        );
      } else {
        stderr(`parrotrank error (${err.code}): ${err.message}\n`);
      }
      return 1;
    }

    const msg = err instanceof Error ? err.message : String(err);
    if (flags.json) {
      stdout(formatJson({ error: 'CLI_ERROR', message: msg }));
    } else {
      stderr(`parrotrank error: ${msg}\n`);
    }
    return 1;
  }
}

const isEntrypoint =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] !== undefined &&
  (process.argv[1].endsWith('/cli.js') ||
    process.argv[1].endsWith('/cli.ts') ||
    process.argv[1].endsWith('\\cli.js') ||
    process.argv[1].endsWith('\\cli.ts') ||
    process.argv[1].endsWith('/parrotrank'));

if (isEntrypoint) {
  runCli(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err: unknown) => {
      process.stderr.write(`parrotrank error: ${err instanceof Error ? err.message : String(err)}\n`);
      process.exitCode = 1;
    });
}
