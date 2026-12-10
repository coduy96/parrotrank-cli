import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_API_URL = 'https://parrotrank.com';

export interface StoredCredentials {
  auth_method: 'api_key' | 'oauth';
  api_url: string;
  api_key?: string;
  access_token?: string;
  refresh_token?: string;
  client_id?: string;
  expires_at?: string;
  updated_at: string;
}

export interface ResolvedAuthConfig {
  apiUrl: string;
  token: string | null;
  source: 'env' | 'credentials' | 'none';
  credentials: StoredCredentials | null;
}

export function normalizeApiUrl(url: string | undefined): string {
  const trimmed = (url ?? '').trim();
  if (!trimmed) return DEFAULT_API_URL;
  return trimmed.replace(/\/+$/, '');
}

export function getConfigDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env.PARROTRANK_CONFIG_DIR && env.PARROTRANK_CONFIG_DIR.trim().length > 0) {
    return env.PARROTRANK_CONFIG_DIR.trim();
  }
  const xdg = env.XDG_CONFIG_HOME?.trim();
  if (xdg) {
    return path.join(xdg, 'parrotrank');
  }
  return path.join(os.homedir(), '.config', 'parrotrank');
}

export function getCredentialsPath(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getConfigDir(env), 'credentials.json');
}

export async function loadCredentials(
  env: NodeJS.ProcessEnv = process.env
): Promise<StoredCredentials | null> {
  const credPath = getCredentialsPath(env);
  try {
    const raw = await fs.readFile(credPath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredCredentials>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.auth_method !== 'api_key' && parsed.auth_method !== 'oauth') return null;
    return {
      auth_method: parsed.auth_method,
      api_url: normalizeApiUrl(parsed.api_url),
      api_key: typeof parsed.api_key === 'string' ? parsed.api_key : undefined,
      access_token: typeof parsed.access_token === 'string' ? parsed.access_token : undefined,
      refresh_token: typeof parsed.refresh_token === 'string' ? parsed.refresh_token : undefined,
      client_id: typeof parsed.client_id === 'string' ? parsed.client_id : undefined,
      expires_at: typeof parsed.expires_at === 'string' ? parsed.expires_at : undefined,
      updated_at: typeof parsed.updated_at === 'string' ? parsed.updated_at : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export async function saveCredentials(
  creds: StoredCredentials,
  env: NodeJS.ProcessEnv = process.env
): Promise<string> {
  const configDir = getConfigDir(env);
  const credPath = path.join(configDir, 'credentials.json');
  await fs.mkdir(configDir, { recursive: true, mode: 0o700 });
  const normalized: StoredCredentials = {
    ...creds,
    api_url: normalizeApiUrl(creds.api_url),
    updated_at: creds.updated_at || new Date().toISOString(),
  };
  await fs.writeFile(credPath, `${JSON.stringify(normalized, null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  });
  await fs.chmod(credPath, 0o600);
  return credPath;
}

export async function resolveAuthConfig(
  env: NodeJS.ProcessEnv = process.env
): Promise<ResolvedAuthConfig> {
  const creds = await loadCredentials(env);
  const envUrl = env.PARROTRANK_API_URL?.trim();
  const apiUrl = normalizeApiUrl(envUrl || creds?.api_url || DEFAULT_API_URL);

  const envKey = env.PARROTRANK_API_KEY?.trim();
  if (envKey) {
    return {
      apiUrl,
      token: envKey,
      source: 'env',
      credentials: creds,
    };
  }

  const credToken =
    creds?.auth_method === 'api_key' ? creds.api_key : creds?.access_token;
  if (credToken && credToken.trim().length > 0) {
    return {
      apiUrl,
      token: credToken.trim(),
      source: 'credentials',
      credentials: creds,
    };
  }

  return {
    apiUrl,
    token: null,
    source: 'none',
    credentials: creds,
  };
}

export function isTokenExpired(expiresAt: string | undefined, skewMs = 30_000): boolean {
  if (!expiresAt) return false;
  const ts = Date.parse(expiresAt);
  if (Number.isNaN(ts)) return false;
  return ts - skewMs <= Date.now();
}
