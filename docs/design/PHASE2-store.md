# ModuSkill Store, Phase 2 (light + dark)
Routes: /store (?tab=official|modules|community, ?q=) and /store/skill/:slug. Preview uses plain hashes (#modules, #skill-slug).
Tokens: src/tokens.css = phase2 tokens v2 verbatim (orange #ff4a24 action, cyan official/routed, amber community only).
Bar, theme switch, nav, Menu sheet, buttons copied from phase2/index.html. Store is aria-current in the nav.
## Layout (frame 1120 + side margins)
1 Store head: h1 + one-line lede left; gradient plate right = the one stat (token counter). 7/5 split, stacks on phone.
2 Search strip: mono input with `/` shortcut, result count, routed-count stepper (3-10, default 6), target branch select.
3 Tab selector: 3-position rotary knob + three labelled positions (Official skills & packs · Opt-in MCP modules · Community).
4 Official: branch index (10 branches, counts, token sums) as a left column; skill list right as spec rows
  (name, branch, source repo, ~tokens, Add). Phone: index becomes a horizontal scroll strip.
5 Modules: three racks in order Keyless free (9) · Popular BYOK (12, incl. Custom) · Legacy low quota (2).
  Card = name, category, auth badge, free-tier pill, health LED, + Add to Branch. 3/2/1 columns.
6 Community: breaker panel with amber edge. List stays dimmed and inert until the breaker is flipped on.
7 Skill page: crumb, title, meta strip; left Markdown preview with line gutter; right sticky patch card
  (tokens, budget ruler, source, Add to Branch, co-routed skills). Phone: one column, card after the header.
## Counter (computed, never hard-coded)
Matches = skills matching the query (all skills when empty). Routed = top K by score. Plate reads
"48 skills · ~38k tokens -> top 6 routed · ~5k tokens" from the data; digits tick (fade + 4px lift).
## Motion (new to this page; landing/how/try/connect motions not reused)
Knob pointer rotates to the selected tab; panel reveals with a clip-path wipe from the knob side.
Official filter: one cyan scan bar sweeps down the list. Modules: health LEDs come up as a power-on flicker per rack.
Breaker: lever throws (rotate) and the community list un-dims. Skill page: gutter marker tracks reading position;
ruler markers slide to their value. Counter digits tick in place. Transforms, opacity, clip-path only.
prefers-reduced-motion: no motion, final states shown.
## Anti-slop
No purple/blue gradients, no Inter/Roboto, no transition: all, no lorem, no glass, no icon circles.
Community entries are marked as sample listings. Token numbers are estimates from content length.
