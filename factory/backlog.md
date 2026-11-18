# Factory backlog

`/factory next` runs the first unchecked item and ticks it off (`- [x] … → <job-id>`);
`/factory next <words>` (a few words from the line) runs that one instead.
One feature per line — what "done" looks like, not the history. Add lines with:

- `/factory queue <text>` — clear work, distilled into one line
- `/factory explore <idea>` — an interview first; the line points at the brief it writes

Lines are in dependency order. Fuzzy ones should go through `/factory explore` first.

- [x] Testing that holds up on a busy machine — `factory gate` queues full gate runs machine-wide, a red approver gate goes back to the builder, the templates teach load-proof tests and fewer full runs, and upgrades tell projects what to review in their overlay — epic: factory/epics/gate-under-load.md → epic gate-under-load
