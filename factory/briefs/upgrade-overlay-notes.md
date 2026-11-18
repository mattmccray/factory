# Tell projects what to review in their overlay after an upgrade

- Status: done
- Job: 099-upgrade-overlay-notes (merged 0ba8673 via epic gate-under-load, 2026-11-18)
- Sources: epic `gate-under-load` (factory/epics/gate-under-load.md); the explore session of
  2026-11-18 (Matt: "after I run the factory upgrade for them, [they need] to figure out what
  updates they need to do in their own customization pass"; "guide the agents when they
  initialize or customize the overlays … expect a lot of parallelization"); briefs `gate-queue`,
  `gate-red-rework`, `test-discipline`; docs/upgrade.md; scripts/release.ts;
  packages/cli/src/install.ts, doctor.ts; packages/templates/assets/skill/SKILL.md (Customize)
- Date: 2026-11-18

## Intent
Several projects run the factory. When a release changes a default that their overlays work
around or duplicate (this epic does: reviewers stop running the full gate, `factory gate`
replaces home-grown test queues), `factory upgrade` replaces the managed files and nothing tells
the project what its overlay should now change. A release should be able to say so, `upgrade`
should print it, `/factory customize` should walk the project through it against its actual
overlay, and `doctor` should note it until it's done. The testing guide ships into every project
the same way, and a new project hears at `init` that it must expect heavy parallelism.

## Decisions
1. How does a project learn what to change after an upgrade? → **A general mechanism, with this
   epic as its first user:**
   - A new managed file `factory/UPGRADING.md` (source `docs/upgrading.md`) holds one section per
     version that asks something of a project's overlay or test setup; most releases add none.
     Each item says what changed and what to check. A job that changes such a default writes its
     own entry; this job writes the entries for this epic (reviewers no longer run the full gate
     by default, so drop overlay rules that duplicate it; retire a home-grown test queue for
     `factory gate`; set `~/.andon/gate.json` if 2 slots is wrong; review overlays against
     `factory/TESTING.md`; an approver overlay's "escalate on a touched failing test" or "rerun
     then full gate" rules are now the default red-gate handling).
   - `factory upgrade` prints the entries between the old installed version (read from
     `managed.json` before replacing it) and the new one, and ends by saying to run
     `/factory customize` to review them.
   - `/factory customize` gets a review pass: it reads the unreviewed entries, compares each with
     the project's actual overlay and test setup, and proposes concrete edits one question at a
     time; it records how far it got in a new optional `config.json` key, `overlayReviewed`
     (a version string).
   - `factory doctor` notes unreviewed entries as information, never a FAIL ("overlay notes
     since v<x>: <n>; run /factory customize").
   - The testing guide ships as a managed `factory/TESTING.md` (source `docs/testing.md`);
     customize, `init`, and the README point at it, and the customize interview (also run as
     `/factory init`) tells a new project to expect heavy parallelism and raises the
     project-side questions: per-run ports, data directories, shared instances, retries, and
     the targeted checks its overlays should name.
   Why: every release that shifts a default will raise this for every project, not only this
   one; recorded state lets the factory tell "upgraded" from "reviewed", which the git history
   of `managed.json` can't.
2. How does an entry get its version? → **A job writes its entries under `## Unreleased` in
   `docs/upgrading.md`; `bun run release` stamps that heading with the new version and date, as
   it builds the `CHANGELOG.md` section (nothing under `Unreleased` adds no section). A project
   with no `overlayReviewed` treats every entry as unreviewed (today that is exactly this epic's
   entries); `factory init` on a new project sets `overlayReviewed` to the installed version, so
   a fresh install has nothing to review.** Why: a job can't know its release; the release
   script already stamps the changelog the same way.

## Scope
- In: `docs/upgrading.md` (with this epic's entries under `## Unreleased`) and `docs/testing.md`
  installed as managed `factory/UPGRADING.md` and `factory/TESTING.md` (managed.json, `init`,
  `upgrade`, doctor's hash check); `factory upgrade` printing the entries between the old and new
  versions and the closing customize line; `factory doctor`'s information line;
  `overlayReviewed` in `config.json` (parser, doctor validation, `init` setting it); the release
  script stamping `## Unreleased`; the skill's Customize section (the review pass, recording
  `overlayReviewed`, pointing at `factory/TESTING.md`, telling a project to expect heavy
  parallelism and raising the project-side test questions); the README; `docs/upgrade.md`;
  the contract doc; tests for all of it.
- Out: backfilling entries for releases before this one; doctor failing on unreviewed entries;
  customize editing anything but the overlay (it still never edits managed files, test configs,
  or code: it names project-side test changes for the user to queue as their own jobs);
  changing how `upgrade` replaces files; Andon showing unreviewed notes.

## Acceptance sketch
- A release with entries under `## Unreleased` in `docs/upgrading.md` stamps them with its version
  and date; one without adds no section.
- `factory upgrade` from an older version prints every entry newer than the old installed
  version and up to the new one, then a line saying to run `/factory customize`; with none, it
  prints nothing extra.
- `factory doctor` reports, as information and never a FAIL, how many entries are newer than
  `overlayReviewed` (all of them when the key is absent).
- `/factory customize` walks each unreviewed entry against the project's actual overlay and test
  setup, proposes concrete overlay edits one at a time, and on finishing sets `overlayReviewed`
  to the installed version; project-side changes outside the overlay are named for the user to
  queue, never made.
- `factory init` installs `factory/TESTING.md` and `factory/UPGRADING.md`, and a new project's
  config gets `overlayReviewed` at the installed version.
- The customize interview points at `factory/TESTING.md`, says the project must expect many jobs
  running the gate at once, and asks about per-run ports and data, shared instances, retries,
  and the targeted checks the overlays should name.
- `config.json` accepts `overlayReviewed` (a version string) and rejects a malformed one.
- `docs/upgrading.md` carries this epic's entries; the README points at the testing guide.

## Contract calls
- "Two new managed files, `factory/TESTING.md` and `factory/UPGRADING.md`; a new optional
  `config.json` key `overlayReviewed` (a release version string; absent means nothing reviewed);
  `factory upgrade` prints the overlay entries between the old and new versions and a customize
  line; `factory doctor` reports unreviewed entries as information; `factory init` sets
  `overlayReviewed`." Approved by Matt on 2026-11-18. Additive within `factory/v1` (new managed
  files, a new optional config key, new informational output). The job updates
  `docs/contract/v1.md` to match.

## Open
None.
