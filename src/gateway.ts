import { providerFor } from './connectors';
import type { ConnectorRow, Env, McpTool, SkillRow } from './lib';

const SERVER_INFO = { name: 'mcp-hub', version: '1.0.0' };
const SUPPORTED_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const SEP = '__';

export interface AggregatedTool extends McpTool {
  connector: string;
  enabled: boolean;
}

const HUB_TOOLS: McpTool[] = [
  {
    name: 'list_skills',
    description:
      'List the Markdown skills (design rules, playbooks, references) available on this branch. Returns names and one-line summaries only; call load_skill to read one.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional substring filter on name/category/summary' },
        category: { type: 'string' },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'load_skill',
    description: 'Load the full Markdown content of one skill by name (from list_skills).',
    inputSchema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
    annotations: { readOnlyHint: true },
  },
];

export async function branchExists(env: Env, branch: string) {
  return !!(await env.DB.prepare('SELECT 1 FROM branches WHERE slug = ?').bind(branch).first());
}

async function overrides(env: Env, branch: string) {
  const { results } = await env.DB.prepare('SELECT tool_name, enabled FROM tool_overrides WHERE branch_slug = ?').bind(branch).all<{ tool_name: string; enabled: number }>();
  return new Map(results.map((r) => [r.tool_name, !!r.enabled]));
}

const withTimeout = <T>(p: Promise<T>, ms: number, label: string) =>
  Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`${label} timed out`)), ms))]);

export async function aggregateTools(env: Env, ctx: ExecutionContext, branch: string) {
  const [{ results: connectors }, ov] = await Promise.all([
    env.DB.prepare('SELECT * FROM connectors WHERE branch_slug = ? AND enabled = 1 ORDER BY name').bind(branch).all<ConnectorRow>(),
    overrides(env, branch),
  ]);
  const errors: Record<string, string> = {};
  const lists = await Promise.all(
    connectors.map(async (c) => {
      try {
        const p = await providerFor(env, ctx, c);
        const tools = await withTimeout(p.listTools(), 10000, c.name);
        return tools.map((t) => ({ ...t, name: `${c.name}${SEP}${t.name}`, connector: c.name }));
      } catch (e: any) {
        errors[c.name] = String(e?.message || e);
        return [];
      }
    }),
  );
  const tools: AggregatedTool[] = [...HUB_TOOLS.map((t) => ({ ...t, connector: 'hub' })), ...lists.flat()].map((t) => ({
    ...t,
    enabled: ov.get(t.name) ?? true,
  }));
  return { tools, errors };
}

