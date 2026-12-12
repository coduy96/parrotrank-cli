import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import http from 'node:http';
import {
  assertSafeCliUrl,
  DEFAULT_API_URL,
  normalizeApiUrl,
  saveCredentials,
  type StoredCredentials,
} from './config.js';

export interface OAuthLoginOptions {
  apiUrl?: string;
  env?: NodeJS.ProcessEnv;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  openBrowser?: boolean;
  onAuthorizeUrl?: (url: string) => void;
}

export interface LoginResult {
  credentialsPath: string;
  credentials: StoredCredentials;
}

interface AuthServerMetadata {
  authorization_endpoint: string;
  token_endpoint: string;
  registration_endpoint: string;
}

interface DcrResponse {
  client_id: string;
}

interface OAuthTokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  token_type?: string;
  scope?: string;
  error?: string;
  error_description?: string;
}

export interface BrowserOpenSpec {
  command: string;
  args: string[];
}

export function generateCodeVerifier(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function computeS256Challenge(codeVerifier: string): string {
  return crypto.createHash('sha256').update(codeVerifier).digest('base64url');
}

function hasUnsafeUrlCharacters(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f) return true;
  }
  return /["'`<>|;]/.test(value);
}

export function validateOAuthEndpointUrl(
  rawUrl: string,
  baseApiUrl: string,
  endpointLabel: string
): string {
  const baseParsed = assertSafeCliUrl(baseApiUrl, { allowQueryOrHash: false });
  const parsed = assertSafeCliUrl(rawUrl, {
    requireHttpsOnly: baseParsed.protocol === 'https:',
    allowQueryOrHash: true,
  });
  const serialized = parsed.toString();
  if (hasUnsafeUrlCharacters(serialized)) {
    throw new Error(`Unsafe characters in OAuth ${endpointLabel}: ${rawUrl}`);
  }
  return serialized;
}

export function getBrowserOpenSpec(
  targetUrl: string,
  platform: NodeJS.Platform = process.platform
): BrowserOpenSpec {
  const parsed = assertSafeCliUrl(targetUrl, { allowQueryOrHash: true });
  const safeUrl = parsed.toString();
  if (hasUnsafeUrlCharacters(safeUrl)) {
    throw new Error(`Refusing to open browser for unsafe URL: ${targetUrl}`);
  }

  if (platform === 'darwin') {
    return { command: 'open', args: [safeUrl] };
  }
  if (platform === 'win32') {
    return { command: 'rundll32', args: ['url.dll,FileProtocolHandler', safeUrl] };
  }
  return { command: 'xdg-open', args: [safeUrl] };
}

function tryOpenBrowser(targetUrl: string): void {
  try {
    const spec = getBrowserOpenSpec(targetUrl);
    const child = spawn(spec.command, spec.args, {
      stdio: 'ignore',
      detached: true,
      shell: false,
    });
    child.unref();
  } catch {
    // Best effort only; CLI always prints URL
  }
}

