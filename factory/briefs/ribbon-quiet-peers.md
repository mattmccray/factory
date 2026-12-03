# Quiet Ribbon: no peer-down chips, no re-show

- Status: done
- Job: 110-ribbon-quiet-peers (merged efd33ff, 2026-12-03)
- Sources: Matt's report on 2026-12-03 (a peer going down pulls focus to Andon while job chips
  don't, and peers flicker down and up several times an hour on his network); brief
  `factory/briefs/ribbon-no-focus-steal.md` (job 109); `apps/andon-ui/src/ribbon.ts`
  (`ribbonModel`, the offline chips); `apps/andon/src/backend.ts` (`fitRibbon`);
  `apps/andon/types/tiny.d.ts` (`setClickThrough`); `docs/decisions.md` decision 10 (the
  2026-12-02 Ribbon amendment: "hidden when nothing runs")
- Date: 2026-12-03

## Intent
A peer machine going down no longer appears on the Ribbon. Peers on Matt's network flicker
down and up several times an hour, and each "<machine> down" chip pulls focus to Andon,
because with nothing running it takes the Ribbon from hidden to shown. Peer state stays visible
in the main window. And an empty Ribbon no longer hides: it stays shown as a 1×1, click-through
window, so after it first appears no update ever needs to re-show it, and nothing on the Ribbon
can pull focus again.

## Findings (facts, from the code)
- `ribbonModel` adds a gray "<machine> down" chip for each peer whose state is `down`, even when
  no jobs run, so a peer dropping alone shows a hidden Ribbon.
- Since job 109, `fitRibbon` calls `win.show({ activate: false })` only when the Ribbon goes from
  hidden to shown. That call un-hides Andon and orders the panel front: the focus steal. Job
  chips usually arrive while the Ribbon is already shown, so they only resize it.
- Decision 10 says the Ribbon is "hidden when nothing runs"; a lone peer-down chip already
  contradicts it, so dropping it needs no amendment.
- Tiny JS 0.78's `setClickThrough(enabled)` is a runtime method on a window handle, not a
  creation-time option.

## Decisions
1. Which offline chips go? → **Only the peer "<machine> down" chips; "Andon offline" stays.**
   Why: the local service is on loopback and shouldn't flicker, and when it is down every chip
   on the Ribbon is stale, so that chip is the only sign of it.
2. Does an empty Ribbon hide? → **No: it stays shown, at 1×1, click-through on; in this same
   job.** When the page asks for `{ width: 0, height: 0 }`, `fitRibbon` turns click-through on
   and shrinks the window to 1×1 (placed as usual) instead of calling `hide`. When content comes
   back, it turns click-through off, then resizes and re-places, and never calls `show`. `show
   ({ activate: false })` runs only on the Ribbon's first fit after its window opens (the Ribbon
   turned on, or on again). Why: it removes the cause of every update-driven focus steal (job,
   needs-you, and "Andon offline" chips too), not just the peer trigger; `setClickThrough`,
   `setSize`, and `setPosition` only set window properties and never reorder windows. A
   transparent 1×1 click-through window still reads as "hidden when nothing runs", so decision
   10 needs no amendment.
3. How does the job prove it? → **Unit tests against the existing fake app (as job 109's) and
   `andon-ui` model tests are the acceptance; Matt checks Stage Manager by hand after the
   merge.** No test can drive Stage Manager, so the missing live check is expected and is not a
   reason to escalate.

## Scope
- In: `ribbonModel` in `apps/andon-ui/src/ribbon.ts` (no peer-down chips; "Andon offline"
  unchanged) and its tests, plus any comments, the design README line, and the offline chip's
  description that name peer chips; `fitRibbon` in `apps/andon/src/backend.ts` (decision 2) and
  its tests in `apps/andon/src/backend.test.ts`.
- Out: any Tiny JS change; the main window's machine list (peer state stays there); any
  notification for a peer going down; the first appearance's window ordering; keeping the
  Ribbon up while Andon is hidden (⌘H still hides it with the app); the Ribbon's look, sizes for
  shown content, placement, and overflow; the `factory/v1` contract and the service API.

## Acceptance sketch
- A peer in state `down` adds no chip to the Ribbon; with nothing else to show, the Ribbon stays
  empty.
- "Andon offline" still shows, alone, when the Ribbon's stream drops.
- The first fit after the Ribbon's window opens shows it with `show({ activate: false })`.
- A fit to `{ width: 0, height: 0 }` never calls `hide`: it turns click-through on and sizes the
  window to 1×1.
- A fit with content after an empty one turns click-through off, resizes and re-places, and
  never calls `show`; a fit while content is shown never calls `show` either.
- Turning the Ribbon off and on again still shows it on its first fit.
- The existing Ribbon tests still pass, updated only where they pinned peer chips or `hide` on
  empty; `bun run test && bun run check` pass.
- After the merge (Matt, by hand, Stage Manager on): with another app active and the Ribbon
  empty, a job starting, a needs-you, or a peer flickering leaves the active app and its stage
  in place, and the empty Ribbon takes no clicks at the screen edge.

## Contract calls
None.

## Open
None.
