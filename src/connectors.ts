import { env as globalEnv } from 'cloudflare:workers';
import { createMcpAgent } from '@cloudflare/playwright-mcp';
import { McpHttpClient, McpRpcError } from './mcp-client';
import { decrypt, parseConfig, type ConnectorRow, type Env, type McpTool } from './lib';

export const PlaywrightMCP = createMcpAgent((globalEnv as unknown as Env).BROWSER as any);

type CallResult = { content: Array<Record<string, unknown>>; isError?: boolean; [k: string]: unknown };

export interface Provider {
  listTools(): Promise<McpTool[]>;
  callTool(name: string, args: any): Promise<CallResult>;
}

const text = (t: string, isError = false): CallResult => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError } : {}) });
const json = (v: unknown) => text(JSON.stringify(v, null, 2));

async function getJson(url: string, init?: RequestInit) {
  const r = await fetch(url, { ...init, headers: { 'user-agent': 'mcp-hub/1.0', accept: 'application/json', ...(init?.headers || {}) } });
  if (!r.ok) throw new Error(`${url} → HTTP ${r.status}`);
  return r.json<any>();
}

// ---------------- built-in adapters ----------------
const SHADCN = 'https://ui.shadcn.com/r';
const shadcnProvider = (): Provider => ({
  async listTools() {
    return [
      {
        name: 'list_components',
        description: 'List shadcn/ui registry items (components, blocks, hooks). Optional substring filter and type filter.',
        inputSchema: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Substring to match against item names' },
            type: { type: 'string', description: 'Registry type, e.g. registry:ui, registry:block, registry:hook' },
          },
        },
      },
      {
        name: 'get_component',
        description: 'Fetch a shadcn/ui registry item: dependencies, registry deps and full source code of each file.',
        inputSchema: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Item name, e.g. button, dialog, sidebar-07' },
            style: { type: 'string', description: 'Registry style (default new-york-v4)' },
          },
          required: ['name'],
        },
      },
    ];
  },
  async callTool(name, args) {
    if (name === 'list_components') {
      const idx: any[] = await getJson(`${SHADCN}/index.json`);
      const q = String(args?.query || '').toLowerCase();
      const items = idx
        .filter((i) => (!q || i.name.includes(q)) && (!args?.type || i.type === args.type))
        .map((i) => ({ name: i.name, type: i.type, dependencies: i.dependencies, registryDependencies: i.registryDependencies }));
      return json({ count: items.length, items });
    }
    if (name === 'get_component') {
      const style = args?.style || 'new-york-v4';
      const item = await getJson(`${SHADCN}/styles/${encodeURIComponent(style)}/${encodeURIComponent(String(args.name))}.json`);
      return json(item);
    }
    return text(`Unknown tool ${name}`, true);
  },
});

const MAGIC = 'https://magicui.design/r';
const magicProvider = (): Provider => ({
  async listTools() {
    return [
      {
        name: 'search_components',
        description: 'Search Magic UI animated components by name, title or description. Empty query lists everything.',
        inputSchema: { type: 'object', properties: { query: { type: 'string' }, limit: { type: 'number', default: 30 } } },
      },
      {
        name: 'get_component',
        description: 'Fetch a Magic UI component: dependencies, CSS vars and full source code.',
        inputSchema: { type: 'object', properties: { name: { type: 'string', description: 'e.g. marquee, animated-beam' } }, required: ['name'] },
      },
    ];
  },
  async callTool(name, args) {
    if (name === 'search_components') {
      const reg = await getJson(`${MAGIC}/registry.json`);
      const q = String(args?.query || '').toLowerCase();
      const items = (reg.items || [])
        .filter((i: any) => !q || [i.name, i.title, i.description].some((f) => String(f || '').toLowerCase().includes(q)))
        .slice(0, Number(args?.limit) || 30)
        .map((i: any) => ({ name: i.name, type: i.type, title: i.title, description: i.description, dependencies: i.dependencies }));
      return json({ count: items.length, items });
    }
    if (name === 'get_component') {
      return json(await getJson(`${MAGIC}/${encodeURIComponent(String(args.name))}.json`));
    }
    return text(`Unknown tool ${name}`, true);
  },
});

const unsplashProvider = (token: string | null): Provider => ({
  async listTools() {
    return [
      {
        name: 'search_photos',
        description: 'Search Unsplash photos. Returns ids, descriptions, image URLs (raw/regular/small), photographer credit and links.',
        inputSchema: {
          type: 'object',
          properties: {
            query: { type: 'string' },
            page: { type: 'number', default: 1 },
            per_page: { type: 'number', default: 10, maximum: 30 },
            orientation: { type: 'string', enum: ['landscape', 'portrait', 'squarish'] },
            color: { type: 'string', description: 'black_and_white, black, white, yellow, orange, red, purple, magenta, green, teal, blue' },
          },
          required: ['query'],
        },
      },
    ];
  },
  async callTool(name, args) {
    if (name !== 'search_photos') return text(`Unknown tool ${name}`, true);
    if (!token) return text('Unsplash Access Key not configured. Save it in /admin → Unsplash.', true);
    const u = new URL('https://api.unsplash.com/search/photos');
    u.searchParams.set('query', String(args.query));
    u.searchParams.set('page', String(args.page || 1));
    u.searchParams.set('per_page', String(Math.min(Number(args.per_page) || 10, 30)));
    if (args.orientation) u.searchParams.set('orientation', args.orientation);
    if (args.color) u.searchParams.set('color', args.color);
    const data = await getJson(u.toString(), { headers: { Authorization: `Client-ID ${token}`, 'Accept-Version': 'v1' } });
    return json({
      total: data.total,
      results: (data.results || []).map((p: any) => ({
        id: p.id,
        description: p.description || p.alt_description,
        width: p.width,
        height: p.height,
        color: p.color,
        urls: { raw: p.urls?.raw, regular: p.urls?.regular, small: p.urls?.small },
        author: p.user?.name,
        author_url: p.user?.links?.html,
        link: p.links?.html,
        download_location: p.links?.download_location,
      })),
    });
  },
});

