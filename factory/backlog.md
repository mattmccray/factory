# Factory backlog

`/factory next` runs the first unchecked item and ticks it off (`- [x] … → <job-id>`);
`/factory next <words>` (a few words from the line) runs that one instead.
One feature per line — what "done" looks like, not the history. Add lines with:

- `/factory queue <text>` — clear work, distilled into one line
- `/factory explore <idea>` — an interview first; the line points at the brief it writes

Lines are in dependency order. Fuzzy ones should go through `/factory explore` first.

- [x] Fix the archive test timeout — `packages/cli/src/archive.test.ts` "job 046 AC4" (a ref that never stops moving) passes reliably under full-gate load, not just alone, by giving it a fitting per-test timeout or fewer/faster retries; the behavior it checks is unchanged; `bun run test && bun run check` green → 101-archive-test-timeout
