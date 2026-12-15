import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { adminApi } from './admin-api';
import { adminAuth, checkBearer, origin, isAdmin, oauth, sessionCookie, unauthorized } from './auth';
import { PlaywrightMCP } from './connectors';
import { handleMcp, resolveBranches, scoreSkills } from './gateway';
import { catalog, pagesPage, publicPage, sitemap, storePage } from './site/pages';
import { REPO_URL } from './site/shell';
import { adminPage, landingPage, tokensCss } from './admin-ui';
import { upstreamOauth } from './upstream-oauth';
import type { Env } from './lib';

export { PlaywrightMCP };

const app = new Hono<{ Bindings: Env }>();

app.use('*', async (c, next) => {
  await next();
  c.header('x-content-type-options', 'nosniff');
  c.header('referrer-policy', 'no-referrer');
});

// Humans on the legacy host go to the primary site. Agent/API surfaces and the admin console stay served here
// (POST bodies and OAuth issuers must not move; /admin stays until Access covers moduskill.josefyang.com).
const LEGACY_KEEP = /^\/(mcp|v1|oauth|authorize|token|register|\.well-known|admin|api|assets|healthz|llms\.txt|robots\.txt)(\/|$)/;
app.use('*', async (c, next) => {
  const u = new URL(c.req.url);
  if (u.hostname === 'mcp.josefyang.com' && (c.req.method === 'GET' || c.req.method === 'HEAD') && !LEGACY_KEEP.test(u.pathname))
    return c.redirect(`https://moduskill.josefyang.com${u.pathname}${u.search}`, 302);
  await next();
});

// ModuSkill landing (moduskill.josefyang.com and mcp.josefyang.com). Links into /admin on PUBLIC_ORIGIN.
app.get('/', async (c) => {
  const row = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM skills')
    .first<{ n: number }>()
    .catch(() => null);
  c.header('cache-control', 'public, max-age=300');
  c.header(
    'content-security-policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'",
  );
  return c.html(landingPage(origin(c.env, c.req.raw), Number(row?.n) || 515));
});
app.get('/assets/tokens.css', (c) => {
  c.header('content-type', 'text/css; charset=utf-8');
  c.header('cache-control', 'public, max-age=3600');
  return c.body(tokensCss);
});
app.get('/healthz', (c) => c.json({ ok: true }));
app.get('/llms.txt', (c) => {
  const o = origin(c.env, c.req.raw);
  c.header('cache-control', 'public, max-age=3600');
  return c.text(`# ModuSkill\n\n> Remote MCP hub: route a task to the best skills (route_skills, load_skill) plus connected tools, per branch.\n\n- MCP endpoint (all branches): ${o}/mcp/all\n- MCP endpoint (one branch): ${o}/mcp/<branch>\n- Auth: Authorization: Bearer <token>, or OAuth 2.1 (discovery: ${o}/.well-known/oauth-authorization-server)\n- OpenAI-style tools: ${o}/v1/tools\n- Docs: ${o}/docs\n- Setup: ${o}/docs#d-cli\n- Source: ${REPO_URL}\n- Skill catalogue: ${o}/store\n`);
});

const PAGE_CSP =
  "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://unpkg.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://api.fontshare.com; font-src https://fonts.gstatic.com https://cdn.fontshare.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'";
const pub = (c: any, html: string) => {
  c.header('cache-control', 'public, max-age=300');
  c.header('content-security-policy', PAGE_CSP);
  return c.html(html);
};
const originOf = (c: any) => origin(c.env, c.req.raw);

