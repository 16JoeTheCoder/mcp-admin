# ModuSkill Phase 2 — Patchbay, calmer (light + dark)
Keep Theme C roles. Calmer: near-black ground, hairlines instead of bevels, fewer boxes, more air.
Learned from openclaw.ai (not copied): true near-black ground, one warm accent per screen, borders barely
there, narrow centred content with wide margins, one quiet animated layer behind the hero only.

## Palette (tokens.css v2, `data-theme` on <html>)
Dark  ground #0f1011 · panel #17191b · panel-2 #1f2225 · recess #0a0b0c · line #2a2e32 · line-hi #3e4449 · ink #ece8df · ink-2 #a29d93
Light ground #f6f5f1 · panel #ffffff · panel-2 #eeece6 · recess #ecEAe4 · line #dcd9d1 · line-hi #c4c0b6 · ink #16181a · ink-2 #57544e
Roles both modes: orange = primary action (fill #ff4a24, text #ff6b4a dark / #b22d12 light) · cyan = official/routed/focus
(#2fd3e6 dark / #087785 light) · amber = community caution only (#f5b301 dark / #8a5f00 light). Every text pair AA (board prints live ratios).
## Type
Archivo wdth 112 / 800 heads, h1 clamp(34px,4.4vw,56px) (was 64), h2 clamp(28px,3.2vw,40px). Body 17/1.55, 60ch.
IBM Plex Mono for ids, endpoints, numbers (tabular). Floor 13px. No Inter/Roboto.
## Grid
Frame max 1120px (was 1240) + side margin clamp(20px,5vw,72px). Hero 7/5 split inside the frame, not edge to edge.
Bar uses the same frame so logo and toggle line up with content. Sections 96px apart desktop, 56px phone.
## Background
Remove the 48px horizontal rules. Hero only: "signal field" canvas, mono glyphs (. : - = + x # 0 1) whose density follows
two drifting gradient lobes behind the product shot (right side; low on mobile), kept off the headline, faint dot grid elsewhere. ~24fps, paused off-screen, one static frame under reduced motion.
Warm bloom: big blurred orange-red radial glows (+ small cyan rim) drift behind hero and product shots, grain 7%.
Gradient plate: near-black to red-orange card (peach in light) for one hero stat or CTA per page. Rack modules stay on top.
## Theme toggle
Top right on every page, before the CTA: two-position rack switch (sun | moon), aria-pressed, 44px target.
First visit follows prefers-color-scheme; choice saved in localStorage `ms-theme`; inline head script sets it before paint.
## Nav
How it works -> /how · Try it -> /try · Connect -> /connect · Store -> /store · Docs -> /docs. Never #anchors on /.
Active page: aria-current + 2px ink underline. Focus ring only on :focus-visible (fixes the stuck cyan box on Connect).
## New pages (layouts + motion not used on landing)
/how  faceplate track (4 rack units on one cable) + signal pulse along the cable · VU needle sweep (context before/after)
/try  command line + stepper + split-flap result rows + odometer token total
/connect  faceplate tabs per client + rack drawer slide-out for the config + Copy
## Anti-slop
No purple/blue gradients, no transition: all, no lorem, no glass cards, no icon-in-circle grids.
