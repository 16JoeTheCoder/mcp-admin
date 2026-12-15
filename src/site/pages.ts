// Phase 2 public site: /how /try /connect /store /docs /blog /privacy /security /terms, built from the design sources
// in this folder (copied from moduskill/phase2) with live data swapped in. One in-memory catalog cache, no writes.
import { MODULE_TEMPLATES } from '../catalog/module-templates';
import { cooldownUntil } from '../upstream';
import { summarize } from '../gateway';
import type { Env } from '../lib';
import v2cssRaw from './v2.css';
import pagesHtmlRaw from './pages.html';
import storeSrcRaw from './store/index.src.html';
import storeCssRaw from './store/page.css';
import storeBarRaw from './store/bar.html';
import storeAppRaw from './store/app.txt';
import publicHtmlRaw from './public/index.html';
import publicCssRaw from './public/public.css';
// Windows checkouts can be CRLF; the templates below are patched with exact-string/regex replaces, so force LF.
const v2css = v2cssRaw.replace(/\r\n/g, '\n');
const pagesHtml = pagesHtmlRaw.replace(/\r\n/g, '\n');
const storeSrc = storeSrcRaw.replace(/\r\n/g, '\n');
const storeCss = storeCssRaw.replace(/\r\n/g, '\n');
const storeBar = storeBarRaw.replace(/\r\n/g, '\n');
const storeApp = storeAppRaw.replace(/\r\n/g, '\n');
const publicHtml = publicHtmlRaw.replace(/\r\n/g, '\n');
const publicCss = publicCssRaw.replace(/\r\n/g, '\n');

export interface OfficialSkill {
  id: string;
  slug: string;
  branch: string;
  source: string;
  source_url: string;
  tokens: number;
  summary: string;
  content_md: string;
  pack_name: string;
  title: string;
  path: string;
  byte_size: number;
}
interface Catalog {
  branches: { slug: string; description: string }[];
  skills: OfficialSkill[];
  health: Map<string, 0 | 1>;
  total: number;
}

let cache: { at: number; v: Catalog } | null = null;
export async function catalog(env: Env): Promise<Catalog> {
  if (cache && Date.now() - cache.at < 300_000) return cache.v;
  const [br, sk, cn, tot] = await env.DB.batch([
    env.DB.prepare('SELECT slug, description FROM branches ORDER BY sort_order, slug'),
    env.DB.prepare(
      `SELECT s.id, s.title, s.pack_name, s.path, s.source_url, s.content_md, s.byte_size FROM skills s WHERE s.tier = 'official' ORDER BY s.pack_name, s.title`,
    ),
    env.DB.prepare('SELECT id, name, cooldown_until FROM connectors'),
    env.DB.prepare('SELECT COUNT(*) AS n FROM skills'),
  ]);
  const health = new Map<string, 0 | 1>();
  for (const c of cn.results as any[]) health.set(c.name, cooldownUntil(c.id, c.cooldown_until) ? 1 : 0);
  const skills = (sk.results as any[]).map((s) => {
    const m = String(s.source_url).match(/^https:\/\/github\.com\/([^/]+\/[^/]+)/);
    return {
      ...s,
      slug: s.title,
      branch: String(s.pack_name).replace(/^official-/, ''),
      source: m && m[1] !== '16JoeTheCoder/mcp-admin' ? m[1] : 'ModuSkill official rulebook',
      tokens: Math.max(100, Math.round(s.byte_size / 4 / 100) * 100),
      summary: summarize(s.content_md),
    } as OfficialSkill;
  });
  const v = { branches: br.results as any[], skills, health, total: Number((tot.results[0] as any)?.n) || skills.length };
  cache = { at: Date.now(), v };
  return v;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const js = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c');
const words = (t: string) =>
  [...new Set(t.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w)))].slice(0, 14).join(' ');
