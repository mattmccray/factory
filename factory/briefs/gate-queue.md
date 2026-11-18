# Run the gate through a machine-wide queue

- Status: done
- Job: 096-gate-queue (merged cda2809 via epic gate-under-load, 2026-11-18)
- Sources: epic `gate-under-load` (factory/epics/gate-under-load.md); Bugzai's
  `docs/guides/testing-with-the-factory.md`, "A machine-wide queue for full runs", and its
  `scripts/e2e-slots.ts`; Customer Portal's `scripts/test-cap.ts` (job 042, `FP_TEST_CAP`);
  docs/contract/v1.md ("CLI", "`config.json`"); packages/templates/assets/agents/*.md ("The
  gate"); packages/templates/assets/skill/SKILL.md (Merge's post-merge check, Landing's gate)
- Date: 2026-11-18

## Intent
Every factory agent runs the full gate, and several jobs, often from several projects, do it at
once on one machine; the starved CPU is what makes tests flake. Two projects built the same
machine-wide cap on their own (both at 2 slots). The factory creates the concurrency, so it
should throttle it: one `factory gate` command runs a project's configured gate while holding
one of a few machine-wide slots shared by every project, and every role runs the full gate
through it.

## Decisions
1. Does the factory own the queue, or does each project build it? → **The factory owns it.**
   Why: two projects evolved the same mechanism independently, so the abstraction belongs a
   level up; only the factory sees every project's jobs on the machine.
2. What does one slot cover? → **The whole gate: `factory gate` takes a slot, runs every
   configured `gate` command in order from the current directory (the job or epic worktree),
   and gives the slot back. It stops at the first failing command and exits non-zero, naming
   that command.** Why: the expensive part (build, suite) must sit under one hold, a run never
   loses its place between commands, no config shape marks "heavy" commands, and stopping early
   matches the gate's definition and saves load; an agent can rerun one command directly.
3. Where do the slots live, and where is the count set? → **Slots are files in
   `$ANDON_HOME/gate-slots/` (`~/.andon/gate-slots/` by default), shared by every project on
   the machine. The count is `$ANDON_HOME/gate.json`, `{ "slots": 2 }`, edited by hand; a
   missing file means 2, an invalid one is a one-line error. No environment variable, no
   command to set it, no Andon setting. `factory doctor` reports the count it reads.** Why:
   `~/.andon/` is already the factory's per-machine home (`projects.json`, `peers.json`); a
   file is the same in every shell an agent might run in, where environment variables aren't;
   and the count is a fact about the machine, not a project.
4. Who goes through the queue? → **Every full gate run in the factory: the builder's, a
   reviewer's (when its rules call for one), the approver's, and the orchestrator's post-merge
   check and epic pre-landing gate. Each managed template's "The gate" section says to run
   `bun <repo>/factory/cli.ts gate` from the worktree root. With no `gate` configured,
   `factory gate` prints `none configured` and exits 0, and the agent still writes
   `Gate: none configured`. Targeted runs while iterating (one test file, a typecheck, one
   changed spec) never go through it.** Why: one rule with no exceptions; iterating on one test
   never waits behind full runs. A project's own queue keeps working inside the factory's slot
   and becomes redundant (the guide says it can be retired).
5. Long waits and harness timeouts? → **The templates tell agents, in harness-neutral words, to
   run `factory gate` the way their harness runs long commands (in the background, waiting for
   it), never under a short timeout. The wait has no limit. While waiting, `factory gate` prints
   one line naming the holders (project, worktree, PID); it says when it got a slot and how long
   it waited; it prints the 1-minute load average and core count at start and end; and on every
   exit (success, failure, Ctrl-C, SIGTERM) it releases the slot and stops the gate's child
   processes. A slot whose holder's PID is gone is reclaimed at once.** Why: a harness timeout
   (Claude Code's Bash: 2 min default, 10 max) would kill a queued run and send it to the back;
   a wait limit would only turn a slow queue into a red gate; the load line lets builders and
   approvers cite load beside a flake; killed children would otherwise hold ports.

6. Does Andon show the queue? → **No, not in this epic. The job adds "Andon showing the gate
   queue (which job holds or waits on a slot)" to the Deferred list in `docs/decisions.md`.**
   Why: it needs slot files to name their job and the service to read them, more surface in a
   different area; the agent's own output already says it waits and on whom; the slot files
   already record their holder, so it's easy to add once waits prove long.

## Scope
- In: a `gate` command in the CLI (`bun factory/cli.ts gate`, and `factory gate` from the
  release bundle) that reads the project's `gate` from `factory/config.json` (the main
  checkout's, found from any worktree) and runs it in the current directory under a
  machine-wide slot; the slot directory and `gate.json` under `$ANDON_HOME`; `factory doctor`
  reporting the slot count; "The gate" in every managed agent template (builder, reviewer,
  approver), and the skill's post-merge check and epic pre-landing gate, running the full gate
  through it; the contract doc (`docs/contract/v1.md`); the Deferred line in
  `docs/decisions.md`; tests for all of it.
- Out: per-run port and data isolation, retries, a Flaky list, a perf suite (project-side
  patterns, described by brief `test-discipline`'s guide); parsing test output; Andon showing
  the queue (deferred); a command or Andon setting to change the slot count; an environment
  variable for it; a wait limit; slots per command or "heavy" command marking; any other
  template change to how or when roles run the gate (briefs `gate-red-rework` and
  `test-discipline`).

## Acceptance sketch
- `factory gate` in a job worktree runs the project's configured gate commands in order from
  that directory, stops at the first failing command, and exits non-zero naming it; all green
  exits 0. With no `gate` configured it prints `none configured` and exits 0.
- At most N full gates run at once on the machine across every project, N from
  `$ANDON_HOME/gate.json` `slots` (2 when the file is missing); an invalid file is a one-line
  error. A third concurrent run waits, printing one line naming the holders, and starts as soon
  as a slot frees; it reports how long it waited.
- A slot whose holder's process is gone is reclaimed at once; a killed, interrupted, failed, or
  passing run always releases its slot and stops the gate's child processes.
- It prints the 1-minute load average and core count at start and end.
- `factory doctor` reports the slot count it reads (and the error for an invalid `gate.json`).
- The builder, reviewer, and approver templates, and the skill's post-merge and pre-landing
  gates, run the full gate through `factory gate`, in the background or with no short timeout;
  targeted runs stay direct.
- The contract doc describes the command, its output and exit codes, `gate.json`, and the slot
  directory; the Deferred list names Andon showing the queue.

## Contract calls
- "A new CLI command `gate` (`bun factory/cli.ts gate`, `factory gate`) that runs the configured
  gate under a machine-wide slot, with its output and exit codes; a new machine file
  `$ANDON_HOME/gate.json` (`slots`, a positive integer, default 2) and slot directory
  `$ANDON_HOME/gate-slots/`; `doctor` reports the slot count; the managed templates and skill
  run the full gate through `gate`." Approved by Matt on 2026-11-18. Additive within
  `factory/v1` (a new command and new machine files; no event, transition, or `config.json` key
  changes). The job updates `docs/contract/v1.md` to match.

## Open
None.
