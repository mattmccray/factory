# Factory backlog

`/factory next` runs the first unchecked item and ticks it off (`- [x] … → <job-id>`);
`/factory next <words>` (a few words from the line) runs that one instead.
One feature per line — what "done" looks like, not the history. Add lines with:

- `/factory queue <text>` — clear work, distilled into one line
- `/factory explore <idea>` — an interview first; the line points at the brief it writes

Lines are in dependency order. Fuzzy ones should go through `/factory explore` first.

- [x] Ribbon cursor poll allowlist — `apps/andon/tinyjs.json` enables `app.mouse` (the wire name `tiny.app.mousePosition()` calls; see docs/design/ribbon/shell-research.md) instead of `app.mousePosition`; a test pins the name so a refused read cannot recur silently; the Ribbon poll logs once to the console when its cursor read is refused; no other behavior change → 108-ribbon-poll-allowlist