const STOP = new Set(['the', 'and', 'for', 'with', 'use', 'when', 'this', 'that', 'your', 'you', 'from', 'are', 'any', 'into', 'how', 'skill']);
const BAR_FIX = (h: string) => h.replaceAll('href="/signin"', 'href="/admin"').replaceAll('href="/signup"', 'href="/connect"');

// ---------- /how /try /connect ----------
export interface Stats { n: number; total: number; tokAll: number; perSkill: number }
export const stats = (c: Catalog): Stats => {
  const tokAll = c.skills.reduce((a, s) => a + s.tokens, 0);
  return { n: c.skills.length, total: c.total, tokAll, perSkill: c.skills.length ? Math.round(tokAll / c.skills.length) : 1100 };
};
const kt = (t: number) => (t >= 1000 ? `${(t / 1000).toFixed(t >= 10000 ? 0 : 1).replace('.0', '')}k` : String(t));

export function pagesPage(view: 'how' | 'try' | 'connect', origin: string, st: Stats) {
  const skillsTotal = st.total;
  let h = pagesHtml;
  const a = h.indexOf('<!-- ================= VIBE');
  const b = h.indexOf('<div data-view="how">');
  // The vibe board is design-only; keep the few nodes its script measures, hidden.
  if (a > 0 && b > a) h = h.slice(0, a) + '<div hidden><canvas class="field"></canvas><div class="rig"><svg></svg></div><div class="hero"><div class="frame"></div><div class="guides"></div></div></div>\n' + h.slice(b);
  h = h
    .replace(/<div class="draft">[\s\S]*?<\/div><\/div>\n/, '')
    .replace('<title>ModuSkill phase 2 vibe</title>', `<title>${{ how: 'How it works', try: 'Try the router', connect: 'Connect a client' }[view]} · ModuSkill</title>`)
    .replace(/<meta name="claude:search"[^>]*>\n?/, '')
    .replaceAll('href="#vibe" data-r="store"', 'href="/store"')
    .replaceAll('href="#vibe" data-r="docs"', 'href="/docs"')
    .replace('<a href="#vibe">Store</a><a href="#vibe">Docs</a>', '<a href="/store">Store</a><a href="/docs">Docs</a>')
    .replace('<a href="#vibe">Privacy</a><a href="#vibe">Terms</a>', '<a href="/privacy">Privacy</a><a href="/terms">Terms</a>')
    .replaceAll('href="#vibe"', 'href="/"')
    .replaceAll('href="#how"', 'href="/how"')
    .replaceAll('href="#try"', 'href="/try"')
    .replace('<a class="signin" href="#connect">', '<a class="signin" href="/admin">')
    .replace(/(<nav class="sheet"[\s\S]*?)<a href="#connect">Sign/, '$1<a href="/admin">Sign')
    .replaceAll('href="#connect"', 'href="/connect"')
    .replace('const h=location.hash.slice(1);', "const h=location.pathname.replace(/^\\/|\\/$/g,'');")
    .replaceAll('515 skills', `${skillsTotal} skills`)
    // live router on /try
    .replace('function run(anim=true){', 'async function run(anim=true){const id=(window.__rs=(window.__rs||0)+1);')
    .replace(
      / const sc=cat\.map\([^\n]*\n/,
      " const sc=await fetch('/api/public/route?limit='+N+'&task='+encodeURIComponent($('#q').value)).then(r=>r.json()).then(j=>j.picks.map(p=>[[p.name,p.branch,'',p.tokens]])).catch(()=>[]);if(id!==window.__rs)return;\n",
    )
    .replace('Sample catalogue for this draft. The live page calls route_skills.', 'Ranks the official catalogue with the same scorer as route_skills.')
    // connect: this hub has no workspaces; the key is the hub token from the admin page
    .replaceAll('https://moduskill.josefyang.com/mcp/&lt;workspace&gt;/&lt;branch&gt;', `${origin}/mcp/&lt;branch&gt;`)
    .replaceAll('https://moduskill.josefyang.com/v1/tools/&lt;workspace&gt;/&lt;branch&gt;', `${origin}/v1/tools/&lt;branch&gt;`)
    .replace('Needs a free account for your workspace key.', 'Your key is the hub token on the admin page.')
    .replace('<a class="btn go sm" href="/connect">Sign in to get it</a>', '<a class="btn go sm" href="/admin">Open admin</a>');
  return h;
}

// ---------- /store ----------
export async function storePage(env: Env) {
  const c = await catalog(env);
  const bi = new Map(c.branches.map((b, i) => [b.slug, i]));
  const B = c.branches.map((b) => [b.slug, b.description]);
  const S = c.skills
    .filter((s) => bi.has(s.branch))
    .map((s) => [s.slug, bi.get(s.branch), s.source, s.tokens, s.summary.slice(0, 140), words(`${s.slug} ${s.branch} ${s.summary}`)]);
  const G = { keyless: 0, byok: 1, legacy: 2 } as const;
  const M = MODULE_TEMPLATES.map((m) => [m.slug, m.name, m.category, G[m.group], m.warning || m.free_tier, c.health.get(m.connector || m.slug) || 0]);
  const data = `const GH='github.com/';const B=${js(B)};const S=${js(S)};const M=${js(M)};const C=[];window.LIVE=1;`;
  const app = storeApp
    .replace("if(!a||location.hostname.endsWith('josefyang.com'))return;", 'if(!a||window.LIVE)return;')
    .replace('<a href="/signin">Sign in to save</a>', '<a href="/admin">Open admin to add</a>')
    .replace(
      'function skill(slug){',
      "const TXT={};function skill(slug){if(window.LIVE&&!slug.startsWith('c:')&&!(slug in TXT)){TXT[slug]='';fetch('/api/public/skill/'+encodeURIComponent(slug)).then(r=>r.ok?r.json():null).then(j=>{if(j&&j.content_md){TXT[slug]=j.content_md.split('\\n').slice(0,600).join('\\n');if(location.hash==='#skill-'+slug)skill(slug)}})}",
    )
    .replace("text=s[0]==='postgres-performance-rls'?RLS:gen(s,bn)", 'text=TXT[s[0]]||gen(s,bn)');
  const boot =
    "if(!location.hash){const u=new URLSearchParams(location.search),m=location.pathname.match(/^\\/store\\/skill\\/([\\w.-]+)/),t=u.get('tab');if(m)history.replaceState(null,'','/store#skill-'+m[1]);else if(t)history.replaceState(null,'','/store'+location.search+'#'+t)}\n";
  const after = "\n{const qq=new URLSearchParams(location.search).get('q');if(qq){const i=document.getElementById('q');i.value=qq;i.dispatchEvent(new Event('input'))}}";
  return BAR_FIX(
    storeSrc
      .replace(/<meta name="claude:search"[^>]*>\n?/, '')
      .replace('/*@TOKENS*/', () => v2css)
      .replace('/*@PAGE*/', () => storeCss)
      .replace('/*@BAR*/', () => storeBar.replaceAll('href="#official" aria-current="page"', 'href="/store" aria-current="page"'))
      .replace('/*@DATA*/', () => data)
      .replace('/*@APP*/', () => boot + app + after),
  );
}

// ---------- /docs /blog /legal ----------
export function publicPage(origin: string, title: string, st: Stats) {
  const routed = st.perSkill * 6;
  const host = origin.replace(/^https?:\/\//, '');
  return BAR_FIX(
    publicHtml
      .replace(/<meta name="claude:search"[^>]*>\n?/, '')
      .replace(/<title>[^<]*<\/title>/, `<title>${esc(title)} · ModuSkill</title>`)
      .replace('<link rel="stylesheet" href="tokens.css">', () => `<style>${v2css}</style>`)
      .replace('<link rel="stylesheet" href="public.css">', () => `<style>${publicCss}</style>`)
      .replace(/<nav class="pv"[\s\S]*?<\/nav>\n?/, '')
      .replace("'/signin':'signin','/signup':'signup','/welcome':'welcome','/u/josef':'profile',", '')
      .replace(/if\(push\)try\{history\.replaceState\([^}]*\}catch\(_\)\{\}/, '')
      .replace(/document\.addEventListener\('click',e=>\{const a=e\.target\.closest\('a\[href\^="\/"\]'\);if\(!a\)return;e\.preventDefault\(\);[\s\S]*?\}\);\n/, '')
      .replace(/const fromHash=\(\)=>\{[^\n]*\};/, "const fromHash=()=>{const p=location.pathname.replace(/\\/$/,'');return map[p]?p:'/docs'};")
      // facts for this hub: one endpoint per branch, one hub token, vault keys (stateless headers are planned)
      .replace(/<p>Sign up with GitHub, Google or an email link and pick a handle\.[^<]*(<code>[^<]*<\/code>[^<]*)*<\/p>/, `<p>Every branch has its own endpoint on this hub. Clients send the hub token as <code>Authorization: Bearer</code>; you find it on the admin page.</p>`)
      .replace('<span class="m">https://moduskill.josefyang.com</span><span class="m">/mcp/</span><span class="w">josef</span>', `<span class="m">${esc(origin)}</span><span class="m">/mcp</span>`)
      .replace(/<li><b class="cw">workspace<\/b>[^<]*<\/li>/, '')
      .replace('host, mcp path, workspace handle, branch, optional mix', 'host, mcp path, branch, optional mix')
      .replaceAll('https://moduskill.josefyang.com/mcp/josef/', `${origin}/mcp/`)
      .replace('the <b>vault</b> stores the key encrypted in your workspace, or <b>stateless</b> mode reads it from an <code>X-BYOK-*</code> header on each request and never saves it.', 'the <b>vault</b> stores the key encrypted on the hub. Stateless <code>X-BYOK-*</code> headers, which are never saved, are planned.')
      .replace('<th>Header</th>', '<th>Planned header</th>')
      .replace('so a fresh workspace has nothing that can run dry', 'so a new branch has nothing that can run dry')
      .replaceAll('moduskill.josefyang.com</span>', `${esc(host)}</span>`)
      .replaceAll('href="/dashboard"', 'href="/admin"')
      .replaceAll('in your dashboard', 'on the admin page')
      .replaceAll('in the dashboard', 'on the admin page')
      .replaceAll('shown in the dashboard', 'shown on the admin page')
      .replaceAll('/v1/tools/josef/', '/v1/tools/')
      .replaceAll('/mcp/josef/', '/mcp/')
      // live counts from D1
      .replaceAll('all 52 official', `all ${st.n} official`)
      .replaceAll('all 52', `all ${st.n}`)
      .replaceAll('~57k', `~${kt(st.tokAll)}`)
      .replaceAll('~6.6k', `~${kt(routed)}`)
      .replaceAll('about 57k tokens', `about ${kt(st.tokAll)} tokens`)
      .replaceAll('about 6.6k', `about ${kt(routed)}`)
      .replaceAll('52 official skills', `${st.n} official skills`)
      .replaceAll('515', String(st.total))
      .replace('t=n*1100;', `t=n*${st.perSkill};`)
      .replace('scaleX(${t/57000})', `scaleX(\${t/${st.tokAll || 1}})`),
  );
}

export const sitemap = (origin: string, skills: string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['/', '/how', '/try', '/connect', '/store', '/docs', '/blog', '/blog/route-six', '/privacy', '/security', '/terms', ...skills.map((s) => `/store/skill/${s}`)]
    .map((p) => `  <url><loc>${origin}${p}</loc></url>`)
    .join('\n')}\n</urlset>\n`;
