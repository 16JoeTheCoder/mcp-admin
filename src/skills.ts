import type { Env } from './lib';

const ROOT_SKIP = /^(readme|license|changelog|contributing|code_of_conduct|security|agents|claude)\.md$/i;
const MAX_FILES = 400;
const PAGE = 40; // Workers Free allows 50 subrequests per invocation
const MAX_BYTES = 300_000;

export interface ImportRequest {
  url: string;
  branch_slug: string;
  category?: string;
  name_prefix?: string;
  offset?: number;
}

interface Parsed {
  owner: string;
  repo: string;
  ref: string;
  path: string;
}

export function parseGithub(input: string): Parsed {
  let s = input.trim().replace(/\.git$/, '').replace(/\/+$/, '');
  s = s.replace(/^https?:\/\/(www\.)?github\.com\//, '');
  const parts = s.split('/').filter(Boolean);
  if (parts.length < 2) throw new Error('Expected a GitHub URL like https://github.com/owner/repo/tree/main/path');
  const [owner, repo, mode, ref, ...rest] = parts;
  if (mode === 'tree' || mode === 'blob') return { owner, repo, ref: ref || 'HEAD', path: rest.join('/') };
  return { owner, repo, ref: 'HEAD', path: parts.slice(2).join('/') };
}

async function gh(env: Env, url: string) {
  const headers: Record<string, string> = { 'user-agent': 'mcp-hub-skill-importer', accept: 'application/vnd.github+json' };
  if (env.GITHUB_TOKEN) headers.authorization = `Bearer ${env.GITHUB_TOKEN}`;
  const r = await fetch(url, { headers });
  if (!r.ok) throw new Error(`GitHub ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json<any>();
}

function skillName(base: string, file: string, prefix: string) {
  const rel = (base ? file.slice(base.length).replace(/^\//, '') : file).replace(/\.md$/i, '');
  if (rel === 'SKILL') return prefix;
  if (/(^|\/)SKILL$/.test(rel)) return rel.replace(/\/SKILL$/, '').split('/').pop()!;
  // nest references under the owning skill folder when the base itself is a multi-skill folder
  return `${prefix}/${rel}`;
}

type Blob = { path: string; size: number };

/** Repo file listing: KV cache → GitHub trees API → jsDelivr flat listing (no API rate limit on shared egress IPs). */
async function listBlobs(env: Env, p: Parsed): Promise<{ blobs: Blob[]; ref: string }> {
  const key = `ghtree:${p.owner}/${p.repo}@${p.ref}`;
  const cached = await env.MCP_KV.get<{ blobs: Blob[]; ref: string }>(key, 'json');
  if (cached) return cached;
  let out: { blobs: Blob[]; ref: string } | null = null;
  let firstErr: unknown;
  try {
    const tree = await gh(env, `https://api.github.com/repos/${p.owner}/${p.repo}/git/trees/${encodeURIComponent(p.ref)}?recursive=1`);
    out = { blobs: (tree.tree || []).filter((t: any) => t.type === 'blob').map((t: any) => ({ path: t.path, size: t.size })), ref: p.ref };
  } catch (e) {
    firstErr = e;
    for (const ref of p.ref === 'HEAD' ? ['main', 'master'] : [p.ref]) {
      const r = await fetch(`https://data.jsdelivr.com/v1/packages/gh/${p.owner}/${p.repo}@${encodeURIComponent(ref)}?structure=flat`, {
        headers: { 'user-agent': 'mcp-hub-skill-importer' },
      });
      if (!r.ok) continue;
      const j = await r.json<{ files: { name: string; size: number }[] }>();
      out = { blobs: j.files.map((f) => ({ path: f.name.replace(/^\//, ''), size: f.size })), ref };
      break;
    }
  }
  if (!out) throw firstErr instanceof Error ? firstErr : new Error('Could not list repository files');
  await env.MCP_KV.put(key, JSON.stringify(out), { expirationTtl: 900 });
  return out;
}

/** Recursively fetch .md files from a GitHub repo/folder. Only text is fetched; nothing is executed. */
export async function importSkills(env: Env, req: ImportRequest) {
  const p = parseGithub(req.url);
  const listed = await listBlobs(env, p);
  const blobs = listed.blobs;
  p.ref = listed.ref;

  let base = p.path;
  const under = (b: string) => blobs.filter((t) => (b ? t.path === b || t.path.startsWith(b + '/') : true));
  // shorthand support: owner/repo/<name> → owner/repo/skills/<name>
  if (base && !under(base).length && under(`skills/${base}`).length) base = `skills/${base}`;
  if (base && !under(base).length) throw new Error(`Path "${base}" not found in ${p.owner}/${p.repo}`);

  const files = under(base)
    .filter((t) => /\.md$/i.test(t.path) && t.size <= MAX_BYTES)
    .filter((t) => !t.path.split('/').some((seg) => seg.startsWith('.') || seg === 'node_modules'))
    .filter((t) => !(t.path.indexOf('/') < 0 && ROOT_SKIP.test(t.path)))
    .slice(0, MAX_FILES);
  if (!files.length) throw new Error('No Markdown files found at that location');

  const baseDir = base.endsWith('.md') ? base.split('/').slice(0, -1).join('/') : base;
  const lastSeg = baseDir.split('/').pop() || '';
  const prefix = req.name_prefix?.trim() || (!lastSeg || /^skills?$/.test(lastSeg) ? p.repo : lastSeg);
  const category = req.category?.trim() || prefix;

  const results: { name: string; bytes: number }[] = [];
  const failures: string[] = [];
  let missing = 0;
  const offset = Math.max(0, Number(req.offset) || 0);
  const page = files.slice(offset, offset + PAGE);
  for (let i = 0; i < page.length; i += 10) {
    const chunk = page.slice(i, i + 10);
    const fetched = await Promise.all(
      chunk.map(async (f) => {
        const raw = `https://raw.githubusercontent.com/${p.owner}/${p.repo}/${p.ref}/${f.path}`;
        try {
          const r = await fetch(raw, { headers: { 'user-agent': 'mcp-hub-skill-importer' } });
          if (r.status === 404) {
            missing++; // listed by a cached index but gone upstream
            return null;
          }
          if (!r.ok) throw new Error(String(r.status));
          return { f, raw, md: await r.text() };
        } catch (e: any) {
          failures.push(`${f.path} (${e.message})`);
          return null;
        }
      }),
    );
    const stmts = fetched.filter(Boolean).map((x) => {
      const name = skillName(baseDir, x!.f.path, prefix);
      results.push({ name, bytes: x!.md.length });
      return env.DB.prepare(
        `INSERT INTO skills (id, branch_slug, name, category, source_url, content_md, enabled) VALUES (?, ?, ?, ?, ?, ?, 1)
         ON CONFLICT(branch_slug, name) DO UPDATE SET category = excluded.category, source_url = excluded.source_url, content_md = excluded.content_md`,
      ).bind(crypto.randomUUID(), req.branch_slug, name, category, `https://github.com/${p.owner}/${p.repo}/blob/${p.ref}/${x!.f.path}`, x!.md);
    });
    if (stmts.length) await env.DB.batch(stmts);
  }
  const next = offset + PAGE < files.length ? offset + PAGE : null;
  return { repo: `${p.owner}/${p.repo}`, path: baseDir, total: files.length, imported: results.length, missing, next_offset: next, skills: results, failures };
}
