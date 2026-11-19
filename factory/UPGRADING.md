<!-- factory 0.8.0 · managed file, do not edit: it is replaced on upgrade. These are the overlay notes; review them with /factory customize, which edits the overlay: factory/config.json and factory/roles/<role>.md -->
# Overlay notes

A release sometimes changes a default that a project's overlay (`factory/config.json` and
`factory/roles/<role>.md`) works around or duplicates, or asks something new of a project's test
setup. This file lists those changes, one section per release that has any, newest first; most
releases add none. Each item says what changed and what to check.

It is installed as `factory/UPGRADING.md`. `factory upgrade` prints the sections newer than the
release it replaced, `factory doctor` notes how many are newer than `overlayReviewed` in
`factory/config.json`, and `/factory customize` walks through them against the project's actual
overlay and test setup, then records the installed version in `overlayReviewed`. A job that
changes such a default adds its item under `## Unreleased`; `bun run release` stamps that heading
with the new version and date.

## Unreleased

## v0.8.0 (2026-11-18)

- **Reviewers no longer run the full gate by default.** A reviewer runs targeted checks for the
  diff when build.md's latest Gate line is green on the exact commit under review, and runs
  `factory gate` itself only when it isn't; the approver always runs the full gate. Check each
  reviewer overlay (`factory/roles/<key>.md`) for a rule that only repeats the old default ("run
  the full gate", "run the tests before reviewing") and drop it, unless that reviewer's area truly
  needs a full run every time; then keep it, and say why. Name the project's targeted-check
  commands there instead (see `factory/TESTING.md`, "Overlay starting points").
- **`factory gate` replaces a home-grown test queue.** Every full gate now runs through
  `factory gate`, which holds one of the machine's gate slots, shared by every project. Check
  the overlays and the project's scripts for a lock file, a wrapper that waits, or a rule that
  serializes gate runs, and retire it: two queues stacked on each other only add waiting. An
  overlay that tells a role to run the gate commands directly should say `factory gate`.
- **The machine's gate slots default to 2.** At most that many full gates run at once on the
  machine, across every project. If 2 is wrong for the machine (too few for its cores, or too many
  for a heavy suite), set `slots` in `~/.andon/gate.json` (`$ANDON_HOME/gate.json`); `factory
  doctor` prints the count in use. This is a per-machine setting, not overlay.
- **The testing guide ships as `factory/TESTING.md`.** It explains why tests flake when many jobs
  run the gate at once, the test rules the role templates now carry, and what a project must
  provide: per-run ports and data directories, per-run names in a shared instance, one printed
  retry in the full run only, and perf checks outside the gate. Review the overlays and the test
  setup against it. Changes to test configs or code are project work: queue them as their own
  jobs.
- **A red gate at the approver goes back to the builder.** When the approver's gate is red and
  nothing else is wrong, it decides REWORK and the job returns to its builder with a gate note; a
  failure only in a test the diff doesn't touch gets one rerun first. An approver overlay rule
  such as "escalate on a touched failing test" or "rerun, then run the full gate" is now the
  default: drop it, or keep only what is stricter than the default.
