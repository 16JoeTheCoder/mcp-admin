# Decisions

## 2026-12-15 · Phase 3: longer pages, shared FX, no /connect
- `/connect` is gone as a page: it 301s to `/docs#d-cli`. Connecting a client belongs after sign-up; docs, landing and /try still list the clients (Claude Code, Cursor, VS Code, Windsurf, Claude app, any HTTP client).
- Public CTAs say "Get started" and go to `/docs`. "Sign in" still goes to `/admin`.
- One shared FX layer (`src/site/fx.css`, `src/site/fx.txt`, wired by `src/site/shell.ts`): code-glyph field + blooms + grain behind every hero, scroll meter, spotlight cards, border beam, heading scramble, number tickers, LED flicker grid on CTA plates, Lenis. All of it stops under `prefers-reduced-motion`; canvases pause off-screen.
- /how and /try are new templates (`src/site/how.*`, `src/site/try.*`) on that shell instead of the old single `pages.html`. Each section type and animation is used once across the site.
- Store skills are cards: one hue per branch, one of four band patterns per family of branches, so similar skills share a design in different colours. Filters: branch chips, size segment, sort. `?branch=<slug>` deep-links a branch (used by /how and the docs branch table).
- Counts on /how and /docs come from D1 and `MODULE_TEMPLATES` (22 entries: 9 keyless, 12 BYOK, 1 legacy), never hard-coded. `publicPage` now takes the catalogue for that.
- Source link: `REPO_URL` in `src/site/shell.ts` points at github.com/16JoeTheCoder/mcp-admin. The brief named a public `mcp-engine` repo, which was not found; change that one line if it moves.
- DESIGN notes for this phase: `docs/design/PHASE3.md` (35 lines).

