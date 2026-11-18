# A red gate at the approver goes back to the builder

- Status: done
- Job: 097-gate-red-rework (merged 25c9664 via epic gate-under-load, 2026-11-18)
- Sources: epic `gate-under-load` (factory/epics/gate-under-load.md); Bugzai's
  `docs/guides/testing-with-the-factory.md`, section 5 (the change request); brief
  `merge-conflict-rework` (job 051, the shape this follows); an analysis of the factory runs in
  Bugzai and Customer Portal (6 of 18 and 11 of 43 escalations from a red or flaky gate; 9 of 43
  reworks were "fix this test and rerun"); docs/contract/v1.md ("`events.jsonl`", "Transitions
  the CLI enforces", "`job.json`"); packages/templates/assets/agents/approver.md, builder.md;
  packages/templates/assets/skill/SKILL.md (The loop, step 6)
- Date: 2026-11-18

## Intent
Today an approver whose gate is red can only escalate: the job stops until a human reads the
failure and writes a rework, which is usually "fix this test and run again". Instead, a red gate
with nothing else wrong goes back to the job's own builder with the failure's facts, the job runs
another review round and the approver, and merges; only a job that keeps failing, or that has a
reason a human should see, escalates. A red gate then costs a round, not a human.

## Decisions
1. What goes back to the builder? → **Only a red gate, and only when none of the approver's
   escalation triggers apply (spec open questions, a contract or binding-decision problem,
   weakened tests or safety checks, a new dependency, reviews that didn't converge). With any
   trigger, it escalates as today. Unmet acceptance criteria and a dirty worktree still
   escalate.** Why: a red gate is mechanical and is the case the runs show; anything the
   reviewers passed that they shouldn't have is a judgment worth a human; easy to widen later.
2. The mechanism? → **Mirror `merge.conflicted`.** (a) The approver's `decision.md` gets a third
   first-line value, `REWORK`, used only for decision 1, with a facts-only `## Gate failure`
   section: the failing command and exit code from `factory gate`, the failing tests and their
   first error lines, and the load line. The CLI reads it on `agent.finished` and sets
   `decision = "REWORK"`. (b) The orchestrator copies `decision.md` verbatim to
   `gate-<g>.md` (`g` = the new count), then logs a new event `gate.failed reason='…'`.
   (c) The CLI allows `gate.failed` only from `approve` while `decision` is `REWORK`; it moves
   the job to `build` with `maxRound = round + 2`, increments a new `job.json` field
   `gateFailures` (default 0), clears `decision`, and refuses a third one (when `gateFailures` is
   already 2) with a one-line reason naming `job.escalated`. The count is separate from
   `conflicts`. (d) The builder is resumed with the note path, fixes the failure, runs the gate,
   adds a `## Gate <g>` section to build.md, and commits; then a normal review round, the
   approver, and merge. Why: the CLI defends the rule as it does for conflicts, so a forgetful
   orchestrator can't loop; separate facts and counts keep the board and later analysis able to
   tell them apart; `round + 2` matches conflicts.
3. Flakes at the approver? → **When every failure is in a test the diff doesn't add or change,
   the approver runs `factory gate` once more: green → APPROVE, listing those tests under
   `Flaky` in decision.md (test, error line, load); red again → REWORK. A failure in a test the
   diff touches, in any run, is REWORK with no rerun (no longer an escalation). One rerun, never
   "until green".** Why: one full rerun is far cheaper than a round; an untouched flaky test is
   nothing the builder may fix; the Flaky list keeps it visible; a test the job wrote is the
   builder's to fix.
4. How does Andon show it? → **Only the service change: it lists `gate-*.md` in the inspector's
   Job files after the conflict notes, and the snapshot carries `gateFailures`. No new token,
   label, or style ("Rework → R2" stays; the card's note carries the reason).** Why: the point is
   that a red gate stops needing a human, so a quiet extra round is the intended look; a
   distinct label can come later. Epic members, sync jobs, and fix jobs get the same behavior
   through the same loop.

## Scope
- In: the `REWORK` decision value, the `gate.failed` event, its transition, and the
  `gateFailures` field in `packages/contract` (types, parsing, transition checks, projection) and
  the CLI; the contract doc (`docs/contract/v1.md`); the skill's loop step 6 (on `REWORK`: copy
  the note, log `gate.failed`, resume the builder; on a refused `gate.failed`, log
  `job.escalated`) in `packages/templates/assets/skill/SKILL.md`; the approver template (when
  to write `REWORK`, the `## Gate failure` section, the one full rerun and the `Flaky` list) and
  the builder template (the gate note and its `## Gate <g>` section);
  `packages/templates/assets/agents/approver.md`, `builder.md`; the Andon service listing
  `gate-*.md` in a job's files; tests for all of it.
- Out: sending anything but a red gate back (unmet acceptance criteria, a dirty worktree, and
  every escalation trigger still escalate); reusing `merge.conflicted` or sharing its count; a
  configurable limit; any Andon token, label, or style change; dropping the builder's own final
  full gate run (brief `test-discipline` decides); test-writing guidance (brief
  `test-discipline`); the gate queue itself (brief `gate-queue`, which this builds on).

## Acceptance sketch
- An approver whose gate is red, with no escalation trigger, writes `REWORK` with a
  `## Gate failure` section of facts; the CLI records `decision = "REWORK"`.
- The orchestrator copies decision.md to `gate-<g>.md`, logs `gate.failed`, and resumes the
  builder, which fixes it, runs the gate, records a `## Gate <g>` section in build.md, and
  commits; the job runs a normal review round and the approver, and merges.
- `gate.failed` is accepted only from `approve` while `decision` is `REWORK`, and rejected from
  every other stage or decision; a third one on a job is rejected with a one-line reason naming
  `job.escalated`, and a rejected event writes nothing. After it: stage `build`,
  `maxRound = round + 2`, `gateFailures` + 1, `note = reason`, decision cleared; the next
  `round.started` is `round + 1`.
- `job.json` always carries `gateFailures` (0 when none); readers treat a missing key as 0, and
  `rebuild` derives it from the log. Logs without the event stay valid v1.
- When every gate failure is in a test the diff doesn't touch, the approver reruns the full gate
  once: green → `APPROVE` with a `Flaky` list (test, error line, load); red → `REWORK`. A failure
  in a touched test is `REWORK` with no rerun.
- A red gate with any escalation trigger still escalates.
- The Andon inspector lists `gate-*.md` after the conflict notes.
- The contract doc describes the decision value, the event and its transitions, `gateFailures`,
  `gate-<g>.md` in the layout, and the gate note on the builder's card and in the builder's and
  approver's reads.

## Contract calls
- "A third approver decision value `REWORK` (decision.md's first line; the CLI sets
  `decision = "REWORK"`); a new event `gate.failed` (`reason` only), allowed only from `approve`
  while `decision` is `REWORK`, moving the job to `build` with `maxRound = round + 2`,
  `note = reason`, and the decision cleared; refused once `gateFailures` is 2. A new `job.json`
  field `gateFailures` (integer, default 0). A new orchestrator-written input
  `jobs/<id>/gate-<g>.md`, added to the builder's card and to the builder's and approver's
  reads." Approved by Matt on 2026-11-18. Additive within `factory/v1` (a new decision value
  only the approver writes, a new event, a new snapshot field with a default, a new input file;
  no existing transition changes). The job updates `docs/contract/v1.md` to match.

## Open
None.
