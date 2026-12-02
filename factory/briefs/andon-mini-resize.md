# A resizable mini view

- Status: done
- Job: 104-andon-mini-resize (merged db5fdae via epic andon-tinyjs-mini, 2026-12-01)
- Sources: epic `factory/epics/andon-tinyjs-mini.md`; `factory/briefs/andon-mini-mode.md` (job
  100, which left resizing out); Matt's feedback on 2026-12-01 ("make it bigger and smaller and it
  would adjust"); `apps/andon-ui/src/MiniView.svelte`, `widget.ts`, `app.css` (`.dw*`);
  `apps/andon/src/backend.ts` (`fitWidget`, the mini window's `setResizable(false)`)
- Date: 2026-12-01

## Intent
Matt can make the mini view bigger or smaller, and its layout adapts: narrow, it stays the
glanceable pill view; wider, it uses the room to show what he'd otherwise hover for.

## Decisions
1. What grows when it grows? → **Reflow plus detail: pills and text keep their size and reflow to
   the width (more pills per row before wrapping), and at wider widths the view shows more, such as
   each job's title and stage or round beside its pill; narrow, it's pills only with shorter
   project labels.** Why: a bigger view is most useful when it answers "what is that job?"
   without a hover, and a smaller one should keep today's glanceable look. Zoom adds no
   information, and pure reflow only helps with many jobs. The page already has the titles and
   stages, so no service work.

2. Width only, or height too? → **Width only, with a true fit: Matt drags the left or right edge;
   the height is always the rows plus the footer (the empty state keeps its small panel), following
   the content as jobs come and go and as the width changes, up to a cap (720px or the display's
   height less a margin, whichever is smaller), past which the rows scroll and the footer stays.
   The glass's leftover `min-height: 158px` floor (from the desk widget's mockup, job 092, no
   recorded reason) goes, so one row is a short panel.** Why: Matt saw the fit leave a tall,
   mostly empty panel for one row; that is the 158px floor, not the fit. A true fit is always the
   right height, and a free height would mean managing dead glass or clipping as jobs change.
   Tiny JS 0.78 has `setMinSize` and `startResize(edge)` but no max size, so how the window
   allows width-only resizing (page-drawn left/right edge handles calling `startResize`, or native
   edges with the fit resetting the height) is the spec's call.

3. The width range, and is it remembered? → **240px to 640px, first opening at today's 332px,
   remembered per display together with the mini view's place (the existing per-display places),
   across leaving mini mode and relaunching; no snapping.** Why: 240px still holds a label and a
   few pills, and past 640px a floating panel stops being mini; keeping width with each display's
   place matches how position already works, so a big monitor can keep a wide view and the laptop
   a narrow one. The layout adapts continuously, so snapping adds nothing.
4. The levels of detail? → **Three, chosen by width: Compact (240–299px: pills only, project
   labels shortened to about 56px), Standard (300–459px: today's view, unchanged), and Detailed
   (460–640px: one line per job, with its pill, its title truncated with an ellipsis, and a short
   status: stage and round, or why it needs you in red; an epic becomes its name with its members'
   lines indented under it). The footer is the same at every level. Hover, right-click, and
   click-to-open work the same at every level.** Why: fixed thresholds make the switch
   predictable and keep 332px exactly today's view; one line per job is what makes the width
   worth having, and the interactions hang off the pill and its line, so nothing new to learn.

## Scope
- In: the mini window resizable by width only (240–640px), its height always fit to the content
  (the 158px floor removed; capped, then the rows scroll with the footer pinned); the width
  remembered per display with its place, across mode switches and relaunches; the three levels in
  the mini view page (`MiniView.svelte`, `widget.ts`, `app.css`), with their logic tested; the Mac
  app's wiring (resizing, the width in the remembered places, the fit) tested;
  `docs/design/andon-overview/design.md` updated where it describes the mini view, if it does.
- Out: resizing the height by hand; zoom-style scaling; snapping; themes or other layouts; new
  actions from the mini view; any change to the Andon service's API or the `factory/v1` contract;
  `docs/decisions.md` (decision 10's "compact form of the board" already covers a resizable one).

## Acceptance sketch
- Matt can drag the mini view's left or right edge to make it narrower or wider, between 240px and
  640px; he can't change its height by hand.
- With one project row, the panel is as tall as that row plus the footer, not a tall, mostly
  empty panel; as jobs come and go, or the width changes, the height follows. With no live work,
  it's the small "Nothing running" panel. Past the cap the rows scroll and the footer stays.
- Below 300px it shows pills only with short project labels; from 300px to 459px it looks as it
  does today; from 460px each job is a line with its pill, title, and status (stage and round, or
  why it needs you, in red), and an epic's members are indented under its name.
- Hovering a pill shows its tooltip, right-clicking a pill or an epic shows the board's menu, and
  clicking a pill opens that job in the full app, at every width.
- The first time, the mini view is 332px wide. Afterwards it comes back at the width and place it
  was last left on that display, after leaving mini mode and after a relaunch.
- build.md ends with a manual checklist for Matt: drag each edge through all three levels, one row
  fits, the cap scrolls, a width per display, relaunch keeps it.
- `bun run test && bun run check` pass.

## Contract calls
None.

## Open
None.
