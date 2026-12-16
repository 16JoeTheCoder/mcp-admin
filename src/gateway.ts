import { origin } from './auth';
import { providerFor } from './connectors';
import { McpTimeoutError } from './mcp-client';
import { DISCOVERY_TIMEOUT_MS, clearCooldown, coerceArgs, cooldownKind, cooldownUntil, normalizeSchema, quotaKind, quotaMessage, resolveTimeout, storedKind, timeoutMessage, tripCooldown, type QuotaKind } from './upstream';
import { isSuperBranch, parseConfig, recordQuotaCall, resolveBranchSlug, type ConnectorRow, type Env, type McpTool, type SkillRow } from './lib';

const SERVER_INFO = { name: 'mcp-hub', version: '2.0.0' };
const SUPPORTED_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const SEP = '__';
const LIST_TOOLS_TIMEOUT_MS = DISCOVERY_TIMEOUT_MS;
const BRANCH_CACHE_TTL_MS = 30_000;

let cachedBranches: { slugs: string[]; expiresAt: number } | null = null;

export interface ResolvedBranches {
  branches: string[];
  isSuper: boolean;
}

export interface AggregatedTool extends McpTool {
  connector: string;
  enabled: boolean;
}

const HUB_TOOLS: McpTool[] = [
  {
    name: 'route_skills',
    description:
      'Route a short task goal to the best matching (6 by default, up to 10) Markdown/grammar skills on this branch without loading every skill description into context. Call load_skill(name) on the returned picks.',
    inputSchema: {
      type: 'object',
      properties: {
        task: { type: 'string', description: 'Short description of what you are building or debugging' },
        limit: { type: 'integer', default: 6, minimum: 1, maximum: 10, description: 'Number of top matching skills to return (default 6)' },
      },
      required: ['task'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'list_skills',
    description:
      'List the Markdown/grammar skills available on this branch. Returns names, packs and one-line summaries only; prefer route_skills(task) first to keep context small.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional substring filter on title/pack/summary' },
        pack: { type: 'string', description: 'Optional pack_name filter' },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'load_skill',
    description: 'Load the full Markdown or grammar content of one skill by name/title (from route_skills or list_skills).',
    inputSchema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
    annotations: { readOnlyHint: true },
  },
];

async function allBranchSlugs(env: Env): Promise<string[]> {
  const now = Date.now();
  if (cachedBranches && cachedBranches.expiresAt > now) return cachedBranches.slugs;
  const { results } = await env.DB.prepare('SELECT slug FROM branches ORDER BY sort_order, created_at').all<{ slug: string }>();
  const slugs = results.map((r) => r.slug);
  cachedBranches = { slugs, expiresAt: now + BRANCH_CACHE_TTL_MS };
  return slugs;
}

export async function branchExists(env: Env, rawBranch: string): Promise<boolean> {
  if (isSuperBranch(rawBranch)) return (await allBranchSlugs(env)).length > 0;
  const slug = resolveBranchSlug(rawBranch);
  return !!(await env.DB.prepare('SELECT 1 FROM branches WHERE slug = ?').bind(slug).first());
}

export async function resolveBranches(env: Env, primaryRaw: string, mixParam?: string | null): Promise<ResolvedBranches | null> {
  const mixParts = (mixParam || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (isSuperBranch(primaryRaw) || mixParts.some(isSuperBranch)) {
    const all = await allBranchSlugs(env);
    return all.length ? { branches: all, isSuper: true } : null;
  }

  const primary = resolveBranchSlug(primaryRaw);
  const rawExtras = mixParts.map(resolveBranchSlug);
  const unique = [primary, ...rawExtras.filter((b) => b !== primary)];
  const placeholders = unique.map(() => '?').join(',');
  const { results } = await env.DB.prepare(`SELECT slug FROM branches WHERE slug IN (${placeholders})`).bind(...unique).all<{ slug: string }>();
  const found = new Set(results.map((r) => r.slug));
  if (!found.has(primary)) return null;
  for (const b of unique) {
    if (!found.has(b)) return null;
  }
  return { branches: unique, isSuper: false };
}

async function overridesFor(env: Env, branches: string[]) {
  const placeholders = branches.map(() => '?').join(',');
  const { results } = await env.DB.prepare(`SELECT branch_slug, tool_name, enabled FROM tool_overrides WHERE branch_slug IN (${placeholders})`)
    .bind(...branches)
    .all<{ branch_slug: string; tool_name: string; enabled: number }>();
  const map = new Map<string, boolean>();
  // Apply secondary branches first, primary branch wins on conflict
  const order = [...branches].reverse();
  for (const b of order) {
    for (const r of results) {
      if (r.branch_slug === b) map.set(r.tool_name, !!r.enabled);
    }
  }
  return map;
}

async function enabledConnectorsFor(env: Env, branches: string[]): Promise<ConnectorRow[]> {
  const placeholders = branches.map(() => '?').join(',');
  const { results } = await env.DB.prepare(
    `SELECT DISTINCT c.id, c.name, c.kind, c.endpoint_url, c.auth_header, c.encrypted_token, c.config_json, c.last_status, c.last_checked_at, 1 AS enabled
     FROM connectors c
     JOIN branch_connectors bc ON bc.connector_id = c.id
     WHERE bc.branch_slug IN (${placeholders}) AND bc.enabled = 1
     ORDER BY c.kind, c.name`,
  )
    .bind(...branches)
    .all<ConnectorRow>();
  return results;
}

const withTimeout = <T>(p: Promise<T>, ms: number, label: string) =>
  Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`${label} timed out`)), ms))]);

