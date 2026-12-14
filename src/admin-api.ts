import { Hono } from 'hono';
import { invalidateConnector, testConnector } from './connectors';
import { aggregateTools } from './gateway';
import { importSkills } from './skills';
import { decrypt, encrypt, mask, parseConfig, type ConnectorRow, type Env } from './lib';
import { origin } from './auth';

type HEnv = { Bindings: Env };
export const adminApi = new Hono<HEnv>();

const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/;
const CNAME = /^[a-z0-9][a-z0-9-]{0,39}$/; // no "__": it separates connector and tool names

adminApi.onError((e, c) => c.json({ error: String(e.message || e) }, 500));

async function publicConnector(env: Env, c: ConnectorRow) {
  const token = await decrypt(env, c.encrypted_token).catch(() => null);
  const status = c.last_status ? safeJson(c.last_status) : null;
  return {
    id: c.id,
    branch_slug: c.branch_slug,
    name: c.name,
    kind: c.kind,
    endpoint_url: c.endpoint_url,
    auth_header: c.auth_header,
    config: parseConfig(c),
    enabled: !!c.enabled,
    has_token: !!token,
    token_hint: mask(token),
    last_status: status,
    last_checked_at: c.last_checked_at,
  };
}
const safeJson = (s: string) => {
  try {
    return JSON.parse(s);
  } catch {
    return { ok: false, error: s };
  }
};

adminApi.get('/state', async (c) => {
  const branch = c.req.query('branch') || 'design';
  const [branches, connectors, skills, counts] = await Promise.all([
    c.env.DB.prepare('SELECT slug, name, description, created_at FROM branches ORDER BY created_at').all(),
    c.env.DB.prepare('SELECT * FROM connectors WHERE branch_slug = ? ORDER BY kind, name').bind(branch).all<ConnectorRow>(),
    c.env.DB.prepare('SELECT id, name, category, source_url, enabled, length(content_md) AS bytes FROM skills WHERE branch_slug = ? ORDER BY category, name').bind(branch).all(),
    c.env.DB.prepare(
      `SELECT b.slug, (SELECT count(*) FROM connectors WHERE branch_slug = b.slug AND enabled = 1) AS connectors,
              (SELECT count(*) FROM skills WHERE branch_slug = b.slug AND enabled = 1) AS skills FROM branches b`,
    ).all(),
  ]);
  return c.json({
    branch,
    origin: origin(c.env, c.req.raw),
    branches: branches.results.map((b: any) => ({ ...b, ...(counts.results.find((x: any) => x.slug === b.slug) || {}) })),
    connectors: await Promise.all(connectors.results.map((x) => publicConnector(c.env, x))),
    skills: skills.results,
  });
});

