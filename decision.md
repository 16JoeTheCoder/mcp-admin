# Decisions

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
