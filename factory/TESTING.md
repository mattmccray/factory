<!-- factory 0.8.0 · managed file, do not edit: it is replaced on upgrade. This is the installed copy of the factory's testing guide; project rules go in the overlay: factory/config.json and factory/roles/<role>.md -->
# Testing with the factory

A factory job is green only when its gate is green, and the gate runs on a busy machine: other
jobs' builders and reviewers, other projects' gates, and browsers and dev servers all share the
same cores. A suite that is green on a quiet laptop can go red there for reasons that have
nothing to do with the change under review. This guide explains why, what the factory does about
it, how to write tests that hold up, and what a project has to provide. It names no test tool:
every rule here applies whatever the stack.

The role templates carry the short form of these rules (the builder writes by them, a reviewer
blocks a test that breaks them). This guide is the long form, with the reasons, and with what
the templates can't know about a project.

## 1. Why tests flake in the factory

A flaky test is one that fails sometimes on unchanged code. Under load, the usual causes are a
test that measures the machine's speed (an elapsed time compared with a fixed number, a timeout
cut close), a test that waits a fixed time for something to happen, two runs of the suite that
share a port, a directory, or a database name, and a test that relies on an order the code never
promised (two rows written in the same millisecond, a map's keys, a directory listing).

Each such test fails rarely, but a gate runs every test, so rare failures add up: the long tail.
Say a suite has 2,000 tests and each one fails on 1 run in 10,000 under load. The chance that a
full run is green is 0.9999^2000, about 0.82: nearly one full run in five is red with no defect
at all. Before these defaults, one review round on a project with four reviewers meant six full
runs (the builder, each of the four reviewers, and the approver), and
0.82^6 is about 0.30: most rounds would hit a red gate somewhere. And each extra full run adds
load, which makes every timing-sensitive test more likely to fail.

So there are two levers: fewer flaky tests (sections 3 and 4), and fewer full runs (section 2).
In the two projects that first ran the factory at scale, both were needed, and both projects
reached the same fixes on their own.

## 2. What the factory does

**`factory gate` and its slots.** Every full gate runs through `factory gate` (from a job's
worktree, `bun <repo>/factory/cli.ts gate`). It runs the project's `gate` commands while holding
one of the machine's gate slots, shared by every project (`slots` in `$ANDON_HOME/gate.json`,
2 by default). When every slot is held, it waits for one and says who holds them. It prints the
machine's load when it starts and ends, so a red run carries its load line. At most `slots` full
gates run at once on the machine, whatever the number of jobs and projects.

**Who runs the full gate, and when.**

- The builder runs targeted checks while iterating (the tests it touches, the tests near its
  change, the cheap static checks) and one full gate right before finishing each round, after its
  last commit, and records in build.md's Gate line the commit the gate ran on.
- A reviewer, by default, doesn't run the full gate when build.md's latest Gate line is green on
  the exact commit under review: it runs targeted checks for the diff instead (the affected tests,
  the new or changed tests, the cheap static checks). It runs `factory gate` itself when build.md
  doesn't show that. A reviewer's overlay may still demand a full run every time.
- The approver always runs the full gate, whatever build.md shows: it is the last check before
  the merge.

That is about two full runs per round instead of two plus one per reviewer.

**A red approver gate goes back to the builder.** When the approver's gate is red and nothing
else is wrong, it decides REWORK, not ESCALATE: the failure goes back to the builder as a gate
note, the builder fixes it, the reviewers review the fix, and the approver runs again. A failure
only in a test the diff doesn't touch gets one rerun first; green on the rerun, the job merges and
the test is listed under `## Flaky` in decision.md. The approver never reruns "until green".

**The flake rule.** When a builder's gate fails in a test its change doesn't touch, it reruns that
test alone, untouched. If it passes alone, the builder lists it under `Flaky` in build.md (the
test, its error line, and the load line) and runs the full gate once more. It never edits an
unrelated test to get green. The `Flaky` lists, the builder's and the approver's, are where a
project finds the tests to fix.

## 3. Writing tests

Six rules. Each is in the builder's defaults, and a reviewer blocks a new or changed test that
breaks one.

1. **Behavior, not speed.** Never compare elapsed time with a fixed number. Why: the same code
   takes ten times longer on a loaded machine, so the number is either too tight to hold under
   load or too loose to catch anything. A performance promise belongs in the project's own perf
   checks (section 4), and a spec never puts a speed budget in an acceptance criterion.
