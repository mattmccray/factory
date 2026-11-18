# Tests and gate runs that hold up on a busy machine

- Status: done
- Job: 098-test-discipline (merged a77dfd3 via epic gate-under-load, 2026-11-18)
- Sources: epic `gate-under-load` (factory/epics/gate-under-load.md); Bugzai's
  `docs/guides/testing-with-the-factory.md` and its role overlays (`factory/roles/*.md`); an
  analysis of the factory runs in Bugzai (97 jobs) and Customer Portal (72 jobs); briefs
  `gate-queue` and `gate-red-rework` (this builds on both); packages/templates/assets/agents/*.md
- Date: 2026-11-18

## Intent
Every project's agents should, by default, write tests that check behavior rather than the
machine's speed, and run the full gate only as often as a job needs. Today no managed template
says how to write a test that holds up under load, and every reviewer reruns the full gate, so
one round on a four-reviewer project is six full runs. Both projects using the factory reached
the same fixes through their own overlays; they belong in the managed defaults, stack-agnostic.

## Decisions
1. Who runs the full gate, and when? → **The builder runs targeted checks while iterating and
   one full gate (`factory gate`) right before finishing each round, and records in build.md's
   Gate line the commit it ran on. A reviewer, by default, doesn't run the full gate when
   build.md shows it green on the exact commit under review; it runs only targeted checks for
   the diff (the affected tests, new or changed tests, and the cheap static checks), and runs
   `factory gate` itself when build.md doesn't show that. An overlay may still demand a full
   run. The approver always runs the full gate.** Why: about 2 full runs per round instead of
   2 + one per reviewer; both projects converged there by overlay. The builder's run stays,
   though `gate-red-rework` makes a red approver gate cheaper than a human: a red gate at the
   approver costs a builder fix, a full review round, and the approver again, far more than one
   builder run, and the queue now bounds the load.
2. Which test rules go in the managed templates? → **Stack-agnostic wording, no tool names:**
   - **Spec-writer:** an acceptance criterion never puts a speed budget in the gate; it states
     the behavior, and a performance promise becomes a note for the project's own perf checks,
     outside the gate. An animation criterion states what the user sees at rest and that the
     motion happens.
   - **Builder, writing tests:** (1) check behavior, never speed: no elapsed time compared
     with a fixed number; (2) wait on state, never on time: a fixed sleep only proves something
     doesn't happen, and no timeout below the framework's default; (3) control time, never race
     it: fake the clock, or pause or step the animation, then assert; (4) nothing a test uses is
     shared with a concurrent run (ports, data directories, temp and artifact folders, names in
     a shared instance), picked per run automatically; (5) deterministic order: never rely on
     an order the code doesn't guarantee.
   - **Builder, when the gate fails:** a failure in a test the change doesn't touch is rerun
     alone; if it passes, it goes in build.md under `Flaky` (test, error line, load); an
     unrelated test is never edited to get green.
   - **Reviewer (defaults):** a new or changed test that breaks rules 1–5 is `[blocking]`.
   Why: these are the rules both projects reached by overlay, minus their stack; rule 5 is
   behind mechanical reworks in the runs (Bugzai jobs 018 and 074: same-millisecond rows with
   no tiebreak).
3. What does the guide contain? → **`docs/testing.md`, stack-agnostic (the two projects only as
   unnamed examples): (1) why tests flake in the factory, with the long-tail arithmetic; (2) what
   the factory does: `factory gate` and its slots, who runs the full gate when, a red approver
   gate going back to the builder; (3) the rules for writing tests, each with its reason;
   (4) what a project must provide: per-run ports, data, and artifact directories picked in the
   test config with a debugging override, one retry in the full run only that prints the tests
   that needed it, a perf suite on medians run on a quiet machine, and retiring a home-grown
   queue for `factory gate`; (5) overlay starting points per role for what the defaults can't
   know (targeted-check commands, shared-instance helpers); (6) proving a suite is ready:
   several concurrent full runs, no retries, all green under load.** Shipping it into projects
   is brief `test-discipline-landing`'s. Why: the factory's own mechanisms and the project's
   share are both needed to act on it, and nothing in it depends on a stack.

## Scope
- In: the spec-writer, builder, and reviewer templates
  (`packages/templates/assets/agents/spec-writer.md`, `builder.md`, `reviewer.md`): the gate-run
  discipline of decision 1 (build.md's Gate line naming the commit it ran on) and the rules of
  decision 2; the approver template only where it must read the builder's Gate line or `Flaky`
  list; the guide `docs/testing.md`; tests for the rendered templates where the template tests
  check content.
- Out: shipping the guide into projects, and `/factory customize`, `init`, and the README
  (brief `test-discipline-landing`); the gate queue and the approver's red-gate handling (briefs
  `gate-queue` and `gate-red-rework`, already merged into the epic branch before this); retries,
  port isolation, or a perf suite in the factory itself; this repo's own overlays
  (`factory/roles/`, never changed by a job); any tool- or framework-specific rule in a managed
  template.

## Acceptance sketch
- The builder template says to run targeted checks while iterating and `factory gate` once,
  right before finishing each round, and to record in build.md's Gate line the commit it ran on.
- The reviewer template's default is no full gate when build.md shows it green on the commit
  under review: targeted checks for the diff instead, `factory gate` otherwise; an overlay can
  still ask for a full run, and the review's Gate section says which it did.
- The spec-writer template forbids speed budgets in acceptance criteria and says how to state
  an animation criterion.
- The builder template carries the five test-writing rules and the flake rule (rerun alone,
  `Flaky` in build.md, never edit an unrelated test); the reviewer template makes a new or
  changed test that breaks one of the five `[blocking]`.
- No managed template names a specific test tool or framework.
- `docs/testing.md` covers the six sections of decision 3.

## Contract calls
None. The contract doesn't fix how or when roles run the gate; `docs/contract/v1.md` changes only
if a role's reads or writes listed there change.

## Open
None.