function exposeToolName(connectorName: string, toolName: string): string {
  // Built-in sculta exposes sculta_eval, sculta_inspect, sculta_tx, sculta_export directly without double prefix
  if (connectorName === 'sculta' && toolName.startsWith('sculta_')) return toolName;
  return `${connectorName}${SEP}${toolName}`;
}

export async function aggregateTools(env: Env, ctx: ExecutionContext, branches: string[], originUrl?: string) {
  const [connectors, ov] = await Promise.all([enabledConnectorsFor(env, branches), overridesFor(env, branches)]);
  const errors: Record<string, string> = {};
  const lists = await Promise.all(
    connectors.map(async (c) => {
      try {
        const p = await providerFor(env, ctx, c, { origin: originUrl });
        const tools = await withTimeout(p.listTools(), LIST_TOOLS_TIMEOUT_MS, c.name);
        return tools.map((t): AggregatedTool => {
          const name = exposeToolName(c.name, t.name);
          return { ...t, inputSchema: normalizeSchema(t.inputSchema), name, connector: c.name, enabled: ov.get(name) ?? true };
        });
      } catch (e: any) {
        const msg = String(e?.message || e);
        errors[c.name] = msg;
        console.warn(JSON.stringify({ event: 'connector_list_tools_error', connector: c.name, error: msg }));
        return [];
      }
    }),
  );
  const hubTools: AggregatedTool[] = HUB_TOOLS.map((t) => ({ ...t, connector: 'hub', enabled: ov.get(t.name) ?? true }));
  const tools: AggregatedTool[] = [...hubTools, ...lists.flat()];
  return { tools, errors };
}

