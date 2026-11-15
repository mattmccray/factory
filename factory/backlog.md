# Factory backlog

`/factory next` runs the first unchecked item and ticks it off (`- [x] … → <job-id>`);
`/factory next <words>` (a few words from the line) runs that one instead.
One feature per line — what "done" looks like, not the history. Add lines with:

- `/factory queue <text>` — clear work, distilled into one line
- `/factory explore <idea>` — an interview first; the line points at the brief it writes

Lines are in dependency order. Fuzzy ones should go through `/factory explore` first.

- [x] CLI backlog overview — `factory backlog` prints Queued, Exploring, and Orphans (ready briefs/plans no line points at), plain text, read-only; parser shared via @factory/contract, Andon unchanged — brief: factory/briefs/cli-pending-overview.md → 095-cli-backlog-overview
