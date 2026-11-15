// `backlog` (docs/contract/v1.md "CLI"): a read-only, plain-text overview of the work not started
// yet. It reads `factory/backlog.md` and the slug-named `.md` files of `factory/briefs/` and
// `factory/epics/` tolerantly (a missing, unreadable, symlinked, or outside file is absent, never
// an error), builds the backlog with `@factory/contract`'s shared parser, and prints three groups,
// Queued, Exploring, and Orphans, in that order. It writes nothing.
import { lstat, readFile, readdir, realpath } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { buildBacklog, isBacklogSlug } from '@factory/contract';
import type { Backlog, BacklogItem } from '@factory/contract';

// The text of `rel` (relative to factory/) when it is a regular file, not a symlink, that resolves
// inside `root`; null otherwise (missing, a symlink, a directory, unreadable, or outside).
async function readInside(root: string, rel: string): Promise<string | null> {
  const path = join(root, rel);
  try {
    if (!(await lstat(path)).isFile()) return null;
    const [base, real] = await Promise.all([realpath(root), realpath(path)]);
    if (!real.startsWith(base + sep)) return null;
    return await readFile(real, 'utf8');
  } catch {
    return null;
  }
}

// The `<slug>.md` files of `factory/<dir>/`, by slug; a missing directory is none.
async function readDocs(root: string, dir: 'briefs' | 'epics'): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const entries = await readdir(join(root, dir), { withFileTypes: true }).catch(() => []);
  for (const d of entries) {
    if (!d.isFile() || !d.name.endsWith('.md')) continue;
    const slug = d.name.slice(0, -'.md'.length);
    if (!isBacklogSlug(slug)) continue; // checked before any path is built
    const text = await readInside(root, `${dir}/${slug}.md`);
    if (text !== null) out.set(slug, text);
  }
  return out;
}

/** The project's backlog, read from the factory root `root`'s three fixed paths. Never throws on a bad file. */
export async function readBacklog(root: string): Promise<Backlog> {
  const [backlog, briefs, plans] = await Promise.all([readInside(root, 'backlog.md'), readDocs(root, 'briefs'), readDocs(root, 'epics')]);
  return buildBacklog({ backlog, briefs, plans });
}

// `<kind> <slug>: <title>`, an epic's slug followed by ` (<n> members)`, a `text` item as
// `text: <title>`, and ` — <done>` when there is done-text; then each abandoned attempt.
function itemLines(item: BacklogItem): string[] {
  const head = item.slug === null ? item.kind : `${item.kind} ${item.slug}${item.kind === 'epic' ? ` (${item.members ?? 0} members)` : ''}`;
  const done = item.done === null ? '' : ` — ${item.done}`;
  return [`  ${head}: ${item.title}${done}`, ...item.abandoned.map((a) => `    abandoned: ${a}`)];
}

/** The three groups, in order, each with its items or `  (none)`. */
export function formatBacklog(b: Backlog): string[] {
  const out: string[] = [];
  const groups: Array<[string, BacklogItem[]]> = [
    ['Queued', b.queued],
    ['Exploring', b.exploring],
    ['Orphans', b.orphans],
  ];
  for (const [name, items] of groups) {
    out.push(name);
    if (items.length === 0) out.push('  (none)');
    for (const item of items) out.push(...itemLines(item));
  }
  return out;
}
