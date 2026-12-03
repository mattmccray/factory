# Andon Ribbon

A thin strip of job chips along the top (or bottom) edge of one display. It is invisible when
nothing is running, and it replaces the floating mini view. The decisions behind it are in the
epic `factory/epics/andon-ribbon.md` and its member briefs, `factory/briefs/andon-ribbon-page.md`
and `factory/briefs/andon-ribbon-window.md`, explored with Matt on 2026-12-02.

## Layout

- `mockups/`: every concept we tried, kept for the record. Each is a self-contained HTML file on a
  simulated desktop (menu bar, an app window under the Ribbon, the Dock), with a live simulated
  board and a control panel. Open it in a browser.
  - `round-1.html`: five structurally different Ribbons, switched with `?variant=A`–`E`:
    - A: Capsule, one continuous glass strip;
    - B: Islands, a glass capsule per chip;
    - C: Tab, hanging flush from the menu bar;
    - D: Bare, no glass;
    - E: Unfold, islands that unfold into job titles on hover.

    Matt chose B and D, as two styles of one setting.
  - `round-2.html`: B and D as the Style setting (Capsules and Bare), plus overflow past the
    display's width (Flood, Narrow display).
- `chosen/`: the chosen design, round 2 with the drop-down rows' pills spaced apart.
  - `ribbon.html` is the live prototype.
  - `ribbon-capsules.png` and `ribbon-bare.png` are stills of the two styles.
  - `ribbon-overflow.png` shows the "+N projects" drop-down on a narrow display.

## The chosen design

- **One chip per project with live work.** Each chip holds the project's short name, then its
  jobs' four-segment A2 pills (the desk widget's, `docs/design/desk-widget/`). An epic's members
  sit in a small bracket inside the chip, showing its progress ("2/5" members merged).
- **Needs-you chips.** A job that needs you breaks out into its own red chip at the leading edge,
  showing its project, job id, why it waits, and how long ("factory 108 · gate red · 14m").
- **The offline chip.** A small gray chip appears when the service connection drops. A peer
  machine going down adds no chip: the main window's machine list shows it.
- **Merges.** A just-merged pill goes green, then fades out.
- **No timers or counts at rest.** The tooltip has the details.
- **Two styles, a setting:**
  - **Capsules** (the default): a glass capsule per chip, the gaps see-through, needs-you
    solid red.
  - **Bare:** no glass, just the marks and text with a shadow.
- **The window hugs its chips.** It's placed by alignment (left, center, right) and edge (top,
  under the menu bar; or bottom, above the Dock), and hidden when nothing is running. It grows
  before chips grow in and shrinks only after they've shrunk out, so a centered Ribbon never
  jumps. Hovering a chip shows its tooltip in room the window grows to hold.
- **Overflow past the display's width**, in stages, each reversed as room returns:
  1. needs-you chips drop their reason;
  2. project names shorten;
  3. whole projects move into a "+N projects" chip, fewest live jobs first;
  4. needs-you chips merge into one "N need you" chip.

  "+N" and "N need you" drop down a list of rows on hover or click (a click pins it open).
- **Clicks.** A pill opens the main window on its job (or brings it forward if it's open). A
  needs-you chip opens its T3 Code thread. A project's name opens the main window on that
  project. Double-clicking the glass brings the main window up.
- **Right-click.** On a pill or chip: the board's job menu. On a bracket: the epic menu. On empty
  glass, the Ribbon menu: Show Andon, Style, Align, Edge, Move to display, and Turn Off Ribbon
  (⇧⌘R).

The prototype's yellow controls and the log are not part of the design. Its timings (420ms
width transitions, about 150ms batching) are a starting point. The native window's resize can
only be judged in the real app.
