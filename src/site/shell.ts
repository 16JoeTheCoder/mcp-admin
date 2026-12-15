// Phase 3 page shell for /how and /try: v2 tokens, one nav (no /connect), theme switch, GSAP + Lenis, shared FX.
import v2cssRaw from './v2.css';
import fxCss from './fx.css';
import fxJs from './fx.txt';

// Public source of this Worker. One line to change if the code moves to another public repo.
export const REPO_URL = 'https://github.com/16JoeTheCoder/mcp-admin';

const v2css = v2cssRaw.replace(/\r\n/g, '\n');
const LIBS =
  '<script src="https://cdn.jsdelivr.net/npm/gsap@3.12.5/dist/gsap.min.js"></script>\n' +
  '<script src="https://cdn.jsdelivr.net/npm/gsap@3.12.5/dist/ScrollTrigger.min.js"></script>\n' +
  '<script src="https://cdn.jsdelivr.net/npm/lenis@1.1.20/dist/lenis.min.js"></script>\n';
export const FX_HEAD = `<style>${fxCss}</style>`;
export const FX_TAIL = `<script>${fxJs}</script>`;
export const AMB = '<div class="amb" aria-hidden="true"><i class="bl a"></i><i class="bl b"></i><i class="bl c"></i><canvas></canvas><span class="gr"></span></div>';

const NAV: [string, string][] = [['/how', 'How it works'], ['/try', 'Try it'], ['/store', 'Store'], ['/docs', 'Docs']];
const MARK =
  '<svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true"><rect x="1" y="1" width="28" height="28" rx="6" fill="var(--panel-2)" stroke="var(--line-hi)"/><path d="M10 10 C 10 24, 20 6, 20 20" fill="none" stroke="var(--cy)" stroke-width="2.4" stroke-linecap="round"/><circle cx="10" cy="10" r="3.6" fill="var(--or)"/><circle cx="20" cy="20" r="3.6" fill="var(--cy)"/></svg>';
const TGL =
  '<button class="tgl" type="button" aria-label="Switch colour theme"><span class="tr"><span class="k"></span><svg class="sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg><svg class="moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg></span></button>';

const links = (cur: string) => NAV.map(([h, t]) => `<a href="${h}"${h === cur ? ' aria-current="page"' : ''}>${t}</a>`).join('');

export function shell(o: { title: string; desc: string; current: string; body: string; css: string; js: string }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${o.title} · ModuSkill</title>
<meta name="description" content="${o.desc}">
<script>{let t;try{t=localStorage.getItem('ms-theme')}catch(e){}if(t!=='light'&&t!=='dark')t=matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';document.documentElement.dataset.theme=t}</script>
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@100..125,400..800&family=IBM+Plex+Mono:wght@400;500&display=swap" rel="stylesheet">
<style>${v2css}
html.lenis,html.lenis body{height:auto}.lenis.lenis-smooth{scroll-behavior:auto!important}
main{padding-top:var(--bar)}
footer{border-top:1px solid var(--line);padding:28px 0 40px}
footer .frame{display:flex;flex-wrap:wrap;gap:12px 20px;justify-content:space-between;align-items:center;font-size:14px;color:var(--ink-2)}
footer nav{display:flex;flex-wrap:wrap;gap:4px 20px}
footer a{text-decoration:none;display:inline-flex;align-items:center;min-height:44px}footer a:hover{color:var(--ink)}
${o.css}
</style>
${FX_HEAD}
</head>
<body>
<header class="bar"><div class="frame">
 <a class="mark" href="/" aria-label="ModuSkill home">${MARK}ModuSkill</a>
 <nav class="nav" aria-label="Main">${links(o.current)}</nav>
 <div class="end"><a class="signin" href="/admin">Sign in</a>${TGL}<a class="btn go sm" href="/docs">Get started</a><button class="btn sm menu" type="button" aria-expanded="false" aria-controls="sheet">Menu</button></div>
</div></header>
<nav class="sheet" id="sheet" aria-label="Pages">${links(o.current)}<a href="/blog">Blog</a><a href="/admin">Sign in</a></nav>
${o.body}
<footer><div class="frame"><span>ModuSkill · free and open source · <a href="${REPO_URL}" rel="noopener">source on GitHub</a></span><nav aria-label="Footer"><a href="/how">How it works</a><a href="/store">Store</a><a href="/docs">Docs</a><a href="/blog">Blog</a><a href="/privacy">Privacy</a><a href="/security">Security</a><a href="/terms">Terms</a></nav></div></footer>
<script>{const root=document.documentElement,$$=s=>[...document.querySelectorAll(s)];
const lab=()=>$$('.tgl').forEach(b=>b.setAttribute('aria-label',root.dataset.theme==='dark'?'Switch to light mode':'Switch to dark mode'));
$$('.tgl').forEach(b=>b.addEventListener('click',()=>{const t=root.dataset.theme==='dark'?'light':'dark';root.dataset.theme=t;try{localStorage.setItem('ms-theme',t)}catch(e){}lab()}));lab();
const m=document.querySelector('.menu'),s=document.getElementById('sheet');m.addEventListener('click',()=>{const o=s.classList.toggle('open');m.setAttribute('aria-expanded',o)});}</script>
${LIBS}${FX_TAIL}
<script>${o.js}</script>
</body>
</html>`;
}
