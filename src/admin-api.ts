import { Hono } from 'hono';
import { origin } from './auth';
import { invalidateConnector, testConnector } from './connectors';
import { aggregateTools, resolveBranches } from './gateway';
import { importSkills } from './skills';
import { MODULE_TEMPLATES, moduleBySlug } from './catalog/module-templates';
import { cooldownKind, cooldownUntil, quotaMessage, storedKind, unsafeUrlReason } from './upstream';
import { clearOAuth, oauthStatus, startOAuth } from './upstream-oauth';
import {
  decrypt,
  encrypt,
  getQuotaMap,
  mask,
  parseConfig,
  resolveBranchSlug,
  sanitizePublicConfig,
  type BranchRow,
  type ConnectorRow,
  type Env,
} from './lib';

type HEnv = { Bindings: Env };
export const adminApi = new Hono<HEnv>();

const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/;
const CNAME = /^[a-z0-9][a-z0-9-]{0,39}$/;

adminApi.onError((e, c) => c.json({ error: String(e.message || e) }, 500));

const safeJson = (s: string) => {
  try {
    return JSON.parse(s);
  } catch {
    return { ok: false, error: s };
  }
};

async function publicConnector(env: Env, c: ConnectorRow, quotaMap: Record<string, any>, assigned?: boolean) {
  const token = await decrypt(env, c.encrypted_token).catch(() => null);
  const cfg = parseConfig(c);
  // A lockout is shown as its own field; an expired "quota_limited" marker reads as untested, not as an error.
  const lockedUntil = cooldownUntil(c.id, c.cooldown_until);
  const status = c.last_status && !storedKind(c.last_status) ? safeJson(c.last_status) : null;
  const cooldown = lockedUntil
    ? { until: new Date(lockedUntil).toISOString(), kind: cooldownKind(c.id, c.last_status), message: quotaMessage(cfg.label || c.name, cooldownKind(c.id, c.last_status), lockedUntil) }
    : null;
  return {
    id: c.id,
    name: c.name,
    kind: c.kind,
    endpoint_url: c.endpoint_url,
    auth_header: c.auth_header,
    config: sanitizePublicConfig(cfg),
    enabled: c.enabled === undefined ? true : !!c.enabled,
    assigned: assigned ?? true,
    has_token: !!token,
    oauth: cfg.auth === 'oauth' ? await oauthStatus(env, c.id) : null,
    quota: quotaMap[c.id] || null,
    token_hint: mask(token),
    last_status: status,
    cooldown,
    last_checked_at: c.last_checked_at,
  };
}

adminApi.get('/state', async (c) => {
  const branch = resolveBranchSlug(c.req.query('branch') || 'web-design');
  const [branches, assignedConns, allConns, skills, packs, counts] = await Promise.all([
    c.env.DB.prepare('SELECT slug, name, description, sort_order, created_at FROM branches ORDER BY sort_order, created_at').all<BranchRow>(),
    c.env.DB.prepare(
      `SELECT c.*, bc.enabled AS enabled
       FROM connectors c
       JOIN branch_connectors bc ON bc.connector_id = c.id
       WHERE bc.branch_slug = ?
       ORDER BY c.kind, c.name`,
    )
      .bind(branch)
      .all<ConnectorRow>(),
    c.env.DB.prepare('SELECT * FROM connectors ORDER BY kind, name').all<ConnectorRow>(),
    c.env.DB.prepare(
      `SELECT s.id, s.pack_name, s.title, s.path, s.source_url, s.byte_size, bs.enabled AS enabled
       FROM skills s
       JOIN branch_skills bs ON bs.skill_id = s.id
       WHERE bs.branch_slug = ?
       ORDER BY s.pack_name, s.title`,
    )
      .bind(branch)
      .all(),
    c.env.DB.prepare('SELECT pack_name, repo_url, synced_at FROM skill_packs').all<{ pack_name: string; repo_url: string; synced_at: string }>(),
    c.env.DB.prepare(
      `SELECT b.slug,
              (SELECT count(*) FROM branch_connectors bc WHERE bc.branch_slug = b.slug AND bc.enabled = 1) AS connectors,
              (SELECT count(*) FROM branch_skills bs WHERE bs.branch_slug = b.slug AND bs.enabled = 1) AS skills,
              (SELECT count(DISTINCT s.pack_name) FROM branch_skills bs JOIN skills s ON s.id = bs.skill_id WHERE bs.branch_slug = b.slug) AS packs
       FROM branches b`,
    ).all(),
  ]);

  const allIds = allConns.results.map((x) => x.id);
  const quotaMap = await getQuotaMap(c.env, allIds);
  const assignedSet = new Set(assignedConns.results.map((x) => x.id));
  const packMeta = Object.fromEntries(packs.results.map((p) => [p.pack_name, p]));

  return c.json({
    branch,
    origin: origin(c.env, c.req.raw),
    branches: branches.results.map((b: any) => ({ ...b, ...(counts.results.find((x: any) => x.slug === b.slug) || {}) })),
    connectors: await Promise.all(assignedConns.results.map((x) => publicConnector(c.env, x, quotaMap, true))),
    all_connectors: await Promise.all(allConns.results.map((x) => publicConnector(c.env, x, quotaMap, assignedSet.has(x.id)))),
    skills: skills.results,
    pack_meta: packMeta,
  });
});

