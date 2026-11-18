# Testing that holds up on a busy machine

- Status: done
- Landed: 8a5d6fb (2026-11-18)
- Sources: the explore request of 2026-11-18; Bugzai's `docs/guides/testing-with-the-factory.md`
  (bugzai-lite) and its role overlays; an analysis of the factory runs in Bugzai (97 jobs) and
  Customer Portal (mobile.client, 72 jobs); brief `merge-conflict-rework` (the shape for a red
  gate going back to the builder)
- Date: 2026-11-18

## Intent
A factory machine is always busy: several jobs build, review, and approve at once, each running
the full gate. Tests that pass on a quiet machine fail there at random, and each failure costs a
round or a human. The factory's own defaults should teach every project's agents to write tests
that hold up under load and to run the full gate as few times as a job needs, and a red gate at
the approver should go back to the builder instead of stopping for a human. Together because
they are one answer to "the gate under load", and they must stay stack-agnostic.

## Members
- `gate-queue` — `factory gate` runs the configured gate under a machine-wide slot shared by every project, and the role templates run the full gate through it
- `gate-red-rework` — a red gate at the approver sends the job back to its builder with a gate note, as a merge conflict does after: `gate-queue`
- `test-discipline` — stack-agnostic test rules and gate-run discipline in the managed role templates, and a `docs/testing.md` guide after: `gate-red-rework`
- `upgrade-overlay-notes` — a release can ask projects to review their overlay: `factory/UPGRADING.md`, printed by `upgrade`, reviewed by `/factory customize`, noted by `doctor`; the testing guide ships as `factory/TESTING.md`, and `init` and customize tell a project to expect heavy parallelism after: `test-discipline`
