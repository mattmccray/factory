# The Ribbon window

- Status: done
- Job: 106-andon-ribbon-window (merged 8636c46 via epic andon-ribbon, 2026-12-02)
- Sources: epic `factory/epics/andon-ribbon.md`; `factory/briefs/andon-ribbon-page.md` (the page
  this window shows, and the boundary it pins); the chosen design `docs/design/ribbon/`;
  `factory/briefs/andon-mini-mode.md` (job 100) and `factory/briefs/andon-mini-resize.md` (job
  104), which this replaces; `docs/decisions.md` decision 10; Tiny JS 0.78 (`app.screens()` and
  visible frames, `foregroundScreen()`, `matchScreen`, `onScreensChanged`, `win.setLevel`,
  `setAllSpaces`, `setPosition`/`setSize`, no atomic set-frame, no window-resize animation);
  `apps/andon/src/backend.ts`, `appmenu.ts`; `apps/andon-ui/src/Settings.svelte`, `settings.ts`
- Date: 2026-12-02

## Intent
The Mac app gets a Ribbon: a toggle that shows the Ribbon page in a transparent window hugging the
top edge of one display (or its bottom), floating on every Space, hidden when nothing runs, and
independent of the main window. Mini mode, its floating panel, and its swap with the main window
go. Matt can use the Ribbon and the full app together, and place the Ribbon where it never gets
in his way.

## Decisions
1. Mode or toggle? → **A remembered on/off toggle, independent of the main window: Window →
   Ribbon (⇧⌘R) and the tray menu's Ribbon item, both checkmarks kept in sync, and Turn Off
   Ribbon in the Ribbon menu. Turning it on or off never shows, hides, or moves the main window.
   Anything on the Ribbon that shows the main window (`showAndon`, `openJob`, Show Andon) opens
   it when closed and only brings it forward when open; `openJob` also selects the job. The
   choice survives relaunch; the stored `miniMode` value is ignored.** Why: Matt wants to use both
   at once (he amended "replace mini mode" to "a separate toggle"), and a toggle is simpler than a
   mode. "M" meant mini; ⇧⌘R is free in Andon, not a standard macOS shortcut, and matches the
   other ⇧⌘-letter toggles; plain ⌘R is Reload in web views.
2. The window? → **Transparent, frameless, no shadow, at the floating level on every Space,
   over fullscreen apps too (`setAllSpaces(true)`), not in the Window menu's window list or the
   app switcher, taking the first click. It is exactly the size the page asks for (decision 8 of
   the page brief) and hides when the page asks for nothing, so it blocks no clicks when nothing
   is running.** Why: Tiny JS's click-through is whole-window, so a full-width band would block
   every app's tab bar under it; a hugging window only takes the space its chips take. Tiny JS
   has no "every Space except fullscreen"; the window covers only a few tabs' width there, and
   needs-you should still reach Matt in a fullscreen app.
3. Where is it? → **On one display, placed from that display's visible frame: at the top edge
   (the default) just below the menu bar, or at the bottom edge just above the Dock (the frame's
   bottom; the screen's bottom when the Dock hides), with a small gap; left, centered (the
   default), or right in the strip, with a small side margin. A centered window keeps its
   midpoint as it resizes (x moves by half the width change); left and right pin that side. Each
   resize sets the position for the new size, so the side or midpoint that should stay fixed
   stays fixed.** Why: center clears the menu bar's own clusters (and sits under a MacBook's
   notch); a fixed anchor is what keeps the page's motion calm (the page brief, decision 5).
4. Which display? → **When the Ribbon is turned on (and at launch with it on), the display with
   the frontmost window (`foregroundScreen()`); it stays there and doesn't follow focus. The
   Ribbon menu's "Move to display" lists the connected displays (checked: the current one) and
   moves it. The display is remembered by its uid across relaunches; when it is disconnected, the
   Ribbon moves to the main display, and comes back when it reconnects.** Why: following focus
   would make it jump between screens; Matt picks once and it stays.
5. The settings? → **Style (Capsules, the default, or Bare), Align (left, center, right), and
   Edge (top, bottom) are remembered Andon settings, shown in a Ribbon section of the Settings
   window and in the Ribbon menu (right-click on empty glass: Show Andon, Style, Align, Edge, Move
   to display, Turn Off Ribbon ⇧⌘R), kept in sync, applied live: the page gets the new values
   and the window re-places itself. The page also gets the width it may use (the display's
   visible width less the side margins) whenever the display or its frame changes.** Why: the
   settings sit where they apply; the page needs them for its layout and its overflow stages.
