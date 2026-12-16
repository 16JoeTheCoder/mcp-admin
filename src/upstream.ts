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
// Three kinds of limit, each with its own lockout:
//  daily - Cloudflare Browser Run's daily browser time (Workers Free: 10 min/day). Locked until 00:00 UTC.
//  burst - Browser Run refused a NEW browser (3 at once, 1 new per 20 s on Free). Locked for 60 s.
//  quota - any other upstream quota or rate limit. Locked for 10 min.
export type QuotaKind = 'daily' | 'burst' | 'quota';
const QUOTA_RE = /(weekly free limit reached|rate limit exceeded|quota exceeded|call limit reached|too many requests)/i;
const DAILY_RE = /(time limit exceeded|browser time limit)/i;
const BURST_RE = /unable to create new browser/i;
const LOCK_MS: Record<Exclude<QuotaKind, 'daily'>, number> = { burst: 60_000, quota: 10 * 60_000 };
const cooldowns = new Map<string, { until: number; kind: QuotaKind }>(); // in-memory, no hot-path writes

/** Returns the kind of limit a failure signals, or null when it is not a limit. */
export function quotaKind(status: number | undefined, text: string): QuotaKind | null {
  if (DAILY_RE.test(text)) return 'daily';
  if (BURST_RE.test(text) && (status === 429 || /code: 429/.test(text))) return 'burst';
  return status === 429 || /code: 429/.test(text) || QUOTA_RE.test(text) ? 'quota' : null;
}
export const isQuotaSignal = (status: number | undefined, text: string) => quotaKind(status, text) !== null;

/** Next 00:00 UTC, when Browser Run's daily allowance resets. */
export const nextUtcMidnight = (now = Date.now()) => {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
};

/** Kind stored in connectors.last_status as "quota_limited" or "quota_limited:<kind>". */
export const storedKind = (lastStatus?: string | null): QuotaKind | null =>
  lastStatus?.startsWith('quota_limited') ? ((lastStatus.split(':')[1] as QuotaKind) || 'quota') : null;

export function cooldownUntil(id: string, persisted?: string | null): number {
  const mem = cooldowns.get(id)?.until || 0;
  const db = persisted ? Date.parse(persisted) || 0 : 0;
  const until = Math.max(mem, db);
  return until > Date.now() ? until : 0;
}

export const cooldownKind = (id: string, lastStatus?: string | null): QuotaKind => cooldowns.get(id)?.kind || storedKind(lastStatus) || 'quota';

/** Marks a connector as locked. transitioned is true only on a state change (so D1 is written once). */
export function tripCooldown(id: string, kind: QuotaKind = 'quota'): { until: number; transitioned: boolean } {
  const now = Date.now();
  const prev = cooldowns.get(id);
  const was = !!prev && prev.until > now && prev.kind === kind;
  const until = kind === 'daily' ? nextUtcMidnight(now) : now + LOCK_MS[kind];
  cooldowns.set(id, { until, kind });
  return { until, transitioned: !was };
}

export const clearCooldown = (id: string) => cooldowns.delete(id);

const fmtWait = (until: number) => {
  const mins = Math.max(1, Math.round((until - Date.now()) / 60_000));
  return mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins} min`;
};

export function quotaMessage(label: string, kind: QuotaKind = 'quota', until = 0) {
  if (kind === 'daily')
    return `"${label}" used up today's Cloudflare Browser Run time (Workers Free plan: 10 browser-minutes a day). ` +
      `It resets at 00:00 UTC${until ? `, in ${fmtWait(until)}` : ''}. Until then use a local browser tool with no daily cap ` +
      `(Chrome DevTools MCP or agent-browser, see Admin -> Local tools), or attach your own Browser Run token via the Cloudflare Browser Run module.`;
  if (kind === 'burst')
    return `Cloudflare Browser Run refused a new browser for "${label}" (Free plan: 3 browsers at once, 1 new browser every 20 s). ` +
      `Try again in about a minute, and call browser_close when you are done so the browser is freed.`;
  return `Quota reached on "${label}"${until ? ` (retry in ${fmtWait(until)})` : ''}. Disable this module or attach your own higher-tier API key in ModuSkill Admin -> Modules.`;
}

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
