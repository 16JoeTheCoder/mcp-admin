# ModuSkill app pages (Phase 2): /dashboard, /studio, /admin/review
Tokens: phase2 tokens v2 unchanged (src/tokens.css), light + dark, sun/moon switch top right, `ms-theme` in localStorage.
Type: Archivo wdth 112 heads, IBM Plex Mono for ids, URLs, numbers. App sizes fixed: h1 26px, panel h2 17px, body 15px, floor 13px.
Roles: orange = the one primary act per view · cyan = official / routed / live · amber = warnings only (quota, community, flags) · red = blocked.

## Shell (all three pages)
Top bar 56px, full width: mark · app nav (Dashboard, Studio, Review*) · right: Store, Docs, switch, workspace jack. *owner only.
Ground: flat --bg. The glyph field lives in one place only, the starter banner, as a static mono-glyph SVG pattern at 6%.
## /dashboard
Left rack 248px: branches as rack slots (LED, name, skill and module counts, STARTER tag) + "New branch".
Main: starter banner (two pure-skill branches, zero rate limits) · branch head with endpoint line + Copy + Connect client (orange)
· Skills panel: routing limit 3-10 (default 6), budget bar "48 skills ~38k tok -> 6 routed ~5k tok" computed from the list
· Modules panel: rows with quota pill + health; quota_limited row = amber hatch edge + cooldown + Attach key / Disable
· Recent routing table. Phone: rack becomes a horizontal slot strip, panels stack, table drops the client column.
## Drawers (right side sheet, 480px; full screen on phone)
+ Add Module: catalog list grouped Keyless free / Popular BYOK / Low quota (23 templates) -> prefilled form (URL, auth header,
timeout_ms, free-tier badge), key storage Vault vs stateless X-BYOK, Test connection = initialize + tools/list only
-> readout: latency, tool count, cooldown. Connect client: client list (Claude Code, Claude app, Antigravity, OpenCode, Cursor,
VS Code, OpenAI) | Outside workflows (OpenRouter, DeepSeek, Ollama, curl), snippet follows the branch, Copy -> "Copied".
## /studio
Three columns: files (Draft / In review / Published) · SKILL.md editor with line numbers · checklist + token count.
Submit (orange) stays disabled until all checks pass. Phone: Edit / Checks segmented switch.
## /admin/review
KPI line (mono, no boxes) · queue 340px | detail: header, amber tape, gate ladder (regex matches, 10-segment AI risk ladder,
you), SKILL.md diff with flagged lines, action dock (Approve orange, Promote, Reject, Suspend). Phone: queue then detail with Back.
## Motion (CSS only, state only, 140-320ms; none reused from landing, /how, /try, /connect)
Sheet opens with a clip-path wipe from the right edge · Test connection runs one scan line across the readout · risk ladder
segments light in order · budget bar width eases · waiting LED breathes. Reduced motion: all static.
## Not real
Skill names are real hub skills; counts, tokens, latencies, users and log rows are sample data.
