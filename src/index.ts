import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { adminApi } from './admin-api';
import { adminAuth, checkBearer, isAdmin, oauth, sessionCookie, unauthorized } from './auth';
import { PlaywrightMCP } from './connectors';
import { branchExists, handleMcp } from './gateway';
import { adminPage } from './admin-ui';
import type { Env } from './lib';

export { PlaywrightMCP };

const app = new Hono<{ Bindings: Env }>();

app.use('*', async (c, next) => {
  await next();
  c.header('x-content-type-options', 'nosniff');
  c.header('referrer-policy', 'no-referrer');
});

app.get('/', (c) => c.redirect('/admin'));
app.get('/healthz', (c) => c.json({ ok: true }));

app.route('/', oauth);

app.use(
  '/mcp/*',
  cors({
    origin: '*',
    allowMethods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
    allowHeaders: ['authorization', 'content-type', 'mcp-session-id', 'mcp-protocol-version', 'x-api-key', 'last-event-id'],
    exposeHeaders: ['mcp-session-id', 'www-authenticate'],
  }),
);

app.all('/mcp/:branch', async (c) => {
  const branch = c.req.param('branch');
  if (!(await checkBearer(c.env, c.req.raw))) return unauthorized(c.env, c.req.raw, `/mcp/${branch}`);
  if (!(await branchExists(c.env, branch))) return c.json({ error: `Unknown branch "${branch}"` }, 404);
  return handleMcp(c.req.raw, c.env, c.executionCtx as ExecutionContext, branch);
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
