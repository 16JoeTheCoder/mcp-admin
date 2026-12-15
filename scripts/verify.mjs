// End-to-end verification across all 6 branches, /mcp/design alias, ?mix=, route_skills, and Sculta 3D.
// Usage: HUB_BEARER_TOKEN=... node scripts/verify.mjs   (or reads .secrets.local)
import { readFileSync, existsSync } from 'node:fs';

const secretsPath = new URL('../.secrets.local', import.meta.url);
const S = existsSync(secretsPath) ? JSON.parse(readFileSync(secretsPath, 'utf8')) : {};
const ORIGIN = process.env.HUB_ORIGIN || 'https://mcp.josefyang.com';
const TOKEN = process.env.HUB_BEARER_TOKEN || S.HUB_BEARER_TOKEN;
if (!TOKEN) throw new Error('Set HUB_BEARER_TOKEN or create .secrets.local');

async function rpc(path, method, params = {}, auth = true, sid) {
  const r = await fetch(`${ORIGIN}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...(auth ? { authorization: `Bearer ${TOKEN}` } : {}),
      ...(sid ? { 'mcp-session-id': sid } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  return { status: r.status, body: await r.json().catch(() => null) };
}

const BRANCH_TASKS = [
  ['web-design', 'build an animated shadcn hero section with GSAP'],
  ['design', 'accessible typography and motion craft'],
  ['graphic-design', 'logo identity system and diagram layout'],
  ['web-perf', 'improve largest contentful paint and react rendering'],
  ['game-arch', 'threejs shaders and godot physics architecture'],
  ['3d-forma', 'sculta pipe grammar for parametric flange'],
  ['systems-backend', 'cloudflare durable objects and nodejs api patterns'],
];

console.log('=== Unauthenticated check ===');
console.log('noauth /mcp/web-design →', (await rpc('/mcp/web-design', 'tools/list', {}, false)).status);

for (const [branch, task] of BRANCH_TASKS) {
  const t0 = Date.now();
  const init = await rpc(`/mcp/${branch}`, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'verify', version: '2' } });
  const tl = await rpc(`/mcp/${branch}`, 'tools/list', {});
  const tools = tl.body?.result?.tools || [];
  const by = tools.reduce((m, x) => {
    const k = x.name.includes('__') ? x.name.split('__')[0] : x.name.startsWith('sculta_') ? 'sculta' : 'hub';
    m[k] = (m[k] || 0) + 1;
    return m;
  }, {});
  const rs = await rpc(`/mcp/${branch}`, 'tools/call', { name: 'route_skills', arguments: { task } });
  const routed = JSON.parse(rs.body?.result?.content?.[0]?.text || '{}');
  console.log(
    `/mcp/${branch} → ${tl.status} (${Date.now() - t0}ms) title="${init.body?.result?.serverInfo?.title}" tools=${tools.length}`,
    by,
    '| skills:', routed.total_branch_skills,
    '| top3:', (routed.top_matches || []).map((m) => m.name),
  );
}

console.log('\n=== ?mix= check (/mcp/web-design?mix=web-perf) ===');
const mixInit = await rpc('/mcp/web-design?mix=web-perf', 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'verify', version: '2' } });
const mixRoute = await rpc('/mcp/web-design?mix=web-perf', 'tools/call', { name: 'route_skills', arguments: { task: 'core web vitals lcp and gsap' } });
console.log('mix title →', mixInit.body?.result?.serverInfo?.title, '| top3:', JSON.parse(mixRoute.body?.result?.content?.[0]?.text || '{}').top_matches?.map((m) => m.name));

console.log('\n=== Super MCP check (/mcp/all, /mcp/super, /mcp) ===');
for (const path of ['/mcp/all', '/mcp/super', '/mcp']) {
  const t0 = Date.now();
  const sInit = await rpc(path, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'verify', version: '2' } });
  const sTools = await rpc(path, 'tools/list', {});
  console.log(`${path} → ${sTools.status} (${Date.now() - t0}ms) title="${sInit.body?.result?.serverInfo?.title}" tools=${sTools.body?.result?.tools?.length || 0}`);
}

console.log('\n=== Sculta 3D end-to-end ===');
const sid = 'verify-sculta';
const ev = await rpc('/mcp/3d-forma', 'tools/call', { name: 'sculta_eval', arguments: { code: 'part = cylinder(1.5, 0.5, 24) | bevel("all", 0.05)', reset: true } }, true, sid);
console.log('sculta_eval →', !ev.body?.result?.isError, JSON.parse(ev.body?.result?.content?.[0]?.text || '{}').parts?.part?.tris, 'tris');
const ex = await rpc('/mcp/3d-forma', 'tools/call', { name: 'sculta_export', arguments: { format: 'glb', part: 'part' } }, true, sid);
const exMeta = JSON.parse(ex.body?.result?.content?.[0]?.text || '{}');
const dlNoAuth = await fetch(exMeta.download_url);
const dlAuth = await fetch(exMeta.download_url, { headers: { authorization: `Bearer ${TOKEN}` } });
console.log('sculta_export(glb) →', exMeta.bytes, 'bytes | /export/:id noAuth:', dlNoAuth.status, 'withAuth:', dlAuth.status);

console.log('\n=== /admin check ===');
const adm = await fetch(`${ORIGIN}/admin`);
console.log('GET /admin →', adm.status, (await adm.text()).length, 'bytes');
