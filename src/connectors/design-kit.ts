// Built-in "design-kit" module: pure functions, no upstream, no storage. Free on every branch it is added to.
import type { McpTool } from '../lib';

type Result = { content: Array<{ type: 'text'; text: string }>; isError?: boolean };
const out = (v: unknown): Result => ({ content: [{ type: 'text', text: typeof v === 'string' ? v : JSON.stringify(v, null, 2) }] });
const fail = (t: string): Result => ({ content: [{ type: 'text', text: t }], isError: true });

// [display, body, mono, mood]. Google Fonts except FONTSHARE names; no Inter/Roboto as display.
const FONTSHARE = new Set(['Clash Display', 'Satoshi', 'Gambetta', 'General Sans']);
const PAIRS: [string, string, string, string][] = [
  ['Fraunces', 'Instrument Sans', 'JetBrains Mono', 'editorial warm'],
  ['Space Grotesk', 'IBM Plex Sans', 'IBM Plex Mono', 'technical'],
  ['Instrument Serif', 'Geist', 'Geist Mono', 'quiet luxury'],
  ['Syne', 'Manrope', 'Space Mono', 'bold studio'],
  ['DM Serif Display', 'DM Sans', 'DM Mono', 'classic product'],
  ['Bricolage Grotesque', 'Figtree', 'Fira Code', 'friendly startup'],
  ['Playfair Display', 'Source Sans 3', 'Source Code Pro', 'magazine'],
  ['Archivo Black', 'Archivo', 'JetBrains Mono', 'poster'],
  ['Cormorant Garamond', 'Karla', 'IBM Plex Mono', 'gallery'],
  ['Unbounded', 'Onest', 'Martian Mono', 'futurist'],
  ['Clash Display', 'Satoshi', 'JetBrains Mono', 'agency'],
  ['Newsreader', 'Public Sans', 'Roboto Mono', 'news'],
  ['Familjen Grotesk', 'Hanken Grotesk', 'Red Hat Mono', 'swiss'],
  ['Bodoni Moda', 'Jost', 'DM Mono', 'fashion'],
  ['Sora', 'Plus Jakarta Sans', 'Fira Code', 'fintech'],
  ['Righteous', 'Nunito Sans', 'Ubuntu Mono', 'playful retro'],
  ['Libre Caslon Display', 'Libre Franklin', 'Courier Prime', 'literary'],
  ['Big Shoulders Display', 'Barlow', 'Share Tech Mono', 'industrial'],
  ['Lora', 'Work Sans', 'Inconsolata', 'blog'],
  ['Outfit', 'Atkinson Hyperlegible', 'JetBrains Mono', 'accessible'],
  ['Chivo', 'Chivo', 'Chivo Mono', 'single-family utility'],
  ['Spectral', 'Rubik', 'Space Mono', 'scholarly'],
  ['Anton', 'Lato', 'Overpass Mono', 'sports'],
  ['Young Serif', 'Albert Sans', 'Sometype Mono', 'craft food'],
  ['Gloock', 'Schibsted Grotesk', 'Azeret Mono', 'publication'],
  ['Bebas Neue', 'Montserrat', 'Roboto Mono', 'event'],
  ['Zilla Slab', 'Mulish', 'Fira Code', 'docs'],
  ['Epilogue', 'Epilogue', 'Space Mono', 'minimal mono-family'],
  ['Literata', 'Nunito', 'Cousine', 'reading app'],
  ['Tenor Sans', 'Raleway', 'Anonymous Pro', 'wellness'],
  ['Red Hat Display', 'Red Hat Text', 'Red Hat Mono', 'enterprise'],
  ['Darker Grotesque', 'Mona Sans', 'Hubot Sans', 'dev tool'],
  ['Prata', 'Questrial', 'Overpass Mono', 'hospitality'],
  ['Krona One', 'Lexend', 'Lekton', 'kids edtech'],
  ['Abril Fatface', 'Poppins', 'Courier Prime', 'campaign'],
  ['Rethink Sans', 'Rethink Sans', 'Geist Mono', 'saas neutral'],
  ['Italiana', 'Didact Gothic', 'IBM Plex Mono', 'architecture'],
  ['Alegreya', 'Alegreya Sans', 'Fira Mono', 'humanist'],
  ['Teko', 'Titillium Web', 'Share Tech Mono', 'gaming hud'],
  ['Gambetta', 'General Sans', 'JetBrains Mono', 'portfolio'],
  ['Hedvig Letters Serif', 'Hedvig Letters Sans', 'Spline Sans Mono', 'calm brand'],
];

