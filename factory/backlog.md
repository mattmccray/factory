# Factory backlog

`/factory next` runs the first unchecked item and ticks it off (`- [x] … → <job-id>`);
`/factory next <words>` (a few words from the line) runs that one instead.
One feature per line — what "done" looks like, not the history. Add lines with:

- `/factory queue <text>` — clear work, distilled into one line
- `/factory explore <idea>` — an interview first; the line points at the brief it writes

Lines are in dependency order. Fuzzy ones should go through `/factory explore` first.

- [x] Ribbon updates never steal focus — fitRibbon shows the Ribbon window only on the hidden→shown transition; a fit of a shown Ribbon only resizes and re-places it, so updates never order it front or un-hide Andon (no Tiny JS change) — brief: factory/briefs/ribbon-no-focus-steal.md → 109-ribbon-no-focus-steal
