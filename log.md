# Log

## 2026-12-15 · Phase 3 code pass (branch phase3-longer-pages)
- Code-glyph background back on landing, /how, /try, /store, /docs; landing hero no longer runs off the left edge.
- /how rebuilt: spec sheet, signal path, architecture diagram with live wires, pinned request-lifecycle terminal, scorer weights, branch racks, modules marquee, security plates, open-source file tree + self-host, FAQ.
- /try rebuilt: token odometer, 8 use cases by role, equalizer, agent chat replay, mix builder, IDE cards, phrasing pairs.
- /store: hue/pattern skill cards with a dealt entrance, branch chips, size and sort filters, `?branch=` deep link (fixed: the boot route reset it).
- /docs: sections 08-11 (tool reference, branches table, self-host, glossary); /connect removed site-wide and redirected.
- Critique fixes: summaries cut mid-word, token label without unit, "Add to" select ignored the branch filter, size segment wrapping on phones, raw odometer number, /try 23px sideways overflow at 390, clipped border beam on routed cards.
- Checked: tsc, `scripts/smoke-upgrade.mjs` (all pass, now expects /connect 301) against `wrangler dev`, every page in Chrome at 1440x900 and 390x844, light and dark (no sideways overflow).

## 2026-12-15 · ModuSkill landing + Patchbay console
- Added `src/ui/landing.html` (11 sections, Phase 1 design) and `src/ui/tokens.css`; `GET /` renders the landing with the live skill count, `GET /assets/tokens.css` serves tokens.
- Restyled `src/ui/admin.html` to Patchbay: Archivo + IBM Plex Mono, rack panels, one orange action per view, 13px type floor, 36px controls, no `transition: all`, GSAP removed.
- Restyled the OAuth consent page in `src/auth.ts` (was Inter + blue).
- `wrangler.jsonc`: added `moduskill.josefyang.com` custom domain and a Text rule for `**/*.css`.
- `route_skills`: default 6 skills (was 3).
- Browser check at 1440x900 and 390x844 (static previews with mocked API). Fixed: sandbox section taller than the viewport; console overflowing sideways on phones (`conn-grid` 1fr → minmax(0,1fr), workspace tabs scroll); "MCP Hub" naming in the connect drawer.
- Not run here: `npm ci`, `npm run typecheck`, `wrangler dev`, any deploy.

## 2026-12-15 · Console layout pass (same PR)
- Branch tabs → pills with status LED; endpoint → recessed mono readout with cyan branch; workspace tabs → segmented control; badges → outlined pills; top bar → panel + bevel.
- Connect drawer → 640px rack unit, 20px heading, cyan tab underline, 44px rows; client tabs no longer wrap on phones and the config snippet wraps instead of scrolling sideways.
- Removed dead indicator code (branch-ind, ws-ind, Flip placement, resize listener).
- Checked at 1440x900 and 390x844 with mocked API. Typecheck still not run here.

## 2026-12-15 · Phase 2 code pass (branch phase2-design-connectors)
- Upstream fixes: 10s discovery / 30s call timeouts (45s for slow tools, 5–60s clamp), schema normalisation and arg coercion, quota cooldown with an actionable message, SSRF guard on remote URLs, Playwright stale-transport retry, idempotent browser_close, test probes made metadata-only.
- New built-in modules: Design Kit (fonts, contrast, palette, critique rubric) and Cloudflare Browser Run (BYOK account + key). 23 module templates; Admin > Modules tab adds one to the current branch.
- Migration 0004: `connectors.cooldown_until`, `skills.tier`, 4 new branches (10 total), Design Kit on web-design + graphic-design, a1/21st unassigned.
- Official catalogue: 53 skills in 10 `official-*` packs via `scripts/seed-official-catalog.mjs`; official packs resync from their GitHub source.
- Phase 2 pages + light/dark switch on every page, 1120px frame, horizontal line background removed, landing nav points to real pages and gets a phone menu.
- New routes: /api/public/{route,catalog,skill/:slug}, /v1/tools/:branch, /sitemap.xml, /robots.txt.
- Defects fixed in review: landing had no navigation on phones; welcome card linked to a missing /dashboard; light-mode cyan on recessed panels was 4.4:1; console inputs lost their inset shadow (a CSS variable alias pointed at a colour).
- Checked: tsc, `wrangler deploy --dry-run` (1.9 MB gzip), local D1 migrations + seed, `scripts/smoke-upgrade.mjs` 22/22 against `wrangler dev`. Not checked: real-browser screenshots, anything remote.

## 2026-12-16 · Browser limit + admin start view (branch browser-limit-admin-k)
- Playwright: 30 s keep-alive, KV session reuse, daily/burst/quota lockouts with reset time, Test keeps an active lockout.
- Modules: 3 local tools with setup steps, 9 new connectors, free-key links on 12 modules. 34 templates.
- Skills: 48 official skills added (101).
- Admin: scope cards home, Ctrl K palette, this-branch-or-all dialog for turning off connectors and skill packs, cooldown badge and message on connector cards, `GET /api/admin/index`.
- Checked: tsc, `wrangler deploy --dry-run`, script syntax. Not checked: real browser screenshots, remote endpoints, deploy.