const hex = (h: string) => {
  const m = String(h).trim().replace('#', '');
  const v = m.length === 3 ? m.split('').map((c) => c + c).join('') : m;
  if (!/^[0-9a-f]{6}$/i.test(v)) throw new Error(`Not a hex colour: ${h}`);
  return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16) / 255);
};
const lum = (h: string) => {
  const [r, g, b] = hex(h).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100;
};
const toHex = (rgb: number[]) => '#' + rgb.map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16).padStart(2, '0')).join('');
const mix = (a: string, b: string, t: number) => toHex(hex(a).map((c, i) => c + (hex(b)[i] - c) * t));

const TOOLS: McpTool[] = [
  { name: 'design_font_pairings', description: 'Curated Google Fonts pairings (display, body, mono) filtered by mood keyword.', inputSchema: { type: 'object', properties: { vibe: { type: 'string' }, category: { type: 'string' }, limit: { type: 'number' } } } },
  { name: 'design_contrast_audit', description: 'WCAG 2.x contrast ratio for fg/bg (or a list of pairs), AA/AAA verdicts and the nearest passing fg.', inputSchema: { type: 'object', properties: { fg: { type: 'string' }, bg: { type: 'string' }, pairs: { type: 'array', items: { type: 'object', properties: { fg: { type: 'string' }, bg: { type: 'string' }, label: { type: 'string' } }, required: ['fg', 'bg'] } } } } },
  { name: 'design_palette_tokens', description: 'Builds light and dark semantic CSS tokens from one accent hex.', inputSchema: { type: 'object', properties: { baseHex: { type: 'string' }, mode: { type: 'string', enum: ['dark', 'light', 'both'] }, neutral_dark: { type: 'string' }, neutral_light: { type: 'string' } }, required: ['baseHex'] } },
  { name: 'design_layout_critique_rubric', description: 'A scored rubric for critiquing a page layout: hierarchy, rhythm, density, focus, motion, accessibility.', inputSchema: { type: 'object', properties: { surfaceType: { type: 'string', enum: ['saas-landing', 'dashboard', 'storefront', 'docs', 'mobile'] } } } },
];