export const summarize = (md: string) => {
  const fm = md.match(/^---[\s\S]*?\ndescription:\s*["']?(.+?)["']?\s*\n[\s\S]*?---/);
  if (fm) return fm[1].slice(0, 220);
  const body = md.replace(/^---[\s\S]*?---\s*/, '');
  const line = body.split('\n').find((l) => l.trim() && !l.startsWith('#') && !l.startsWith('```'));
  return (line || '').trim().slice(0, 220);
};

async function enabledSkills(env: Env, branches: string[], previewLen = 1400): Promise<SkillRow[]> {
  const placeholders = branches.map(() => '?').join(',');
  const cols =
    previewLen > 0
      ? `DISTINCT s.id, s.pack_name, s.title, s.path, s.source_url, substr(s.content_md, 1, ${previewLen}) AS content_md, s.byte_size`
      : 'DISTINCT s.id, s.pack_name, s.title, s.path, s.source_url, s.content_md, s.byte_size';
  const { results } = await env.DB.prepare(
    `SELECT ${cols}
     FROM skills s
     JOIN branch_skills bs ON bs.skill_id = s.id
     WHERE bs.branch_slug IN (${placeholders}) AND bs.enabled = 1
     ORDER BY s.pack_name, s.title`,
  )
    .bind(...branches)
    .all<SkillRow>();
  return results;
}

async function skillByName(env: Env, branches: string[], name: string): Promise<SkillRow | null> {
  const placeholders = branches.map(() => '?').join(',');
  return env.DB.prepare(
    `SELECT s.*
     FROM skills s
     JOIN branch_skills bs ON bs.skill_id = s.id
     WHERE bs.branch_slug IN (${placeholders}) AND bs.enabled = 1
       AND (s.title = ? OR s.path = ? OR (s.pack_name || '/' || s.title) = ?)
     LIMIT 1`,
  )
    .bind(...branches, name, name, name)
    .first<SkillRow>();
}

// ---------- lightweight skill router (top-K TF/weighted scorer) ----------
const STOP = new Set([
  'a', 'an', 'the', 'to', 'of', 'in', 'on', 'for', 'and', 'or', 'with', 'by', 'as', 'at', 'is', 'are', 'be', 'do', 'my',
  'i', 'we', 'you', 'it', 'this', 'that', 'from', 'into', 'how', 'make', 'build', 'create', 'use', 'using', 'need', 'want',
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9+#.-]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP.has(w));
}

const HEADING_RE = /^#{1,3}\s+.+$/gm;

function countHits(haystack: string, needle: string, max = 5): number {
  let count = 0;
  let pos = 0;
  while (count < max) {
    const idx = haystack.indexOf(needle, pos);
    if (idx === -1) break;
    count++;
    pos = idx + needle.length;
  }
  return count;
}

export function scoreSkills(skills: SkillRow[], task: string, primaryBranch: string, limit: number) {
  const qLower = task.toLowerCase().trim();
  const terms = [...new Set(tokenize(task))];
  if (!skills.length) return [];

  // Document frequency across branch skills for IDF weighting
  const df = new Map<string, number>();
  const docs = skills.map((s) => {
    const summary = summarize(s.content_md);
    const summaryL = summary.toLowerCase();
    const headings = (s.content_md.match(HEADING_RE) || []).join(' ').toLowerCase();
    const titleL = s.title.toLowerCase();
    const packL = s.pack_name.toLowerCase();
    const pathL = s.path.toLowerCase();
    const bodyL = s.content_md.toLowerCase();
    for (const t of terms) {
      if (titleL.includes(t) || packL.includes(t) || pathL.includes(t) || summaryL.includes(t) || headings.includes(t) || bodyL.includes(t)) {
        df.set(t, (df.get(t) || 0) + 1);
      }
    }
    return { s, summary, summaryL, titleL, packL, pathL, headings, bodyL };
  });

  const N = skills.length;
  const scored = docs.map((d) => {
    let score = 0;
    const matched: string[] = [];

    if (qLower && (d.titleL.includes(qLower) || d.packL.includes(qLower))) score += 18;
    if (d.titleL.endsWith('skill') || d.pathL === d.packL || d.pathL.endsWith('/skill.md')) score += 1.5;

    for (const t of terms) {
      const idf = Math.log(1 + N / (1 + (df.get(t) || 0)));
      let hit = false;
      if (d.titleL.includes(t)) {
        score += 8 * idf;
        hit = true;
      }
      if (d.packL.includes(t)) {
        score += 5 * idf;
        hit = true;
      }
      if (d.headings.includes(t) || d.summaryL.includes(t)) {
        score += 4 * idf;
        hit = true;
      }
      const bodyCount = countHits(d.bodyL, t, 5);
      if (bodyCount > 0) {
        score += (1.5 + 0.5 * bodyCount) * idf;
        hit = true;
      }
      if (hit) matched.push(t);
    }

    // Coverage bonus when multiple query terms match
    if (terms.length > 1 && matched.length > 1) {
      score *= 1 + 0.25 * (matched.length / terms.length);
    }

    return {
      name: d.s.title,
      pack_name: d.s.pack_name,
      score: Math.round(score * 100) / 100,
      matched_terms: matched,
      summary: d.summary,
      bytes: d.s.byte_size,
      uri: `skill://${primaryBranch}/${d.s.title}`,
    };
  });

  scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  const positive = scored.filter((x) => x.score > 0);
  return (positive.length ? positive : scored).slice(0, limit);
}

type Rpc = { jsonrpc: '2.0'; id?: string | number | null; method: string; params?: any };
const ok = (id: Rpc['id'], result: unknown) => ({ jsonrpc: '2.0', id, result });
const err = (id: Rpc['id'], code: number, message: string) => ({ jsonrpc: '2.0', id, error: { code, message } });

class RpcFault extends Error {
  constructor(
    public code: number,
    message: string,
  ) {
    super(message);
  }
}

async function callTool(
  env: Env,
  ctx: ExecutionContext,
  resolved: ResolvedBranches,
  name: string,
  args: any,
  meta: { origin: string; sessionId?: string },
) {
  const { branches, isSuper } = resolved;
  const primary = branches[0];
  const branchLabel = isSuper ? 'super (all branches)' : branches.length > 1 ? branches.join(' + ') : primary;

  if (name === 'route_skills' || name === 'list_skills' || name === 'load_skill') {
    const ov = await overridesFor(env, branches);
    if (ov.get(name) === false) throw new RpcFault(-32602, `Tool ${name} is disabled on branch ${branchLabel}`);

    if (name === 'route_skills') {
      const task = String(args?.task || '').trim();
      if (!task) return { content: [{ type: 'text', text: 'route_skills requires a non-empty "task" string.' }], isError: true };
      const limit = Math.min(10, Math.max(1, Number(args?.limit) || 6));
      const skills = await enabledSkills(env, branches, 2000);
      const picks = scoreSkills(skills, task, primary, limit);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                branch: branchLabel,
                task,
                total_branch_skills: skills.length,
                top_matches: picks,
                next_step: 'Call load_skill(name) on the pick(s) you need.',
              },
              null,
              2,
            ),
          },
        ],
      };
    }

    if (name === 'list_skills') {
      const q = String(args?.query || '').toLowerCase();
      const pack = String(args?.pack || args?.category || '').toLowerCase();
      const skills = (await enabledSkills(env, branches, 450))
        .map((s) => ({
          name: s.title,
          pack_name: s.pack_name,
          summary: summarize(s.content_md),
          bytes: s.byte_size,
          uri: `skill://${primary}/${s.title}`,
        }))
        .filter((s) => (!pack || s.pack_name.toLowerCase() === pack) && (!q || `${s.name} ${s.pack_name} ${s.summary}`.toLowerCase().includes(q)));
      return { content: [{ type: 'text', text: JSON.stringify({ count: skills.length, skills }, null, 2) }] };
    }

    const s = await skillByName(env, branches, String(args?.name || ''));
    if (!s) return { content: [{ type: 'text', text: `No skill named "${args?.name}" on branch ${branchLabel}. Call route_skills or list_skills.` }], isError: true };
    return { content: [{ type: 'text', text: s.content_md }] };
  }

  let cname = '';
  let tool = '';
  if (name === 'sculta_eval' || name === 'sculta_inspect' || name === 'sculta_tx' || name === 'sculta_export') {
    cname = 'sculta';
    tool = name;
  } else {
    const i = name.indexOf(SEP);
    if (i < 0) throw new RpcFault(-32602, `Unknown tool ${name}`);
    cname = name.slice(0, i);
    tool = name.slice(i + SEP.length);
  }

  const placeholders = branches.map(() => '?').join(',');
  const [ov, c] = await Promise.all([
    overridesFor(env, branches),
    env.DB.prepare(
      `SELECT c.*
       FROM connectors c
       JOIN branch_connectors bc ON bc.connector_id = c.id
       WHERE bc.branch_slug IN (${placeholders}) AND bc.enabled = 1 AND c.name = ?
       LIMIT 1`,
    )
      .bind(...branches, cname)
      .first<ConnectorRow>(),
  ]);

  if (ov.get(name) === false) throw new RpcFault(-32602, `Tool ${name} is disabled on branch ${branchLabel}`);
  if (!c) throw new RpcFault(-32602, `Connector ${cname} is not enabled on branch ${branchLabel}`);
  return callConnector(env, ctx, c, tool, name, args, meta);
}

