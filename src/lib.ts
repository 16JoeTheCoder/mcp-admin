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
  ADMIN_EMAILS?: string;
  SCULTA_HTTP_URL?: string;
}

export interface BranchRow {
  slug: string;
  name: string;
  description: string;
  sort_order: number;
  created_at: string;
}

export interface ConnectorRow {
  id: string;
  name: string;
  kind: 'builtin' | 'remote';
  endpoint_url: string;
  auth_header: string;
  encrypted_token: string | null;
  config_json: string;
  last_status: string | null;
  last_checked_at: string | null;
  cooldown_until?: string | null;
  enabled?: number;
}

export interface SkillRow {
  id: string;
  pack_name: string;
  title: string;
  path: string;
  source_url: string;
  content_md: string;
  byte_size: number;
  enabled?: number;
}

export interface ConnectorConfig {
  label?: string;
  description?: string;
  auth_scheme?: string;
  token_query?: string;
  requires_token?: boolean;
  auth?: 'oauth';
  oauth_blob?: string;
  fallback_url?: string;
  timeout_ms?: number;
  account_id?: string;
  module?: string;
}

export interface McpTool {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
  annotations?: Record<string, unknown>;
}

export interface QuotaInfo {
  used: number;
  limit: number;
  remaining: number;
  period: 'day' | 'week';
  period_key: string;
  label: string;
}

export const BRANCH_ALIASES: Record<string, string> = {
  design: 'web-design',
};

export const SUPER_BRANCH_SLUGS = new Set(['all', 'super']);

export const isSuperBranch = (slug: string) => SUPER_BRANCH_SLUGS.has(slug.trim().toLowerCase());

export const resolveBranchSlug = (slug: string) => BRANCH_ALIASES[slug] || slug;

export const parseConfig = (c: Pick<ConnectorRow, 'config_json'>): ConnectorConfig => {
  try {
    return JSON.parse(c.config_json || '{}');
  } catch {
    return {};
  }
};

export const sanitizePublicConfig = (cfg: ConnectorConfig): Omit<ConnectorConfig, 'oauth_blob'> => {
  const { oauth_blob: _drop, ...rest } = cfg;
  return rest;
};

// ---------- free-tier quota tracking ----------
export const QUOTA_RULES: Record<string, { limit: number; period: 'day' | 'week'; label: string }> = {
  a1: { limit: 30, period: 'week', label: 'wk' },
  '21st': { limit: 2, period: 'day', label: 'day' },
};

export function quotaPeriodKey(period: 'day' | 'week', now = new Date()): string {
  if (period === 'day') {
    return now.toISOString().slice(0, 10);
  }
  // ISO-8601 week key in UTC: YYYY-Www
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export async function recordQuotaCall(env: Env, connectorId: string): Promise<void> {
  const rule = QUOTA_RULES[connectorId];
  if (!rule) return;
  const periodKey = quotaPeriodKey(rule.period);
  await env.DB.prepare(
    `INSERT INTO quota_usage (connector_id, period_key, call_count) VALUES (?, ?, 1)
     ON CONFLICT(connector_id, period_key) DO UPDATE SET call_count = call_count + 1`,
  )
    .bind(connectorId, periodKey)
    .run();
}

export async function getQuotaMap(env: Env, connectorIds: string[]): Promise<Record<string, QuotaInfo>> {
  const tracked = connectorIds.filter((id) => !!QUOTA_RULES[id]);
  if (!tracked.length) return {};
  const entries = tracked.map((id) => ({ id, rule: QUOTA_RULES[id], key: quotaPeriodKey(QUOTA_RULES[id].period) }));
  const keys = [...new Set(entries.map((e) => e.key))];
  const placeholders = keys.map(() => '?').join(',');
  const { results } = await env.DB.prepare(
    `SELECT connector_id, period_key, call_count FROM quota_usage WHERE period_key IN (${placeholders})`,
  )
    .bind(...keys)
    .all<{ connector_id: string; period_key: string; call_count: number }>();
  const map = new Map(results.map((r) => [`${r.connector_id}:${r.period_key}`, r.call_count]));
  const out: Record<string, QuotaInfo> = {};
  for (const e of entries) {
    const used = map.get(`${e.id}:${e.key}`) || 0;
    out[e.id] = {
      used,
      limit: e.rule.limit,
      remaining: Math.max(0, e.rule.limit - used),
      period: e.rule.period,
      period_key: e.key,
      label: e.rule.label,
    };
  }
  return out;
}

// ---------- crypto ----------
export const b64 = (buf: ArrayBuffer | Uint8Array) => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const chunkSize = 0x8000;
  let out = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    let s = '';
    for (let j = 0; j < slice.length; j++) s += String.fromCharCode(slice[j]);
    out += s;
  }
  return btoa(out);
};
export const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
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
