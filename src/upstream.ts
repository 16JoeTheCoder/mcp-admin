// Upstream MCP hygiene: timeouts, schema pass-through, argument coercion, quota circuit breaker, SSRF guard.
import type { ConnectorConfig } from './lib';

// ---------- tiered timeouts ----------
export const DISCOVERY_TIMEOUT_MS = 10_000;
const SLOW_TOOL = /(assistant|batch|scraper|crawl|deep|research|analyze)/i;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Per-call timeout: connector config `timeout_ms` (default 30s, 5..60s); slow tool names get at least 45s. */
export function resolveTimeout(cfg: Pick<ConnectorConfig, 'timeout_ms'>, toolName: string): number {
  let ms = clamp(Number(cfg.timeout_ms) || 30_000, 5_000, 60_000);
  if (SLOW_TOOL.test(toolName)) ms = Math.max(ms, 45_000);
  return ms;
}

export const timeoutMessage = (exposed: string, ms: number) =>
  `Upstream tool "${exposed}" timed out after ${ms}ms. Retry with narrower input or increase connector timeout_ms in Dashboard.`;

// ---------- schema pass-through ----------
/** Keep upstream JSON Schema intact (anyOf/oneOf/allOf/$defs/$ref); only add a top-level type when it is missing. */
export function normalizeSchema(schema: unknown): Record<string, unknown> {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return { type: 'object', properties: {} };
  const s = schema as Record<string, unknown>;
  return s.type ? s : { type: 'object', ...s };
}

const wantsStructured = (prop: any): boolean => {
  if (!prop || typeof prop !== 'object') return false;
  const types = ([] as unknown[]).concat(prop.type ?? []);
  if (types.includes('string')) return false;
  if (types.some((t) => t === 'object' || t === 'array')) return true;
  const alts = [prop.anyOf, prop.oneOf, prop.allOf].filter(Array.isArray).flat();
  if (alts.length) return !alts.some((a: any) => a?.type === 'string') && alts.some((a: any) => a?.type === 'object' || a?.type === 'array' || a?.properties || a?.$ref);
  return !!(prop.properties || prop.items || prop.$ref);
};

/**
 * Arguments go upstream as native JSON. If a client sent a nested object as a JSON string
 * (e.g. filter: "{\"name\":...}") and the schema expects an object/array/union, parse it once.
 */
export function coerceArgs(schema: Record<string, unknown> | undefined, args: unknown): unknown {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return args ?? {};
  const props = (schema?.properties || {}) as Record<string, unknown>;
  let out: Record<string, unknown> | null = null;
  for (const [k, v] of Object.entries(args)) {
    if (typeof v !== 'string' || !/^\s*[{[]/.test(v) || !wantsStructured(props[k])) continue;
    try {
      const parsed = JSON.parse(v);
      (out ??= { ...(args as Record<string, unknown>) })[k] = parsed;
    } catch {}
  }
  return out ?? args;
}

// ---------- quota circuit breaker ----------
const QUOTA_RE = /(weekly free limit reached|rate limit exceeded|quota exceeded|call limit reached|too many requests)/i;
const COOLDOWN_MS = 10 * 60_000;
const cooldowns = new Map<string, number>(); // connector id -> until (ms); in-memory, no hot-path writes

export const isQuotaSignal = (status: number | undefined, text: string) => status === 429 || QUOTA_RE.test(text);

export function cooldownUntil(id: string, persisted?: string | null): number {
  const mem = cooldowns.get(id) || 0;
  const db = persisted ? Date.parse(persisted) || 0 : 0;
  const until = Math.max(mem, db);
  return until > Date.now() ? until : 0;
}

/** Marks a connector as cooling down. Returns true only on a state transition (so D1 is written once). */
export function tripCooldown(id: string): { until: number; transitioned: boolean } {
  const now = Date.now();
  const was = (cooldowns.get(id) || 0) > now;
  const until = now + COOLDOWN_MS;
  cooldowns.set(id, until);
  return { until, transitioned: !was };
}

export const clearCooldown = (id: string) => cooldowns.delete(id);

export const quotaMessage = (label: string) =>
  `Quota reached on "${label}". Disable this module or attach your own higher-tier API key in ModuSkill Dashboard -> Modules.`;

// ---------- SSRF guard for user-supplied endpoints ----------
const PRIVATE_V4 = [/^0\./, /^10\./, /^127\./, /^169\.254\./, /^172\.(1[6-9]|2\d|3[01])\./, /^192\.168\./, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./];

/** Returns an error string when the URL must not be fetched by the Worker, else null. */
export function unsafeUrlReason(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw.replace(/\{\{[A-Z_]+\}\}/g, 'x'));
  } catch {
    return 'Not a valid URL';
  }
  if (u.protocol !== 'https:') return 'Endpoint must use https://';
  if (u.username || u.password) return 'Credentials in the URL are not allowed';
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return 'Private host';
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h) && PRIVATE_V4.some((r) => r.test(h))) return 'Private or link-local address';
  if (h.includes(':') && (h === '::1' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80') || h.startsWith('::ffff:'))) return 'Private IPv6 address';
  if (/^\d+$/.test(h) || /^0x/i.test(h)) return 'Numeric host not allowed';
  return null;
}
