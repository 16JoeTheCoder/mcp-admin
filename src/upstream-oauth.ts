import { Hono } from 'hono';
import { origin } from './auth';
import { decrypt, encrypt, parseConfig, randomToken, sha256b64url, type ConnectorRow, type Env } from './lib';

type HEnv = { Bindings: Env };

interface OAuthRecord {
  client_id: string;
  client_secret?: string;
  redirect_uri: string;
  authorization_endpoint: string;
  token_endpoint: string;
  resource?: string;
  scope?: string;
  access_token?: string;
  refresh_token?: string;
  expires_at?: number;
}

const REAUTH_MESSAGE = 'OAuth session expired. Open /admin and click Reauthorize.';
const NOT_AUTHORIZED_MESSAGE = 'Not authorized yet. Open /admin and click Authorize.';

const recKey = (id: string) => `uoauth:${id}`;
const legacyRecKey = (id: string) => `uoauth:design-${id}`;
const stateKey = (s: string) => `uoauth:state:${s}`;

async function loadRecord(env: Env, id: string): Promise<OAuthRecord | null> {
  let blob = await env.MCP_KV.get(recKey(id));
  // Backwards-compatible fallback to pre-migration KV key
  if (!blob) {
    blob = await env.MCP_KV.get(legacyRecKey(id));
    if (blob) await env.MCP_KV.put(recKey(id), blob);
  }
  // Belt-and-suspenders fallback to encrypted backup in D1 config_json
  if (!blob) {
    const row = await env.DB.prepare('SELECT config_json FROM connectors WHERE id = ?').bind(id).first<{ config_json: string }>();
    if (row) {
      const cfg = parseConfig(row);
      if (cfg.oauth_blob) {
        blob = cfg.oauth_blob;
        await env.MCP_KV.put(recKey(id), blob);
      }
    }
  }
  if (!blob) return null;
  try {
    const plain = await decrypt(env, blob);
    return plain ? (JSON.parse(plain) as OAuthRecord) : null;
  } catch {
    return null;
  }
}

async function saveRecord(env: Env, id: string, rec: OAuthRecord) {
  const encrypted = await encrypt(env, JSON.stringify(rec));
  await env.MCP_KV.put(recKey(id), encrypted);
  // Mirror encrypted OAuth blob into D1 config_json so credentials survive KV flushes
  const row = await env.DB.prepare('SELECT config_json FROM connectors WHERE id = ?').bind(id).first<{ config_json: string }>();
  if (row) {
    const cfg = parseConfig(row);
    cfg.oauth_blob = encrypted;
    await env.DB.prepare('UPDATE connectors SET config_json = ? WHERE id = ?').bind(JSON.stringify(cfg), id).run();
  }
}

export async function clearOAuth(env: Env, id: string) {
  await Promise.all([env.MCP_KV.delete(recKey(id)), env.MCP_KV.delete(legacyRecKey(id))]);
  const row = await env.DB.prepare('SELECT config_json FROM connectors WHERE id = ?').bind(id).first<{ config_json: string }>();
  if (row) {
    const cfg = parseConfig(row);
    delete cfg.oauth_blob;
    await env.DB.prepare('UPDATE connectors SET config_json = ? WHERE id = ?').bind(JSON.stringify(cfg), id).run();
  }
}

export async function oauthStatus(env: Env, id: string) {
  const rec = await loadRecord(env, id);
  return { authorized: !!rec?.access_token, can_refresh: !!rec?.refresh_token, expires_at: rec?.expires_at ?? null };
}

const httpsUrl = (v: unknown, what: string) => {
  try {
    const u = new URL(String(v));
    if (u.protocol !== 'https:') throw 0;
    return u.toString();
  } catch {
    throw new Error(`${what} is missing or not an https URL.`);
  }
};