## 2026-12-15 · Phase 2 code pass (design v2 + connectors + official catalogue)
The mission assumed a multi-tenant SaaS (workspaces, accounts, store submissions, studio, review queue). This Worker is single-tenant, so:
- Pages served: /how /try /connect /store /store/skill/:slug /docs /blog /blog/:slug /privacy /security /terms, ported from `moduskill/phase2/pages/*` with live D1 data. Not served (need accounts): sign-in/up/welcome, profile /u/:handle, dashboard first-run, studio, admin review queue. "Sign in" links go to /admin; "Sign up" to /connect.
- Endpoints have no workspace segment: `/mcp/<branch>` and `/v1/tools/<branch>`, one hub token. Docs text was adjusted to match.
- Legal pages keep the design's "Draft wording for review before launch" note; their text still describes the planned account model.
- Counts on the public pages (skills, tokens, routed tokens) come from D1 official-tier rows, not the design's fixed numbers. Token sizes are bytes/4, so real numbers are larger than the mock (~154k for 53 skills, ~17k routed at 6).
- Connector catalogue lives in TS (`src/catalog/module-templates.ts`, 23 entries) instead of a `connector_templates` table: it ships with the code and needs no seed. Per-connector `timeout_ms` lives in `config_json`.
- Stateless `X-BYOK-*` headers: documented as planned, not built. Keys stay in the encrypted vault.
- Playwright "Already connected to a transport": fixed with option (b), memory-only sessions that drop and re-initialize once on that error; `browser_close` is idempotent. Playwright stays on Josef's branches (there are no public starter branches in a single-tenant hub).
- a1 and 21st: removed from branch assignments (migration 0004) but their rows and tokens are kept, so they can be added back from Admin > Modules.
- Quota handling: in-memory cooldown per connector; D1 is written only when a connector enters or leaves quota state, never per call. No KV writes on /mcp/* or /v1/tools/* hot paths.
- Official skills: third-party content is never committed. `scripts/seed-official-catalog.mjs` fetches it from upstream at seed time into git-ignored `seeds/`. Some mission slugs were swapped for real upstream files (figma-implement-design for frontend-skill, postgresql-table-design for neon, expo-ui-components for tailwind-nativewind; threejs split into gameplay-systems and qa-release). Three ModuSkill rulebooks are committed under `src/catalog/rulebooks/`.
- Light/dark: one `ms-theme` localStorage key across every page, set before paint. Phase 1 token names in `src/ui/tokens.css` now carry v2 values, so landing and admin restyle without a rewrite. Orange is #ff4a24. Light cyan darkened to #076f7c (4.9:1 on recess; #087785 was 4.4:1).
- Browser check: no browser could run in the build container (Chrome extension not connected, Playwright browser download blocked by the network allowlist). Checks done instead: every route 200 locally, internal link crawl, contrast audit of both themes, smoke script. The visual pass at 1440x900 and 390x844 is in the deploy prompt.

## 2026-12-15 · ModuSkill landing lives in the hub Worker
- The landing is served by the existing `mcp-hub` Worker at `/`, on both `moduskill.josefyang.com` (new custom domain) and `mcp.josefyang.com`. No second Worker or Pages project.
  Why: one deploy, one bindings set, the live skill count comes straight from D1, and nothing new to keep in sync.
- `/` used to redirect to `/admin`. It now shows the landing; "Sign in" and "Open the console" link to `PUBLIC_ORIGIN/admin`.
- One token file, `src/ui/tokens.css`, served at `/assets/tokens.css`, is shared by the landing, the console and the OAuth consent page. Source: Phase 1 `DESIGN_TOKENS.md` (Theme C, Patchbay).
- The landing keeps Lenis + GSAP ScrollTrigger (from cdnjs / jsdelivr, allowed by the page CSP). The console uses CSS transitions only; its GSAP + Flip script tags were removed.
- Features the repo does not have yet (REST `/v1/tools` bridge, `X-BYOK-*` zero-storage headers, skill store, studio, community review) are labelled "planned" / "On the roadmap" on the landing instead of being claimed.
- `route_skills` default raised from 3 to 6 (max 10), matching the design brief.

## 2026-12-15 · No Firebase in this repo
- `grep` finds no Firebase SDK, `firebase.json` or `.firebaserc`. Nothing here deploys to Firebase. SETUP.md says so explicitly so a deploy agent does not invent a Firebase step.

## 2026-12-15 · Console follows the dashboard and admin review designs
- Reference: `moduskill/pages/dashboard/` (branch pills, endpoint readout, segmented control, rack-unit drawer, snippet) and `moduskill/pages/admin/` (56px panel top bar, outlined pills/badges).
- Only screens the repo really has were restyled. Usage stats, routing log, first-run cable, studio editor and the review queue are designs for features this Worker doesn't have yet, so they were not added.
- The sliding Flip indicators for branches and workspace tabs were removed; selection is shown by the pill/segment itself.

## 2026-12-16 · Browser limit, local tools, admin start view
- The Playwright "quota_limited" lockout is mainly Cloudflare Browser Run's plan cap (Workers Free: 10 browser-minutes a day, 3 browsers at once, 1 new browser per 20 s; resets 00:00 UTC). Nothing in this repo caps usage on purpose. Our code made it worse: a 60 s idle keep-alive after every call, a fresh browser per cold isolate, and any 429 locked the connector for 10 minutes and then retried the daily cap again.
- Fixes: keep-alive 30 s; the Playwright MCP session id is kept in KV (`sess:<id>`, 10 min) so a new isolate reuses the open browser; limits are split into daily (locked until next 00:00 UTC), burst (60 s) and other quota (10 min), each with its own message; Test no longer overwrites an active lockout and clears it once it has passed. The plan tier could not be read from the API, so "Free" is inferred from the 10-minute pattern.
- The real way past the cap is running the browser locally. Chrome DevTools MCP, Vercel agent-browser and Frontman are catalogue entries of a new `local` kind: setup steps only (where to run each command), no Add button, and the API refuses to add them to a branch.
- New keyless/free modules: Hugging Face, Jina, grep.app, Svelte docs, Astro docs, OpenAI docs; BYOK: Tavily, Apify, Globalping. Modules that take a key carry `key_url` (the provider's own key page) and `key_why`; the console shows them as "Get a free key" tips. Endpoints and key pages come from each provider's docs; they were not probed from the build container (network allowlist).
- Official skills: 48 more (101 in total), still fetched from upstream at seed time.
- Admin opens on scope cards (one per branch plus Local tools, Free API keys, Module catalogue, Connect a client), 4 per row and sized so 8 fill one screen. Ctrl K / Cmd K (and /) searches everything, ranked by match and then by admin priority: needs-a-look, actions, branches, connectors, modules, packs, skills, tools, docs. Search data comes from a new `GET /api/admin/index` (skills with their branches, connector branches).
- Turning off a connector or skill pack that sits on more than one branch asks: only this branch, or all of them (`scope: 'all'` on the existing enabled endpoints). Turning on stays per branch.
- Browser check: not done. Josef's Chrome was not connected and installing a browser in the container was refused. Code review fixed: card markup put headings inside buttons (now a stretched title button), setup commands were cut off with an ellipsis (now wrap), and the shortcut said Ctrl K on Macs.
