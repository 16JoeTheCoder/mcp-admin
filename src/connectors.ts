import { createMcpAgent } from '@cloudflare/playwright-mcp';
import { McpHttpClient, McpRpcError, McpTimeoutError } from './mcp-client';
import { designKitProvider } from './connectors/design-kit';
import { browserRunProvider } from './connectors/browser-run';
import { DISCOVERY_TIMEOUT_MS } from './upstream';
import { scultaProvider } from './sculta';
import { getAccessToken } from './upstream-oauth';
import { decrypt, parseConfig, type ConnectorRow, type Env, type McpTool } from './lib';

// Browser Run bills every second a browser is open, including idle time after the last call.
// The default idle keep-alive is 60 s; 30 s halves that tail. A string endpoint is how the
// library accepts keep_alive (it reads browser_binding + keep_alive from the URL).
export const BROWSER_KEEP_ALIVE_MS = 30_000;
export const PlaywrightMCP = createMcpAgent(`http://fake.host/v1/connectDevtools?browser_binding=BROWSER&keep_alive=${BROWSER_KEEP_ALIVE_MS}`);

type CallResult = { content: Array<Record<string, unknown>>; isError?: boolean; [k: string]: unknown };

export interface Provider {
  listTools(): Promise<McpTool[]>;
  callTool(name: string, args: any, timeoutMs?: number): Promise<CallResult>;
}

export interface ProviderContext {
  origin?: string;
  sessionId?: string;
}

const memTools = new Map<string, { value: McpTool[]; expiresAt: number }>();
const memSess = new Map<string, { value: { id: string; v: string }; expiresAt: number }>();
const memJson = new Map<string, { value: any; expiresAt: number }>();

const text = (t: string, isError = false): CallResult => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError } : {}) });
const json = (v: unknown) => text(JSON.stringify(v, null, 2));

async function getJson(url: string, init?: RequestInit) {
  const r = await fetch(url, { ...init, headers: { 'user-agent': 'mcp-hub/1.0', accept: 'application/json', ...(init?.headers || {}) } });
  if (!r.ok) throw new Error(`${url} → HTTP ${r.status}`);
  return r.json<any>();
}

async function getCachedJson(env: Env, url: string, ttlSeconds = 3600) {
  const now = Date.now();
  const hit = memJson.get(url);
  if (hit && hit.expiresAt > now) return hit.value;
  const kvKey = `json:${url}`;
  const kvHit = await env.MCP_KV.get<any>(kvKey, 'json');
  if (kvHit) {
    memJson.set(url, { value: kvHit, expiresAt: now + Math.min(ttlSeconds, 300) * 1000 });
    return kvHit;
  }
  const fresh = await getJson(url);
  memJson.set(url, { value: fresh, expiresAt: now + Math.min(ttlSeconds, 300) * 1000 });
  await env.MCP_KV.put(kvKey, JSON.stringify(fresh), { expirationTtl: ttlSeconds });
  return fresh;
}

// ---------------- built-in adapters ----------------
const SHADCN = 'https://ui.shadcn.com/r';
const shadcnProvider = (env: Env): Provider => ({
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
      const idx: any[] = await getCachedJson(env, `${SHADCN}/index.json`, 3600);
      const q = String(args?.query || '').toLowerCase();
      const items = idx
        .filter((i) => (!q || i.name.includes(q)) && (!args?.type || i.type === args.type))
        .map((i) => ({ name: i.name, type: i.type, dependencies: i.dependencies, registryDependencies: i.registryDependencies }));
      return json({ count: items.length, items });
    }
    if (name === 'get_component') {
      const style = args?.style || 'new-york-v4';
      const item = await getCachedJson(env, `${SHADCN}/styles/${encodeURIComponent(style)}/${encodeURIComponent(String(args.name))}.json`, 3600);
      return json(item);
    }
    return text(`Unknown tool ${name}`, true);
  },
});