// Phase 2 public site. Every menu item is its own page; data comes from D1 (official tier) and is cached in memory.
for (const v of ['how', 'try'] as const) app.get(`/${v}`, async (c) => pub(c, pagesPage(v, originOf(c), await catalog(c.env))));
// Connecting happens after sign-in now; old links land on the client configs in the docs.
app.get('/connect', (c) => c.redirect('/docs#d-cli', 301));
app.get('/store', async (c) => pub(c, await storePage(c.env)));
app.get('/store/skill/:slug', async (c) => pub(c, await storePage(c.env)));
const PUBLIC_TITLES: Record<string, string> = { docs: 'Docs', blog: 'Blog', privacy: 'Privacy', security: 'Security', terms: 'Terms' };
for (const [p, t] of Object.entries(PUBLIC_TITLES)) app.get(`/${p}`, async (c) => pub(c, publicPage(originOf(c), t, await catalog(c.env))));
app.get('/blog/:slug', async (c) => pub(c, publicPage(originOf(c), 'Blog', await catalog(c.env))));
app.get('/sitemap.xml', async (c) => {
  const cat = await catalog(c.env);
  c.header('cache-control', 'public, max-age=3600');
  return c.body(sitemap(new URL(c.req.url).origin, cat.skills.map((s) => s.slug)), 200, { 'content-type': 'application/xml; charset=utf-8' });
});
app.get('/robots.txt', (c) => c.text(`User-agent: *\nDisallow: /admin\nDisallow: /api/\nSitemap: ${new URL(c.req.url).origin}/sitemap.xml\n`));

// Public read-only API over the official catalogue (no auth, no writes).
app.get('/api/public/route', async (c) => {
  const task = (c.req.query('task') || '').slice(0, 300);
  const limit = Math.min(10, Math.max(3, Number(c.req.query('limit')) || 6));
  const cat = await catalog(c.env);
  const bySlug = new Map(cat.skills.map((s) => [s.slug, s]));
  const picks = task.trim() ? scoreSkills(cat.skills, task, '', limit) : [];
  c.header('cache-control', 'public, max-age=60');
  return c.json({
    task,
    limit,
    picks: picks.map((p: any) => ({ name: p.name, branch: bySlug.get(p.name)?.branch, tokens: bySlug.get(p.name)?.tokens, score: p.score, summary: p.summary })),
  });
});
app.get('/api/public/catalog', async (c) => {
  const cat = await catalog(c.env);
  c.header('cache-control', 'public, max-age=300');
  return c.json({
    branches: cat.branches,
    skills: cat.skills.map(({ slug, branch, source, source_url, tokens, summary }) => ({ slug, branch, source, source_url, tokens, summary })),
    total_skills: cat.total,
  });
});
app.get('/api/public/skill/:slug', async (c) => {
  const s = (await catalog(c.env)).skills.find((x) => x.slug === c.req.param('slug'));
  if (!s) return c.json({ error: 'Not found' }, 404);
  c.header('cache-control', 'public, max-age=300');
  return c.json({ slug: s.slug, branch: s.branch, source: s.source, source_url: s.source_url, tokens: s.tokens, content_md: s.content_md });
});

// OpenAI-style tools over HTTP: GET lists functions, POST {name, arguments} calls one. Same bearer as /mcp.
app.use('/v1/tools/*', cors({ origin: '*', allowMethods: ['GET', 'POST', 'OPTIONS'], allowHeaders: ['authorization', 'content-type'] }));
app.all('/v1/tools/:branch', async (c) => {
  const branch = c.req.param('branch');
  if (!(await checkBearer(c.env, c.req.raw))) return c.json({ error: 'Unauthorized: send Authorization: Bearer <hub token>' }, 401);
  const resolved = await resolveBranches(c.env, branch, c.req.query('mix'));
  if (!resolved) return c.json({ error: `Unknown branch "${branch}"` }, 404);
  const rpc = (body: object) =>
    handleMcp(
      new Request(c.req.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, ...body }) }),
      c.env,
      c.executionCtx as ExecutionContext,
      resolved,
    ).then((r) => r.json<any>());
  if (c.req.method === 'GET') {
    const j = await rpc({ method: 'tools/list', params: {} });
    if (j.error) return c.json({ error: j.error.message }, 502);
    return c.json({
      tools: (j.result?.tools || []).map((t: any) => ({ type: 'function', function: { name: t.name, description: t.description || '', parameters: t.inputSchema || { type: 'object', properties: {} } } })),
    });
  }
  if (c.req.method !== 'POST') return c.json({ error: 'Use GET or POST' }, 405);
  const body = await c.req.json<any>().catch(() => null);
  if (!body || typeof body.name !== 'string') return c.json({ error: 'Body must be {"name": "...", "arguments": {...}}' }, 400);
  let args = body.arguments ?? {};
  if (typeof args === 'string') args = (() => { try { return JSON.parse(args); } catch { return {}; } })();
  const j = await rpc({ method: 'tools/call', params: { name: body.name, arguments: args } });
  if (j.error) return c.json({ error: j.error.message }, 400);
  return c.json(j.result);
});

