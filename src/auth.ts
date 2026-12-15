import { THEME_HEAD, THEME_SCRIPT, THEME_TOGGLE } from './admin-ui';
import { Hono } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { randomToken, sha256b64url, sign, timingSafeEqual, verifySigned, type Env } from './lib';

type HEnv = { Bindings: Env };
const SESSION_COOKIE = 'hub_session';
const SESSION_TTL = 60 * 60 * 12;
const DEFAULT_ADMINS = 'josefyang.official@gmail.com,josef@josefyang.com';

// Both hostnames serve the full hub (site, /mcp/*, OAuth, admin). Metadata/links follow the host the client used;
// anything else (workers.dev, previews) falls back to PUBLIC_ORIGIN (moduskill, the primary).
export const HUB_HOSTS = ['moduskill.josefyang.com', 'mcp.josefyang.com'];
export const origin = (env: Env, req: Request) => {
  const u = new URL(req.url);
  return HUB_HOSTS.includes(u.hostname) ? u.origin : env.PUBLIC_ORIGIN || u.origin;
};

// ---------- MCP bearer ----------
export async function checkBearer(env: Env, req: Request, allowQueryToken = false): Promise<boolean> {
  const h = req.headers.get('authorization') || '';
  let token = h.toLowerCase().startsWith('bearer ') ? h.slice(7).trim() : req.headers.get('x-api-key') || '';
  if (!token && allowQueryToken) {
    token = new URL(req.url).searchParams.get('token') || '';
  }
  if (!token) return false;
  if (env.HUB_BEARER_TOKEN && timingSafeEqual(token, env.HUB_BEARER_TOKEN)) return true;
  return !!(await env.MCP_KV.get(`oauth:at:${await sha256b64url(token)}`));
}

