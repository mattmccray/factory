# The Andon Ribbon

- Status: done
- Landed: a9cb3f1 (2026-12-02)
- Sources: Matt's feedback on 2026-12-02 (he leaves mini mode on most of the time, but the
  floating panel always covers something or is the wrong size); the explore session that day and
  its prototypes, `docs/design/ribbon/` (the chosen design: `chosen/ribbon.html`);
  `factory/epics/andon-tinyjs-mini.md` (landed f3ee3c8), `factory/briefs/andon-mini-mode.md`
- Date: 2026-12-02

## Intent
Andon's compact form stops being a floating panel Matt has to find room for and becomes the
Ribbon: a thin strip of job chips just below the menu bar (or above the Dock), invisible when
nothing runs, toggled on its own beside the main window. It gives him the needs-you glance and a
calm sense of what's running without ever being in the way, built to the prototype he chose.

## Members
- `andon-ribbon-page` — the Ribbon view in the Andon UI, built to the chosen prototype: chips, needs-you, styles, motion, overflow, and its boundary with the Mac app
- `andon-ribbon-window` — the Mac app's Ribbon window, toggle, placement, settings, and menus; mini mode removed; decision 10 rewritten after: `andon-ribbon-page`