app.route('/', oauth);
app.route('/', upstreamOauth);

app.use(
  '/mcp/*',
  cors({
    origin: '*',
    allowMethods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
    allowHeaders: ['authorization', 'content-type', 'mcp-session-id', 'mcp-protocol-version', 'x-api-key', 'last-event-id'],
    exposeHeaders: ['mcp-session-id', 'www-authenticate'],
  }),
);

// Token-gated cached binary export route (for Sculta 3D GLB/SVG/PNG/STEP outputs)
app.get('/export/:id', async (c) => {
  const authed = (await checkBearer(c.env, c.req.raw, true)) || (await isAdmin(c.env, c.req.raw, sessionCookie(c)));
  if (!authed) return c.json({ error: 'Unauthorized: send Authorization: Bearer <HUB_BEARER_TOKEN>' }, 401);
  const id = c.req.param('id');
  const { value, metadata } = await c.env.MCP_KV.getWithMetadata<{ mimeType?: string; filename?: string }>(`export:${id}`, 'arrayBuffer');
  if (!value) return c.json({ error: 'Export not found or expired' }, 404);
  const mime = metadata?.mimeType || 'application/octet-stream';
  const filename = metadata?.filename || `${id}.bin`;
  return new Response(value, {
    headers: {
      'content-type': mime,
      'content-disposition': `inline; filename="${filename.replace(/"/g, '')}"`,
      'cache-control': 'private, max-age=3600',
    },
  });
});

app.all('/mcp', async (c) => {
  if (!(await checkBearer(c.env, c.req.raw))) return unauthorized(c.env, c.req.raw, '/mcp');
  const resolved = await resolveBranches(c.env, 'all', c.req.query('mix'));
  if (!resolved) return c.json({ error: 'No branches configured' }, 404);
  return handleMcp(c.req.raw, c.env, c.executionCtx as ExecutionContext, resolved);
});

app.all('/mcp/:branch', async (c) => {
  const rawBranch = c.req.param('branch');
  if (!(await checkBearer(c.env, c.req.raw))) return unauthorized(c.env, c.req.raw, `/mcp/${rawBranch}`);
  const mix = c.req.query('mix');
  const resolved = await resolveBranches(c.env, rawBranch, mix);
  if (!resolved) {
    return c.json({ error: `Unknown branch "${rawBranch}"${mix ? ` or mix "${mix}"` : ''}` }, 404);
  }
  return handleMcp(c.req.raw, c.env, c.executionCtx as ExecutionContext, resolved);
});

app.route('/api/admin/auth', adminAuth);

app.use('/api/admin/*', async (c, next) => {
  if (!(await isAdmin(c.env, c.req.raw, sessionCookie(c)))) return c.json({ error: 'Not signed in' }, 401);
  if (c.req.method !== 'GET' && c.req.header('x-hub-csrf') !== '1') return c.json({ error: 'Missing CSRF header' }, 403);
  await next();
});
app.route('/api/admin', adminApi);

app.get('/admin', async (c) => {
  const authed = await isAdmin(c.env, c.req.raw, sessionCookie(c));
  c.header('cache-control', 'no-store');
  c.header(
    'content-security-policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'",
  );
  return c.html(adminPage(authed));
});

app.notFound((c) => c.json({ error: 'Not found' }, 404));

export default app;