adminApi.post('/branches', async (c) => {
  const { slug, name, description, clone_from } = await c.req.json<any>();
  if (!SLUG.test(slug || '') || slug === 'design') return c.json({ error: 'Slug: lowercase letters, digits and dashes (max 40; "design" is reserved).' }, 400);
  const maxOrder = await c.env.DB.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM branches').first<{ m: number }>();
  await c.env.DB.prepare('INSERT INTO branches (slug, name, description, sort_order) VALUES (?, ?, ?, ?)')
    .bind(slug, name || slug, description || '', (maxOrder?.m || 6) + 1)
    .run();
  if (clone_from) {
    const src = resolveBranchSlug(clone_from);
    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT OR IGNORE INTO branch_connectors (branch_slug, connector_id, enabled)
         SELECT ?, connector_id, enabled FROM branch_connectors WHERE branch_slug = ?`,
      ).bind(slug, src),
      c.env.DB.prepare(
        `INSERT OR IGNORE INTO branch_skills (branch_slug, skill_id, enabled)
         SELECT ?, skill_id, enabled FROM branch_skills WHERE branch_slug = ?`,
      ).bind(slug, src),
    ]);
  }
  return c.json({ ok: true, slug });
});

adminApi.delete('/branches/:slug', async (c) => {
  const slug = resolveBranchSlug(c.req.param('slug'));
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM branch_connectors WHERE branch_slug = ?').bind(slug),
    c.env.DB.prepare('DELETE FROM branch_skills WHERE branch_slug = ?').bind(slug),
    c.env.DB.prepare('DELETE FROM tool_overrides WHERE branch_slug = ?').bind(slug),
    c.env.DB.prepare('DELETE FROM branches WHERE slug = ?').bind(slug),
  ]);
  return c.json({ ok: true });
});

// Create or update a global connector and assign it to branch_slug if provided
adminApi.post('/connectors', async (c) => {
  const b = await c.req.json<any>();
  if (!CNAME.test(b.name || '')) return c.json({ error: 'Name: lowercase letters, digits and dashes.' }, 400);
  if (b.kind !== 'builtin') {
    const bad = unsafeUrlReason(String(b.endpoint_url || ''));
    if (bad) return c.json({ error: bad }, 400);
  }
  const id = b.id || b.name;
  await c.env.DB.prepare(
    `INSERT INTO connectors (id, name, kind, endpoint_url, auth_header, config_json) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET endpoint_url = excluded.endpoint_url, auth_header = excluded.auth_header, config_json = excluded.config_json`,
  )
    .bind(id, b.name, b.kind === 'builtin' ? 'builtin' : 'remote', b.endpoint_url || '', b.auth_header ?? 'Authorization', JSON.stringify(b.config || {}))
    .run();
  if (b.branch_slug) {
    const branch = resolveBranchSlug(b.branch_slug);
    await c.env.DB.prepare(
      `INSERT INTO branch_connectors (branch_slug, connector_id, enabled) VALUES (?, ?, 1)
       ON CONFLICT(branch_slug, connector_id) DO UPDATE SET enabled = 1`,
    )
      .bind(branch, id)
      .run();
  }
  await invalidateConnector(c.env, id);
  return c.json({ ok: true, id });
});

// Assign, unassign, or toggle a global connector on a branch
adminApi.post('/branches/:slug/connectors', async (c) => {
  const branch = resolveBranchSlug(c.req.param('slug'));
  const { connector_id, assigned, enabled } = await c.req.json<{ connector_id: string; assigned?: boolean; enabled?: boolean }>();
  if (!connector_id) return c.json({ error: 'connector_id is required' }, 400);
  if (assigned === false) {
    await c.env.DB.prepare('DELETE FROM branch_connectors WHERE branch_slug = ? AND connector_id = ?').bind(branch, connector_id).run();
    return c.json({ ok: true, assigned: false });
  }
  await c.env.DB.prepare(
    `INSERT INTO branch_connectors (branch_slug, connector_id, enabled) VALUES (?, ?, ?)
     ON CONFLICT(branch_slug, connector_id) DO UPDATE SET enabled = excluded.enabled`,
  )
    .bind(branch, connector_id, enabled === false ? 0 : 1)
    .run();
  return c.json({ ok: true, assigned: true, enabled: enabled !== false });
});

adminApi.delete('/connectors/:id', async (c) => {
  const id = c.req.param('id');
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM branch_connectors WHERE connector_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM quota_usage WHERE connector_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM connectors WHERE id = ?').bind(id),
  ]);
  await clearOAuth(c.env, id);
  await invalidateConnector(c.env, id);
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

adminApi.post('/connectors/:id/oauth/start', async (c) => {
  const row = await c.env.DB.prepare('SELECT * FROM connectors WHERE id = ?').bind(c.req.param('id')).first<ConnectorRow>();
  if (!row) return c.json({ error: 'Not found' }, 404);
  if (row.kind !== 'remote' || parseConfig(row).auth !== 'oauth') return c.json({ error: 'This connector is not set to OAuth.' }, 400);
  try {
    return c.json({ url: await startOAuth(c.env, c.req.raw, row) });
  } catch (e: any) {
    return c.json({ error: String(e?.message || e).slice(0, 300) }, 400);
  }
});

adminApi.post('/connectors/:id/oauth/disconnect', async (c) => {
  const id = c.req.param('id');
  await clearOAuth(c.env, id);
  await invalidateConnector(c.env, id);
  return c.json({ ok: true });
});

adminApi.post('/connectors/:id/enabled', async (c) => {
  // scope 'all' flips the connector on every branch it is assigned to; default is just this branch.
  const { enabled, branch_slug, scope } = await c.req.json<{ enabled: boolean; branch_slug?: string; scope?: 'branch' | 'all' }>();
  const id = c.req.param('id');
  const r =
    scope === 'all'
      ? await c.env.DB.prepare('UPDATE branch_connectors SET enabled = ? WHERE connector_id = ?').bind(enabled ? 1 : 0, id).run()
      : await c.env.DB.prepare('UPDATE branch_connectors SET enabled = ? WHERE branch_slug = ? AND connector_id = ?')
          .bind(enabled ? 1 : 0, resolveBranchSlug(branch_slug || 'web-design'), id)
          .run();
  return c.json({ ok: true, changed: r.meta.changes });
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
  // Test only lists tools; it never opens a browser, so it cannot prove a usage limit has reset.
  // While a lockout is active, keep its marker and report it instead of overwriting it.
  const lockedUntil = cooldownUntil(row.id, row.cooldown_until);
  if (lockedUntil) {
    const kind = cooldownKind(row.id, row.last_status);
    await c.env.DB.prepare('UPDATE connectors SET last_checked_at = ? WHERE id = ?').bind(now, row.id).run();
    return c.json({ ...status, checked_at: now, cooldown: { until: new Date(lockedUntil).toISOString(), kind, message: quotaMessage(parseConfig(row).label || row.name, kind, lockedUntil) } });
  }
  await c.env.DB.prepare('UPDATE connectors SET last_status = ?, cooldown_until = NULL, last_checked_at = ? WHERE id = ?').bind(JSON.stringify(stored), now, row.id).run();
  return c.json({ ...status, checked_at: now });
});

adminApi.get('/tools', async (c) => {
  const raw = c.req.query('branch') || 'web-design';
  const resolved = await resolveBranches(c.env, raw, c.req.query('mix'));
  const branches = resolved ? resolved.branches : [resolveBranchSlug(raw)];
  const { tools, errors } = await aggregateTools(c.env, c.executionCtx as ExecutionContext, branches, origin(c.env, c.req.raw));
  return c.json({
    tools: tools.map((t) => ({ name: t.name, connector: t.connector, description: (t.description || '').slice(0, 280), enabled: t.enabled })),
    errors,
  });
});

adminApi.post('/overrides', async (c) => {
  const { branch_slug, tool_name, enabled } = await c.req.json<any>();
  const branch = resolveBranchSlug(branch_slug || 'web-design');
  await c.env.DB.prepare(
    'INSERT INTO tool_overrides (branch_slug, tool_name, enabled) VALUES (?, ?, ?) ON CONFLICT(branch_slug, tool_name) DO UPDATE SET enabled = excluded.enabled',
  )
    .bind(branch, tool_name, enabled ? 1 : 0)
    .run();
  return c.json({ ok: true });
});

adminApi.post('/overrides/bulk', async (c) => {
  const { branch_slug, tool_names, enabled } = await c.req.json<{ branch_slug: string; tool_names: string[]; enabled: boolean }>();
  if (!Array.isArray(tool_names) || !tool_names.length) return c.json({ error: 'tool_names array required' }, 400);
  const branch = resolveBranchSlug(branch_slug || 'web-design');
  const stmts = tool_names.map((tool_name) =>
    c.env.DB.prepare(
      'INSERT INTO tool_overrides (branch_slug, tool_name, enabled) VALUES (?, ?, ?) ON CONFLICT(branch_slug, tool_name) DO UPDATE SET enabled = excluded.enabled',
    ).bind(branch, tool_name, enabled ? 1 : 0),
  );
  await c.env.DB.batch(stmts);
  return c.json({ ok: true, updated: tool_names.length });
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

adminApi.post('/skills/packs/:pack/resync', async (c) => {
  const packName = decodeURIComponent(c.req.param('pack'));
  if (packName.startsWith('official-')) return c.json(await resyncOfficial(c.env, packName));
  const { branch_slug, offset } = await c.req.json<{ branch_slug: string; offset?: number }>().catch(() => ({ branch_slug: 'web-design', offset: 0 }));
  const meta = await c.env.DB.prepare('SELECT repo_url FROM skill_packs WHERE pack_name = ?').bind(packName).first<{ repo_url: string }>();
  let url = meta?.repo_url || '';
  if (!url) {
    const sample = await c.env.DB.prepare('SELECT source_url FROM skills WHERE pack_name = ? LIMIT 1').bind(packName).first<{ source_url: string }>();
    if (sample?.source_url && sample.source_url.startsWith('https://github.com/')) {
      const m = sample.source_url.match(/^(https:\/\/github\.com\/[^/]+\/[^/]+)\/blob\/([^/]+)\/(.+)$/);
      if (m) {
        const dir = m[3].includes('/') ? m[3].split('/').slice(0, -1).join('/') : '';
        url = dir ? `${m[1]}/tree/${m[2]}/${dir}` : m[1];
      }
    }
  }
  if (!url || !url.startsWith('https://github.com/')) {
    return c.json({ error: `Pack "${packName}" has no GitHub source URL to re-sync.` }, 400);
  }
  try {
    return c.json(await importSkills(c.env, { url, branch_slug: resolveBranchSlug(branch_slug), pack_name: packName, offset: offset || 0 }, offset === 0));
  } catch (e: any) {
    return c.json({ error: String(e.message || e) }, 400);
  }
});

adminApi.post('/skills/packs/:pack/enabled', async (c) => {
  const packName = decodeURIComponent(c.req.param('pack'));
  const { branch_slug, enabled, scope } = await c.req.json<{ branch_slug: string; enabled: boolean; scope?: 'branch' | 'all' }>();
  const r =
    scope === 'all'
      ? await c.env.DB.prepare(`UPDATE branch_skills SET enabled = ? WHERE skill_id IN (SELECT id FROM skills WHERE pack_name = ?)`)
          .bind(enabled ? 1 : 0, packName)
          .run()
      : await c.env.DB.prepare(
          `UPDATE branch_skills SET enabled = ?
           WHERE branch_slug = ? AND skill_id IN (SELECT id FROM skills WHERE pack_name = ?)`,
        )
          .bind(enabled ? 1 : 0, resolveBranchSlug(branch_slug || 'web-design'), packName)
          .run();
  return c.json({ ok: true, changed: r.meta.changes });
});

adminApi.get('/skills/:id', async (c) => {
  const s = await c.env.DB.prepare('SELECT * FROM skills WHERE id = ?').bind(c.req.param('id')).first();
  return s ? c.json(s) : c.json({ error: 'Not found' }, 404);
});

adminApi.post('/skills/:id/enabled', async (c) => {
  const { enabled, branch_slug } = await c.req.json<{ enabled: boolean; branch_slug?: string }>();
  const branch = resolveBranchSlug(branch_slug || 'web-design');
  await c.env.DB.prepare('UPDATE branch_skills SET enabled = ? WHERE branch_slug = ? AND skill_id = ?')
    .bind(enabled ? 1 : 0, branch, c.req.param('id'))
    .run();
  return c.json({ ok: true });
});

adminApi.delete('/skills/:id', async (c) => {
  const id = c.req.param('id');
  const branch = c.req.query('branch');
  if (branch) {
    await c.env.DB.prepare('DELETE FROM branch_skills WHERE branch_slug = ? AND skill_id = ?').bind(resolveBranchSlug(branch), id).run();
  } else {
    await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM branch_skills WHERE skill_id = ?').bind(id),
      c.env.DB.prepare('DELETE FROM skills WHERE id = ?').bind(id),
    ]);
  }
  return c.json({ ok: true });
});


// Official packs mix repos: re-fetch each skill from its own upstream file (.md/.txt only, https raw GitHub only).
async function resyncOfficial(env: Env, pack: string) {
  const { results } = await env.DB.prepare(`SELECT id, source_url FROM skills WHERE pack_name = ? AND tier = 'official'`).bind(pack).all<{ id: string; source_url: string }>();
  let updated = 0;
  const skipped: string[] = [];
  for (const r of results) {
    const m = r.source_url.match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/blob\/([\w.-]+)\/(.+\.(?:md|txt))$/);
    if (!m || m[1] === '16JoeTheCoder/mcp-admin') {
      skipped.push(r.id);
      continue;
    }
    const res = await fetch(`https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}`, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
    if (!res?.ok) {
      skipped.push(r.id);
      continue;
    }
    const md = (await res.text()).slice(0, 80_000);
    await env.DB.prepare('UPDATE skills SET content_md = ?, byte_size = ? WHERE id = ?').bind(md, new TextEncoder().encode(md).length, r.id).run();
    updated++;
  }
  await env.DB.prepare(`UPDATE skill_packs SET synced_at = datetime('now') WHERE pack_name = ?`).bind(pack).run();
  return { ok: true, updated, skipped };
}

// ---------------- opt-in modules ----------------
adminApi.get('/modules', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT c.id, c.name, c.last_status, c.cooldown_until, group_concat(bc.branch_slug) AS branches
     FROM connectors c LEFT JOIN branch_connectors bc ON bc.connector_id = c.id GROUP BY c.id`,
  ).all<{ id: string; name: string; last_status: string | null; cooldown_until: string | null; branches: string | null }>();
  const byName = new Map(results.map((r) => [r.name, r]));
  return c.json({
    count: MODULE_TEMPLATES.length,
    modules: MODULE_TEMPLATES.map((m) => {
      const row = byName.get(m.connector || m.slug);
      const cd = row ? cooldownUntil(row.id, row.cooldown_until) : 0;
      return {
        ...m,
        installed: !!row,
        branches: row?.branches ? row.branches.split(',') : [],
        status: cd ? 'cooldown' : row?.last_status || null,
        cooldown_until: cd ? new Date(cd).toISOString() : null,
      };
    }),
  });
});

