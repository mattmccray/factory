// The backlog, explorations, and orphans (docs/contract/v1.md "Backlog in the service", and the
// CLI's `backlog`): a pure, tolerant parser over the text of a project's `factory/backlog.md` and
// of its briefs and plans. It never throws and never reads a file; the caller (the Andon service,
// the CLI) hands it the texts it read.
//   queued:    the open `- [ ] …` lines of backlog.md, in file order
//   exploring: every draft brief and draft plan that no open line points at, in slug order,
//              briefs before plans
//   orphans:   every ready brief and ready plan that no line, open or ticked, points at and (a
//              brief) that no plan holds as a member unless that plan is abandoned; in slug
//              order, briefs before plans (the CLI's only; the service sends queued and exploring)
import { SLUG_PATTERN } from './contract';
import { parsePlan, statusLine } from './epic';

export type BacklogKind = 'brief' | 'epic' | 'text';

/** One queued line, or one exploration. */
export interface BacklogItem {
  kind: BacklogKind;
  slug: string | null;
  title: string;
  done: string | null;
  status: string | null;
  members: number | null; // a number for an epic, null otherwise
  abandoned: string[];
}

export interface Backlog {
  queued: BacklogItem[];
  exploring: BacklogItem[];
  orphans: BacklogItem[];
}

/** What the service read: backlog.md's text (null: none), and each brief's and plan's text by slug. */
export interface BacklogInput {
  backlog: string | null;
  briefs: ReadonlyMap<string, string>;
  plans: ReadonlyMap<string, string>;
}

/** A brief's or plan's facts: its title, `- Status:` value, `- Abandoned:` lines, and (a plan) members. */
export interface DocMeta {
  title: string;
  status: string | null;
  abandoned: string[];
  members: number;
}

/** True when `slug` matches the slug rule `^[a-z0-9]+(-[a-z0-9]+)*$`, safe to build a path from. */
export const isBacklogSlug = (slug: string): boolean => SLUG_PATTERN.test(slug);

const OPEN = '- [ ] ';
const TICKED = ['- [x] ', '- [X] '];
const SEP = ' — ';
const TICK_MARK = ' → '; // a ticked line's ` → <id>` or ` → epic <slug>`, after its pointer
const POINTER = /^(brief|epic): factory\/(briefs|epics)\/([^/]*)\.md$/;

/** A parsed open line: its kind, slug, title, and done-text (the file's facts come later). */
export interface QueuedLine {
  kind: BacklogKind;
  slug: string | null;
  title: string;
  done: string | null;
}

// Only `brief: factory/briefs/<slug>.md` and `epic: factory/epics/<slug>.md`, with a good slug.
function pointer(part: string): { kind: 'brief' | 'epic'; slug: string } | null {
  const m = POINTER.exec(part.trim());
  if (m === null) return null;
  const [, key, dir, slug = ''] = m;
  if (!isBacklogSlug(slug)) return null;
  if (key === 'brief' && dir === 'briefs') return { kind: 'brief', slug };
  if (key === 'epic' && dir === 'epics') return { kind: 'epic', slug };
  return null;
}

/** The open lines of backlog.md, in file order. Ticked lines and other text are ignored. */
export function parseBacklogLines(text: string): QueuedLine[] {
  const out: QueuedLine[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    if (!line.startsWith(OPEN)) continue;
    const body = line.slice(OPEN.length).trim();
    const parts = body.split(SEP);
    const [title = '', ...rest] = parts;
    if (rest.length === 0) {
      out.push({ kind: 'text', slug: null, title: body, done: null });
      continue;
    }
    const last = rest[rest.length - 1] ?? '';
    const ptr = pointer(last);
    if (ptr === null) {
      out.push({ kind: 'text', slug: null, title: title.trim(), done: rest.join(SEP).trim() });
      continue;
    }
    const done = rest.slice(0, -1).join(SEP).trim();
    out.push({ kind: ptr.kind, slug: ptr.slug, title: title.trim(), done: done === '' ? null : done });
  }
  return out;
}

/** A plan's member slugs: the `## Members` items `parsePlan` yields (none when it can't). */
function memberSlugs(text: string): string[] {
  try {
    return parsePlan(text).members.map((m) => m.slug);
  } catch {
    return [];
  }
}

/**
 * The slugs backlog.md's lines point at, open (`- [ ] `) and ticked (`- [x] `, `- [X] `) alike, by
 * the queued pointer rule. A ticked line's ` → …` marker after its pointer is dropped first.
 */