export async function discoverOAuthEndpoints(
  apiUrl: string,
  fetchFn: typeof fetch
): Promise<AuthServerMetadata> {
  const base = normalizeApiUrl(apiUrl);
  const fallback: AuthServerMetadata = {
    authorization_endpoint: `${base}/oauth/authorize`,
    token_endpoint: `${base}/oauth/token`,
    registration_endpoint: `${base}/oauth/register`,
  };

  let data: Partial<AuthServerMetadata> | null = null;
  try {
    const res = await fetchFn(`${base}/.well-known/oauth-authorization-server`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return fallback;
    data = (await res.json()) as Partial<AuthServerMetadata>;
  } catch {
    return fallback;
  }

  if (!data || typeof data !== 'object') {
    return fallback;
  }

  return {
    authorization_endpoint: validateOAuthEndpointUrl(
      typeof data.authorization_endpoint === 'string' && data.authorization_endpoint.trim()
        ? data.authorization_endpoint
        : fallback.authorization_endpoint,
      base,
      'authorization_endpoint'
    ),
    token_endpoint: validateOAuthEndpointUrl(
      typeof data.token_endpoint === 'string' && data.token_endpoint.trim()
        ? data.token_endpoint
        : fallback.token_endpoint,
      base,
      'token_endpoint'
    ),
    registration_endpoint: validateOAuthEndpointUrl(
      typeof data.registration_endpoint === 'string' && data.registration_endpoint.trim()
        ? data.registration_endpoint
        : fallback.registration_endpoint,
      base,
      'registration_endpoint'
    ),
  };
}

export async function loginWithApiKey(
  apiKey: string,
  options: { apiUrl?: string; env?: NodeJS.ProcessEnv } = {}
): Promise<LoginResult> {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    throw new Error('API key cannot be empty.');
  }
  const apiUrl = normalizeApiUrl(options.apiUrl || options.env?.PARROTRANK_API_URL || DEFAULT_API_URL);
  const credentials: StoredCredentials = {
    auth_method: 'api_key',
    api_url: apiUrl,
    api_key: trimmed,
    updated_at: new Date().toISOString(),
  };
  const credentialsPath = await saveCredentials(credentials, options.env);
  return { credentialsPath, credentials };
}