const summarize = (md: string) => {
  const fm = md.match(/^---[\s\S]*?\ndescription:\s*["']?(.+?)["']?\s*\n[\s\S]*?---/);
  if (fm) return fm[1].slice(0, 220);
  const body = md.replace(/^---[\s\S]*?---\s*/, '');
  const line = body.split('\n').find((l) => l.trim() && !l.startsWith('#') && !l.startsWith('```'));
  return (line || '').trim().slice(0, 220);
};

async function enabledSkills(env: Env, branch: string, withContent = false) {
  const cols = withContent ? '*' : 'id, name, category, source_url, substr(content_md, 1, 1200) AS content_md';
  const { results } = await env.DB.prepare(`SELECT ${cols} FROM skills WHERE branch_slug = ? AND enabled = 1 ORDER BY category, name`).bind(branch).all<SkillRow>();
  return results;
}

async function skillByName(env: Env, branch: string, name: string) {
  return env.DB.prepare('SELECT * FROM skills WHERE branch_slug = ? AND name = ? AND enabled = 1').bind(branch, name).first<SkillRow>();
}

type Rpc = { jsonrpc: '2.0'; id?: string | number | null; method: string; params?: any };
const ok = (id: Rpc['id'], result: unknown) => ({ jsonrpc: '2.0', id, result });
const err = (id: Rpc['id'], code: number, message: string) => ({ jsonrpc: '2.0', id, error: { code, message } });

async function callTool(env: Env, ctx: ExecutionContext, branch: string, name: string, args: any) {
  const ov = await overrides(env, branch);
  if (ov.get(name) === false) throw new RpcFault(-32602, `Tool ${name} is disabled on branch ${branch}`);

  if (name === 'list_skills') {
    const q = String(args?.query || '').toLowerCase();
    const skills = (await enabledSkills(env, branch))
      .map((s) => ({ name: s.name, category: s.category, summary: summarize(s.content_md), uri: `skill://${branch}/${s.name}` }))
      .filter((s) => (!args?.category || s.category === args.category) && (!q || `${s.name} ${s.category} ${s.summary}`.toLowerCase().includes(q)));
    return { content: [{ type: 'text', text: JSON.stringify({ count: skills.length, skills }, null, 2) }] };
  }
  if (name === 'load_skill') {
    const s = await skillByName(env, branch, String(args?.name || ''));
    if (!s) return { content: [{ type: 'text', text: `No skill named "${args?.name}" on branch ${branch}. Call list_skills.` }], isError: true };
    return { content: [{ type: 'text', text: s.content_md }] };
  }

  const i = name.indexOf(SEP);
  if (i < 0) throw new RpcFault(-32602, `Unknown tool ${name}`);
  const cname = name.slice(0, i);
  const tool = name.slice(i + SEP.length);
  const c = await env.DB.prepare('SELECT * FROM connectors WHERE branch_slug = ? AND name = ? AND enabled = 1').bind(branch, cname).first<ConnectorRow>();
  if (!c) throw new RpcFault(-32602, `Connector ${cname} is not enabled on branch ${branch}`);
  try {
    const p = await providerFor(env, ctx, c);
    return await p.callTool(tool, args);
  } catch (e: any) {
    return { content: [{ type: 'text', text: `${cname} error: ${e?.message || e}` }], isError: true };
  }
}

class RpcFault extends Error {
  constructor(public code: number, message: string) {
    super(message);
  }
}

async function handleOne(env: Env, ctx: ExecutionContext, branch: string, m: Rpc) {
  const p = m.params || {};
  switch (m.method) {
    case 'initialize': {
      const v = SUPPORTED_VERSIONS.includes(p.protocolVersion) ? p.protocolVersion : SUPPORTED_VERSIONS[0];
      return {
        protocolVersion: v,
        capabilities: { tools: { listChanged: false }, prompts: { listChanged: false }, resources: { listChanged: false, subscribe: false } },
        serverInfo: { ...SERVER_INFO, title: `MCP Hub · ${branch}` },
        instructions: `Branch "${branch}" of Josef's MCP Hub. Tools are namespaced <connector>__<tool>. Skills are lazy: call list_skills, then load_skill(name) only for the ones you need.`,
      };
    }
    case 'ping':
      return {};
    case 'tools/list': {
      const { tools } = await aggregateTools(env, ctx, branch);
      return { tools: tools.filter((t) => t.enabled).map(({ connector, enabled, ...t }) => t) };
    }
    case 'tools/call':
      return callTool(env, ctx, branch, String(p.name), p.arguments);
    case 'prompts/list': {
      const skills = await enabledSkills(env, branch);
      return { prompts: skills.map((s) => ({ name: s.name, title: s.name, description: summarize(s.content_md) || `${s.category} skill` })) };
    }
    case 'prompts/get': {
      const s = await skillByName(env, branch, String(p.name));
      if (!s) throw new RpcFault(-32602, `Unknown prompt ${p.name}`);
      return { description: summarize(s.content_md), messages: [{ role: 'user', content: { type: 'text', text: s.content_md } }] };
    }
    case 'resources/list': {
      const skills = await enabledSkills(env, branch);
      return {
        resources: skills.map((s) => ({ uri: `skill://${branch}/${s.name}`, name: s.name, description: summarize(s.content_md), mimeType: 'text/markdown' })),
      };
    }
    case 'resources/templates/list':
      return { resourceTemplates: [{ uriTemplate: `skill://${branch}/{name}`, name: 'skill', mimeType: 'text/markdown' }] };
    case 'resources/read': {
      const uri = String(p.uri || '');
      const prefix = `skill://${branch}/`;
      if (!uri.startsWith(prefix)) throw new RpcFault(-32602, `Resource ${uri} is outside branch ${branch}`);
      const s = await skillByName(env, branch, decodeURIComponent(uri.slice(prefix.length)));
      if (!s) throw new RpcFault(-32002, `Resource not found: ${uri}`);
      return { contents: [{ uri, mimeType: 'text/markdown', text: s.content_md }] };
    }
    default:
      throw new RpcFault(-32601, `Method not found: ${m.method}`);
  }
}

export async function handleMcp(req: Request, env: Env, ctx: ExecutionContext, branch: string): Promise<Response> {
  if (req.method === 'GET') return new Response('SSE stream not offered; use POST.', { status: 405, headers: { allow: 'POST, DELETE' } });
  if (req.method === 'DELETE') return new Response(null, { status: 204 });
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  let body: Rpc | Rpc[];
  try {
    body = await req.json();
  } catch {
    return Response.json(err(null, -32700, 'Parse error'), { status: 400 });
  }
  const batch = Array.isArray(body) ? body : [body];
  const replies = (
    await Promise.all(
      batch.map(async (m) => {
        if (!m || m.jsonrpc !== '2.0' || typeof m.method !== 'string') return err(m?.id ?? null, -32600, 'Invalid request');
        if (m.id === undefined || m.method.startsWith('notifications/')) return null;
        try {
          return ok(m.id, await handleOne(env, ctx, branch, m));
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