async function fetchJson(url: string, init: RequestInit = {}, timeoutMs = 10000) {
  const res = await fetch(url, {
    ...init,
    headers: { 'user-agent': 'mcp-hub/1.0', accept: 'application/json', ...(init.headers || {}) },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { error: text.slice(0, 200) };
  }
  return { ok: res.ok, status: res.status, body };
}

const oauthError = (r: { status: number; body: any }) =>
  String(r.body?.error_description || r.body?.error || `HTTP ${r.status}`).slice(0, 240);

async function discover(endpoint: string) {
  const ep = new URL(endpoint);
  const path = ep.pathname === '/' ? '' : ep.pathname.replace(/\/$/, '');
  let prm: any = null;
  for (const u of [`${ep.origin}/.well-known/oauth-protected-resource${path}`, `${ep.origin}/.well-known/oauth-protected-resource`]) {
    try {
      const r = await fetchJson(u);
      if (r.ok && r.body && typeof r.body === 'object') {
        prm = r.body;
        break;
      }
    } catch {}
  }
  const issuer = new URL(httpsUrl(prm?.authorization_servers?.[0] ?? ep.origin, 'Authorization server'));
  const ipath = issuer.pathname === '/' ? '' : issuer.pathname.replace(/\/$/, '');
  let as: any = null;
  for (const u of [
    `${issuer.origin}/.well-known/oauth-authorization-server${ipath}`,
    `${issuer.origin}/.well-known/openid-configuration${ipath}`,
    `${issuer.origin}${ipath}/.well-known/openid-configuration`,
  ]) {
    try {
      const r = await fetchJson(u);
      if (r.ok && r.body?.authorization_endpoint && r.body?.token_endpoint) {
        as = r.body;
        break;
      }
    } catch {}
  }
  if (!as) throw new Error(`Could not find OAuth metadata for ${issuer.origin}.`);
  const methods = as.code_challenge_methods_supported;
  if (Array.isArray(methods) && !methods.includes('S256')) throw new Error('Server does not support PKCE S256.');
  const scopes = prm?.scopes_supported?.length ? prm.scopes_supported : as.scopes_supported;
  return {
    authorization_endpoint: httpsUrl(as.authorization_endpoint, 'Authorization endpoint'),
    token_endpoint: httpsUrl(as.token_endpoint, 'Token endpoint'),
    registration_endpoint: as.registration_endpoint ? httpsUrl(as.registration_endpoint, 'Registration endpoint') : null,
    resource: typeof prm?.resource === 'string' ? prm.resource : undefined,
    scope: scopes?.length ? scopes.join(' ') : undefined,
  };
}

async function register(registration: string, redirect_uri: string) {
  const r = await fetchJson(registration, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      client_name: 'MCP Hub',
      redirect_uris: [redirect_uri],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    }),
  });
  if (!r.ok || !r.body?.client_id) throw new Error(`Client registration failed: ${oauthError(r)}`);
  return {
    client_id: String(r.body.client_id),
    client_secret: r.body.client_secret && r.body.token_endpoint_auth_method !== 'none' ? String(r.body.client_secret) : undefined,
  };
}

export async function startOAuth(env: Env, req: Request, c: ConnectorRow) {
  const redirect_uri = `${origin(env, req)}/oauth/upstream/callback`;
  const meta = await discover(httpsUrl(c.endpoint_url, 'Endpoint'));
  const existing = await loadRecord(env, c.id);
  let client: { client_id: string; client_secret?: string } = { client_id: existing?.client_id || '', client_secret: existing?.client_secret };
  const sameClient = existing && existing.redirect_uri === redirect_uri && existing.token_endpoint === meta.token_endpoint;
  if (!sameClient) {
    if (!meta.registration_endpoint) throw new Error('Server has no dynamic client registration.');
    client = await register(meta.registration_endpoint, redirect_uri);
  }
  const rec: OAuthRecord = {
    ...client,
    redirect_uri,
    authorization_endpoint: meta.authorization_endpoint,
    token_endpoint: meta.token_endpoint,
    resource: meta.resource,
    scope: meta.scope,
  };
  const verifier = randomToken(48);
  const state = randomToken(24);
  const flow = { connector_id: c.id, verifier, rec };
  await env.MCP_KV.put(stateKey(state), await encrypt(env, JSON.stringify(flow)), { expirationTtl: 600 });
  const url = new URL(meta.authorization_endpoint);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', rec.client_id);
  url.searchParams.set('redirect_uri', redirect_uri);
  url.searchParams.set('code_challenge', await sha256b64url(verifier));
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('state', state);
  if (rec.scope) url.searchParams.set('scope', rec.scope);
  if (rec.resource) url.searchParams.set('resource', rec.resource);
  return url.toString();
}

