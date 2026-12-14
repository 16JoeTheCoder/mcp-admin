-- MCP Hub schema
CREATE TABLE IF NOT EXISTS branches (
  slug TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS connectors (
  id TEXT PRIMARY KEY,
  branch_slug TEXT NOT NULL REFERENCES branches(slug) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('builtin', 'remote')),
  endpoint_url TEXT NOT NULL DEFAULT '',
  auth_header TEXT NOT NULL DEFAULT 'Authorization',
  encrypted_token TEXT,
  config_json TEXT NOT NULL DEFAULT '{}',
  enabled INTEGER NOT NULL DEFAULT 1,
  last_status TEXT,
  last_checked_at TEXT,
  UNIQUE (branch_slug, name)
);

CREATE TABLE IF NOT EXISTS skills (
  id TEXT PRIMARY KEY,
  branch_slug TEXT NOT NULL REFERENCES branches(slug) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general',
  source_url TEXT NOT NULL DEFAULT '',
  content_md TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  UNIQUE (branch_slug, name)
);

CREATE TABLE IF NOT EXISTS tool_overrides (
  branch_slug TEXT NOT NULL REFERENCES branches(slug) ON DELETE CASCADE,
  tool_name TEXT NOT NULL,
  enabled INTEGER NOT NULL,
  PRIMARY KEY (branch_slug, tool_name)
);

CREATE INDEX IF NOT EXISTS idx_connectors_branch ON connectors(branch_slug);
CREATE INDEX IF NOT EXISTS idx_skills_branch ON skills(branch_slug);

-- Seed: design branch
INSERT OR IGNORE INTO branches (slug, name, description) VALUES
  ('design', 'Design', 'Frontend design toolkit: browser automation, component registries, imagery, inspiration and craft skills.');

INSERT OR IGNORE INTO connectors (id, branch_slug, name, kind, endpoint_url, auth_header, config_json, enabled) VALUES
  ('design-playwright', 'design', 'playwright', 'builtin', 'binding:BROWSER', '', '{"label":"Playwright","description":"Headless Chromium via Cloudflare Browser Rendering (@cloudflare/playwright-mcp)."}', 1),
  ('design-shadcn', 'design', 'shadcn', 'builtin', 'https://ui.shadcn.com/r', '', '{"label":"shadcn/ui","description":"Component index, schemas and source from the shadcn registry."}', 1),
  ('design-magicui', 'design', 'magicui', 'builtin', 'https://magicui.design/r', '', '{"label":"Magic UI","description":"Search and fetch animated Magic UI components from its registry."}', 1),
  ('design-unsplash', 'design', 'unsplash', 'builtin', 'https://api.unsplash.com', 'Authorization', '{"label":"Unsplash","description":"Photo search. Needs an Unsplash Access Key.","auth_scheme":"Client-ID","requires_token":true}', 1),
  ('design-inspo', 'design', 'inspo', 'remote', 'https://inspomcp.dev/api/mcp', 'Authorization', '{"label":"Inspo","description":"Design inspiration MCP.","auth_scheme":"Bearer"}', 1),
  ('design-a1', 'design', 'a1', 'remote', 'https://www.a1.gallery/api/mcp', 'Authorization', '{"label":"A1 Gallery","description":"Curated live websites with measured design tokens.","auth_scheme":"Bearer"}', 1),
  ('design-21st', 'design', '21st', 'remote', 'https://21st.dev/api/mcp', 'Authorization', '{"label":"21st.dev","description":"React/shadcn components, themes and real landing-page sections.","auth_scheme":"Bearer"}', 1),
  ('design-brightdata', 'design', 'brightdata', 'remote', 'https://mcp.brightdata.com/mcp', 'Authorization', '{"label":"Bright Data","description":"Web search and scraping. Token is sent as ?token=.","auth_scheme":"Bearer","token_query":"token","requires_token":true}', 1);

INSERT OR IGNORE INTO skills (id, branch_slug, name, category, source_url, content_md, enabled) VALUES
  ('design-frontend-craft', 'design', 'frontend-craft', 'craft', 'builtin://frontend-craft', '# frontend-craft

House rules for any UI produced through this hub.

## Direction
- Pick the surface mode first: Persuade (marketing), Operate (app/admin), Read (docs), Experience (portfolio). Ambition scales with mode.
- Honor a pinned brief (palette, fonts, era) over personal taste.

## Floor
- Contrast: body text >= 4.5:1, large text >= 3:1. Tint secondary text from the surface hue, never flat gray on color.
- Type: body measure 65-75ch, display <= 6rem, tracking >= -0.04em, tabular numerals for data.
- Spacing: tight inside groups, generous between them; more space above a heading than below.
- States: hover, focus-visible, disabled, loading, error, empty. Every control names its action.
- Theme the browser surfaces: ::selection, caret-color, scrollbars, focus rings.
- Depth: shadows carry offset and soft blur; no zero-offset glow halos.

## Motion
- One authored moment per view. Exponential ease-out (expo.out / power3.out), from an already-visible default.
- Wrap GSAP in gsap.matchMedia() and honor prefers-reduced-motion.
- Animate transform/opacity/filter/clip-path; never layout properties in loops.

## Refuse
- Gradient text, eyebrow kickers above headings, decorative glass, emoji as icons.
- Same-size icon+heading+text card grids as page structure; nested cards.
- Thick colored left borders on cards or alerts; hard offset shadows outside neobrutalism.
- Monospace as costume: use it for code, data and measurement only.
', 1);
