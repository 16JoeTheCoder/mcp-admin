#!/usr/bin/env node
// Builds seeds/official-catalog.sql (gitignored) from upstream skill repos + the 3 ModuSkill rulebooks.
// Run: node scripts/seed-official-catalog.mjs
// Then: npx wrangler d1 execute mcp-hub-db --local --file=seeds/official-catalog.sql   (or --remote)
// Third-party skill text is fetched at seed time and never committed. Idempotent: re-running updates rows in place.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const RAW = (repo, path) => `https://raw.githubusercontent.com/${repo}/HEAD/${path}`;
const RULEBOOK = (n) => `src/catalog/rulebooks/${n}.md`;
const A = 'anthropics/skills', V = 'vercel-labs/agent-skills', CF = 'cloudflare/skills', SP = 'obra/superpowers', EX = 'expo/skills';

// [branch, slug, repo, path]  (repo null = ModuSkill rulebook)
export const CATALOG = [
  ['web-design', 'frontend-design', A, 'skills/frontend-design/SKILL.md'],
  ['web-design', 'impeccable-ui-craft', 'pbakaus/impeccable', 'plugin/skills/impeccable/SKILL.md'],
  ['web-design', 'web-design-guidelines', V, 'skills/web-design-guidelines/SKILL.md'],
  ['web-design', 'react-composition-patterns', V, 'skills/composition-patterns/SKILL.md'],
  ['web-design', 'openai-figma-implement-design', 'openai/skills', 'skills/.curated/figma-implement-design/SKILL.md'],
  ['web-design', 'ui-ux-pro-max', 'nextlevelbuilder/ui-ux-pro-max-skill', '.claude/skills/ui-ux-pro-max/SKILL.md'],
  ['web-design', 'emil-micro-interactions', 'emilkowalski/skills', 'skills/emil-design-eng/SKILL.md'],
  ['web-design', 'gsap-choreography', 'greensock/gsap-skills', 'skills/gsap-timeline/SKILL.md'],
  ['web-design', 'taste-anti-slop-audit', 'Leonxlnx/taste-skill', 'skills/taste-skill/SKILL.md'],
  ['graphic-design', 'brand-guidelines', A, 'skills/brand-guidelines/SKILL.md'],
  ['graphic-design', 'canvas-design', A, 'skills/canvas-design/SKILL.md'],
  ['graphic-design', 'algorithmic-art', A, 'skills/algorithmic-art/SKILL.md'],
  ['graphic-design', 'logo-design-systems', 'kaankiziltug/logo-design-skill', 'skills/logo-design/SKILL.md'],
  ['graphic-design', 'technical-diagram-design', 'cathrynlavery/diagram-design', 'skills/diagram-design/SKILL.md'],
  ['graphic-design', 'drawio-architecture-xml', 'Agents365-ai/drawio-skill', 'skills/drawio-skill/SKILL.md'],
  ['graphic-design', 'mono-color-editorial', 'yanliudesign/mono-color-skill', 'SKILL.md'],
  ['web-perf', 'react-best-practices', V, 'skills/react-best-practices/SKILL.md'],
  ['web-perf', 'web-quality-cwv-audit', 'addyosmani/web-quality-skills', 'skills/core-web-vitals/SKILL.md'],
  ['web-perf', 'cloudflare-web-perf', CF, 'skills/web-perf/SKILL.md'],
  ['web-perf', 'fix-layout-shift-cls', 'emilkowalski/skills', 'skills/fix-layout-shift/SKILL.md'],
  ['web-perf', 'gsap-gpu-performance', 'greensock/gsap-skills', 'skills/gsap-performance/SKILL.md'],
  ['systems-backend', 'cloudflare-workers-best-practices', CF, 'skills/workers-best-practices/SKILL.md'],
  ['systems-backend', 'cloudflare-durable-objects', CF, 'skills/durable-objects/SKILL.md'],
  ['systems-backend', 'cloudflare-agents-sdk', CF, 'skills/agents-sdk/SKILL.md'],
  ['systems-backend', 'cloudflare-wrangler-deploy', CF, 'skills/wrangler/SKILL.md'],
  ['systems-backend', 'nodejs-backend-patterns', 'wshobson/agents', 'plugins/javascript-typescript/skills/nodejs-backend-patterns/SKILL.md'],
  ['systems-backend', 'stripe-best-practices', 'stripe/ai', 'providers/claude/plugin/skills/stripe-best-practices/SKILL.md'],
  ['systems-backend', 'api-security-ssrf-hardening', null, 'api-security-ssrf-hardening'],
  ['databases-data', 'supabase-full-stack', 'supabase/agent-skills', 'skills/supabase/SKILL.md'],
  ['databases-data', 'postgres-performance-rls', 'supabase/agent-skills', 'skills/supabase-postgres-best-practices/SKILL.md'],
  ['databases-data', 'postgresql-table-design', 'wshobson/agents', 'plugins/database-design/skills/postgresql-table-design/SKILL.md'],
  ['databases-data', 'd1-sqlite-edge-migrations', null, 'd1-sqlite-edge-migrations'],
  ['engineering-workflow', 'superpowers-brainstorming', SP, 'skills/brainstorming/SKILL.md'],
  ['engineering-workflow', 'superpowers-writing-plans', SP, 'skills/writing-plans/SKILL.md'],
  ['engineering-workflow', 'superpowers-tdd-loop', SP, 'skills/test-driven-development/SKILL.md'],
  ['engineering-workflow', 'superpowers-systematic-debugging', SP, 'skills/systematic-debugging/SKILL.md'],
  ['engineering-workflow', 'superpowers-code-review', SP, 'skills/requesting-code-review/SKILL.md'],
  ['engineering-workflow', 'superpowers-verification-gate', SP, 'skills/verification-before-completion/SKILL.md'],
  ['mobile-crossplatform', 'expo-building-native-ui', EX, 'plugins/expo/skills/expo-native-ui/SKILL.md'],
  ['mobile-crossplatform', 'expo-api-routes-eas', EX, 'plugins/expo/skills/eas-hosting/SKILL.md'],
  ['mobile-crossplatform', 'expo-ui-components', EX, 'plugins/expo/skills/expo-ui/SKILL.md'],
  ['mobile-crossplatform', 'react-native-perf-patterns', V, 'skills/react-native-skills/SKILL.md'],
  ['game-arch', 'gamedev-architecture-router', 'gamedev-skills/awesome-gamedev-agent-skills', 'router/SKILL.md'],
  ['game-arch', 'glsl-shader-art-coding', 'gokayfem/shader-skills', 'skills/shader-art-coding/SKILL.md'],
  ['game-arch', 'threejs-gameplay-systems', 'majidmanzarpour/threejs-game-skills', 'skills/threejs-gameplay-systems/SKILL.md'],
  ['game-arch', 'threejs-qa-release', 'majidmanzarpour/threejs-game-skills', 'skills/threejs-qa-release/SKILL.md'],
  ['game-arch', 'godot-4-deterministic-systems', null, 'godot-4-deterministic-systems'],
  ['docs-writing', 'doc-coauthoring', A, 'skills/doc-coauthoring/SKILL.md'],
  ['docs-writing', 'claude-api-harness', A, 'skills/claude-api/SKILL.md'],
  ['docs-writing', 'vercel-writing-handbook', V, 'skills/writing-guidelines/SKILL.md'],
  ['docs-writing', 'pdf-extraction', A, 'skills/pdf/SKILL.md'],
  ['3d-forma', 'sculta-cad-skill', 'wrong-nebula/sculta', 'SKILL.md'],
  ['3d-forma', 'sculta-pipe-grammar', 'wrong-nebula/sculta', 'grammar/sculta_pipe.gbnf'],
];