function tokenRequest(rec: OAuthRecord, params: Record<string, string>) {
  const body = new URLSearchParams({ ...params, client_id: rec.client_id });
  if (rec.client_secret) body.set('client_secret', rec.client_secret);
  if (rec.resource) body.set('resource', rec.resource);
  return fetchJson(rec.token_endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
  });
}

const expiry = (body: any) => (Number(body.expires_in) > 0 ? Date.now() + Number(body.expires_in) * 1000 : undefined);
const inflight = new Map<string, Promise<string>>();

export async function getAccessToken(env: Env, id: string): Promise<string> {
  const rec = await loadRecord(env, id);
  if (!rec?.access_token) throw new Error(NOT_AUTHORIZED_MESSAGE);
  if (!rec.expires_at || rec.expires_at - 60_000 > Date.now()) return rec.access_token;
  if (!rec.refresh_token) throw new Error(REAUTH_MESSAGE);
  let p = inflight.get(id);
  if (!p) {
    p = (async () => {
      const r = await tokenRequest(rec, { grant_type: 'refresh_token', refresh_token: rec.refresh_token! });
      if (!r.ok || !r.body?.access_token) {
        if (r.status >= 400 && r.status < 500) throw new Error(REAUTH_MESSAGE);
        throw new Error(`OAuth refresh failed: ${oauthError(r)}`);
      }
      await saveRecord(env, id, {
        ...rec,
        access_token: String(r.body.access_token),
        refresh_token: r.body.refresh_token ? String(r.body.refresh_token) : rec.refresh_token,
        expires_at: expiry(r.body),
      });
      return String(r.body.access_token);
    })().finally(() => inflight.delete(id));
    inflight.set(id, p);
  }
  return p;
}

export const upstreamOauth = new Hono<HEnv>();

upstreamOauth.get('/oauth/upstream/callback', async (c) => {
  const back = (params: Record<string, string>) => {
    const u = new URLSearchParams(params);
    return c.redirect(`/admin?${u.toString()}`, 302);
  };
  const q = new URL(c.req.url).searchParams;
  const state = q.get('state') || '';
  if (!state) return back({ oauth_error: 'Missing state.' });
  const blob = await c.env.MCP_KV.get(stateKey(state));
  await c.env.MCP_KV.delete(stateKey(state));
  if (!blob) return back({ oauth_error: 'Authorization expired. Start again.' });
  let flow: { connector_id: string; verifier: string; rec: OAuthRecord };
  try {
    flow = JSON.parse((await decrypt(c.env, blob)) || '');
  } catch {
    return back({ oauth_error: 'Authorization state was invalid. Start again.' });
  }
  if (q.get('error')) return back({ oauth_error: (q.get('error_description') || q.get('error') || 'Denied').slice(0, 240) });
  const code = q.get('code');
  if (!code) return back({ oauth_error: 'No authorization code returned.' });
  try {
    const r = await tokenRequest(flow.rec, {
      grant_type: 'authorization_code',
      code,
      redirect_uri: flow.rec.redirect_uri,
      code_verifier: flow.verifier,
    });
    if (!r.ok || !r.body?.access_token) throw new Error(oauthError(r));
    await saveRecord(c.env, flow.connector_id, {
      ...flow.rec,
      access_token: String(r.body.access_token),
      refresh_token: r.body.refresh_token ? String(r.body.refresh_token) : undefined,
      expires_at: expiry(r.body),
    });
    await Promise.all([c.env.MCP_KV.delete(`tools:${flow.connector_id}`), c.env.MCP_KV.delete(`sess:${flow.connector_id}`)]);
    return back({ oauth: 'ok', connector: flow.connector_id });
  } catch (e: any) {
    return back({ oauth_error: `Token exchange failed: ${String(e?.message || e).slice(0, 200)}` });
  }
});