export function unauthorized(env: Env, req: Request, path: string) {
  const meta = `${origin(env, req)}/.well-known/oauth-protected-resource${path}`;
  return Response.json(
    { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Unauthorized: send Authorization: Bearer <HUB_BEARER_TOKEN>' } },
    { status: 401, headers: { 'www-authenticate': `Bearer realm="mcp-hub", resource_metadata="${meta}"` } },
  );
}

// ---------- Admin ----------
const allowedEmails = (env: Env) =>
  (env.ADMIN_EMAILS || DEFAULT_ADMINS)
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

const accessConfigured = (env: Env) => !!(env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD);

let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;
async function accessOk(env: Env, req: Request) {
  const jwt = req.headers.get('cf-access-jwt-assertion');
  if (!jwt || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return false;
  const team = env.ACCESS_TEAM_DOMAIN.replace(/^https?:\/\//, '').replace(/\/$/, '');
  jwks ??= createRemoteJWKSet(new URL(`https://${team}/cdn-cgi/access/certs`));
  try {
    const { payload } = await jwtVerify(jwt, jwks, { issuer: `https://${team}`, audience: env.ACCESS_AUD });
    const email = String(payload.email || '').toLowerCase();
    return allowedEmails(env).includes(email);
  } catch {
    return false;
  }
}

export async function isAdmin(env: Env, req: Request, cookie?: string) {
  if (await accessOk(env, req)) return true;
  if (accessConfigured(env) || !cookie) return false;
  const payload = await verifySigned(env, cookie);
  if (!payload) return false;
  const [who, exp] = payload.split(':');
  return who === 'admin' && Number(exp) > Date.now() / 1000;
}

export const adminAuth = new Hono<HEnv>();

adminAuth.post('/login', async (c) => {
  if (accessConfigured(c.env)) return c.json({ error: 'Password login is disabled. Sign in through Cloudflare Access.' }, 403);
  const ip = c.req.header('cf-connecting-ip') || 'local';
  const key = `login:fail:${ip}`;
  const fails = Number((await c.env.MCP_KV.get(key)) || 0);
  if (fails >= 10) return c.json({ error: 'Too many attempts. Try again in 15 minutes.' }, 429);
  const { password } = await c.req.json<{ password?: string }>().catch(() => ({ password: '' }));
  if (!password || !c.env.ADMIN_PASSWORD || !timingSafeEqual(password, c.env.ADMIN_PASSWORD)) {
    await c.env.MCP_KV.put(key, String(fails + 1), { expirationTtl: 900 });
    return c.json({ error: 'Wrong password.' }, 401);
  }
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL;
  setCookie(c, SESSION_COOKIE, await sign(c.env, `admin:${exp}`), {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === 'https:',
    sameSite: 'Strict',
    path: '/',
    maxAge: SESSION_TTL,
  });
  return c.json({ ok: true, access_configured: accessConfigured(c.env) });
});

adminAuth.post('/logout', (c) => {
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
  return c.json({ ok: true });
});

export const sessionCookie = (c: any) => getCookie(c, SESSION_COOKIE);

// ---------- OAuth 2.1 compatibility (PKCE, DCR) ----------
export const oauth = new Hono<HEnv>();

oauth.get('/.well-known/oauth-authorization-server', (c) => {
  const o = origin(c.env, c.req.raw);
  return c.json({
    issuer: o,
    authorization_endpoint: `${o}/oauth/authorize`,
    token_endpoint: `${o}/oauth/token`,
    registration_endpoint: `${o}/oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    scopes_supported: ['mcp'],
  });
});

const protectedResource = (c: any) => {
  const o = origin(c.env, c.req.raw);
  const rest = c.req.path.replace('/.well-known/oauth-protected-resource', '');
  return c.json({ resource: `${o}${rest || '/mcp'}`, authorization_servers: [o], bearer_methods_supported: ['header'], scopes_supported: ['mcp'] });
};
oauth.get('/.well-known/oauth-protected-resource', protectedResource);
oauth.get('/.well-known/oauth-protected-resource/*', protectedResource);

oauth.post('/oauth/register', async (c) => {
  const body = await c.req.json<any>().catch(() => ({}));
  const uris: string[] = Array.isArray(body.redirect_uris) ? body.redirect_uris.filter((u: unknown) => typeof u === 'string') : [];
  if (!uris.length) return c.json({ error: 'invalid_redirect_uri' }, 400);
  const client_id = `mcp_${randomToken(12)}`;
  await c.env.MCP_KV.put(`oauth:client:${client_id}`, JSON.stringify({ redirect_uris: uris, name: body.client_name || 'client' }), { expirationTtl: 60 * 60 * 24 * 365 });
  return c.json(
    {
      client_id,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      redirect_uris: uris,
      client_name: body.client_name,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    },
    201,
  );
});

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

const consentPage = (params: URLSearchParams, client: string, error = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Authorize · ModuSkill</title>
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,400..800&family=IBM+Plex+Mono:wght@400;500&display=swap">
<link rel="stylesheet" href="/assets/tokens.css">${THEME_HEAD}<style>
.tgl{position:fixed;top:12px;right:16px}body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--rack);color:var(--ink);font:15px/1.5 var(--f-ui)}
form{width:min(400px,92vw);background:var(--panel);border:1px solid var(--line);border-radius:var(--r);padding:28px;box-shadow:var(--bevel)}
h1{font-size:22px;font-weight:800;font-stretch:112%;margin:0 0 6px}p{color:var(--ink-2);margin:0 0 20px}label{display:block;font-size:13px;color:var(--ink-2);margin-bottom:6px}
input{width:100%;box-sizing:border-box;min-height:44px;background:var(--recess);border:1px solid var(--line);border-radius:var(--rc);color:var(--ink);padding:0 12px;font:inherit}
input:focus{outline:2px solid var(--cyan);outline-offset:1px}button{margin-top:16px;width:100%;min-height:44px;background:var(--orange);color:var(--on-orange);border:0;border-radius:var(--rc);font:600 16px var(--f-ui);cursor:pointer}
.err{color:var(--red);font-size:13px;margin-top:10px}</style></head><body>
<form method="post"><h1>Connect ${esc(client)}</h1><p>Grant this client access to ModuSkill. Enter the admin password or the hub token.</p>
${[...params].map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('')}
<label for="secret">Password or token</label><input id="secret" name="secret" type="password" autocomplete="current-password" required autofocus>
<button type="submit">Authorize</button>${error ? `<div class="err" role="alert">${esc(error)}</div>` : ''}</form>${THEME_TOGGLE}${THEME_SCRIPT}</body></html>`;

async function loadClient(env: Env, id: string | null) {
  if (!id) return null;
  return env.MCP_KV.get<{ redirect_uris: string[]; name: string }>(`oauth:client:${id}`, 'json');
}

oauth.get('/oauth/authorize', async (c) => {
  const q = new URL(c.req.url).searchParams;
  const client = await loadClient(c.env, q.get('client_id'));
  if (!client || !client.redirect_uris.includes(q.get('redirect_uri') || '')) return c.text('Unknown client or redirect_uri', 400);
  if (q.get('response_type') !== 'code' || !q.get('code_challenge')) return c.text('PKCE code flow required', 400);
  return c.html(consentPage(q, client.name));
});

oauth.post('/oauth/authorize', async (c) => {
  const form = await c.req.formData();
  const params = new URLSearchParams();
  for (const [k, v] of form) if (k !== 'secret') params.set(k, String(v));
  const client = await loadClient(c.env, params.get('client_id'));
  const redirect = params.get('redirect_uri') || '';
  if (!client || !client.redirect_uris.includes(redirect)) return c.text('Unknown client or redirect_uri', 400);
  const secret = String(form.get('secret') || '');
  const valid =
    (c.env.ADMIN_PASSWORD && timingSafeEqual(secret, c.env.ADMIN_PASSWORD)) || (c.env.HUB_BEARER_TOKEN && timingSafeEqual(secret, c.env.HUB_BEARER_TOKEN));
  if (!valid) return c.html(consentPage(params, client.name, 'That password or token is not valid.'), 401);
  const code = randomToken(24);
  await c.env.MCP_KV.put(
    `oauth:code:${code}`,
    JSON.stringify({ client_id: params.get('client_id'), redirect_uri: redirect, challenge: params.get('code_challenge') }),
    { expirationTtl: 600 },
  );
  const to = new URL(redirect);
  to.searchParams.set('code', code);
  if (params.get('state')) to.searchParams.set('state', params.get('state')!);
  return c.redirect(to.toString(), 302);
});

async function issueTokens(env: Env, client_id: string) {
  const access = randomToken(32);
  const refresh = randomToken(32);
  const ttl = 60 * 60 * 24 * 30;
  await env.MCP_KV.put(`oauth:at:${await sha256b64url(access)}`, client_id, { expirationTtl: ttl });
  await env.MCP_KV.put(`oauth:rt:${await sha256b64url(refresh)}`, client_id, { expirationTtl: ttl * 3 });
  return { access_token: access, token_type: 'Bearer', expires_in: ttl, refresh_token: refresh, scope: 'mcp' };
}

oauth.post('/oauth/token', async (c) => {
  const form = await c.req.parseBody();
  const grant = String(form.grant_type || '');
  if (grant === 'authorization_code') {
    const code = String(form.code || '');
    const saved = await c.env.MCP_KV.get<{ client_id: string; redirect_uri: string; challenge: string }>(`oauth:code:${code}`, 'json');
    if (!saved) return c.json({ error: 'invalid_grant' }, 400);
    await c.env.MCP_KV.delete(`oauth:code:${code}`);
    if (form.redirect_uri && form.redirect_uri !== saved.redirect_uri) return c.json({ error: 'invalid_grant' }, 400);
    if ((await sha256b64url(String(form.code_verifier || ''))) !== saved.challenge) return c.json({ error: 'invalid_grant', error_description: 'PKCE failed' }, 400);
    return c.json(await issueTokens(c.env, saved.client_id));
  }
  if (grant === 'refresh_token') {
    const key = `oauth:rt:${await sha256b64url(String(form.refresh_token || ''))}`;
    const client = await c.env.MCP_KV.get(key);
    if (!client) return c.json({ error: 'invalid_grant' }, 400);
    await c.env.MCP_KV.delete(key);
    return c.json(await issueTokens(c.env, client));
  }
  return c.json({ error: 'unsupported_grant_type' }, 400);
});