const MAX = 80_000; // keep each statement under D1's 100 KB SQL limit
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

const out = ['-- Generated by scripts/seed-official-catalog.mjs. Do not commit.'];
const failed = [];
for (const [branch, slug, repo, path] of CATALOG) {
  let md, source;
  try {
    if (repo) {
      source = `https://github.com/${repo}/blob/HEAD/${path}`;
      const r = await fetch(RAW(repo, path));
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      md = await r.text();
      if (path.endsWith('.gbnf')) md = `# ${slug}\n\nGBNF grammar for Sculta pipe and sweep scripts. Constrain model output to it.\n\n\`\`\`gbnf\n${md}\n\`\`\`\n`;
    } else {
      source = `https://github.com/16JoeTheCoder/mcp-admin/blob/main/${RULEBOOK(path)}`;
      md = readFileSync(new URL(`../${RULEBOOK(path)}`, import.meta.url), 'utf8');
    }
  } catch (e) {
    failed.push(`${slug}: ${e.message}`);
    continue;
  }
  if (md.length > MAX) md = md.slice(0, MAX) + `\n\n[Truncated. Full text: ${source}]\n`;
  const id = `official:${slug}`;
  out.push(
    `INSERT INTO skills (id, pack_name, title, path, source_url, content_md, byte_size, tier) VALUES (${q(id)}, ${q('official-' + branch)}, ${q(slug)}, ${q(path)}, ${q(source)}, ${q(md)}, ${Buffer.byteLength(md)}, 'official')
ON CONFLICT(id) DO UPDATE SET content_md = excluded.content_md, byte_size = excluded.byte_size, source_url = excluded.source_url, tier = 'official';`,
    `INSERT OR IGNORE INTO branch_skills (branch_slug, skill_id, enabled) VALUES (${q(branch)}, ${q(id)}, 1);`,
  );
}
const packs = [...new Set(CATALOG.map((c) => c[0]))];
out.push(`INSERT OR IGNORE INTO skill_packs (pack_name, repo_url) VALUES ${packs.map((b) => `(${q('official-' + b)}, '')`).join(', ')};`);
mkdirSync(new URL('../seeds/', import.meta.url), { recursive: true });
writeFileSync(new URL('../seeds/official-catalog.sql', import.meta.url), out.join('\n') + '\n');
console.log(`official skills: ${CATALOG.length - failed.length}/${CATALOG.length} across ${packs.length} branches -> seeds/official-catalog.sql`);
if (failed.length) {
  console.error('failed:\n  ' + failed.join('\n  '));
  process.exit(1);
}