const errResult = (text: string) => ({ content: [{ type: 'text', text }], isError: true });

/** One upstream call with cooldown, schema-aware arg coercion, per-tool timeout and quota breaker. Shared by /mcp and /v1/tools. */
export async function callConnector(
  env: Env,
  ctx: ExecutionContext,
  c: ConnectorRow,
  tool: string,
  exposed: string,
  args: any,
  meta: { origin: string; sessionId?: string },
) {
  const label = parseConfig(c).label || c.name;
  const locked = cooldownUntil(c.id, c.cooldown_until);
  if (locked) return errResult(quotaMessage(label, cooldownKind(c.id, c.last_status), locked));
  const cfg = parseConfig(c);
  const ms = resolveTimeout(cfg, tool);
  const tripQuota = (kind: QuotaKind) => {
    const { until, transitioned } = tripCooldown(c.id, kind);
    if (transitioned)
      ctx.waitUntil(
        env.DB.prepare(`UPDATE connectors SET last_status = ?, cooldown_until = ? WHERE id = ?`)
          .bind(`quota_limited:${kind}`, new Date(until).toISOString(), c.id)
          .run()
          .catch(() => {}),
      );
    return errResult(quotaMessage(label, kind, until));
  };
  try {
    const p = await providerFor(env, ctx, c, meta);
    const schema = await p
      .listTools()
      .then((ts) => ts.find((t) => t.name === tool)?.inputSchema as Record<string, unknown> | undefined)
      .catch(() => undefined);
    const result = await p.callTool(tool, coerceArgs(schema, args), ms);
    if (result.isError) {
      const text = String((result.content?.[0] as any)?.text || '');
      const kind = quotaKind(undefined, text);
      if (kind) return tripQuota(kind);
      return result;
    }
    clearCooldown(c.id);
    if (storedKind(c.last_status))
      ctx.waitUntil(env.DB.prepare(`UPDATE connectors SET last_status = 'ok', cooldown_until = NULL WHERE id = ?`).bind(c.id).run().catch(() => {}));
    ctx.waitUntil(recordQuotaCall(env, c.id).catch(() => {}));
    return result;
  } catch (e: any) {
    if (e instanceof McpTimeoutError || e?.name === 'TimeoutError') return errResult(timeoutMessage(exposed, ms));
    const msg = String(e?.message || e);
    const kind = quotaKind(e?.status, msg);
    if (kind) return tripQuota(kind);
    return errResult(`${c.name} error: ${msg}`);
  }
}

