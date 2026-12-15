-- Non-destructive migration to 6-branch shared-plugin hub schema
-- Preserves all existing encrypted_token values, A1 OAuth config, and skills.

-- 1. Extend branches with sort_order and seed the 6 canonical branches
ALTER TABLE branches ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 100;

INSERT OR REPLACE INTO branches (slug, name, description, sort_order) VALUES
  ('web-design', 'Web Design', 'Frontend UI/UX, component registries, browser automation, motion and design systems.', 1),
  ('graphic-design', 'Graphic Design', 'Brand identity, logos, posters, diagrams, typography and visual composition.', 2),
  ('web-perf', 'Web Perf', 'Core Web Vitals, React & animation performance, layout shift fixes and edge speed.', 3),
  ('game-arch', 'Game Arch', 'Game architecture, Godot, Three.js systems, shaders and QA release pipelines.', 4),
  ('3d-forma', '3D Forma', 'Parametric 3D polyhedral & CAD modeling powered by Sculta Rust WASM.', 5),
  ('systems-backend', 'Systems & Backend', 'Cloudflare Workers, Durable Objects, APIs, Node.js architecture and distributed systems.', 6);

-- 2. Create global connectors table and migrate existing credentials verbatim
CREATE TABLE connectors_new (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('builtin', 'remote')),
  endpoint_url TEXT NOT NULL DEFAULT '',
  auth_header TEXT NOT NULL DEFAULT 'Authorization',
  encrypted_token TEXT,
  config_json TEXT NOT NULL DEFAULT '{}',
  last_status TEXT,
  last_checked_at TEXT
);

INSERT OR IGNORE INTO connectors_new (
  id, name, kind, endpoint_url, auth_header, encrypted_token, config_json, last_status, last_checked_at
)
SELECT
  name AS id,
  name,
  kind,
  endpoint_url,
  auth_header,
  encrypted_token,
  config_json,
  last_status,
  last_checked_at
FROM connectors;

INSERT OR IGNORE INTO connectors_new (id, name, kind, endpoint_url, auth_header, config_json) VALUES
  ('sculta', 'sculta', 'builtin', 'wasm:sculta', '', '{"label":"Sculta 3D","description":"Pure-Rust WASM 3D polyhedral & CAD engine (eval, inspect, tx, GLB/SVG/PNG/STEP export)."}');

-- 3. Create global skills table and migrate existing skills verbatim
CREATE TABLE skills_new (
  id TEXT PRIMARY KEY,
  pack_name TEXT NOT NULL,
  title TEXT NOT NULL,
  path TEXT NOT NULL,
  source_url TEXT NOT NULL DEFAULT '',
  content_md TEXT NOT NULL DEFAULT '',
  byte_size INTEGER NOT NULL DEFAULT 0,
  UNIQUE (pack_name, path)
);

INSERT OR IGNORE INTO skills_new (id, pack_name, title, path, source_url, content_md, byte_size)
SELECT
  id,
  CASE category
    WHEN 'impeccable' THEN 'impeccable'
    WHEN 'gsap' THEN 'gsap-skills'
    WHEN 'anthropic' THEN 'frontend-design'
    WHEN 'vercel' THEN 'web-design-guidelines'
    WHEN 'cloudflare' THEN 'cloudflare-skills'
    WHEN 'backend' THEN 'nodejs-backend-patterns'
    WHEN 'craft' THEN 'frontend-craft'
    ELSE category
  END AS pack_name,
  name AS title,
  name AS path,
  source_url,
  content_md,
  length(CAST(content_md AS BLOB)) AS byte_size
FROM skills;

-- Preserve legacy enabled flags before swapping tables
CREATE TABLE _legacy_conn_enabled (name TEXT PRIMARY KEY, enabled INTEGER NOT NULL);
INSERT OR REPLACE INTO _legacy_conn_enabled (name, enabled)
SELECT name, enabled FROM connectors WHERE branch_slug = 'design';

CREATE TABLE _legacy_skill_enabled (id TEXT PRIMARY KEY, enabled INTEGER NOT NULL);
INSERT OR REPLACE INTO _legacy_skill_enabled (id, enabled)
SELECT id, enabled FROM skills WHERE branch_slug = 'design';

-- 4. Swap legacy tables for global tables
DROP TABLE connectors;
ALTER TABLE connectors_new RENAME TO connectors;

DROP TABLE skills;
ALTER TABLE skills_new RENAME TO skills;