adminApi.post('/branches', async (c) => {
  const { slug, name, description, clone_from } = await c.req.json<any>();
  if (!SLUG.test(slug || '')) return c.json({ error: 'Slug: lowercase letters, digits and dashes, max 40.' }, 400);
  await c.env.DB.prepare('INSERT INTO branches (slug, name, description) VALUES (?, ?, ?)').bind(slug, name || slug, description || '').run();
  if (clone_from) {
    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO connectors (id, branch_slug, name, kind, endpoint_url, auth_header, encrypted_token, config_json, enabled)
         SELECT ? || '-' || name, ?, name, kind, endpoint_url, auth_header, encrypted_token, config_json, enabled FROM connectors WHERE branch_slug = ?`,
      ).bind(slug, slug, clone_from),
      c.env.DB.prepare(
        `INSERT INTO skills (id, branch_slug, name, category, source_url, content_md, enabled)
         SELECT lower(hex(randomblob(16))), ?, name, category, source_url, content_md, enabled FROM skills WHERE branch_slug = ?`,
      ).bind(slug, clone_from),
    ]);
  }
  return c.json({ ok: true, slug });
});

adminApi.delete('/branches/:slug', async (c) => {
  const slug = c.req.param('slug');
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM connectors WHERE branch_slug = ?').bind(slug),
    c.env.DB.prepare('DELETE FROM skills WHERE branch_slug = ?').bind(slug),
    c.env.DB.prepare('DELETE FROM tool_overrides WHERE branch_slug = ?').bind(slug),
    c.env.DB.prepare('DELETE FROM branches WHERE slug = ?').bind(slug),
  ]);
  return c.json({ ok: true });
});

adminApi.post('/connectors', async (c) => {
  const b = await c.req.json<any>();
  if (!CNAME.test(b.name || '')) return c.json({ error: 'Name: lowercase letters, digits and dashes.' }, 400);
  if (b.kind === 'remote') {
    try {
      const u = new URL(b.endpoint_url);
      if (u.protocol !== 'https:') throw 0;
    } catch {
      return c.json({ error: 'Endpoint must be an https:// URL.' }, 400);
    }
  }
  const id = b.id || `${b.branch_slug}-${b.name}`;
  await c.env.DB.prepare(
    `INSERT INTO connectors (id, branch_slug, name, kind, endpoint_url, auth_header, config_json, enabled) VALUES (?, ?, ?, ?, ?, ?, ?, 1)
     ON CONFLICT(id) DO UPDATE SET endpoint_url = excluded.endpoint_url, auth_header = excluded.auth_header, config_json = excluded.config_json`,
  )
    .bind(id, b.branch_slug, b.name, b.kind === 'builtin' ? 'builtin' : 'remote', b.endpoint_url || '', b.auth_header ?? 'Authorization', JSON.stringify(b.config || {}))
    .run();
  await invalidateConnector(c.env, id);
  return c.json({ ok: true, id });
});

adminApi.delete('/connectors/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM connectors WHERE id = ?').bind(c.req.param('id')).run();
  await invalidateConnector(c.env, c.req.param('id'));
  return c.json({ ok: true });
});

adminApi.post('/connectors/:id/token', async (c) => {
  const { token } = await c.req.json<{ token?: string }>();
  const id = c.req.param('id');
  const value = token?.trim() ? await encrypt(c.env, token.trim()) : null;
  await c.env.DB.prepare('UPDATE connectors SET encrypted_token = ? WHERE id = ?').bind(value, id).run();
  await invalidateConnector(c.env, id);
  return c.json({ ok: true, token_hint: mask(token?.trim() || null) });
});

adminApi.post('/connectors/:id/enabled', async (c) => {
  const { enabled } = await c.req.json<{ enabled: boolean }>();
  await c.env.DB.prepare('UPDATE connectors SET enabled = ? WHERE id = ?').bind(enabled ? 1 : 0, c.req.param('id')).run();
  return c.json({ ok: true });
});

adminApi.post('/connectors/:id/test', async (c) => {
  const row = await c.env.DB.prepare('SELECT * FROM connectors WHERE id = ?').bind(c.req.param('id')).first<ConnectorRow>();
  if (!row) return c.json({ error: 'Not found' }, 404);
  await invalidateConnector(c.env, row.id);
  let status: any;
  try {
    status = { ok: true, ...(await testConnector(c.env, c.executionCtx as ExecutionContext, row)) };
  } catch (e: any) {
    status = { ok: false, error: String(e?.message || e).slice(0, 400) };
  }
  const now = new Date().toISOString();
  const { tools, ...stored } = status;
  await c.env.DB.prepare('UPDATE connectors SET last_status = ?, last_checked_at = ? WHERE id = ?').bind(JSON.stringify(stored), now, row.id).run();
  return c.json({ ...status, checked_at: now });
});

adminApi.get('/tools', async (c) => {
  const branch = c.req.query('branch') || 'design';
  const { tools, errors } = await aggregateTools(c.env, c.executionCtx as ExecutionContext, branch);
  return c.json({ tools: tools.map((t) => ({ name: t.name, connector: t.connector, description: (t.description || '').slice(0, 280), enabled: t.enabled })), errors });
});

adminApi.post('/overrides', async (c) => {
  const { branch_slug, tool_name, enabled } = await c.req.json<any>();
  await c.env.DB.prepare(
    'INSERT INTO tool_overrides (branch_slug, tool_name, enabled) VALUES (?, ?, ?) ON CONFLICT(branch_slug, tool_name) DO UPDATE SET enabled = excluded.enabled',
  )
    .bind(branch_slug, tool_name, enabled ? 1 : 0)
    .run();
  return c.json({ ok: true });
});

adminApi.post('/skills/import', async (c) => {
  const body = await c.req.json<any>();
  if (!body.url || !body.branch_slug) return c.json({ error: 'url and branch_slug are required' }, 400);
  try {
    return c.json(await importSkills(c.env, body));
  } catch (e: any) {
    return c.json({ error: String(e.message || e) }, 400);
  }
});

adminApi.get('/skills/:id', async (c) => {
  const s = await c.env.DB.prepare('SELECT * FROM skills WHERE id = ?').bind(c.req.param('id')).first();
  return s ? c.json(s) : c.json({ error: 'Not found' }, 404);
});

adminApi.post('/skills/:id/enabled', async (c) => {
  const { enabled } = await c.req.json<{ enabled: boolean }>();
  await c.env.DB.prepare('UPDATE skills SET enabled = ? WHERE id = ?').bind(enabled ? 1 : 0, c.req.param('id')).run();
  return c.json({ ok: true });
});

adminApi.delete('/skills/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM skills WHERE id = ?').bind(c.req.param('id')).run();
  return c.json({ ok: true });
});

adminApi.get('/connect-info', (c) =>
  c.json({ origin: origin(c.env, c.req.raw), token: c.env.HUB_BEARER_TOKEN || '' }),
);
