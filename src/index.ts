import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { adminApi } from './admin-api';
import { adminAuth, checkBearer, isAdmin, oauth, sessionCookie, unauthorized } from './auth';
import { PlaywrightMCP } from './connectors';
import { handleMcp, resolveBranches } from './gateway';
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
  return c.html(landingPage(c.env.PUBLIC_ORIGIN || new URL(c.req.url).origin, Number(row?.n) || 515));
});
app.get('/assets/tokens.css', (c) => {
  c.header('content-type', 'text/css; charset=utf-8');
  c.header('cache-control', 'public, max-age=3600');
  return c.body(tokensCss);
});
app.get('/healthz', (c) => c.json({ ok: true }));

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
