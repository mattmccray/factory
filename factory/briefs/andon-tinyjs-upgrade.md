# Andon on Tiny JS 0.78

- Status: done
- Job: 102-andon-tinyjs-upgrade (merged 90ad7ea via epic andon-tinyjs-mini, 2026-12-01)
- Sources: epic `factory/epics/andon-tinyjs-mini.md`; the Tiny JS changelog, v0.69.0 to v0.78.0
  (https://tinyjs.app/changelog); `apps/andon/tinyjs.json`; `docs/decisions.md` decision 10
- Date: 2026-12-01

## Intent
Andon moves from Tiny JS v0.68 to v0.78, so the mini mode work after it is built and tested on
the runtime Matt actually ships. Anything the upgrade breaks gets fixed in the same job.

## Decisions
1. Who updates the machine's Tiny JS? → **Matt runs `tinyjs update` himself before the epic
   starts; the job changes only the repo (`minTinyjsVersion`, `apps/andon/types/` and the bundled
   skill via `tinyjs update-project`, and fixes).** The builder checks `tinyjs version` first and,
   if it isn't v0.78.0 or later, changes nothing and says so in build.md, so the job escalates. Why: the `tinyjs` CLI is a
   global install outside the repo, and a job never changes the machine's tools.

2. What does the upgrade cover? → **Only the upgrade and fixes for what it breaks: the version
   bump, refreshed types and skill, a clean `bun run andon:build`, and every Andon window, menu,
   and tray behavior working as before. It adopts no new Tiny JS API (`onQuit`,
   `win.open({ show: false })`, …) and removes no workaround that still works (such as `fixSize`).
   Type errors against the new `tiny.d.ts`/`tjs.d.ts` are in scope.** Why: a pure upgrade is easy to
   review, and any behavior change in it is a regression, not a choice. New APIs belong to the
   jobs that need them.

3. How does the job show the app still works? → **Three parts: the gate (with the new types); a
   real build and launch, where the builder runs `bun run andon:build`, starts the built
   `Andon.app` for a few seconds against the running service, records in build.md that the backend
   started and the main window loaded its page with no errors in the log, then quits it by PID; and
   a short manual checklist in build.md for Matt to run once the epic lands (open from the tray, the
   board loads, a right-click menu, Settings, About, a notification, ⌘⇧M into mini mode and
   back).** Why: job 100's wiring tests passed while its shrink button did nothing in the real app,
   because they fake the Tiny JS side. A launch catches a runtime that crashes or won't load, and
   the checklist hands Matt what no agent can click, so no review claims a check nobody ran.

## Scope
- In: `minTinyjsVersion` to `0.78.0`; `apps/andon/types/` and the bundled skill refreshed with
  `tinyjs update-project`; fixes for anything the new runtime or types break.
- Out: changing the machine's global `tinyjs` install; adopting new Tiny JS APIs; removing
  working workarounds; any change to the Andon UI, the service, or the `factory/v1` contract.

## Acceptance sketch
- `apps/andon/tinyjs.json` says `"minTinyjsVersion": "0.78.0"`, and `apps/andon/types/` and the
  bundled skill match what `tinyjs update-project` gives for v0.78.
- If `tinyjs version` is older than v0.78.0, the builder changes nothing and build.md names the
  version it found, so the job escalates rather than building on the old runtime.
- `bun run andon:build` succeeds, and build.md records a launch of the built app: the backend
  started and the main window loaded the Andon page, with no errors in the log, and the app was
  quit by its PID.
- No new Tiny JS API is used, and no working workaround is removed; the diff is the bump, the
  refreshed types and skill, and fixes for what the upgrade broke, each one named in build.md.
- build.md ends with a manual checklist for Matt: open from the tray, the board loads, a job's
  right-click menu, Settings, About, a notification, ⌘⇧M into mini mode and back.
- `docs/decisions.md` needs no change (decision 10 names Tiny JS, not a version).
- `bun run test && bun run check` pass.

## Contract calls
None.

## Open
None.
