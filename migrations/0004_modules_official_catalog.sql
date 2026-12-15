-- Phase 2 code pass. Additive only: new columns, 4 new branches, design-kit module, a1/21st off branches.
-- Column checks: neither column exists in 0001-0003, so plain ADD COLUMN is safe (SQLite has no IF NOT EXISTS).
ALTER TABLE connectors ADD COLUMN cooldown_until TEXT;
ALTER TABLE skills ADD COLUMN tier TEXT NOT NULL DEFAULT 'imported';

-- 10 domain branches (6 existing kept as they are)
INSERT OR IGNORE INTO branches (slug, name, description, sort_order) VALUES
  ('databases-data', 'Databases & Data', 'Postgres, Supabase, D1 and SQLite schema, RLS, migrations and query performance.', 7),
  ('engineering-workflow', 'Engineering Workflow', 'Brainstorm, plan, test first, debug, review and verify before calling it done.', 8),
  ('mobile-crossplatform', 'Mobile & Cross-platform', 'Expo, React Native UI, native modules, hosting and mobile performance.', 9),
  ('docs-writing', 'Docs & Writing', 'Docs, specs, API references, PDFs and clear technical writing.', 10);

-- Built-in, zero-quota design kit replaces a1 on the design branches
INSERT OR IGNORE INTO connectors (id, name, kind, endpoint_url, auth_header, config_json) VALUES
  ('design-kit', 'design-kit', 'builtin', '', 'Authorization', '{"label":"Design Kit","description":"Font pairings, WCAG contrast audit, palette tokens and layout rubric. Runs inside the hub, no quota.","module":"design-kit"}');
INSERT OR IGNORE INTO branch_connectors (branch_slug, connector_id, enabled) VALUES
  ('web-design', 'design-kit', 1),
  ('graphic-design', 'design-kit', 1);

-- a1 and 21st become opt-in modules: unassigned from every branch; rows and saved tokens are kept so re-adding is one click.
DELETE FROM branch_connectors WHERE connector_id IN ('a1', '21st');
