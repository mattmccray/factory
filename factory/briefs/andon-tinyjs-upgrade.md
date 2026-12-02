# Andon on Tiny JS 0.78

- Status: draft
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
   if it isn't v0.78.0 or later, stops and says so instead of building. Why: the `tinyjs` CLI is a
   global install outside the repo, and a job never changes the machine's tools.

## Scope
- In: …
- Out: changing the machine's global `tinyjs` install.

## Acceptance sketch
- …

## Contract calls
None.

## Open
- What the job covers beyond the version bump.
