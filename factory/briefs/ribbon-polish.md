# Ribbon polish

- Status: done
- Job: 107-ribbon-polish (merged add5599, 2026-12-02)
- Sources: Matt's feedback on 2026-12-02 (a screenshot of an epic's chip with misaligned pills;
  tooltips that only work after clicking into Andon; the window's height clipping the capsule
  shadow); epic `factory/epics/andon-ribbon.md` (landed a9cb3f1), its briefs
  `factory/briefs/andon-ribbon-page.md` and `factory/briefs/andon-ribbon-window.md`;
  `apps/andon-ui/src/Ribbon.svelte`, `ribbon.ts`, `app.css`; `apps/andon/tinyjs.json`,
  `apps/andon/types/tiny.d.ts` (Tiny JS 0.78)
- Date: 2026-12-02

## Intent
Three fixes to the Ribbon that just landed. Its pills line up, in epic brackets and standalone
chips alike. Its tooltips and drop-downs show on hover without first clicking into Andon (a click
usually lands on something by accident). And its window leaves room for the glass's drop shadow
instead of clipping it.

## Decisions
1. One brief or several? → **One brief, one job: all three fixes.** Why: each is small, and
   all three touch the same files (`Ribbon.svelte`, `ribbon.ts`, `app.css`), so separate jobs
   would likely conflict at merge.
2. How does hover work while Andon is inactive? → **The Ribbon page polls the cursor.**
   - **When:** only while the Ribbon is shown and its page doesn't have focus
     (`document.hasFocus()` is false). Once Andon is active, real mouse events take over.
   - **How often:** every 100ms, with `tiny.app.mousePosition()`.
   - **What it does:** with the cursor inside the window, it finds the element under it
     (`elementFromPoint`) and drives the existing enter and leave handling, so tooltips,
     drop-downs, and right-click arming behave as they do when Andon is active. The cursor
     leaving the window counts as a mouse leave.
   - **Hover styles:** a class the poll sets mirrors the Ribbon's CSS `:hover` styles (such as
     the project name brightening).
   - **The Mac app:** adds `app.mousePosition` to `tinyjs.json`'s API allowlist.
   - **Out:** no Tiny JS change; the cursor stays an arrow over chips while Andon is inactive.

   Why: macOS sends an inactive app's web views no mouse-moved events, and Tiny JS 0.78 has no
   window option to change that. Making the panel key would take the keyboard from the app Matt
   is typing in, and the andon-ribbon epic ruled out Tiny JS changes.
3. How does the window leave room for the shadow? → **The window grows by the shadow's
   extent rather than the shadow shrinking to fit.**
   - **Capsule shadow:** about 16px past the capsule on its shadow side and about 10px at the
     ends.
   - **One constant:** the margin comes from a single constant in `ribbon.ts` that matches the
     CSS shadow. The chips' placement and the overlay positions account for it.
   - **Tooltip and drop-down:** the height they borrow also leaves room for their own shadow.
   - **Bare style:** its smaller drop shadow already fits, so it uses the same margin or a
     smaller one (the spec's call).

   Why: the glass look is what Matt chose in the prototype. The cost is accepted: the
   transparent margin takes clicks from whatever is under it (Tiny JS's click-through is
   whole-window), a band about 13px tall under the chips, only while jobs are running.

4. How are the pills aligned? → **Both causes are fixed.**
   - **The layout:** pill rows and their slots become flex boxes centered vertically, with no
     text-line layout and no `vertical-align`, so every pill sits on whole pixels. That covers a
     project chip, an epic bracket, and the "+N" drop-down's rows. The epic bracket gets equal
     room above and below its pills.
   - **The breathe:** the current segment animates its own color (between the stage color and a
     lighter mix of it) instead of `filter: brightness()`. It looks about the same and stays on
     its neighbors' compositing layer.
   - **The check:** the offset only shows in WebKit's compositing, so Matt's look in the real
     app is the acceptance. A stylesheet test keeps the causes out: no `filter` in the pill
     animation and no `vertical-align` in pill rows.

   Why: in Matt's screenshot the breathing segment sits about a pixel below its neighbors. A
   filter puts it on its own layer, and the pill's fractional vertical position (an inline
   button with `vertical-align: middle` in a block slot) snaps differently on that layer.
   Standalone pills share the same markup, so they share the bug.

## Scope
- In: the Ribbon page in `apps/andon-ui`: pill alignment and the breathe animation (decision 4);
  the cursor poll and its hover class (decision 2); the shadow margin in the window size, the
  strip's placement, and the overlay positions (decision 3); tests for the poll (it runs only
  while shown and unfocused, and enter and leave follow the cursor), for the sizing (it includes
  the margin, for both edges and with an overlay), and for the stylesheet guards. In
  `apps/andon`: `app.mousePosition` added to `tinyjs.json`'s API allowlist. A manual checklist
  in build.md.
- Out: any Tiny JS change; a pointer cursor over chips while Andon is inactive; a smaller
  capsule shadow; any other change to the Ribbon's look, motion, overflow, or menus; any change
  to the Andon service's API or the `factory/v1` contract.

## Acceptance sketch
- In the real app, with Andon not active (another app frontmost), hovering a pill, a needs-you
  chip, or an epic bracket shows its tooltip, and hovering "+N" or "N need you" drops down its
  list, with no click first. Moving off hides it. With Andon active, hover behaves as before.
- The poll runs only while the Ribbon is shown and its page doesn't have focus.
- Every pill's segments line up, in an epic bracket and in a standalone chip side by side, in
  both Capsules and Bare. The epic bracket's border is evenly spaced around its pills.
- The capsules' shadow shows in full (not clipped at the window's bottom or ends) at the top
  edge and the bottom edge, and the tooltip's and drop-down's shadows show in full too.
- build.md ends with a manual checklist for Matt covering each of the above.
- `bun run test && bun run check` pass.

## Contract calls
None.

## Open
None.
