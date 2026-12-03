# Ribbon updates never steal focus

- Status: done
- Job: 109-ribbon-no-focus-steal (merged 74ec983, 2026-12-03)
- Sources: Matt's report on 2026-12-03 (Ribbon and Andon updates, such as a host going down,
  take focus from the active app; with Stage Manager on, the whole stage is swept away);
  `apps/andon/src/backend.ts` (`fitRibbon`, `openRibbon`), `apps/andon/src/appmenu.ts`
  (`ribbonWindow`, `RIBBON_BEHAVIOR`), `apps/andon-ui/src/Ribbon.svelte` (the sizer that calls
  `fit`); Tiny JS v0.78.0 `native/launcher-macos.cc` (`do_winop`: `show 0`),
  `runtime/bridge.js` (`show({ activate: false })` sends `WINOP show 0`);
  `docs/design/ribbon/shell-research.md`
- Date: 2026-12-03

## Intent
When the Ribbon's contents change (a job moves, a host goes offline), Andon must not pull focus
away from the app Matt is working in, and with Stage Manager on it must not switch stages. Today
every Ribbon resize re-shows its window, which brings it to the front and un-hides Andon, and
Stage Manager treats that as "show this app".

## Findings (facts, from the code)
- The Ribbon page calls `fitRibbon` whenever what it shows changes. `fitRibbon` calls
  `win.setSize`, `setPosition`, then `win.show({ activate: false })` on every call, even when the
  window is already shown.
- In Tiny JS 0.78, `show({ activate: false })` runs `[NSApp unhideWithoutActivation]` and
  `[win orderFrontRegardless]`: it un-hides the whole app (main window included, after ⌘H) and
  orders the panel in front, which Stage Manager reacts to.
- `setSize` and `setPosition` only set the frame. The Dock icon, badge, tray, and notifications
  don't reorder windows.

## Decisions
1. Where is it fixed? → **In Andon only, no Tiny JS change.** `fitRibbon` calls `show` only when
   the Ribbon goes from hidden (or not yet shown) to shown; a fit of a Ribbon already shown only
   resizes and re-places it. If the Ribbon still switches stages when it first appears, that is
   a Tiny JS upstream ask (for example, a panel collection behavior Stage Manager ignores), not
   part of this job. Why: it removes the trigger for nearly every focus steal (updates while the
   Ribbon is visible), and the andon-ribbon epic ruled out Tiny JS changes.
2. What happens while Andon is hidden (⌘H, Hide Andon)? → **The Ribbon hides with the rest of
   Andon, and Ribbon updates never un-hide the app.** It comes back when Andon does (the Dock,
   the tray, ⌘Tab), since un-hiding the app restores its windows. Why: "Hide Andon" means all of
   Andon, and keeping the Ribbon up alone would need a native (Tiny JS) change.
3. How does the job prove it? → **Backend unit tests against the existing fake app are the
   acceptance; Matt checks Stage Manager by hand after the merge.** No test can drive Stage
   Manager, so the missing live check is expected and is not a reason to escalate. Why: the tests
   pin the exact native call (`show`, which orders the window front and un-hides the app) that
   causes the steal.

## Scope
- In: `fitRibbon`'s show-on-transition rule in `apps/andon/src/backend.ts`, and its tests in
  `apps/andon/src/backend.test.ts`.
- Out: any Tiny JS change or fork; the first appearance's window ordering (a Tiny JS upstream
  ask if it still switches stages); keeping the Ribbon up while Andon is hidden; any change to
  the Ribbon page (`apps/andon-ui`), its sizes, or its placement.

## Acceptance sketch
- A fit of a Ribbon that is already shown resizes and re-places it and never calls `show`, so
  it neither orders the window front nor un-hides Andon.
- The first fit after the window opens calls `show({ activate: false })`, as today.
- The first fit after a hide (`{ width: 0, height: 0 }`) shows it again the same way.
- The first fit after the Ribbon is turned off and on again (a new or kept window) shows it.
- Placement, sizes, the hide path, and every other Ribbon behavior are unchanged; the existing
  Ribbon tests still pass.
- After the merge (Matt, by hand, Stage Manager on): with another app active, Ribbon updates
  (a job moving, a host going offline) leave the active app and its stage in place.

## Contract calls
None.

## Open
None.
