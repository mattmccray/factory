# Factory backlog

`/factory next` runs the first unchecked item and ticks it off (`- [x] … → <job-id>`);
`/factory next <words>` (a few words from the line) runs that one instead.
One feature per line — what "done" looks like, not the history. Add lines with:

- `/factory queue <text>` — clear work, distilled into one line
- `/factory explore <idea>` — an interview first; the line points at the brief it writes

Lines are in dependency order. Fuzzy ones should go through `/factory explore` first.

- [x] Andon on Tiny JS 0.78, with a working, resizable mini view — Andon runs on Tiny JS v0.78, its no-param calls (shrink, expand, double-click, About's Escape) work, and the mini view resizes by width (240–640px) with a true height fit and three levels of detail — epic: factory/epics/andon-tinyjs-mini.md → epic andon-tinyjs-mini
