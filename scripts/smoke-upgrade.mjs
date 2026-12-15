// Smoke test for the Phase 2 upgrade. Usage:
//   BASE=http://127.0.0.1:8787 TOKEN=<hub token> node scripts/smoke-upgrade.mjs
// Without TOKEN only the public checks run. Read-only apart from one Design Kit tool call (no state).
const BASE = (process.env.BASE || 'http://127.0.0.1:8787').replace(/\/$/, '');
const TOKEN = process.env.TOKEN || '';
let fail = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`); if (!cond) fail++; };
const get = (p, h = {}) => fetch(BASE + p, { headers: h, redirect: 'manual' });

for (const p of ['/', '/how', '/try', '/store', '/store/skill/postgresql-table-design', '/docs', '/blog', '/blog/route-six', '/privacy', '/security', '/terms']) {
  const r = await get(p);
  const t = await r.text();
  ok(`GET ${p}`, r.status === 200 && t.includes('ms-theme') && t.includes('class="tgl"'), `${r.status}`);
}
const cn = await get('/connect');
ok('/connect redirects to /docs', cn.status === 301 && (cn.headers.get('location') || '').includes('/docs'), `${cn.status}`);
const br = await (await get('/store?branch=databases-data')).text();
ok('/store?branch= serves the store', br.includes('ms-theme'));
const sm = await get('/sitemap.xml');
ok('sitemap.xml', sm.status === 200 && (await sm.text()).includes('<urlset'), `${sm.status}`);
const rt = await (await get('/api/public/route?task=tailwind+design+tokens&limit=6')).json();
ok('public route ranks <= 6 official skills', Array.isArray(rt.picks) && rt.picks.length > 0 && rt.picks.length <= 6, `${rt.picks?.length}`);
const cat = await (await get('/api/public/catalog')).json();
ok('catalog has official skills', cat.skills?.length >= 40 && cat.branches?.length >= 10, `${cat.skills?.length} skills, ${cat.branches?.length} branches`);
ok('admin API needs sign-in', (await get('/api/admin/modules')).status === 401);
ok('/v1/tools needs a token', (await get('/v1/tools/web-design')).status === 401);
ok('/mcp/all needs a token', (await fetch(BASE + '/mcp/all', { method: 'POST' })).status === 401);

if (TOKEN) {
  const auth = { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
  const rpc = async (path, method, params = {}) => (await fetch(BASE + path, { method: 'POST', headers: auth, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json();
  const tl = await rpc('/mcp/all', 'tools/list');
  const names = (tl.result?.tools || []).map((t) => t.name);
  ok('tools/list on /mcp/all', names.includes('route_skills'), `${names.length} tools`);
  const rs = await rpc('/mcp/web-design', 'tools/call', { name: 'route_skills', arguments: { task: 'build a pricing page with tailwind' } });
  ok('route_skills answers', !!rs.result && !rs.result.isError);
  const v1 = await (await fetch(BASE + '/v1/tools/web-design', { headers: auth })).json();
  ok('/v1/tools lists OpenAI functions', v1.tools?.[0]?.type === 'function', `${v1.tools?.length}`);
  const dk = v1.tools?.find((t) => t.function.name.endsWith('design_contrast_audit'));
  if (dk) {
    const r = await (await fetch(BASE + '/v1/tools/web-design', { method: 'POST', headers: auth, body: JSON.stringify({ name: dk.function.name, arguments: { fg: '#ece8df', bg: '#0f1011' } }) })).json();
    ok('Design Kit contrast via /v1/tools', JSON.stringify(r).includes('aa_text'));
  } else ok('Design Kit on web-design', false, 'not listed');
}
console.log(fail ? `\n${fail} failed` : '\nall passed');
process.exit(fail ? 1 : 0);