export function pointedSlugs(text: string): { brief: Set<string>; epic: Set<string> } {
  const out = { brief: new Set<string>(), epic: new Set<string>() };
  for (const l of parseBacklogLines(text)) {
    if (l.slug === null) continue;
    if (l.kind === 'brief') out.brief.add(l.slug);
    else if (l.kind === 'epic') out.epic.add(l.slug);
  }
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    const tick = TICKED.find((t) => line.startsWith(t));
    if (tick === undefined) continue;
    let body = line.slice(tick.length).trim();
    const mark = body.lastIndexOf(TICK_MARK);
    if (mark >= 0) body = body.slice(0, mark);
    const parts = body.split(SEP);
    if (parts.length < 2) continue;
    const ptr = pointer(parts[parts.length - 1] ?? '');
    if (ptr !== null) out[ptr.kind].add(ptr.slug);
  }
  return out;
}

/** A brief's or plan's facts. `members` counts the `## Members` items `parsePlan` yields (0 if none). */
export function docMeta(slug: string, text: string): DocMeta {
  let title = slug;
  const abandoned: string[] = [];
  let titled = false;
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    if (!titled && line.startsWith('# ')) {
      const t = line.slice(2).trim();
      if (t !== '') title = t;
      titled = true;
    }
    if (line.startsWith('- Abandoned: ')) abandoned.push(line.slice('- Abandoned: '.length).trim());
  }
  let status: string | null = null;
  try {
    status = statusLine(text);
  } catch {
    status = null;
  }
  let members = 0;
  try {
    members = parsePlan(text).members.length;
  } catch {
    members = 0;
  }
  return { title, status, abandoned, members };
}

const bySlug = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The backlog's queued lines, explorations, and orphans from the texts the caller read. Never throws. */
export function buildBacklog(input: BacklogInput): Backlog {
  const lines = input.backlog === null ? [] : parseBacklogLines(input.backlog);
  const pointed = { brief: new Set<string>(), epic: new Set<string>() };
  const queued = lines.map((l): BacklogItem => {
    if (l.kind === 'text' || l.slug === null) return { ...l, status: null, members: null, abandoned: [] };
    if (l.kind === 'brief') pointed.brief.add(l.slug);
    else pointed.epic.add(l.slug);
    const text = (l.kind === 'brief' ? input.briefs : input.plans).get(l.slug);
    const meta = text === undefined ? null : docMeta(l.slug, text);
    return {
      ...l,
      status: meta?.status ?? null,
      members: l.kind === 'epic' ? (meta?.members ?? 0) : null,
      abandoned: meta?.abandoned ?? [],
    };
  });

  const exploring: BacklogItem[] = [];
  const drafts = (docs: ReadonlyMap<string, string>, kind: 'brief' | 'epic', skip: Set<string>): void => {
    for (const slug of [...docs.keys()].sort(bySlug)) {
      if (!isBacklogSlug(slug) || skip.has(slug)) continue;
      const meta = docMeta(slug, docs.get(slug) ?? '');
      if (meta.status !== 'draft') continue;
      exploring.push({ kind, slug, title: meta.title, done: null, status: meta.status, members: kind === 'epic' ? meta.members : null, abandoned: meta.abandoned });
    }
  };
  drafts(input.briefs, 'brief', pointed.brief);
  drafts(input.plans, 'epic', pointed.epic);
  return { queued, exploring, orphans: orphansOf(input) };
}

// Ready briefs and plans no line points at, open or ticked; a brief also must not be a member of a
// plan whose status is anything but `abandoned` (no or an unknown status counts as not abandoned).
function orphansOf(input: BacklogInput): BacklogItem[] {
  const pointed = input.backlog === null ? { brief: new Set<string>(), epic: new Set<string>() } : pointedSlugs(input.backlog);
  const held = new Set<string>();
  for (const [slug, text] of input.plans) {
    if (!isBacklogSlug(slug) || docMeta(slug, text).status === 'abandoned') continue;
    for (const m of memberSlugs(text)) held.add(m);
  }
  const out: BacklogItem[] = [];
  const ready = (docs: ReadonlyMap<string, string>, kind: 'brief' | 'epic', skip: Set<string>): void => {
    for (const slug of [...docs.keys()].sort(bySlug)) {
      if (!isBacklogSlug(slug) || skip.has(slug) || (kind === 'brief' && held.has(slug))) continue;
      const meta = docMeta(slug, docs.get(slug) ?? '');
      if (meta.status !== 'ready') continue;
      out.push({ kind, slug, title: meta.title, done: null, status: meta.status, members: kind === 'epic' ? meta.members : null, abandoned: meta.abandoned });
    }
  };
  ready(input.briefs, 'brief', pointed.brief);
  ready(input.plans, 'epic', pointed.epic);
  return out;
}
