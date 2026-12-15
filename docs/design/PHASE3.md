# Phase 3: longer pages, living background (design note)

Theme stays Patchbay v2: rack panels, LEDs, orange #ff4a24 = action, cyan = official/routed, amber = community.
Light + dark (toggle top right), 1120px frame, side margins, no horizontal background lines.
Type: Archivo (wide, 800) headlines, IBM Plex Mono for data. No Inter/Roboto display, no purple-blue.

## Shared FX (src/site/fx.ts, on every marketing page)
- Ambient hero layer: drifting orange/cyan bloom + code-glyph canvas (` .:-=+x#`) + grain. Theme-aware via --ga/--gb/--gd.
- Signal meter: 2px orange scroll-progress bar under the nav.
- Spotlight cards ([data-spot]): pointer-follow radial light on hover. Border beam on the main CTA.
- Lenis smooth scroll + GSAP ScrollTrigger; everything off under prefers-reduced-motion.

## Section animations (each used once across the site)
| Page | Section | Motion |
| /how | hero | headline scramble, stat tickers |
| /how | signal path | pulse along cable (kept) |
| /how | architecture | SVG beams draw on scroll, packets travel |
| /how | request lifecycle | pinned, JSON-RPC typed step by step |
| /how | scorer | weight bars scrub-grow |
| /how | context budget | VU needle swing (kept) |
| /how | branches | LED boot, live counts |
| /how | modules | two-row marquee + fact plates |
| /how | security | stacked plates fan out on pin |
| /how | open source | file tree unfolds |
| /try | console | split-flap results + odometer (kept) |
| /try | use cases | persona tabs, results cascade in |
| /try | dial | equalizer columns at 3/6/10 |
| /try | agent view | words light up as you scroll |
| /try | phrasing | clip-path wipe, live score bars |
| /try | IDEs | socket grid with spotlight |
| /store | cards | per-branch hue gradient, family pattern |

Store cards: one hue per branch (oklch, warm-to-teal, no purple-blue), pattern per family:
design = stripes, engineering = dot grid, build (game/3D/mobile) = rings, docs = ruled lines.
Every section fits one viewport. Counts come from D1, never hard-coded. Copy: plain, specific, no buzzwords.
