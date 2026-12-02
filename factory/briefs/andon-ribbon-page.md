# The Ribbon page

- Status: done
- Job: 105-andon-ribbon-page (merged a1c14aa via epic andon-ribbon, 2026-12-02)
- Sources: epic `factory/epics/andon-ribbon.md`; the chosen design `docs/design/ribbon/` (its
  README, `chosen/ribbon.html` and stills; the mockups it came from); Matt's feedback on
  2026-12-02 (he leaves mini mode on most of the time, but the floating panel always covers
  something or is the wrong size); `factory/briefs/andon-mini-mode.md` (job 100),
  `factory/briefs/andon-mini-resize.md` (job 104), `factory/briefs/andon-desk-widget.md` (job 092,
  the A2 pill); `apps/andon-ui/src/MiniView.svelte`, `widget.ts`
- Date: 2026-12-02

## Intent
The mini view's page becomes the Ribbon's: a thin strip of chips, one per project with live work,
red chips for work that needs Matt, nothing at all when nothing runs. It is built to the chosen
prototype, so the look, motion, and overflow behavior Matt approved are what ships. The Mac app's
window for it is the next member, `andon-ribbon-window`.

## Decisions
1. What does this member build? → **The Ribbon view in the Andon UI, replacing the mini view
   (`MiniView.svelte` and its parts of `widget.ts` and `app.css`), built to
   `docs/design/ribbon/chosen/ribbon.html`. The mini view's three levels of detail, its footer,
   its glass drag, its expand button, and its width handling go. The Mac app's window, menus,
   settings storage, and placement are the window member's.** Why: the Ribbon replaces the
   floating panel outright (the epic's decision); splitting at the page keeps each diff
   reviewable, and the ui reviewer can hold this one to the prototype on its own.
2. What is a chip? → **One chip per project with live work: the project's name, then its jobs'
   A2 four-segment pills (job 092's colors and states), an epic's members in a small bracket
   inside the chip with its progress ("2/5" members merged). A job that needs you is not in its
   project's chip: it is its own red chip at the leading edge, showing its project, job id, the
   first words of why it waits, and how long it has waited ("factory 108 · gate red · 14m").
   Needs-you chips lead, oldest first; then project chips; then the offline chip.** Why:
   per-job chips readable without a hover make the strip long fast; a project chip grows by a pill
   per job; the red chip is the needs-you glance without hovering.
3. What else does it show? → **An offline chip (small, gray) when the page's connection to the
   service drops ("Andon offline") or a peer machine is `down` (naming it, e.g. "mac-mini down");
   a just-merged pill goes green, then fades out of its chip, as in the mini view; an epic's
   progress in its bracket. No footer counts, and no timers at rest except a needs-you chip's
   wait.** Why: once an empty Ribbon is hidden, a dead connection would look like "nothing
   running"; ticking numbers across the strip would make it the ticker Matt doesn't want.
4. Its look? → **Two styles, chosen by a setting the Mac app passes in: Capsules (a glass capsule
   per chip, see-through gaps, a needs-you chip solid red) and Bare (no glass, the marks and text
   with a shadow; a needs-you chip is a pulsing red dot and red-tinted reason). Default
   Capsules. Switching applies live.** Why: Matt wants different ones at different times;
   Capsules stays legible over any background.
5. How does it move? → **Chips grow in from zero width and shrink out to zero, with their
   neighbors sliding (about 420ms); a chip that changes width (a reason dropped, a pill added)
   animates to its new width; live changes within about 150ms are batched into one layout change.
   The page owns the timing of the window's size: it asks the Mac app for the larger width before
   anything grows, and for the smaller width only after the shrink has finished, so the window is
   never smaller than what's shown. The glass sits in the window by the alignment setting (left,
   centered, right), and the page lays it out from the size it asked for, not from each resize
   event. Reduced Motion makes every change instant.** Why: Tiny JS can't animate a window resize
   and sets position and size in two calls; with the window transparent and the page doing the
   motion, a centered Ribbon never jumps. The prototype's motion is the reference.
6. What does the mouse do? → **Click a pill: the main window on that job (`openJob`). Click a
   needs-you chip: its job's T3 Code thread, the way the board's "Open in T3 Code" opens it; with
   no linked thread, the main window on that job. Click a project's name: the main window on that
   project. Double-click empty glass: the main window. Hover a pill, chip, or bracket: its
   tooltip (the mini view's text, plus the job's title), shown below the strip at the top edge
   and above it at the bottom edge, the page asking for the extra height while it shows. Right-
   click a pill or a needs-you chip: the board's job menu; a bracket: the epic menu; empty glass:
   the Ribbon menu (the window member fills it).** Why: needs-you is one click from where Matt
   answers it; the strip is too short to hold a tooltip, so it borrows room only while hovered.
7. What if it doesn't fit the display's width? → **Staged compression, then a "+N" chip; never a
   second row, never scrolling. The width it may use is the display's, which the Mac app passes
   in. Past it, in order, and each stage reversed as room returns: (1) needs-you chips drop their
   reason; (2) project names shorten to a short form; (3) whole projects move into a "+N
   projects" chip at the trailing end, fewest live jobs first; (4) only if needs-you chips alone
   still don't fit, they merge into one "N need you" chip (and projects come back while they
   fit). Hovering "+N" or "N need you" drops down a list of rows (a project's name and its pills,
   with space between the pills; or a needs-you job's id, reason, and wait), in borrowed height as
   the tooltip is; a click pins it open until the pointer clicks elsewhere. Stage changes animate
   like any width change.** Why: rare, but it must degrade calmly, and needs-you is the last thing
   to lose. Matt asked for the drop-down's pills to be spaced apart.
8. Where does it meet the Mac app? → **The page's own calls: `openJob` and `showAndon` (kept),
   opening a T3 thread (as the board does), the board's `jobMenu` and `epicMenu`, and a new fit
   call carrying the width and height the page needs (replacing `fitWidget`), sent under
   decision 5's grow-early, shrink-late rule. The Mac app tells the page its settings (style,
   alignment, edge) and the width it may use, and tells it again when they change; how (a query
   string, a pushed event, or a call the page makes) is the spec's call. In a plain browser, the
   page renders with the defaults (Capsules, centered, top, the viewport's width), and clicks do
   nothing.** Why: this member pins the boundary the window member builds to; the page stays
   testable without the Mac app.

## Scope
- In: the Ribbon view in `apps/andon-ui` (chips, needs-you chips, the offline and peer chips,
  epic progress, merges, both styles, the motion, tooltips and drop-downs with their borrowed
  height, the overflow stages, the right-click arming), replacing the mini view's page and the
  parts of `widget.ts` and `app.css` it no longer needs; its logic tested (the view model, the
  overflow stages and their order, the grow-early/shrink-late sizing, the batching); the boundary
  calls above; `docs/design/andon-overview/design.md` updated where it names the mini view.
- Out: the Mac app's window, placement, menus, toggles, settings storage, and the Settings window
  (the window member); new actions (approve, rework, abandon, Start Work); timers, counts, or a
  backlog count; any change to the Andon service's API or the `factory/v1` contract;
  `docs/decisions.md` (the window member rewrites decision 10).

## Acceptance sketch
- In a browser at the Ribbon's URL, with the simulated or a live board, the page matches
  `docs/design/ribbon/chosen/ribbon.html` in both styles: chips, pills, brackets with progress,
  red needs-you chips with reason and wait, the offline and peer-down chips, merges going green
  and fading.
- Adding and removing jobs grows chips in and shrinks them out smoothly with no jump in the
  centered layout; three jobs at once make one layout change; Reduced Motion makes it instant.
- The sizes it asks for never fall below what's shown: larger before growing, smaller only after
  shrinking; empty asks for nothing (the window hides).
- Narrowing the allowed width walks the four overflow stages in order and back; "+N" and "N need
  you" drop down their rows on hover and pin on click; the rows' pills are spaced apart.
- Hover shows tooltips in borrowed height (below at the top edge, above at the bottom edge);
  right-click arms the job, epic, or Ribbon menu; clicks call the right Mac app method.
- `bun run test && bun run check` pass.

## Contract calls
None.

## Open
None.