6. What goes? → **Mini mode: the floating panel window and its per-display places and widths,
   the Window menu's and tray's Mini Mode items (⇧⌘M), the swap between the main window and the
   panel and its keeping of the main window's frame across it, the main window's title-area
   shrink button, `fitWidget`, and the panel's drag. The stored `miniMode` and mini places are
   ignored.** Why: the Ribbon replaces the panel outright; with the toggle independent,
   "shrink" is closing the main window (⌘W) with the Ribbon on, so the shrink button would bring
   back the swap.
7. If the native resize still jitters? → **Build it straight first. If Matt's manual check
   shows the two-call resize jittering, the window may keep slack: its width rounded up in steps,
   so small changes don't resize it, still never smaller than the page asks.** Why: the
   prototype proved the page's motion, but the native half can only be judged in the real app.
8. Decision 10? → **Rewritten for the Ribbon (Contract calls).** Why: a stale decision makes the
   approver escalate.

## Scope
- In: the Ribbon window in `apps/andon` (transparent, hugging, floating, every Space, hidden when
  empty, placed by edge, alignment, and display; sized by the page's fit call; the display chosen
  at turn-on, remembered by uid, with the disconnect fallback); the toggle in the Window menu
  (⇧⌘R) and tray menu, remembered; the Ribbon menu on empty glass; the Style, Align, and Edge
  settings, remembered, in the Settings window's Ribbon section and the menu, passed to the page
  live, with the allowed width; open-or-focus for everything on the Ribbon that shows the main
  window; removing mini mode (decision 6); decision 10 rewritten; tests for the wiring
  (placement math for each edge and alignment, the open-or-focus rule, the toggle and its
  memory, the display choice and fallback, the settings round trip); a manual checklist in
  build.md.
- Out: the page's look, motion, and overflow (the page member); a system-wide hotkey; a "hide
  over fullscreen apps" option; following focus across displays; new actions from the Ribbon;
  any change to the Andon service's API or the `factory/v1` contract; a change to Tiny JS.

## Acceptance sketch
- ⇧⌘R, Window → Ribbon, the tray's Ribbon item, and the Ribbon menu's Turn Off Ribbon turn it on
  and off; both checkmarks match; the main window is untouched; the choice survives a relaunch.
- With jobs running, the Ribbon sits just below the menu bar on the display that was frontmost
  when it was turned on, centered, its window exactly hugging the chips; with none, there is no
  window at all.
- Left, center, right, top, and bottom (from Settings or the Ribbon menu) re-place it live;
  bottom sits just above the Dock; Capsules and Bare switch live; all of them survive a relaunch.
- Move to display moves it; unplugging that display moves it to the main one, and plugging it back
  returns it; a relaunch keeps the display.
- It shows on every Space and over a fullscreen app.
- Clicking a pill with the main window closed opens it on that job; with it open, brings it
  forward on that job; the main window is never hidden by the Ribbon.
- There is no mini mode anywhere: no Mini Mode menu items, no ⇧⌘M, no shrink button, no panel.
- `docs/decisions.md` decision 10 describes the Ribbon, not mini mode.
- build.md ends with a manual checklist for Matt: the toggle three ways; each alignment and edge;
  Move to display and unplugging; a fullscreen app; three jobs added quickly in centered mode
  with no jitter (decision 7); the tooltip and "+N" drop-down growing the window; relaunch.
- `bun run test && bun run check` pass.

## Contract calls
"Decision 10's 2026-12-01 mini mode amendment is rewritten: mini mode is retired, and the Mac app
has a Ribbon, a remembered toggle independent of the main window (Window → Ribbon, ⇧⌘R, and the
tray menu): a transparent strip of job chips hugging the top or bottom edge of one display,
floating on every Space and hidden when nothing runs, with its style, alignment, edge, and display
as remembered settings. Its view is a page of the Andon UI fed by the same
`/events?settled=summary` stream as the board, so the Mac app stays thin and runs no contract
code.", approved by Matt on 2026-12-02. The job updates `docs/decisions.md` to match.

## Open
None.
