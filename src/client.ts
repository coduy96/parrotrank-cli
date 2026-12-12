import crypto from 'node:crypto';
import { refreshOAuthCredentials } from './auth.js';
import { isTokenExpired, resolveAuthConfig } from './config.js';

export type McpToolName =
  | 'audit_site_aeo'
  | 'check_page_speed'
  | 'serp_rank_check'
  | 'ai_citation_check'
  | 'keyword_intel'
  | 'competitor_gap'
  | 'domain_profile'
  | 'extract_competitor_page'
  | 'track_site_state'
  | 'check_job';

export interface ToolFix {
  priority: 'high' | 'medium' | 'low';
  category: string;
  target: string;
  issue: string;
  recommendation: string;
}

export interface ToolResponsePayload {
  status?: 'pending' | 'running' | 'completed' | 'failed';
  job_id?: string;
  retry_after_seconds?: number;
  next_step?: string;
  credits_charged?: number;
  credits_remaining?: number;
  cached?: boolean;
  fixes?: ToolFix[];
  result?: unknown;
  [key: string]: unknown;
}

export class MaxCreditsExceededError extends Error {
  public readonly estimatedCredits: number;
  public readonly maxCredits: number;

  constructor(estimatedCredits: number, maxCredits: number) {
    super(
      `Estimated cost (${estimatedCredits} credits) exceeds --max-credits limit (${maxCredits} credits). Aborting before network call.`
    );
    this.name = 'MaxCreditsExceededError';
    this.estimatedCredits = estimatedCredits;
    this.maxCredits = maxCredits;
  }
}

export class InsufficientCreditsError extends Error {
  public readonly creditsRequired: number;
  public readonly creditsRemaining: number;
  public readonly checkoutUrl: string;

  constructor(creditsRequired: number, creditsRemaining: number, checkoutUrl: string, message?: string) {
    super(
      message ||
        `Insufficient credits: requires ${creditsRequired}, remaining ${creditsRemaining}. Top up at: ${checkoutUrl}`
    );
    this.name = 'InsufficientCreditsError';
    this.creditsRequired = creditsRequired;
    this.creditsRemaining = creditsRemaining;
    this.checkoutUrl = checkoutUrl;
  }
}

export class ParrotRankApiError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ParrotRankApiError';
    this.status = status;
    this.code = code;
  }
}

export function estimateToolCredits(
  toolName: McpToolName,
  params: Record<string, unknown>
): number {
  switch (toolName) {
    case 'audit_site_aeo':
      return 1;
    case 'check_page_speed':
      return params.strict_lighthouse === true ? 3 : 1;
    case 'serp_rank_check':
      return 1;
    case 'ai_citation_check': {
      const unique = Array.from(
        new Set(
          Array.isArray(params.engines) && params.engines.length > 0
            ? (params.engines as string[])
            : ['chatgpt', 'perplexity', 'google_ai_mode']
        )
      );
      if (unique.length <= 1) {
        const single = unique[0] ?? 'google_ai_mode';
        return single === 'google_ai_mode' ? 1 : 2;
      }
      if (unique.length <= 3) return 4;
      return 5;
    }
    case 'keyword_intel': {
      if (params.include_ai_volume === true) return 14;
      if (params.mode === 'autocomplete') return 1;
      return 8;
    }
    case 'competitor_gap': {
      if (params.mode === 'offsite_discussions') return 1;
      if (params.mode === 'ai_citation_pages') return 45;
      return 8;
    }
    case 'domain_profile': {
      if (params.depth === 'light') return 1;
      if (params.depth === 'full_aeo') return 39;
      return 4;
    }
    case 'extract_competitor_page':
      return 1;
    case 'track_site_state': {
      const action = params.action;
      if (action === 'register' || action === 'history') return 0;
      const keywords = Array.isArray(params.keywords) ? params.keywords.length : 0;
      const prompts = Array.isArray(params.prompts) ? params.prompts.length : 0;
      return 1 + keywords + prompts * 4;
    }
    case 'check_job':
      return 0;
  }
}

export interface CallToolOptions {
  maxCredits?: number;
  idempotencyKey?: string;
  fetchFn?: typeof fetch;
  env?: NodeJS.ProcessEnv;
}