// Search index for the console's Ctrl+K: every skill with the branches it sits on, and each connector's branches.
adminApi.get('/index', async (c) => {
  const [skills, conns] = await Promise.all([
    c.env.DB.prepare(
      `SELECT s.id, s.title, s.pack_name, group_concat(bs.branch_slug) AS branches
       FROM skills s LEFT JOIN branch_skills bs ON bs.skill_id = s.id GROUP BY s.id ORDER BY s.pack_name, s.title`,
    ).all<{ id: string; title: string; pack_name: string; branches: string | null }>(),
    c.env.DB.prepare('SELECT connector_id, group_concat(branch_slug) AS branches FROM branch_connectors GROUP BY connector_id').all<{ connector_id: string; branches: string | null }>(),
  ]);
  const split = (v: string | null) => (v ? v.split(',') : []);
  return c.json({
    skills: skills.results.map((s) => ({ id: s.id, title: s.title, pack: s.pack_name, branches: split(s.branches) })),
    connector_branches: Object.fromEntries(conns.results.map((r) => [r.connector_id, split(r.branches)])),
  });
});

adminApi.post('/modules/:slug/add', async (c) => {
  const m = moduleBySlug(c.req.param('slug'));
  if (!m) return c.json({ error: 'Unknown module' }, 404);
  if (m.kind === 'local') return c.json({ error: `${m.name} runs on your own computer. Follow its setup steps instead.` }, 400);
  const b = await c.req.json<{ branch_slug?: string; endpoint_url?: string; token?: string; account_id?: string; name?: string }>();
  if (!b.branch_slug) return c.json({ error: 'branch_slug is required' }, 400);
  const branch = resolveBranchSlug(b.branch_slug);
  const exists = await c.env.DB.prepare('SELECT 1 FROM branches WHERE slug = ?').bind(branch).first();
  if (!exists) return c.json({ error: 'Unknown branch' }, 404);
  const name = m.slug === 'custom-remote-mcp' ? String(b.name || '') : m.connector || m.slug;
  if (!CNAME.test(name)) return c.json({ error: 'Name: lowercase letters, digits and dashes.' }, 400);
  const endpoint = m.kind === 'builtin' ? '' : String(m.slug === 'custom-remote-mcp' ? b.endpoint_url || '' : m.endpoint);
  if (m.kind === 'remote') {
    const bad = unsafeUrlReason(endpoint);
    if (bad) return c.json({ error: bad }, 400);
  }
  if (m.auth === 'account+key' && !/^[a-f0-9]{32}$/i.test(b.account_id || '')) return c.json({ error: 'Cloudflare account id is 32 hex characters.' }, 400);
  const existing = await c.env.DB.prepare('SELECT id FROM connectors WHERE name = ?').bind(name).first<{ id: string }>();
  const id = existing?.id || name;
  const config = {
    label: m.name,
    description: m.summary,
    module: m.slug,
    ...(m.auth_scheme !== undefined ? { auth_scheme: m.auth_scheme } : {}),
    ...(m.auth === 'oauth' ? { auth: 'oauth' } : {}),
    ...(m.timeout_ms ? { timeout_ms: m.timeout_ms } : {}),
    ...(b.account_id ? { account_id: b.account_id } : {}),
  };
  const stmts = [];
  if (!existing)
    stmts.push(
      c.env.DB.prepare(`INSERT INTO connectors (id, name, kind, endpoint_url, auth_header, config_json) VALUES (?, ?, ?, ?, ?, ?)`).bind(
        id,
        name,
        m.kind,
        endpoint,
        m.auth_header || 'Authorization',
        JSON.stringify(config),
      ),
    );
  if (b.token?.trim()) stmts.push(c.env.DB.prepare('UPDATE connectors SET encrypted_token = ? WHERE id = ?').bind(await encrypt(c.env, b.token.trim()), id));
  stmts.push(
    c.env.DB.prepare(
      `INSERT INTO branch_connectors (branch_slug, connector_id, enabled) VALUES (?, ?, 1)
       ON CONFLICT(branch_slug, connector_id) DO UPDATE SET enabled = 1`,
    ).bind(branch, id),
  );
  for (const t of m.disabled_tools || [])
    stmts.push(
      c.env.DB.prepare(`INSERT OR IGNORE INTO tool_overrides (branch_slug, tool_name, enabled) VALUES (?, ?, 0)`).bind(branch, `${name}__${t}`),
    );
  await c.env.DB.batch(stmts);
  await invalidateConnector(c.env, id);
  return c.json({ ok: true, id, branch, reused: !!existing, needs_oauth: m.auth === 'oauth' });
});

adminApi.get('/connect-info', (c) => c.json({ origin: origin(c.env, c.req.raw), token: c.env.HUB_BEARER_TOKEN || '' }));
