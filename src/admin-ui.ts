import htmlRaw from './ui/admin.html';
import landingRaw from './ui/landing.html';
import tokensRaw from './ui/tokens.css';
import { AMB, FX_HEAD, FX_TAIL, REPO_URL } from './site/shell';

const html = htmlRaw.replace(/\r\n/g, '\n');
const landingHtml = landingRaw.replace(/\r\n/g, '\n');
const tokens = tokensRaw.replace(/\r\n/g, '\n');

export const adminPage = (authed: boolean) =>
  adminThemed.replace('<body data-authed="0">', `<body data-authed="${authed ? '1' : '0'}">`);

export const tokensCss = tokens;

// Light/dark: pre-paint script (no flash), the switch and its handler. Same storage key as the public pages.
export const THEME_HEAD = `<script>{let t;try{t=localStorage.getItem('ms-theme')}catch(e){}if(t!=='light'&&t!=='dark')t=matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';document.documentElement.dataset.theme=t}</script>`;
export const THEME_TOGGLE = `<button class="tgl" type="button" aria-label="Switch colour theme"><span class="tr"><span class="k"></span><svg class="sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg><svg class="moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg></span></button>`;
export const THEME_SCRIPT = `<script>{const r=document.documentElement,l=()=>document.querySelectorAll('.tgl').forEach(b=>b.setAttribute('aria-label',r.dataset.theme==='dark'?'Switch to light mode':'Switch to dark mode'));document.querySelectorAll('.tgl').forEach(b=>b.addEventListener('click',()=>{const t=r.dataset.theme==='dark'?'light':'dark';r.dataset.theme=t;try{localStorage.setItem('ms-theme',t)}catch(e){}l()}));l()}</script>`;
const themed = (h: string, before: string) =>
  h
    .replace('<link rel="stylesheet" href="/assets/tokens.css">', `<link rel="stylesheet" href="/assets/tokens.css">${THEME_HEAD}`)
    .replace(before, THEME_TOGGLE + before)
    .replace('</body>', `${THEME_SCRIPT}</body>`);
const adminThemed = themed(html, '<button class="btn primary sm" id="open-connect"');
// Landing also gets the shared Phase 3 FX: code-glyph hero layer, scroll meter, spotlight, border beam.
const landingThemed = themed(landingHtml, '<a class="btn go sm" href="/docs">')
  .replace('</head>', `${FX_HEAD}</head>`)
  .replace('{{AMB}}', AMB)
  .replace('</body>', `${FX_TAIL}</body>`);

// Landing for / (ModuSkill). Placeholders are filled per request; skill count comes from D1.
export const landingPage = (origin: string, skills: number) => {
  const host = origin.replace(/^https?:\/\//, '');
  return landingThemed
    .replaceAll('{{ORIGIN}}', origin)
    .replaceAll('{{REPO}}', REPO_URL)
    .replaceAll('{{HOST}}', host)
    .replaceAll('{{SKILLS_N}}', String(skills))
    .replaceAll('{{SKILLS}}', skills.toLocaleString('en-US'));
};
