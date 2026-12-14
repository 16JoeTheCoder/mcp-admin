export interface Env {
  DB: D1Database;
  MCP_KV: KVNamespace;
  BROWSER: Fetcher;
  MCP_OBJECT: DurableObjectNamespace;
  HUB_BEARER_TOKEN: string;
  ENCRYPTION_KEY: string;
  ADMIN_PASSWORD: string;
  GITHUB_TOKEN?: string;
  PUBLIC_ORIGIN: string;
  ACCESS_TEAM_DOMAIN: string;
  ACCESS_AUD: string;
}

export interface ConnectorRow {
  id: string;
  branch_slug: string;
  name: string;
  kind: 'builtin' | 'remote';
  endpoint_url: string;
  auth_header: string;
  encrypted_token: string | null;
  config_json: string;
  enabled: number;
  last_status: string | null;
  last_checked_at: string | null;
}

export interface SkillRow {
  id: string;
  branch_slug: string;
  name: string;
  category: string;
  source_url: string;
  content_md: string;
  enabled: number;
}

export interface ConnectorConfig {
  label?: string;
  description?: string;
  auth_scheme?: string;
  token_query?: string;
  requires_token?: boolean;
}

export interface McpTool {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
  annotations?: Record<string, unknown>;
}

export const parseConfig = (c: ConnectorRow): ConnectorConfig => {
  try {
    return JSON.parse(c.config_json || '{}');
  } catch {
    return {};
  }
};

// ---------- crypto ----------
const b64 = (buf: ArrayBuffer | Uint8Array) => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
};
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const b64url = (buf: ArrayBuffer | Uint8Array) => b64(buf).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

let aesKey: CryptoKey | null = null;
let hmacKey: CryptoKey | null = null;

async function getAesKey(env: Env) {
  if (!aesKey) {
    const raw = unb64(env.ENCRYPTION_KEY);
    if (raw.length !== 32) throw new Error('ENCRYPTION_KEY must be 32 bytes base64');
    aesKey = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  }
  return aesKey;
}

export async function encrypt(env: Env, plain: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await getAesKey(env), new TextEncoder().encode(plain));
  return `v1.${b64(iv)}.${b64(ct)}`;
}

export async function decrypt(env: Env, blob: string | null): Promise<string | null> {
  if (!blob) return null;
  const [v, iv, ct] = blob.split('.');
  if (v !== 'v1' || !iv || !ct) return null;
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await getAesKey(env), unb64(ct));
  return new TextDecoder().decode(pt);
}

async function getHmacKey(env: Env) {
  if (!hmacKey) {
    const material = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('session:' + env.ENCRYPTION_KEY));
    hmacKey = await crypto.subtle.importKey('raw', material, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  }
  return hmacKey;
}

export async function sign(env: Env, payload: string) {
  const sig = await crypto.subtle.sign('HMAC', await getHmacKey(env), new TextEncoder().encode(payload));
  return `${payload}.${b64url(sig)}`;
}

export async function verifySigned(env: Env, token: string): Promise<string | null> {
  const i = token.lastIndexOf('.');
  if (i < 0) return null;
  const payload = token.slice(0, i);
  const expected = await sign(env, payload);
  return timingSafeEqual(expected, token) ? payload : null;
}

export function timingSafeEqual(a: string, b: string) {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  if (ea.length !== eb.length) return false;
  let diff = 0;
  for (let i = 0; i < ea.length; i++) diff |= ea[i] ^ eb[i];
  return diff === 0;
}

export const randomToken = (bytes = 32) => b64url(crypto.getRandomValues(new Uint8Array(bytes)));

export async function sha256b64url(s: string) {
  return b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
}

export const mask = (t: string | null) => (t ? `${t.slice(0, 4)}${'•'.repeat(8)}${t.slice(-4)}` : null);
