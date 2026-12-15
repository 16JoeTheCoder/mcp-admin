import { resolveBranchSlug, type Env } from './lib';

// Strict allowlist: Markdown, plain text, and GBNF grammar files ONLY.
const ALLOWED_EXT = /\.(md|txt|gbnf)$/i;
const ROOT_SKIP = /^(readme(\.[a-z-]+)?|license|changelog|contributing|code_of_conduct|security|asset-license)\.md$/i;
const BLOCKED_SEGMENTS = new Set([
  'node_modules',
  'assets',
  'swatches',
  'corpus',
  'svgs',
  'icons',
  'images',
  'scripts',
  'bin',
  'tests',
  'evals',
  'bench',
  'threejs-audio-generator',
  'threejs-3d-generator',
  'threejs-image-generator',
]);

const MAX_FILES = 400;
const PAGE = 35; // Workers Free allows 50 subrequests per invocation
const MAX_BYTES = 300_000;

export interface ImportRequest {
  url: string;
  branch_slug: string;
  pack_name?: string;
  name_prefix?: string;
  offset?: number;
  allow_root_docs?: boolean;
  include_paths?: string[];
  exclude_paths?: string[];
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

function skillTitle(base: string, file: string, packName: string) {
  const rel = (base ? file.slice(base.length).replace(/^\//, '') : file).replace(/\.(md|txt|gbnf)$/i, '');
  if (!rel || /^SKILL$/i.test(rel)) return packName;
  if (/(^|\/)SKILL$/i.test(rel)) return rel.replace(/\/SKILL$/i, '').split('/').pop()!;
  return `${packName}/${rel}`;
}

type BlobEntry = { path: string; size: number };

async function listBlobs(env: Env, p: Parsed, bypassCache = false): Promise<{ blobs: BlobEntry[]; ref: string }> {
  const key = `ghtree:${p.owner}/${p.repo}@${p.ref}`;
  if (!bypassCache) {
    const cached = await env.MCP_KV.get<{ blobs: BlobEntry[]; ref: string }>(key, 'json');
    if (cached) return cached;
  }
  let out: { blobs: BlobEntry[]; ref: string } | null = null;
  let firstErr: unknown;
  try {
    const tree = await gh(env, `https://api.github.com/repos/${p.owner}/${p.repo}/git/trees/${encodeURIComponent(p.ref)}?recursive=1`);
    out = {
      blobs: (tree.tree || []).filter((t: any) => t.type === 'blob').map((t: any) => ({ path: t.path, size: t.size })),
      ref: p.ref === 'HEAD' ? 'main' : p.ref,
    };
  } catch (e) {
    firstErr = e;
    for (const ref of p.ref === 'HEAD' ? ['main', 'master'] : [p.ref]) {
      try {
        const r = await fetch(`https://data.jsdelivr.com/v1/packages/gh/${p.owner}/${p.repo}@${encodeURIComponent(ref)}?structure=flat`, {
          headers: { 'user-agent': 'mcp-hub-skill-importer' },
        });
        if (!r.ok) continue;
        const j = await r.json<{ files: { name: string; size: number }[] }>();
        out = { blobs: (j.files || []).map((f) => ({ path: f.name.replace(/^\//, ''), size: f.size })), ref };
        break;
      } catch {}
    }
  }
  if (!out) throw firstErr instanceof Error ? firstErr : new Error('Could not list repository files');
  await env.MCP_KV.put(key, JSON.stringify(out), { expirationTtl: 900 });
  return out;
}

export function isAllowedSkillPath(filePath: string, base: string, allowRootDocs = false): boolean {
  if (!ALLOWED_EXT.test(filePath)) return false;
  const rel = base ? filePath.slice(base.length).replace(/^\//, '') : filePath;
  const segs = rel.split('/');
  for (const seg of segs.slice(0, -1)) {
    const low = seg.toLowerCase();
    if (low.startsWith('.') || BLOCKED_SEGMENTS.has(low)) return false;
  }
  if (!allowRootDocs && rel.indexOf('/') < 0 && ROOT_SKIP.test(rel)) return false;
  if (/^license(\.txt|\.md)?$/i.test(segs[segs.length - 1])) return false;
  return true;
}

/** Recursively fetch Markdown/text/GBNF files only from a GitHub repo/folder. Never executes anything. */
export async function importSkills(env: Env, req: ImportRequest, bypassCache = false) {
  const branchSlug = resolveBranchSlug(req.branch_slug);
  const p = parseGithub(req.url);
  const listed = await listBlobs(env, p, bypassCache);
  const blobs = listed.blobs;
  p.ref = listed.ref;

  let base = p.path;
  const under = (b: string) => blobs.filter((t) => (b ? t.path === b || t.path.startsWith(b + '/') : true));
  if (base && !under(base).length && under(`skills/${base}`).length) base = `skills/${base}`;
  if (base && !under(base).length) throw new Error(`Path "${base}" not found in ${p.owner}/${p.repo}`);

  const isSingleFile = ALLOWED_EXT.test(base) && blobs.some((b) => b.path === base);
  const baseDir = isSingleFile ? base.split('/').slice(0, -1).join('/') : base;

  const includeSet = req.include_paths?.length ? new Set(req.include_paths) : null;
  const excludeList = req.exclude_paths || [];

  const allUnder = under(base);
  let rejected = 0;
  const files = allUnder
    .filter((t) => {
      if (includeSet) return includeSet.has(t.path) && ALLOWED_EXT.test(t.path) && t.size <= MAX_BYTES;
      if (excludeList.some((ex) => t.path === ex || t.path.startsWith(ex + '/'))) {
        rejected++;
        return false;
      }
      const ok = isSingleFile ? ALLOWED_EXT.test(t.path) && t.size <= MAX_BYTES : isAllowedSkillPath(t.path, baseDir, req.allow_root_docs) && t.size <= MAX_BYTES;
      if (!ok) rejected++;
      return ok;
    })
    .slice(0, MAX_FILES);

  if (!files.length) throw new Error('No allowed Markdown/text/GBNF files found at that location');

  const lastSeg = baseDir.split('/').pop() || '';
  const packName = (req.pack_name || req.name_prefix || '').trim() || (!lastSeg || /^skills?$/.test(lastSeg) ? p.repo : lastSeg);

  const results: { title: string; path: string; bytes: number }[] = [];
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
            missing++;
            return null;
          }
          if (!r.ok) throw new Error(String(r.status));
          return { f, md: await r.text() };
        } catch (e: any) {
          failures.push(`${f.path} (${e.message})`);
          return null;
        }
      }),
    );

    const stmts: D1PreparedStatement[] = [];
    for (const x of fetched) {
      if (!x) continue;
      const title = skillTitle(baseDir, x.f.path, packName);
      const byteSize = new TextEncoder().encode(x.md).byteLength;
      const sourceUrl = `https://github.com/${p.owner}/${p.repo}/blob/${p.ref}/${x.f.path}`;
      const skillId = `${packName}::${x.f.path}`;
      results.push({ title, path: x.f.path, bytes: byteSize });

      stmts.push(
        env.DB.prepare(
          `INSERT INTO skills (id, pack_name, title, path, source_url, content_md, byte_size) VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(pack_name, path) DO UPDATE SET title = excluded.title, source_url = excluded.source_url, content_md = excluded.content_md, byte_size = excluded.byte_size`,
        ).bind(skillId, packName, title, x.f.path, sourceUrl, x.md, byteSize),
      );
      stmts.push(
        env.DB.prepare(
          `INSERT OR IGNORE INTO branch_skills (branch_slug, skill_id, enabled)
           SELECT ?, id, 1 FROM skills WHERE pack_name = ? AND path = ?`,
        ).bind(branchSlug, packName, x.f.path),
      );
    }
    if (stmts.length) await env.DB.batch(stmts);
  }

  await env.DB.prepare(
    `INSERT INTO skill_packs (pack_name, repo_url, synced_at) VALUES (?, ?, datetime('now'))
     ON CONFLICT(pack_name) DO UPDATE SET repo_url = excluded.repo_url, synced_at = datetime('now')`,
  )
    .bind(packName, req.url.trim())
    .run();

  const next = offset + PAGE < files.length ? offset + PAGE : null;
  return {
    pack_name: packName,
    repo: `${p.owner}/${p.repo}`,
    path: baseDir,
    total: files.length,
    imported: results.length,
    rejected_non_md: rejected,
    missing,
    next_offset: next,
    skills: results,
    failures,
  };
}