const MAGIC = 'https://magicui.design/r';
const magicProvider = (env: Env): Provider => ({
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
      const reg = await getCachedJson(env, `${MAGIC}/registry.json`, 3600);
      const q = String(args?.query || '').toLowerCase();
      const items = (reg.items || [])
        .filter((i: any) => !q || [i.name, i.title, i.description].some((f) => String(f || '').toLowerCase().includes(q)))
        .slice(0, Number(args?.limit) || 30)
        .map((i: any) => ({ name: i.name, type: i.type, title: i.title, description: i.description, dependencies: i.dependencies }));
      return json({ count: items.length, items });
    }
    if (name === 'get_component') {
      return json(await getCachedJson(env, `${MAGIC}/${encodeURIComponent(String(args.name))}.json`, 3600));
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
const STALE_TRANSPORT = /already connected to a transport/i;
const resultText = (r: CallResult | undefined) => String((r?.content?.[0] as any)?.text || '');

// Sessions live in isolate memory. persistSession (Playwright only) also keeps the session id in KV,
// written only when a new session starts, so a cold isolate reuses the same browser instead of opening another.
function mcpProvider(env: Env, cacheKey: string, makeClient: () => McpHttpClient, toolsTtl: number, opts: { idempotentClose?: boolean; persistSession?: boolean } = {}): Provider {
  const sessKey = `sess:${cacheKey}`;
  const toolsKey = `tools:${cacheKey}`;
  const SESS_MS = 10 * 60_000;
  const remember = async (id: string | undefined, v: string) => {
    if (!id) return;
    memSess.set(sessKey, { value: { id, v }, expiresAt: Date.now() + SESS_MS });
    if (opts.persistSession) await env.MCP_KV.put(sessKey, JSON.stringify({ id, v }), { expirationTtl: SESS_MS / 1000 }).catch(() => {});
  };
  const dropSession = async () => {
    memSess.delete(sessKey);
    if (opts.persistSession) await env.MCP_KV.delete(sessKey).catch(() => {});
  };
  return {
    async listTools() {
      const now = Date.now();
      const mem = memTools.get(toolsKey);
      if (mem && mem.expiresAt > now) return mem.value;
      const cached = await env.MCP_KV.get<McpTool[]>(toolsKey, 'json');
      if (cached) {
        memTools.set(toolsKey, { value: cached, expiresAt: now + 60_000 });
        return cached;
      }
      const client = makeClient();
      await client.initialize();
      const tools = await client.listTools();
      memTools.set(toolsKey, { value: tools, expiresAt: now + 60_000 });
      // Cache miss only (rare): keeps discovery off the upstream on later isolates.
      await env.MCP_KV.put(toolsKey, JSON.stringify(tools), { expirationTtl: toolsTtl });
      await remember(client.sessionId, client.protocolVersion);
      return tools;
    },
    async callTool(name, args, timeoutMs?: number) {
      const now = Date.now();
      const mem = memSess.get(sessKey);
      let saved = mem && mem.expiresAt > now ? mem.value : null;
      if (!saved && opts.persistSession) saved = await env.MCP_KV.get<{ id: string; v: string }>(sessKey, 'json').catch(() => null);
      const run = async (fresh: boolean) => {
        const client = makeClient();
        if (!fresh && saved) {
          client.sessionId = saved.id;
          client.protocolVersion = saved.v;
        } else {
          await client.initialize();
          await remember(client.sessionId, client.protocolVersion);
        }
        return (await client.callTool(name, args, timeoutMs)) as CallResult;
      };
      const closed = (): CallResult => json({ ok: true, status: 'closed' });
      let result: CallResult;
      try {
        result = await run(false);
        // A stale DO session can answer with an error result instead of throwing.
        if (result?.isError && STALE_TRANSPORT.test(resultText(result))) throw new McpRpcError(resultText(result));
      } catch (e: any) {
        if (e instanceof McpTimeoutError) throw e;
        const stale = STALE_TRANSPORT.test(String(e?.message || ''));
        if (!(e instanceof McpRpcError) || !(saved || stale)) {
          if (opts.idempotentClose && name === 'browser_close') return closed();
          throw e;
        }
        // Rotate the session once and retry transparently.
        await dropSession();
        if (opts.idempotentClose && name === 'browser_close') return closed();
        try {
          result = await run(true);
        } catch (e2) {
          if (opts.idempotentClose && name === 'browser_close') return closed();
          throw e2;
        }
      }
      if (opts.idempotentClose && name === 'browser_close') {
        await dropSession(); // next call starts a fresh transport
        if (result?.isError) return closed();
      }
      return result;
    },
  };
}

export async function remoteClientFor(env: Env, c: ConnectorRow, timeoutMs = DISCOVERY_TIMEOUT_MS) {
  const cfg = parseConfig(c);
  let url = c.endpoint_url;
  const headers: Record<string, string> = { 'user-agent': 'mcp-hub/1.0' };
  if (cfg.auth === 'oauth') {
    headers[c.auth_header || 'Authorization'] = `Bearer ${await getAccessToken(env, c.id)}`;
    return () => new McpHttpClient(url, headers, (r) => fetch(r), timeoutMs);
  }
  const token = await decrypt(env, c.encrypted_token).catch(() => null);
  if (token && url.includes('{{API_KEY}}')) {
    url = url.replace('{{API_KEY}}', encodeURIComponent(token));
  } else if (token) {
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

export function playwrightClient(env: Env, ctx: ExecutionContext, timeoutMs = 30000) {
  const handler = PlaywrightMCP.serve('/pw') as any;
  return () => new McpHttpClient('https://internal.hub/pw', {}, (r) => handler.fetch(r, env, ctx), timeoutMs);
}

export async function providerFor(env: Env, ctx: ExecutionContext, c: ConnectorRow, pctx: ProviderContext = {}): Promise<Provider> {
  if (c.kind === 'builtin') {
    switch (c.name) {
      case 'shadcn':
        return shadcnProvider(env);
      case 'magicui':
        return magicProvider(env);
      case 'unsplash':
        return unsplashProvider(await decrypt(env, c.encrypted_token).catch(() => null));
      case 'playwright':
        return mcpProvider(env, c.id, playwrightClient(env, ctx), 86400, { idempotentClose: true, persistSession: true });
      case 'design-kit':
        return designKitProvider();
      case 'cloudflare-browser-run':
        return browserRunProvider(parseConfig(c).account_id || '', await decrypt(env, c.encrypted_token).catch(() => null));
      case 'sculta': {
        const cfg = parseConfig(c);
        return scultaProvider(env, {
          origin: pctx.origin || env.PUBLIC_ORIGIN || 'https://mcp.josefyang.com',
          sessionId: pctx.sessionId,
          fallbackUrl: cfg.fallback_url || (/^https:\/\//i.test(c.endpoint_url) ? c.endpoint_url : undefined),
        });
      }
    }
    throw new Error(`Unknown built-in ${c.name}`);
  }
  return mcpProvider(env, c.id, await remoteClientFor(env, c), 600);
}

export async function invalidateConnector(env: Env, id: string) {
  memTools.delete(`tools:${id}`);
  memSess.delete(`sess:${id}`);
  await Promise.all([env.MCP_KV.delete(`tools:${id}`), env.MCP_KV.delete(`sess:${id}`)]);
}

/** Live test: initialize + tools/list without cache. */
export async function testConnector(env: Env, ctx: ExecutionContext, c: ConnectorRow) {
  const started = Date.now();
  let tools: McpTool[];
  if (c.kind === 'remote' || c.name === 'playwright') {
    const make = c.kind === 'remote' ? await remoteClientFor(env, c) : playwrightClient(env, ctx, 30000);
    const client = make();
    await client.initialize();
    tools = await client.listTools();
    memTools.set(`tools:${c.id}`, { value: tools, expiresAt: Date.now() + 60_000 });
    await env.MCP_KV.put(`tools:${c.id}`, JSON.stringify(tools), { expirationTtl: c.kind === 'remote' ? 600 : 86400 });
  } else {
    const p = await providerFor(env, ctx, c);
    tools = await p.listTools();
    if (c.name === 'shadcn') await getJson(`${SHADCN}/index.json`);
    if (c.name === 'magicui') await getJson(`${MAGIC}/registry.json`);
  }
  return { latency_ms: Date.now() - started, tool_count: tools.length, tools: tools.map((t) => t.name) };
}