export async function loginWithOAuth(options: OAuthLoginOptions = {}): Promise<LoginResult> {
  const env = options.env ?? process.env;
  const fetchFn = options.fetchFn ?? globalThis.fetch;
  const apiUrl = normalizeApiUrl(options.apiUrl || env.PARROTRANK_API_URL || DEFAULT_API_URL);
  const timeoutMs = options.timeoutMs ?? 180_000;

  const metadata = await discoverOAuthEndpoints(apiUrl, fetchFn);

  // Register native loopback client via RFC 7591 DCR
  const regRes = await fetchFn(metadata.registration_endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      client_name: 'ParrotRank CLI',
      redirect_uris: ['http://127.0.0.1/callback'],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    }),
    signal: AbortSignal.timeout(15_000),
  });

  if (!regRes.ok) {
    const errText = await regRes.text().catch(() => '');
    throw new Error(`OAuth client registration failed (HTTP ${regRes.status}): ${errText}`);
  }

  const regJson = (await regRes.json()) as DcrResponse;
  if (!regJson.client_id || typeof regJson.client_id !== 'string') {
    throw new Error('OAuth client registration response missing client_id.');
  }

  const codeVerifier = generateCodeVerifier();
  const codeChallenge = computeS256Challenge(codeVerifier);
  const state = crypto.randomBytes(16).toString('hex');

  let resolveCallback!: (value: { code: string }) => void;
  let rejectCallback!: (reason: Error) => void;
  const callbackPromise = new Promise<{ code: string }>((resolve, reject) => {
    resolveCallback = resolve;
    rejectCallback = reject;
  });

  const server = http.createServer((req, res) => {
    try {
      const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
      res.setHeader('X-Content-Type-Options', 'nosniff');

      if (reqUrl.pathname !== '/callback') {
        res.statusCode = 404;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end('Not found');
        return;
      }

      const errorParam = reqUrl.searchParams.get('error');
      if (errorParam) {
        const desc = reqUrl.searchParams.get('error_description') ?? errorParam;
        res.statusCode = 400;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end(`ParrotRank Login Failed: ${desc}\n`);
        rejectCallback(new Error(`OAuth authorization failed: ${desc}`));
        return;
      }

      const code = reqUrl.searchParams.get('code');
      const returnedState = reqUrl.searchParams.get('state');
      if (!code || returnedState !== state) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end('Invalid OAuth state or missing authorization code.\n');
        rejectCallback(new Error('OAuth callback received invalid state or missing authorization code.'));
        return;
      }

      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(
        '<html><body style="font-family:sans-serif;background:#050A08;color:#F4FAF6;padding:32px">' +
          '<h1 style="color:#84EA36">ParrotRank CLI Authenticated</h1>' +
          '<p>Credentials saved locally. You may close this browser tab and return to your terminal.</p>' +
          '</body></html>'
      );
      resolveCallback({ code });
    } catch (err) {
      rejectCallback(err instanceof Error ? err : new Error(String(err)));
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve();
    });
  });

  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    server.close();
    throw new Error('Failed to bind local OAuth callback port.');
  }

  const redirectUri = `http://127.0.0.1:${addr.port}/callback`;
  const authUrl = new URL(metadata.authorization_endpoint);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('client_id', regJson.client_id);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('scope', 'mcp:read mcp:tools');
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('code_challenge', codeChallenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');

  const authorizeUrlString = validateOAuthEndpointUrl(
    authUrl.toString(),
    apiUrl,
    'authorization_endpoint'
  );
  if (options.onAuthorizeUrl) {
    options.onAuthorizeUrl(authorizeUrlString);
  } else {
    process.stdout.write(`Open this URL in your browser to sign in to ParrotRank:\n  ${authorizeUrlString}\n\nWaiting for OAuth callback on ${redirectUri}...\n`);
    if (options.openBrowser !== false) {
      tryOpenBrowser(authorizeUrlString);
    }
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  let code: string;
  try {
    const result = await Promise.race([
      callbackPromise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`OAuth login timed out after ${Math.round(timeoutMs / 1000)}s.`));
        }, timeoutMs);
      }),
    ]);
    code = result.code;
  } finally {
    if (timer) clearTimeout(timer);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  const tokenRes = await fetchFn(metadata.token_endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      client_id: regJson.client_id,
      code_verifier: codeVerifier,
    }),
    signal: AbortSignal.timeout(15_000),
  });

  const tokenJson = (await tokenRes.json().catch(() => ({}))) as Partial<OAuthTokenResponse>;
  if (!tokenRes.ok || !tokenJson.access_token) {
    const desc = tokenJson.error_description || tokenJson.error || `HTTP ${tokenRes.status}`;
    throw new Error(`OAuth token exchange failed: ${desc}`);
  }

  const expiresInSec = typeof tokenJson.expires_in === 'number' ? tokenJson.expires_in : 3600;
  const credentials: StoredCredentials = {
    auth_method: 'oauth',
    api_url: apiUrl,
    access_token: tokenJson.access_token,
    refresh_token: tokenJson.refresh_token,
    client_id: regJson.client_id,
    expires_at: new Date(Date.now() + expiresInSec * 1000).toISOString(),
    updated_at: new Date().toISOString(),
  };

  const credentialsPath = await saveCredentials(credentials, env);
  return { credentialsPath, credentials };
}

export async function refreshOAuthCredentials(
  creds: StoredCredentials,
  options: { fetchFn?: typeof fetch; env?: NodeJS.ProcessEnv } = {}
): Promise<StoredCredentials | null> {
  if (!creds.refresh_token) return null;
  const fetchFn = options.fetchFn ?? globalThis.fetch;
  const base = normalizeApiUrl(creds.api_url);
  const res = await fetchFn(`${base}/oauth/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      grant_type: 'refresh_token',
      refresh_token: creds.refresh_token,
      ...(creds.client_id ? { client_id: creds.client_id } : {}),
    }),
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) return null;
  const json = (await res.json().catch(() => ({}))) as Partial<OAuthTokenResponse>;
  if (!json.access_token) return null;

  const expiresInSec = typeof json.expires_in === 'number' ? json.expires_in : 3600;
  const updated: StoredCredentials = {
    ...creds,
    access_token: json.access_token,
    refresh_token: json.refresh_token ?? creds.refresh_token,
    expires_at: new Date(Date.now() + expiresInSec * 1000).toISOString(),
    updated_at: new Date().toISOString(),
  };
  await saveCredentials(updated, options.env);
  return updated;
}