-- 5. Create join, quota, and pack metadata tables referencing final tables
CREATE TABLE IF NOT EXISTS branch_connectors (
  branch_slug TEXT NOT NULL REFERENCES branches(slug) ON DELETE CASCADE,
  connector_id TEXT NOT NULL REFERENCES connectors(id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (branch_slug, connector_id)
);

CREATE TABLE IF NOT EXISTS branch_skills (
  branch_slug TEXT NOT NULL REFERENCES branches(slug) ON DELETE CASCADE,
  skill_id TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (branch_slug, skill_id)
);

CREATE TABLE IF NOT EXISTS quota_usage (
  connector_id TEXT NOT NULL REFERENCES connectors(id) ON DELETE CASCADE,
  period_key TEXT NOT NULL,
  call_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (connector_id, period_key)
);

CREATE TABLE IF NOT EXISTS skill_packs (
  pack_name TEXT PRIMARY KEY,
  repo_url TEXT NOT NULL DEFAULT '',
  synced_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Seed shared connector assignments across all 6 branches
INSERT OR IGNORE INTO branch_connectors (branch_slug, connector_id, enabled) VALUES
  ('web-design', 'playwright', 1),
  ('web-design', 'shadcn', 1),
  ('web-design', 'magicui', 1),
  ('web-design', '21st', 1),
  ('web-design', 'a1', 1),
  ('web-design', 'inspo', 1),
  ('web-design', 'unsplash', 1),
  ('web-design', 'brightdata', 1),
  ('graphic-design', 'unsplash', 1),
  ('graphic-design', 'brightdata', 1),
  ('graphic-design', 'playwright', 1),
  ('graphic-design', 'inspo', 1),
  ('graphic-design', 'a1', 1),
  ('web-perf', 'playwright', 1),
  ('web-perf', 'brightdata', 1),
  ('game-arch', 'playwright', 1),
  ('game-arch', 'unsplash', 1),
  ('game-arch', 'brightdata', 1),
  ('3d-forma', 'sculta', 1),
  ('3d-forma', 'playwright', 1),
  ('systems-backend', 'playwright', 1),
  ('systems-backend', 'brightdata', 1);

UPDATE branch_connectors
SET enabled = (SELECT l.enabled FROM _legacy_conn_enabled l WHERE l.name = branch_connectors.connector_id)
WHERE branch_slug = 'web-design'
  AND EXISTS (SELECT 1 FROM _legacy_conn_enabled l WHERE l.name = branch_connectors.connector_id);

-- Re-home migrated skills into their target branches
INSERT OR IGNORE INTO branch_skills (branch_slug, skill_id, enabled)
SELECT 'web-design', s.id, COALESCE((SELECT l.enabled FROM _legacy_skill_enabled l WHERE l.id = s.id), 1)
FROM skills s
WHERE s.pack_name IN ('impeccable', 'frontend-design', 'gsap-skills', 'web-design-guidelines', 'frontend-craft');

INSERT OR IGNORE INTO branch_skills (branch_slug, skill_id, enabled)
SELECT 'systems-backend', s.id, COALESCE((SELECT l.enabled FROM _legacy_skill_enabled l WHERE l.id = s.id), 1)
FROM skills s
WHERE s.pack_name IN ('cloudflare-skills', 'nodejs-backend-patterns');

INSERT OR IGNORE INTO branch_skills (branch_slug, skill_id, enabled)
SELECT 'web-perf', s.id, 1
FROM skills s
WHERE s.pack_name = 'cloudflare-skills'
   OR (s.pack_name = 'gsap-skills' AND s.title LIKE '%performance%');

-- Cleanup temp tables
DROP TABLE _legacy_conn_enabled;
DROP TABLE _legacy_skill_enabled;

-- Seed pack metadata for migrated packs
INSERT OR IGNORE INTO skill_packs (pack_name, repo_url) VALUES
  ('impeccable', 'https://github.com/pbakaus/impeccable/tree/main/skill'),
  ('gsap-skills', 'https://github.com/greensock/gsap-skills/tree/main/skills'),
  ('frontend-design', 'https://github.com/anthropics/skills/tree/main/skills/frontend-design'),
  ('web-design-guidelines', 'https://github.com/vercel-labs/agent-skills/tree/main/skills/web-design-guidelines'),
  ('cloudflare-skills', 'https://github.com/cloudflare/skills/tree/main/skills/cloudflare'),
  ('nodejs-backend-patterns', 'https://github.com/wshobson/agents/tree/main/plugins/javascript-typescript/skills/nodejs-backend-patterns'),
  ('frontend-craft', 'builtin://frontend-craft');

-- Migrate tool overrides from legacy 'design' to 'web-design' and remove legacy 'design' branch row
UPDATE OR IGNORE tool_overrides SET branch_slug = 'web-design' WHERE branch_slug = 'design';
DELETE FROM tool_overrides WHERE branch_slug = 'design';
DELETE FROM branches WHERE slug = 'design';

-- 6. Indexes
CREATE INDEX IF NOT EXISTS idx_branch_connectors_branch ON branch_connectors(branch_slug);
CREATE INDEX IF NOT EXISTS idx_branch_skills_branch ON branch_skills(branch_slug);
CREATE INDEX IF NOT EXISTS idx_skills_pack ON skills(pack_name);
