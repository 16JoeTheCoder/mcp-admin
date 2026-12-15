# Log

## 2026-12-15 · ModuSkill landing + Patchbay console
- Added `src/ui/landing.html` (11 sections, Phase 1 design) and `src/ui/tokens.css`; `GET /` renders the landing with the live skill count, `GET /assets/tokens.css` serves tokens.
- Restyled `src/ui/admin.html` to Patchbay: Archivo + IBM Plex Mono, rack panels, one orange action per view, 13px type floor, 36px controls, no `transition: all`, GSAP removed.
- Restyled the OAuth consent page in `src/auth.ts` (was Inter + blue).
- `wrangler.jsonc`: added `moduskill.josefyang.com` custom domain and a Text rule for `**/*.css`.
- `route_skills`: default 6 skills (was 3).
- Browser check at 1440x900 and 390x844 (static previews with mocked API). Fixed: sandbox section taller than the viewport; console overflowing sideways on phones (`conn-grid` 1fr → minmax(0,1fr), workspace tabs scroll); "MCP Hub" naming in the connect drawer.
- Not run here: `npm ci`, `npm run typecheck`, `wrangler dev`, any deploy.
