# Factory backlog

`/factory next` runs the first unchecked item and ticks it off (`- [x] … → <job-id>`);
`/factory next <words>` (a few words from the line) runs that one instead.
One feature per line — what "done" looks like, not the history. Add lines with:

- `/factory queue <text>` — clear work, distilled into one line
- `/factory explore <idea>` — an interview first; the line points at the brief it writes

Lines are in dependency order. Fuzzy ones should go through `/factory explore` first.

- [x] Andon mini mode — the main window shrinks (⌘⇧M, title button, tray) to an interactive A2-style mini view floating on every Space and expands back unchanged; the desk widget and its toggles are removed and decision 10 is rewritten — brief: factory/briefs/andon-mini-mode.md → 100-andon-mini-mode
