// Usage: node scripts/verify.mjs [branch]  — reads .secrets.local
import { readFileSync } from 'node:fs';
const S = JSON.parse(readFileSync(new URL('../.secrets.local', import.meta.url)));
const ORIGIN = process.env.HUB_ORIGIN || 'https://mcp.josefyang.com';
const U = `${ORIGIN}/mcp/${process.argv.slice(2).find((a) => !a.startsWith('--')) || 'design'}`;
const rpc = async (method, params, auth = true) => {
  const r = await fetch(U, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(auth ? { authorization: `Bearer ${S.HUB_BEARER_TOKEN}` } : {}) }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  return { status: r.status, body: await r.json().catch(() => null) };
};
console.log('noauth →', (await rpc('tools/list', {}, false)).status);
const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'verify', version: '1' } });
console.log('initialize →', init.status, init.body?.result?.serverInfo);
let t = Date.now();
const tl = await rpc('tools/list', {});
const tools = tl.body?.result?.tools || [];
const by = tools.reduce((m, x) => ((m[x.name.split('__')[0]] = (m[x.name.split('__')[0]] || 0) + 1), m), {});
console.log(`tools/list → ${tl.status} ${tools.length} tools in ${Date.now() - t}ms`, by, tl.body?.error || '');
for (const m of ['prompts/list', 'resources/list']) { const r = await rpc(m, {}); console.log(m, '→', (r.body?.result?.prompts || r.body?.result?.resources || []).length, r.body?.error || ''); }
const ls = await rpc('tools/call', { name: 'list_skills', arguments: {} });
console.log('list_skills →', JSON.parse(ls.body?.result?.content?.[0]?.text || '{}').count);
const sh = await rpc('tools/call', { name: 'shadcn__get_component', arguments: { name: 'button' } });
console.log('shadcn__get_component(button) →', sh.body?.result?.isError ? 'ERR' : 'ok', (sh.body?.result?.content?.[0]?.text || '').length, 'chars');
const mg = await rpc('tools/call', { name: 'magicui__search_components', arguments: { query: 'marquee' } });
console.log('magicui__search_components →', (mg.body?.result?.content?.[0]?.text || '').slice(0, 80).replace(/\s+/g, ' '));
if (process.argv.includes('--pw')) {
  t = Date.now();
  const nav = await rpc('tools/call', { name: 'playwright__browser_navigate', arguments: { url: 'https://example.com' } });
  console.log('playwright__browser_navigate →', Date.now() - t, 'ms', JSON.stringify(nav.body).slice(0, 300));
}
