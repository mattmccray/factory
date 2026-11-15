# A CLI command that lists the work not started yet

- Status: done
- Job: 095-cli-backlog-overview (merged b6404d3, 2026-11-14)
- Sources: the explore request of 2026-11-14; `packages/andon-service/src/backlog.ts` (Andon's backlog parser); briefs `andon-backlog-service`, `andon-backlog-ui`
- Date: 2026-11-14

## Intent
One CLI command gives a quick terminal overview of everything that's out there but not started:
queued backlog lines, briefs and plans still in exploration, and ready work that has fallen off
the backlog. It's the terminal counterpart of Andon's Backlog sheet, plus the orphans Andon
doesn't show.

## Decisions
1. What does it list? → **Three groups, never running or done work. Queued: the open `- [ ]`
   backlog lines in file order, each with its kind (brief, epic with its member count, or free
   text), title, done-text, and abandoned attempts. Exploring: draft briefs and draft plans that
   no open line points at (Andon's groups, item for item; this includes a draft brief whose
   interview was never finished). Orphans: ready briefs and ready plans that no backlog line
   points at.** Why: Queued and Exploring match Andon, so the two never disagree; orphans surface
   work that was started but needs finishing, which is invisible today.
2. What is an orphan? → **A `ready` brief or `ready` plan that (a) no backlog line points at,
   open or ticked, and (b) is not a member of any plan unless that plan is `abandoned`. A brief
   abandoned as a standalone job (its line removed, `Status:` still `ready`) is an orphan, shown
   with its abandoned attempts; so is a member of an abandoned epic.** Why: an epic's line covers
   its members, and a ticked line is running work; an abandoned brief is a decision still waiting
   on the user (revise, requeue, or drop), which is exactly what orphans should surface.
3. Andon too? → **CLI only. The backlog parser moves from `packages/andon-service` into
   `@factory/contract` and gains orphans; Andon's service imports it from there with no change in
   behavior: its endpoints, board counts, events, and Backlog sheet stay exactly as they are.
   Orphans in Andon is a follow-up brief.** Why: one clean job instead of a service + UI + CLI
   diff with an Andon contract change; the shared parser keeps Queued and Exploring identical in
   both and makes the follow-up small.
4. Name and home? → **`factory backlog`, a core command carried by the installed
   `factory/cli.ts` (`bun factory/cli.ts backlog`); read-only.** Why: Andon already calls this
   view Backlog, so the vocabulary stays one word; the work lives in each project's `factory/`,
   where the installed CLI runs.
5. Output? → **Plain text only, no flags (no `--json`, no filters). Three headed groups, always
   in the order Queued, Exploring, Orphans. One line per item: its kind (`brief`, `epic`, `text`),
   its slug (an epic with its member count), and its title; a queued line adds its done-text after
   ` — `. Abandoned attempts go on indented lines below their item. An empty group prints
   `(none)`. A missing `backlog.md`, `briefs/`, or `epics/` counts as empty; a malformed line or
   file is tolerated as Andon's parser tolerates it (free text, never an error). It exits 0, and
   takes any extra argument as a usage error (exit 1).** Why: a stable, readable shape for a
   human; a JSON shape would be fixed contract surface with no consumer yet, and is easy to add
   later.

## Facts (2026-11-14)
- Andon's pure, tolerant parser (`packages/andon-service/src/backlog.ts`) already computes
  Queued and Exploring from `backlog.md`, briefs, and plans; it builds on `@factory/contract`'s
  `parsePlan` and `statusLine`.
- `packages/cli` may import only `@factory/contract`, `@factory/andon-service/entry`, and
  `@factory/templates` (`packages/cli/src/imports.test.ts`), which is why the parser moves.
- A ready epic member brief never has a backlog line of its own (its epic's line covers it), and
  `/factory abandon` removes a job's line while its brief stays `ready`.

## Scope
- In: moving the backlog parser into `packages/contract` (with its tests) and pointing
  `packages/andon-service` at it; orphan detection in the parser, `bun:test`-covered; the core
  `backlog` command in `packages/cli` with its usage line and tests; `docs/contract/v1.md` "CLI"
  updated as the contract call says.
- Out: running jobs and epics; done briefs and plans; any write to the backlog, briefs, or plans;
  any change to Andon's endpoints, board counts, events, or UI (orphans in Andon is a follow-up
  brief); `--json` or filter flags; editing the installed copy (`factory/`, `.claude/`), which
  promotion updates later.

## Acceptance sketch
- In a project with open, ticked, brief, epic, and free-text backlog lines; draft, ready, done,
  and abandoned briefs; draft, ready, running, done, and abandoned plans with members:
  `factory backlog` prints Queued (the open lines in file order, with kind, slug, epic member
  count, title, done-text, and abandoned attempts), Exploring (the draft briefs and plans no open
  line points at), and Orphans (ready briefs and plans with no line, not members of a
  non-abandoned plan, with abandoned attempts shown).
- Ticked lines, running and done work, and members of live or ready plans appear nowhere.
- A standalone abandoned brief and a member of an abandoned epic appear under Orphans.
- Empty groups print `(none)`; a project with no `backlog.md`, `briefs/`, or `epics/` prints three
  `(none)` groups and exits 0; a malformed line shows as free text.
- An extra argument is a usage error (exit 1, one stderr line).
- Andon's `GET /projects/<pid>/backlog` and board counts return exactly what they did before (its
  existing tests pass unchanged).

## Contract calls
"`docs/contract/v1.md` "CLI" gains the read-only `backlog` command (its groups, the orphan rule,
and its output), an additive change within v1", approved by the user on 2026-11-14. The job must
update `docs/contract/v1.md` to match.

## Open
None.
