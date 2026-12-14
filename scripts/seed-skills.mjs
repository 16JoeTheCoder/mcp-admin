// Seeds the design branch with GitHub skills through the admin importer. Usage: node scripts/seed-skills.mjs
import { readFileSync } from 'node:fs';
const S = JSON.parse(readFileSync(new URL('../.secrets.local', import.meta.url)));
const ORIGIN = process.env.HUB_ORIGIN || 'https://mcp.josefyang.com';
const login = await fetch(`${ORIGIN}/api/admin/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: S.ADMIN_PASSWORD }) });
const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
if (!login.ok) throw new Error('login failed ' + login.status);
const SOURCES = [
  { url: 'https://github.com/pbakaus/impeccable/tree/main/skill', name_prefix: 'impeccable', category: 'impeccable' },
  { url: 'https://github.com/greensock/gsap-skills/tree/main/skills', category: 'gsap' },
  { url: 'https://github.com/anthropics/skills/tree/main/skills/frontend-design', category: 'anthropic' },
  { url: 'https://github.com/vercel-labs/agent-skills/tree/main/skills/web-design-guidelines', category: 'vercel' },
  { url: 'https://github.com/cloudflare/skills/tree/main/skills/cloudflare', category: 'cloudflare' },
  { url: 'https://github.com/wshobson/agents/tree/main/plugins/javascript-typescript/skills/nodejs-backend-patterns', category: 'backend' },
];
for (const s of SOURCES) {
  let offset = 0, imported = 0, failed = [], status = 0, error = '';
  do {
    const r = await fetch(`${ORIGIN}/api/admin/skills/import`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-csrf': '1', cookie }, body: JSON.stringify({ ...s, branch_slug: 'design', offset }) });
    const j = await r.json(); status = r.status;
    if (j.error) { error = j.error; break; }
    imported += j.imported; failed.push(...j.failures); offset = j.next_offset;
  } while (offset != null);
  console.log(s.url.replace('https://github.com/', ''), '→', status, error || `${imported} files${failed.length ? `, failed: ${failed.join(', ')}` : ''}`);
}
