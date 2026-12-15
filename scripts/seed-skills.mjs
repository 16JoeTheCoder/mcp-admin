// Seeds all 6 branches with vetted free-tier Markdown/grammar skill packs via /api/admin/skills/import.
// Strictly allows .md, .txt, .gbnf only; rejects scripts, binary assets, and paid-API sub-skills.
// Usage: node scripts/seed-skills.mjs  (reads .secrets.local or HUB_ORIGIN/ADMIN_PASSWORD env vars)
import { readFileSync, existsSync } from 'node:fs';

const secretsPath = new URL('../.secrets.local', import.meta.url);
const S = existsSync(secretsPath) ? JSON.parse(readFileSync(secretsPath, 'utf8')) : {};
const ORIGIN = process.env.HUB_ORIGIN || 'https://mcp.josefyang.com';
const PASSWORD = process.env.ADMIN_PASSWORD || S.ADMIN_PASSWORD;

export const VETTED_PACKS = [
  // 1. web-design
  { branch_slug: 'web-design', pack_name: 'brand-guidelines', url: 'https://github.com/anthropics/skills/tree/main/skills/brand-guidelines' },
  { branch_slug: 'web-design', pack_name: 'taste-skill', url: 'https://github.com/Leonxlnx/taste-skill/tree/main/skills/taste-skill' },
  { branch_slug: 'web-design', pack_name: 'taste-skill-classics', url: 'https://github.com/Leonxlnx/taste-skill-classics/tree/main/skills' },
  { branch_slug: 'web-design', pack_name: 'emilkowalski-skills', url: 'https://github.com/emilkowalski/skills/tree/main/skills' },
  { branch_slug: 'web-design', pack_name: 'stitch-design-md', url: 'https://github.com/google-labs-code/stitch-skills/tree/main/plugins/stitch-utilities/skills/design-md' },
  { branch_slug: 'web-design', pack_name: 'stitch-shadcn-ui', url: 'https://github.com/google-labs-code/stitch-skills/tree/main/plugins/stitch-build/skills/shadcn-ui' },
  { branch_slug: 'web-design', pack_name: 'stitch-loop', url: 'https://github.com/google-labs-code/stitch-skills/tree/main/plugins/stitch-utilities/skills/stitch-loop' },
  { branch_slug: 'web-design', pack_name: 'ui-ux-pro-max', url: 'https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/tree/main/.claude/skills/ui-ux-pro-max' },

  // 2. graphic-design
  { branch_slug: 'graphic-design', pack_name: 'logo-design', url: 'https://github.com/kaankiziltug/logo-design-skill/tree/main/skills/logo-design' },
  {
    branch_slug: 'graphic-design',
    pack_name: 'anatomy',
    url: 'https://github.com/wheresryan22/anatomy',
    include_paths: [
      'SKILL.md',
      'references/3d.md',
      'references/craft.md',
      'references/kit.md',
      'references/motion.md',
      'references/react.md',
      'references/verify.md',
      'references/walkthrough.md',
      'references/webgl.md',
    ],
  },
  { branch_slug: 'graphic-design', pack_name: 'diagram-design', url: 'https://github.com/cathrynlavery/diagram-design/tree/main/skills/diagram-design' },
  { branch_slug: 'graphic-design', pack_name: 'drawio-skill', url: 'https://github.com/Agents365-ai/drawio-skill/tree/main/skills/drawio-skill' },
  { branch_slug: 'graphic-design', pack_name: 'canvas-design', url: 'https://github.com/anthropics/skills/tree/main/skills/canvas-design' },
  { branch_slug: 'graphic-design', pack_name: 'algorithmic-art', url: 'https://github.com/anthropics/skills/tree/main/skills/algorithmic-art' },
  { branch_slug: 'graphic-design', pack_name: 'designskills', url: 'https://github.com/ArnavPuri/designskills/tree/main/skills' },
  { branch_slug: 'graphic-design', pack_name: 'mono-color-skill', url: 'https://github.com/yanliudesign/mono-color-skill', include_paths: ['SKILL.md', 'design-system/BOARD-DIRECTION.md'] },
  {
    branch_slug: 'graphic-design',
    pack_name: 'poster-style-transfer',
    url: 'https://github.com/jiemianduan/poster-style-transfer',
    include_paths: ['SKILL.md', 'references/fidelity-rubric.md', 'references/poster-archetypes.md', 'references/poster-style-spec.md'],
  },
  { branch_slug: 'graphic-design', pack_name: 'muted-zine-poster', url: 'https://github.com/moonlin1213/muted-zine-poster-v01', include_paths: ['SKILL.md'] },

  // 3. web-perf
  { branch_slug: 'web-perf', pack_name: 'react-best-practices', url: 'https://github.com/vercel-labs/agent-skills/tree/main/skills/react-best-practices' },
  { branch_slug: 'web-perf', pack_name: 'web-quality-skills', url: 'https://github.com/addyosmani/web-quality-skills/tree/main/skills' },
  { branch_slug: 'web-perf', pack_name: 'emilkowalski-skills', url: 'https://github.com/emilkowalski/skills/tree/main/skills' },
  { branch_slug: 'web-perf', pack_name: 'gsap-performance', url: 'https://github.com/greensock/gsap-skills/tree/main/skills/gsap-performance' },
  { branch_slug: 'web-perf', pack_name: 'cloudflare-web-perf', url: 'https://github.com/cloudflare/skills/tree/main/skills/web-perf' },
  { branch_slug: 'web-perf', pack_name: 'workers-best-practices', url: 'https://github.com/cloudflare/skills/tree/main/skills/workers-best-practices' },

  // 4. game-arch
  { branch_slug: 'game-arch', pack_name: 'gamedev-router', url: 'https://github.com/gamedev-skills/awesome-gamedev-agent-skills/tree/main/router' },
  { branch_slug: 'game-arch', pack_name: 'gamedev-godot', url: 'https://github.com/gamedev-skills/awesome-gamedev-agent-skills/tree/main/skills/godot' },
  { branch_slug: 'game-arch', pack_name: 'gamedev-threejs', url: 'https://github.com/gamedev-skills/awesome-gamedev-agent-skills/tree/main/skills/web-engines' },
  { branch_slug: 'game-arch', pack_name: 'shader-art-coding', url: 'https://github.com/gokayfem/shader-skills/tree/main/skills/shader-art-coding' },
  { branch_slug: 'game-arch', pack_name: 'threejs-game-director', url: 'https://github.com/majidmanzarpour/threejs-game-skills/tree/main/skills/threejs-game-director' },
  { branch_slug: 'game-arch', pack_name: 'threejs-gameplay-systems', url: 'https://github.com/majidmanzarpour/threejs-game-skills/tree/main/skills/threejs-gameplay-systems' },
  { branch_slug: 'game-arch', pack_name: 'threejs-aaa-graphics-builder', url: 'https://github.com/majidmanzarpour/threejs-game-skills/tree/main/skills/threejs-aaa-graphics-builder' },
  { branch_slug: 'game-arch', pack_name: 'threejs-qa-release', url: 'https://github.com/majidmanzarpour/threejs-game-skills/tree/main/skills/threejs-qa-release' },

  // 5. 3d-forma
  {
    branch_slug: '3d-forma',
    pack_name: 'sculta',
    url: 'https://github.com/wrong-nebula/sculta',
    include_paths: ['SKILL.md', 'AGENTS.md', 'llms.txt', 'grammar/sculta_pipe.gbnf'],
  },

  // 6. systems-backend
  { branch_slug: 'systems-backend', pack_name: 'cloudflare-durable-objects', url: 'https://github.com/cloudflare/skills/tree/main/skills/durable-objects' },
  { branch_slug: 'systems-backend', pack_name: 'cloudflare-wrangler', url: 'https://github.com/cloudflare/skills/tree/main/skills/wrangler' },
  { branch_slug: 'systems-backend', pack_name: 'wshobson-backend-dev', url: 'https://github.com/wshobson/agents/tree/main/plugins/backend-development/skills' },
  { branch_slug: 'systems-backend', pack_name: 'wshobson-api-scaffolding', url: 'https://github.com/wshobson/agents/tree/main/plugins/api-scaffolding/skills' },
];

if (import.meta.url === `file://${process.argv[1]}`) {
  if (!PASSWORD) throw new Error('ADMIN_PASSWORD env or .secrets.local required');
  const login = await fetch(`${ORIGIN}/api/admin/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: PASSWORD }),
  });
  const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
  if (!login.ok) throw new Error('login failed ' + login.status);

  for (const s of VETTED_PACKS) {
    let offset = 0,
      imported = 0,
      failed = [],
      status = 0,
      error = '';
    do {
      const r = await fetch(`${ORIGIN}/api/admin/skills/import`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-hub-csrf': '1', cookie },
        body: JSON.stringify({ ...s, offset }),
      });
      const j = await r.json();
      status = r.status;
      if (j.error) {
        error = j.error;
        break;
      }
      imported += j.imported;
      failed.push(...(j.failures || []));
      offset = j.next_offset;
    } while (offset != null);
    console.log(`[${s.branch_slug}] ${s.pack_name} → ${status} ${error || `${imported} files${failed.length ? `, failed: ${failed.join(', ')}` : ''}`}`);
  }
}