// ---------------- MCP-backed providers (playwright DO + remote HTTP) ----------------
function mcpProvider(
  env: Env,
  cacheKey: string,
  makeClient: () => McpHttpClient,
  toolsTtl: number,
): Provider {
  const sessKey = `sess:${cacheKey}`;
  return {
    async listTools() {
      const cached = await env.MCP_KV.get<McpTool[]>(`tools:${cacheKey}`, 'json');
      if (cached) return cached;
      const client = makeClient();
      await client.initialize();
      const tools = await client.listTools();
      await env.MCP_KV.put(`tools:${cacheKey}`, JSON.stringify(tools), { expirationTtl: toolsTtl });
      if (client.sessionId) await env.MCP_KV.put(sessKey, JSON.stringify({ id: client.sessionId, v: client.protocolVersion }), { expirationTtl: 3600 });
      return tools;
    },
    async callTool(name, args) {
      const saved = await env.MCP_KV.get<{ id: string; v: string }>(sessKey, 'json');
      const run = async (fresh: boolean) => {
        const client = makeClient();
        if (!fresh && saved) {
          client.sessionId = saved.id;
          client.protocolVersion = saved.v;
        } else {
          await client.initialize();
          if (client.sessionId) await env.MCP_KV.put(sessKey, JSON.stringify({ id: client.sessionId, v: client.protocolVersion }), { expirationTtl: 3600 });
        }
        return (await client.callTool(name, args)) as CallResult;
      };
      try {
        return await run(false);
      } catch (e) {
        if (saved && e instanceof McpRpcError) return await run(true);
        throw e;
      }
    },
  };
}

export async function remoteClientFor(env: Env, c: ConnectorRow, timeoutMs = 15000) {
  const cfg = parseConfig(c);
  const token = await decrypt(env, c.encrypted_token).catch(() => null);
  let url = c.endpoint_url;
  const headers: Record<string, string> = { 'user-agent': 'mcp-hub/1.0' };
  if (token) {
    if (cfg.token_query) {
      const u = new URL(url);
      u.searchParams.set(cfg.token_query, token);
      url = u.toString();
    } else {
      const scheme = cfg.auth_scheme ?? 'Bearer';
      headers[c.auth_header || 'Authorization'] = scheme ? `${scheme} ${token}` : token;
    }
  }
  return () => new McpHttpClient(url, headers, (r) => fetch(r), timeoutMs);
}

export function playwrightClient(env: Env, ctx: ExecutionContext, timeoutMs = 60000) {
  const handler = PlaywrightMCP.serve('/pw') as any;
  return () => new McpHttpClient('https://internal.hub/pw', {}, (r) => handler.fetch(r, env, ctx), timeoutMs);
}

export async function providerFor(env: Env, ctx: ExecutionContext, c: ConnectorRow): Promise<Provider> {
  if (c.kind === 'builtin') {
    switch (c.name) {
      case 'shadcn':
        return shadcnProvider();
      case 'magicui':
        return magicProvider();
      case 'unsplash':
        return unsplashProvider(await decrypt(env, c.encrypted_token).catch(() => null));
      case 'playwright':
        return mcpProvider(env, c.id, playwrightClient(env, ctx), 86400);
    }
    throw new Error(`Unknown built-in ${c.name}`);
  }
  return mcpProvider(env, c.id, await remoteClientFor(env, c), 600);
}

export async function invalidateConnector(env: Env, id: string) {
  await Promise.all([env.MCP_KV.delete(`tools:${id}`), env.MCP_KV.delete(`sess:${id}`)]);
}

/** Live test: initialize + tools/list without cache. */
export async function testConnector(env: Env, ctx: ExecutionContext, c: ConnectorRow) {
  const started = Date.now();
  let tools: McpTool[];
  if (c.kind === 'remote' || c.name === 'playwright') {
    const make = c.kind === 'remote' ? await remoteClientFor(env, c, 12000) : playwrightClient(env, ctx, 30000);
    const client = make();
    await client.initialize();
    tools = await client.listTools();
    await env.MCP_KV.put(`tools:${c.id}`, JSON.stringify(tools), { expirationTtl: c.kind === 'remote' ? 600 : 86400 });
  } else {
    const p = await providerFor(env, ctx, c);
    tools = await p.listTools();
    // exercise the upstream so the test is real
    if (c.name === 'shadcn') await getJson(`${SHADCN}/index.json`);
    if (c.name === 'magicui') await getJson(`${MAGIC}/registry.json`);
    if (c.name === 'unsplash') {
      const r = await p.callTool('search_photos', { query: 'minimal', per_page: 1 });
      if (r.isError) throw new Error(String((r.content[0] as any).text));
    }
  }
  return { latency_ms: Date.now() - started, tool_count: tools.length, tools: tools.map((t) => t.name) };
}
