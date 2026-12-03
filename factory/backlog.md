# Factory backlog

`/factory next` runs the first unchecked item and ticks it off (`- [x] … → <job-id>`);
`/factory next <words>` (a few words from the line) runs that one instead.
One feature per line — what "done" looks like, not the history. Add lines with:

- `/factory queue <text>` — clear work, distilled into one line
- `/factory explore <idea>` — an interview first; the line points at the brief it writes

Lines are in dependency order. Fuzzy ones should go through `/factory explore` first.

- [x] Quiet Ribbon: no peer-down chips, no re-show — peers going down add no Ribbon chip ("Andon offline" stays); an empty Ribbon stays shown at 1×1 with click-through instead of hiding, so updates never call `show` after its first appearance — brief: factory/briefs/ribbon-quiet-peers.md → 110-ribbon-quiet-peers