export function designKitProvider() {
  return {
    async listTools() {
      return TOOLS;
    },
    async callTool(name: string, args: any): Promise<Result> {
      try {
        if (name === 'design_font_pairings') {
          const q = String(args?.vibe || args?.mood || args?.category || '').toLowerCase();
          const limit = Math.min(40, Math.max(1, Number(args?.limit) || 8));
          const rows = PAIRS.filter((p) => !q || p[3].includes(q) || p.slice(0, 3).some((f) => f.toLowerCase().includes(q)));
          const fam = (f: string, w: string) => `family=${f.replace(/ /g, '+')}:wght@${w}`;
          const link = (fs: [string, string][]) => {
            const g = fs.filter(([f]) => !FONTSHARE.has(f));
            const s2 = fs.filter(([f]) => FONTSHARE.has(f));
            return [
              g.length && `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?${g.map(([f, w]) => fam(f, w)).join('&')}&display=swap">`,
              s2.length && `<link rel="stylesheet" href="https://api.fontshare.com/v2/css?${s2.map(([f]) => `f[]=${f.toLowerCase().replace(/ /g, '-')}@400,500,700`).join('&')}&display=swap">`,
            ].filter(Boolean).join('\n');
          };
          return out(
            (rows.length ? rows : PAIRS).slice(0, limit).map(([display, body, mono, mood]) => ({
              display,
              body,
              mono,
              mood,
              weights: { display: '500;700', body: '400;500;600', mono: '400;500' },
              type_scale_ratio: /editorial|magazine|literary|gallery|fashion|publication/.test(mood) ? 1.333 : 1.25,
              link: link([[display, '500;700'], [body, '400;500;600'], [mono, '400;500']]),
            })),
          );
        }
        if (name === 'design_contrast_audit') {
          const pairs = Array.isArray(args?.pairs) ? args.pairs.slice(0, 50) : args?.fg && args?.bg ? [{ fg: args.fg, bg: args.bg }] : [];
          if (!pairs.length) return fail('pairs must be a non-empty array of {fg, bg}.');
          return out(
            pairs.map((p: any) => {
              const r = ratio(p.fg, p.bg);
              let fix: string | undefined;
              if (r < 4.5) {
                const toward = lum(p.bg) > 0.18 ? '#000000' : '#ffffff';
                for (let t = 0.05; t <= 1.001; t += 0.05) {
                  const c = mix(p.fg, toward, t);
                  if (ratio(c, p.bg) >= 4.5) { fix = c; break; }
                }
              }
              return { label: p.label, fg: p.fg, bg: p.bg, ratio: r, aa_text: r >= 4.5, aa_large: r >= 3, aa_ui: r >= 3, aaa_text: r >= 7, nearest_aa_fg: fix };
            }),
          );
        }
        if (name === 'design_palette_tokens') {
          const a = String(args?.accent || args?.baseHex);
          hex(a);
          const dk = String(args?.neutral_dark || '#0d0e10');
          const lt = String(args?.neutral_light || '#f6f4ef');
          const mode = (bg: string, fg: string) => ({
            '--bg': bg,
            '--surface': mix(bg, fg, 0.04),
            '--surface-2': mix(bg, fg, 0.08),
            '--line': mix(bg, fg, 0.14),
            '--text': mix(fg, bg, 0.06),
            '--text-2': mix(fg, bg, 0.32),
            '--muted': mix(fg, bg, 0.5),
            '--accent': a,
            '--accent-ink': ratio('#ffffff', a) >= ratio('#111111', a) ? '#ffffff' : '#111111',
            '--accent-soft': mix(bg, a, 0.16),
          });
          const dark = mode(dk, lt);
          const light = mode(lt, dk);
          const check = (m: Record<string, string>) => ({ text_on_bg: ratio(m['--text'], m['--bg']), muted_on_bg: ratio(m['--muted'], m['--bg']), accent_on_bg: ratio(a, m['--bg']) });
          const sem = { '--ok': '#1f9d63', '--warn': '#c98a12', '--danger': '#d93b30' };
          const m = String(args?.mode || '');
          const res: Record<string, unknown> = { semantic: sem };
          if (m !== 'light') res.dark = { tokens: dark, contrast: check(dark) };
          if (m !== 'dark') res.light = { tokens: light, contrast: check(light) };
          return out(res);
        }
        if (name === 'design_layout_critique_rubric') {
          return out({
            surface: args?.surfaceType || args?.surface || 'page',
            extra: ({
              'saas-landing': 'One promise above the fold; proof before price; one CTA style repeated, never three.',
              dashboard: 'Numbers first, labels second; empty and error states designed; no chart without a question it answers.',
              storefront: 'Search and filters visible at 390px; price and install cost on every card; no infinite grid without counts.',
              docs: 'Left nav mirrors URL; code blocks copyable; every page ends with the next page.',
              mobile: 'Thumb reach for primary action; no hover-only affordances; 16px minimum body.',
            } as Record<string, string>)[String(args?.surfaceType || args?.surface || '')],
            anti_slop: ['No purple-blue gradients', 'No Inter/Roboto as display', 'No transition: all', 'No lorem or AI buzzwords', 'No emoji as icons'],
            scale: '0-3 per row; ship at 15+ of 18 with no row below 2',
            rows: [
              { area: 'Hierarchy', ask: 'Can a stranger name the page job and the one next action in 3 seconds?' },
              { area: 'Rhythm', ask: 'Do section spacing and type sizes follow one scale, with no one-off values?' },
              { area: 'Density', ask: 'Does each section do one job, with copy cut to what changes a decision?' },
              { area: 'Focus', ask: 'Is there one primary action per view, and are secondary links visibly quieter?' },
              { area: 'Motion', ask: 'Does motion explain order or state, respect reduced-motion, and avoid layout shift?' },
              { area: 'Access', ask: 'Text 4.5:1, targets 44px on touch, visible focus, works at 390px wide?' },
            ],
          });
        }
        return fail(`Unknown design-kit tool ${name}`);
      } catch (e: any) {
        return fail(String(e?.message || e));
      }
    },
  };
}
