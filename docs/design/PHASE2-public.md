# ModuSkill Phase 2 — content + account pages (docs, blog, auth, profile, legal)
Tokens: ./tokens.css = phase2 v2 tokens verbatim (dark + light, orange #ff4a24). No new colours or fonts.
Roles: orange = the one action per view · cyan = official/routed/focus · amber = community warning only.
Type: Archivo wdth 112/800 heads, body 17px; reading pages 18px/1.65 at 66ch. IBM Plex Mono for URLs, headers, counts.
Frame: bar + footer on the 1120px frame. Reading pages use a 760px column inside it (docs adds a 200px rail).
Background: no bloom, no glyph field (landing-only). Page heads get a faint dot grid fading down. Plate max once per page.

## Layouts (none used on landing, /how, /try, /connect, store, dashboard)
/docs        Rail + column manual. Opens with an "endpoint anatomy" strip: the URL split into host / mcp / workspace /
             branch / ?mix with callouts. Clients as <details> rows (path + snippet). Routing count = 3–10 slider with a
             token bar (6 default). BYOK as a header table. Modules as three counted groups. Fixes as Q/A.
/blog        Plate featured post, then a ledger: date | tag | title | read time, filter chips by tag.
/blog/:slug  66ch article, sidenotes in the right margin (inline on phone), one stacked-bar figure.
/signin      Split 5/7: methods (GitHub, Google, email link; no passwords) | "your endpoint" panel that types itself.
/signup      Same split, adds handle field; the endpoint panel follows the handle live and checks it.
/welcome     Post-signup: plate endpoint card + Copy, 2 starter branches (pure skills, zero rate limits), 3 next steps.
/u/:handle   Sticky identity card left | skills grouped by branch right, each row with a token gauge + Add to branch.
/privacy /security /terms  One legal layout: segmented doc switcher, "short version" box, numbered clauses in a mono gutter.

## Motion (transforms/opacity only, one per page, none borrowed)
docs: TOC rail line fills to the section you are reading.     blog: ledger rows re-filter with a 160ms fade.
article: hairline read meter under the bar.                    auth: endpoint text types in, caret blinks.
welcome: starter branch LEDs switch on once.                    profile: token gauges grow once on view.
legal: none. Reduced motion: everything shown in its end state.

## Phone (390)
Docs rail becomes an "On this page" disclosure. Auth panel drops under the form. Ledger hides the tag column.
Sidenotes go inline. Preview switcher (artifact only) scrolls sideways at the bottom, body padded for it.

## Port notes
One view per route; every view is a plain <section data-view>. JS is only for theme, copy, slider, filters, meters.