2. **Wait on state, never on time.** Wait for the condition the test needs (an element shows, a
   file exists, a message arrives), never for a fixed delay. A fixed sleep is allowed only to
   prove something doesn't happen. Never set a timeout below the test framework's default. Why: a
   fixed delay is a guess about the machine's speed; it is too short under load and wasted time
   otherwise, and a cut-down timeout is a speed check in disguise.
3. **Control time, never race it.** Fake the clock, or pause or step the animation, then assert.
   Why: a test that races a real timer or a running animation checks what the machine managed to
   do in the time it had. An animation criterion states what the user sees at rest, before and
   after, and that the motion happens; the test checks exactly that.
4. **Nothing shared with a concurrent run.** Ports, data directories, temp and artifact folders,
   and names in a shared instance (a database, a queue, a bucket) are picked per run,
   automatically. Why: two jobs of the same project can run the same suite at the same time, and
   a fixed port or directory turns that into a collision that looks like a bug in either one.
5. **Deterministic order.** Never rely on an order the code doesn't guarantee: rows with the same
   timestamp, a map's keys, a directory listing, parallel tasks finishing. Sort, or add a
   tiebreak, in the code or in the test. Why: an unspecified order is usually stable on a quiet
   machine and changes under load; two rows written in the same millisecond with no tiebreak cost
   real jobs a full rework round each.
6. **Assert what you waited for, not everything that happened.** From a live source (a stream,
   a log, recorded calls or requests, a file watcher, a queue), find the items the test needs, or
   check the first few it waited for; never assert the whole list as if nothing else could have
   arrived. Anything the setup did (files written, messages sent, servers started) may still be
   landing when the code under test starts: let it settle first, or expect it. A test that is
   about absence says so and proves it as rule 2 allows. Why: "exactly these and nothing else"
   quietly claims that nothing else happened yet, which holds on a quiet machine, where a late
   event comes after the check, and fails under load, where the check comes later. A stream test
   that matched the whole event list once blocked a release this way.

## 4. What a project must provide

The rules above need a little support from the project's test setup; no managed template can
supply it.

- **Per-run ports, data, and artifact directories.** The test config picks a free port and a
  fresh data directory, temp directory, and artifact directory for each run (and a per-run name
  prefix in any shared instance), so concurrent runs never meet. Add a debugging override (an
  environment variable that pins the port or keeps the directories) for a human chasing a
  failure; the default stays per run.
- **One retry in the full run only, printed.** Configure the full run, and only the full run, to
  retry a failed test once, and to print every test that needed the retry. A targeted run never
  retries: there the builder needs the failure to show. The printed list feeds `Flaky`; a retry
  that hides its tests just moves the long tail out of sight.
- **A perf suite on medians, on a quiet machine.** Speed promises live in a separate perf suite,
  outside the gate: several runs, compared by their median against a baseline, run on a quiet
  machine (by a human or a scheduled job), never inside `factory gate`.
- **Retire a home-grown queue.** A project that serialized its own gate runs (a lock file, a
  wrapper script that waits) drops it for `factory gate`, which queues across every project on
  the machine, not just one. Two queues stacked on each other only add waiting.

## 5. Overlay starting points

The managed defaults are stack-agnostic. A project's overlay (`factory/roles/<role>.md`) adds
what only the project knows. Starting points, to adapt:

- **`factory/roles/builder.md`:** the targeted-check commands (how to run one test file, the
  tests for one package, the typecheck, the lint); the shared-instance helpers to use for ports,
  data, and names (rule 4); how to run one test alone for the flake rule.
- **`factory/roles/<key>.md` (a reviewer):** the same targeted-check commands, so a reviewer can
  check the diff without a full run; the project's own helpers a test must use (a test that opens
  a fixed port instead of the helper breaks rule 4); a demand for a full run, if the reviewer's
  area needs one (a reviewer that drives a browser end to end may).
- **`factory/roles/spec-writer.md`:** where the project's perf checks live, so a performance
  promise lands as a note there; the project's words for its animations and states.
- **`factory/roles/approver.md`:** nothing about the gate; the approver always runs it in full.

An overlay can make a role stricter (a full gate in every review), never more lenient: a line
that skips the approver's gate or waves off a test that breaks a rule is ignored.

## 6. Proving a suite is ready

Before relying on the factory, show that the suite holds up under the load it will see: start
several concurrent full runs of the gate on one machine (as many as the gate slots, plus the
agents' own load if you can), with no retries, and repeat until you trust the result. The suite
is ready when every run is green under load, with no retries and no collisions between runs. A
test that fails in any of them is fixed by the rules above, not marked to retry. After that, the
retry in the full run (section 4) is a safety net that should almost never fire, and its printed
list stays short.