async function handleOne(
  env: Env,
  ctx: ExecutionContext,
  resolved: ResolvedBranches,
  m: Rpc,
  meta: { origin: string; sessionId?: string },
) {
  const { branches, isSuper } = resolved;
  const primary = branches[0];
  const label = isSuper ? 'Super MCP (All Branches)' : branches.length > 1 ? branches.join(' + ') : primary;
  const p = m.params || {};
  switch (m.method) {
    case 'initialize': {
      const v = SUPPORTED_VERSIONS.includes(p.protocolVersion) ? p.protocolVersion : SUPPORTED_VERSIONS[0];
      return {
        protocolVersion: v,
        capabilities: { tools: { listChanged: false }, prompts: { listChanged: false }, resources: { listChanged: false, subscribe: false } },
        serverInfo: { ...SERVER_INFO, title: `MCP Hub · ${label}` },
        instructions: isSuper
          ? `Super MCP of Josef's MCP Hub, unifying all ${branches.length} branches (${branches.join(', ')}). Tools are namespaced <connector>__<tool> (Sculta uses sculta_*). Skills are lazy: call route_skills(task) to get the top matching skills (6 by default), then load_skill(name).`
          : `Branch "${label}" of Josef's MCP Hub. Tools are namespaced <connector>__<tool> (Sculta uses sculta_*). Skills are lazy: call route_skills(task) to get the top matching skills (6 by default), then load_skill(name).`,
      };
    }
    case 'ping':
      return {};
    case 'tools/list': {
      const { tools } = await aggregateTools(env, ctx, branches, meta.origin);
      return { tools: tools.filter((t) => t.enabled).map(({ connector, enabled, ...t }) => t) };
    }
    case 'tools/call':
      return callTool(env, ctx, resolved, String(p.name), p.arguments, meta);
    case 'prompts/list': {
      const skills = await enabledSkills(env, branches, 450);
      return { prompts: skills.map((s) => ({ name: s.title, title: s.title, description: summarize(s.content_md) || `${s.pack_name} skill` })) };
    }
    case 'prompts/get': {
      const s = await skillByName(env, branches, String(p.name));
      if (!s) throw new RpcFault(-32602, `Unknown prompt ${p.name}`);
      return { description: summarize(s.content_md), messages: [{ role: 'user', content: { type: 'text', text: s.content_md } }] };
    }
    case 'resources/list': {
      const skills = await enabledSkills(env, branches, 450);
      return {
        resources: skills.map((s) => ({ uri: `skill://${primary}/${s.title}`, name: s.title, description: summarize(s.content_md), mimeType: 'text/markdown' })),
      };
    }
    case 'resources/templates/list':
      return { resourceTemplates: [{ uriTemplate: `skill://${primary}/{name}`, name: 'skill', mimeType: 'text/markdown' }] };
    case 'resources/read': {
      const uri = String(p.uri || '');
      const match = uri.match(/^skill:\/\/([^/]+)\/(.+)$/);
      if (!match) throw new RpcFault(-32602, `Invalid skill resource URI: ${uri}`);
      const uriBranch = resolveBranchSlug(match[1]);
      if (!isSuperBranch(uriBranch) && !branches.includes(uriBranch)) throw new RpcFault(-32602, `Resource ${uri} is outside branch ${label}`);
      const s = await skillByName(env, branches, decodeURIComponent(match[2]));
      if (!s) throw new RpcFault(-32002, `Resource not found: ${uri}`);
      return { contents: [{ uri, mimeType: 'text/markdown', text: s.content_md }] };
    }
    default:
      throw new RpcFault(-32601, `Method not found: ${m.method}`);
  }
}