export async function callParrotRankTool(
  toolName: McpToolName,
  params: Record<string, unknown>,
  options: CallToolOptions = {}
): Promise<ToolResponsePayload> {
  const estimatedCredits = estimateToolCredits(toolName, params);
  if (options.maxCredits !== undefined && estimatedCredits > options.maxCredits) {
    throw new MaxCreditsExceededError(estimatedCredits, options.maxCredits);
  }

  const env = options.fetchFn ? options.env ?? process.env : options.env ?? process.env;
  const fetchFn = options.fetchFn ?? globalThis.fetch;
  const resolved = await resolveAuthConfig(env);

  let token = resolved.token;
  let creds = resolved.credentials;

  if (!token) {
    throw new ParrotRankApiError(
      401,
      'NOT_AUTHENTICATED',
      'Not authenticated. Run "parrotrank login" or set PARROTRANK_API_KEY (or use "parrotrank audit --local" for 100% offline checks).'
    );
  }

  if (
    resolved.source === 'credentials' &&
    creds?.auth_method === 'oauth' &&
    isTokenExpired(creds.expires_at) &&
    creds.refresh_token
  ) {
    const refreshed = await refreshOAuthCredentials(creds, { fetchFn, env });
    if (refreshed?.access_token) {
      token = refreshed.access_token;
      creds = refreshed;
    }
  }

  const url = `${resolved.apiUrl}/api/v1/tools/${toolName}`;
  const bodyPayload: Record<string, unknown> = {
    ...params,
    ...(options.maxCredits !== undefined ? { max_credits: options.maxCredits } : {}),
  };

  const idempotencyKey = options.idempotencyKey ?? crypto.randomUUID();

  const makeRequest = async (bearerToken: string): Promise<Response> => {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${bearerToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'Idempotency-Key': idempotencyKey,
    };
    if (options.maxCredits !== undefined) {
      headers['X-Max-Credits'] = String(options.maxCredits);
    }

    return fetchFn(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(bodyPayload),
      signal: AbortSignal.timeout(45_000),
    });
  };

  let res = await makeRequest(token);

  if (
    res.status === 401 &&
    resolved.source === 'credentials' &&
    creds?.auth_method === 'oauth' &&
    creds.refresh_token
  ) {
    const refreshed = await refreshOAuthCredentials(creds, { fetchFn, env });
    if (refreshed?.access_token) {
      token = refreshed.access_token;
      res = await makeRequest(token);
    }
  }

  const text = await res.text();
  let json: Record<string, unknown> = {};
  if (text.trim().length > 0) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = { raw: text };
    }
  }

  if (res.status === 402) {
    const errorCode =
      typeof json.code === 'string'
        ? json.code
        : typeof json.error === 'string'
          ? json.error
          : undefined;
    const hasCheckoutUrl = typeof json.checkout_url === 'string' && json.checkout_url.length > 0;
    if (errorCode === 'INSUFFICIENT_CREDITS' || hasCheckoutUrl) {
      const reqCredits =
        typeof json.credits_required === 'number' ? json.credits_required : estimatedCredits;
      const remCredits = typeof json.credits_remaining === 'number' ? json.credits_remaining : 0;
      const checkoutUrl = hasCheckoutUrl
        ? (json.checkout_url as string)
        : `${resolved.apiUrl}/dashboard?topup=true`;
      const msg = typeof json.message === 'string' ? json.message : undefined;
      throw new InsufficientCreditsError(reqCredits, remCredits, checkoutUrl, msg);
    }
  }

  if (!res.ok) {
    const code =
      typeof json.code === 'string'
        ? json.code
        : typeof json.error === 'string'
          ? json.error
          : `HTTP_${res.status}`;
    const msg =
      typeof json.message === 'string'
        ? json.message
        : typeof json.error === 'string'
          ? json.error
          : `Request failed with HTTP ${res.status}`;
    if (code === 'MAX_CREDITS_EXCEEDED' && options.maxCredits !== undefined) {
      throw new MaxCreditsExceededError(estimatedCredits, options.maxCredits);
    }
    throw new ParrotRankApiError(res.status, code, msg);
  }

  return json as ToolResponsePayload;
}

export async function waitForJobCompletion(
  jobId: string,
  options: {
    fetchFn?: typeof fetch;
    env?: NodeJS.ProcessEnv;
    intervalMs?: number;
    timeoutMs?: number;
  } = {}
): Promise<ToolResponsePayload> {
  const intervalMs = options.intervalMs ?? 3_000;
  const timeoutMs = options.timeoutMs ?? 120_000;
  const startedAt = Date.now();

  while (true) {
    const res = await callParrotRankTool(
      'check_job',
      { job_id: jobId },
      { fetchFn: options.fetchFn, env: options.env }
    );
    if (res.status === 'completed' || res.status === 'failed') {
      return res;
    }
    if (Date.now() - startedAt >= timeoutMs) {
      return res;
    }
    await new Promise<void>((resolve) => setTimeout(resolve, intervalMs));
  }
}
