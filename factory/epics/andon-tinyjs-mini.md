# Andon on Tiny JS 0.78, with a working, resizable mini view

- Status: done
- Landed: f3ee3c8 (2026-12-01)
- Sources: job 100-andon-mini-mode (merged 2d1d70e) and Matt's feedback on it (the title-area
  shrink button and the mini view's expand button do nothing; the mini view should resize and
  adapt); `factory/briefs/andon-mini-mode.md`; the Tiny JS changelog, v0.69.0 to v0.78.0
- Date: 2026-12-01

## Intent
Andon moves to the current Tiny JS (v0.78) so its later work builds and ships on that runtime.
Then mini mode gets finished: its shrink and expand buttons work, and Matt can make the mini view
bigger or smaller and its layout adapts.

## Members
- `andon-tinyjs-upgrade` — Andon builds and runs on Tiny JS v0.78, with any regressions fixed
- `andon-mini-buttons` — Andon's no-param calls work: the shrink button, the mini view's expand button and double-click, and About's Escape after: `andon-tinyjs-upgrade`
- `andon-mini-resize` — the mini view can be resized, and its layout adapts after: `andon-mini-buttons`
