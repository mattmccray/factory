# Andon mini mode

- Status: done
- Job: 100-andon-mini-mode (merged 2d1d70e, 2026-12-01)
- Sources: `factory/briefs/andon-desk-widget.md` (job 092-andon-desk-widget, merged 27d134a);
  `factory/briefs/andon-desk-widget-input.md` (a draft, deleted by this brief's commit: the
  desk widget's desktop level puts it under Finder's and WindowManager's input layers, and Tiny
  JS 0.68 has no level between those and normal windows); `docs/decisions.md` decision 10 and
  its 2026-11-01 desk widget amendment
- Date: 2026-12-01

## Intent
Andon's main window gets a compact mode. Matt can shrink the full app into a small view in the
desk widget's style that he can interact with, keep it floating on every Space, and zoom it back
to the regular app. Mini mode replaces the separate desk widget, which looks right but takes no
input.

## Decisions
1. Where does the mini view sit? → **It floats above other windows (Tiny JS `floating` level)
   on every Space (`setAllSpaces(true)`), over fullscreen apps too.** Why: a view you shrink to
   keep nearby and use works like a picture-in-picture player. Floating is what makes it reliably
   take input, and Tiny JS 0.68 can do it today. Sitting behind windows at the desktop level
   brings back the input bug that `andon-desk-widget-input` couldn't fix without a new Tiny JS
   level. Matt accepted that it covers part of the screen (he can drag it away) and shows over
   fullscreen apps, which reverses the old widget's "never over fullscreen" rule.
2. What can you do from the mini view? → **What the board already offers, in small form, in
   the desk widget's A2 look: hover a pill for its tooltip (project and machine, job id, epic,
   stage and round, or why it needs you); right-click a pill or an epic's bracket for the board's
   job or epic menu (Open in T3 Code, Copy Job ID or Copy Epic Name); click a pill to return to
   the full app with that job selected; drag the background to move it. No actions the board
   lacks (no approve, rework, abandon, or Start Work).** Why: it turns the widget into something
   you can use (a job that needs you is one right-click from its thread) without new service or
   contract work.
3. How do you enter and leave it? → **Enter: a "Mini Mode" item in the Window menu (⌘⇧M), in
   Desk Widget's place, and a small shrink button in the full app's title area. Leave: ⌘⇧M
   again, double-clicking the mini view's background, an expand button that shows in a corner on
   hover, clicking a pill (opens that job), Andon (⌘0), or clicking the tray icon. The tray
   menu's Desk Widget item becomes a "Mini Mode" checkmark. The mini view has no traffic lights
   or close button; leaving it always returns to the full app.** Why: shrinking is as easy as
   minimizing, and there are several obvious ways back, so Andon is never hidden with no way to
   restore it.
4. Where does it go, and what's remembered? → **The mini view returns to where it was last left
   on each display (the first time, the top-right corner of the display the full app is on),
   reusing the widget's per-display places. Leaving mini mode puts the full app back at its
   exact frame and state (selection, panes, scroll). The mode is remembered: quit in mini mode,
   relaunch in mini mode. The full app and the mini view are never shown together. One window
   resized or two windows swapped is the spec's call, whichever keeps the full app's state.**
   Why: both forms come back where you left them, and launching at login in mini mode is the
   common case. Tiny JS can't animate a resize, so neither approach looks smoother.
5. What happens to the desk widget? → **It goes: the desktop-level widget window, the Desk
   Widget checkmark in Settings (removed, not renamed: mini mode is a window state, not a
   preference), and the Window and tray menus' Desk Widget items (replaced per decision 3). The
   stored `deskWidget` choice is ignored. Its A2 look and per-display places are reused by the
   mini view. Decision 10's desk widget amendment is rewritten for mini mode (Contract calls),
   and the draft `andon-desk-widget-input` brief is deleted.** Why: one compact form, not two;
   a stale decision would make the approver escalate.

## Scope
- In: mini mode for Andon's main window in the Mac app (floating, every Space, frameless glass,
  draggable, fit to its content as the widget is); the mini view page in the Andon UI (the A2
  pills, tooltips, right-click job and epic menus, click a pill to expand on that job, a hover
  expand button, double-click to expand); the shrink button in the full app's title area; the
  Window menu's "Mini Mode" item (⌘⇧M) and the tray menu's "Mini Mode" checkmark; per-display
  places for the mini view, the full app's frame and state kept across the switch, and the mode
  remembered across relaunch; removing the desk widget window, its Settings toggle, and its menu
  items; rewriting decision 10's amendment; tests for the page's logic and the Mac app's wiring.
- Out: new actions from the mini view (approve, rework, abandon, Start Work, a backlog count);
  any change to the Andon service's API or the `factory/v1` contract; a change to Tiny JS or a
  new window level; resizing the mini view, themes, or other layouts; an animated transition;
  a WidgetKit widget.

## Acceptance sketch
- In the full app, ⌘⇧M, Window → Mini Mode, the title-area shrink button, or the tray's Mini
  Mode item shrinks Andon to the mini view. The full app is no longer shown.
- The mini view floats above other windows, follows Matt to every Space (fullscreen apps
  included), and takes the mouse: dragging the background moves it, hovering a pill shows its
  tooltip, and right-clicking a pill or an epic bracket shows the same menu as on the board.
- It shows one row per project with live work, from every machine, as the desk widget did,
  with the A2 pills and live animations. With no live work, it's a small, nearly empty glass
  panel that still has its expand button and still drags.
- ⌘⇧M, double-clicking the background, the hover expand button, Window → Andon (⌘0), the tray
  icon, or the tray's Mini Mode item returns the full app at its previous frame with its
  selection and panes as they were. Clicking a pill returns it with that job selected.
- The Window menu's and the tray menu's Mini Mode items are checked exactly while in mini mode.
- The mini view comes back where it was last left on that display. The first time, it's in the
  top-right corner of the full app's display.
- Quitting in mini mode and relaunching opens in mini mode. Quitting in the full app reopens
  the full app.
- There is no Desk Widget item in Settings, the Window menu, or the tray menu, and no
  desktop-level widget window, whatever the stored `deskWidget` value is.
- `docs/decisions.md` decision 10 describes mini mode, not the desk widget.
- `bun run test && bun run check` pass.

## Contract calls
"Decision 10's 2026-11-01 desk widget amendment is rewritten: the desk widget is retired, and
the Mac app's main window has a mini mode, a compact form of the board that floats above other
windows on every Space, entered and left from the Window menu (⌘⇧M), the tray menu, and the
window itself, and remembered across launches. Its view is a page of the Andon UI fed by the
same `/events?settled=summary` stream as the board, so the Mac app stays thin and runs no
contract code.", approved by Matt on 2026-12-01. The job updates `docs/decisions.md` to match.

## Open
None.