export async function handleMcp(
  req: Request,
  env: Env,
  ctx: ExecutionContext,
  branchesOrResolved: string[] | ResolvedBranches,
): Promise<Response> {
  const resolved: ResolvedBranches = Array.isArray(branchesOrResolved)
    ? { branches: branchesOrResolved, isSuper: false }
    : branchesOrResolved;
  if (req.method === 'GET') return new Response('SSE stream not offered; use POST.', { status: 405, headers: { allow: 'POST, DELETE' } });
  if (req.method === 'DELETE') return new Response(null, { status: 204 });
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  let body: Rpc | Rpc[];
  try {
    body = await req.json();
  } catch {
    return Response.json(err(null, -32700, 'Parse error'), { status: 400 });
  }
  const meta = {
    origin: origin(env, req),
    sessionId: req.headers.get('mcp-session-id') || undefined,
  };
  const batch = Array.isArray(body) ? body : [body];
  const replies = (
    await Promise.all(
      batch.map(async (m) => {
        if (!m || m.jsonrpc !== '2.0' || typeof m.method !== 'string') return err(m?.id ?? null, -32600, 'Invalid request');
        if (m.id === undefined || m.method.startsWith('notifications/')) return null;
        try {
          return ok(m.id, await handleOne(env, ctx, resolved, m, meta));
        } catch (e: any) {
          return err(m.id, e instanceof RpcFault ? e.code : -32603, String(e?.message || e));
        }
      }),
    )
  ).filter(Boolean);

  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (batch.some((m) => m?.method === 'initialize')) headers['mcp-session-id'] = crypto.randomUUID();
  if (!replies.length) return new Response(null, { status: 202 });
  return new Response(JSON.stringify(Array.isArray(body) ? replies : replies[0]), { headers });
}
