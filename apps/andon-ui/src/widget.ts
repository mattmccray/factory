// A job's A2 pill (092; design A2, docs/design/desk-widget/chosen/desk-widget.html) and the merge
// watch, shared by the Ribbon (ribbon.ts, Ribbon.svelte) and the main window: each job a pill of four
// segments (spec, build, review, approve): its current segment in its stage's color, earlier ones
// dimmed, later ones empty; a needs-human job's current segment (the stage it stopped from) red; a
// job the page saw live that then merged goes green for MERGED_SHOW_MS, then leaves. Each pill has a
// tooltip: who (the project, the job id, its epic), the job's title, and where it is. Also here: the
// right-click armer the Ribbon uses for the board's job and epic menus, and the main window's check of
// the open-job request a Ribbon click sends it. Everything here is pure and DOM-free.
import type { BoardJob } from './board';
import { EPIC_MENU_ATTR, EPIC_MENU_PROJECT_ATTR } from './epicmenu';
import { isRecord } from './job';
import type { Job, WorkingStage } from './job';
import { JOB_MENU_ATTR, JOB_MENU_PROJECT_ATTR } from './jobmenu';
import { projectLabel } from './machines';
import type { JobRef } from './route';

/** The four segments of a pill, in order. */
export type Segment = 'spec' | 'build' | 'review' | 'approve';
export const SEGMENTS: readonly Segment[] = ['spec', 'build', 'review', 'approve'];

/** A pill's tone: its current segment's stage color, red for needs-human, green for just merged. */
export type PillTone = Segment | 'human' | 'merged';
/** A segment's fill: dimmed (done), the current one in the tone's color, or empty (still ahead). */
export type Fill = 'done' | 'cur' | 'empty';

export interface Pill {
  key: string; // `<pid>/<job id>`, the board's key
  project: string; // the project id
  id: string; // the job id
  tone: PillTone;
  fills: Fill[]; // one per SEGMENTS entry
  tip: string; // three lines: who (project, job id, epic), the job's title, then where (stage and round, or why it needs you)
  title: string; // the job's title
}

// ---- a job's pill ----

/** The working stages, by the segment each one lights: claimed counts as spec. */
const SEGMENT_OF: Record<WorkingStage, number> = { claimed: 0, spec: 0, build: 1, review: 2, approve: 3 };
const isWorking = (stage: string): stage is WorkingStage => Object.hasOwn(SEGMENT_OF, stage);

/** A job the page shows live: a working stage, or needs-human. */
export const isLive = (j: Pick<Job, 'stage'>): boolean => isWorking(j.stage) || j.stage === 'needs-human';

/** The working stage a needs-human job stopped from: `stoppedFrom`, else its last working stage on
 *  record (`timing.stages`); null when neither says. */
export function stoppedStage(j: Job): WorkingStage | null {
  if (j.stoppedFrom !== null) return j.stoppedFrom;
  const spans = j.timing?.stages ?? [];
  for (let i = spans.length - 1; i >= 0; i--) {
    const stage = spans[i]?.stage ?? '';
    if (isWorking(stage)) return stage;
  }
  return null;
}

/** A live job's current segment (0–3): its working stage's; for needs-human, the stage it stopped
 *  from (approve when nothing says). */
export function currentSegment(j: Job): number {
  if (isWorking(j.stage)) return SEGMENT_OF[j.stage];
  const from = stoppedStage(j);
  return from === null ? 3 : SEGMENT_OF[from];
}

/** A pill's tone for a job (`merged`: it is the just-merged pill). */
export function pillTone(j: Job, merged: boolean): PillTone {
  if (merged) return 'merged';
  if (j.stage === 'needs-human') return 'human';
  return SEGMENTS[currentSegment(j)] ?? 'spec';
}

/** The four fills: before the current segment dimmed, the current one lit, after it empty; a just-merged pill is all lit (green). */
export function pillFills(j: Job, merged: boolean): Fill[] {
  if (merged) return SEGMENTS.map((): Fill => 'cur');
  const k = currentSegment(j);
  return SEGMENTS.map((_, i): Fill => (i < k ? 'done' : i === k ? 'cur' : 'empty'));
}

/** Why a needs-human job needs you: the first line of its card's note, else what stopped it. */
export function whyText(j: Job): string {
  const line = j.note.split('\n').find((l) => l.trim() !== '')?.trim() ?? '';
  if (line !== '') return line.length > 120 ? `${line.slice(0, 119)}…` : line;
  if (j.stoppedBy === 'merge-failed') return 'the merge failed';
  if (j.stoppedBy === 'escalated') return 'escalated';
  return 'waiting on you';
}

/** Where a job is, for its tooltip: its stage with its round, or why it needs you. */
export function stageText(j: Job, merged: boolean): string {
  if (merged) return 'just merged';
  switch (j.stage) {
    case 'needs-human':
      return `needs you · ${whyText(j)}`;
    case 'claimed':
      return 'claimed';
    case 'spec':
      return 'spec';
    case 'build':
      return j.round > 0 ? `build · round ${j.round} fixes` : 'build';
    case 'review':
      return `review · round ${j.round}`;
    case 'approve':
      return j.round > 0 ? `approve · round ${j.round}` : 'approve';
    default:
      return j.stage;
  }
}

/** A pill's tooltip: "<project label> · <job id>[ · epic <name>]", the job's title, then the stage line. */
export function pillTip(b: BoardJob, merged: boolean): string {
  const epic = b.job.epic === null ? '' : ` · epic ${b.epic?.title ?? b.job.epic}`;
  return `${projectLabel(b.project)} · ${b.job.id}${epic}\n${b.job.title}\n${stageText(b.job, merged)}`;
}

export const pillOf = (b: BoardJob, merged = false): Pill => ({
  key: b.key,
  project: b.project.id,
  id: b.job.id,
  tone: pillTone(b.job, merged),
  fills: pillFills(b.job, merged),
  tip: pillTip(b, merged),
  title: b.job.title,
});

/** Pill order in a chip (the mock-up's): needs you first, then approve, review, build, spec; a just-merged pill keeps approve's place. */
const RANK: Record<PillTone, number> = { human: 0, approve: 1, merged: 1, review: 2, build: 3, spec: 4 };
export const byRank = (a: Pill, b: Pill): number => RANK[a.tone] - RANK[b.tone] || a.id.localeCompare(b.id);

/** A pill's (or a chip's) accessible name: its tooltip on one line. */
export const pillLabel = (p: Pick<Pill, 'tip'>): string => p.tip.replaceAll('\n', ', ');

/** A pill's click opens its job only for a plain primary click: a control-click opens its menu instead. */
export const pillOpens = (e: { button: number; ctrlKey: boolean }): boolean => e.button === 0 && !e.ctrlKey;

// ---- watching merges ----
// A "just merged" pill is a job the page saw live that then merged: it shows green for
// MERGED_SHOW_MS, then leaves. A job already merged when the page loads never shows.

export const MERGED_SHOW_MS = 2400;

export interface MergeWatch {
  live: ReadonlySet<string>; // the keys of the jobs seen live in the last update
  fading: ReadonlyMap<string, { at: number }>; // just merged: when it was seen merged
}

export const watchStart = (): MergeWatch => ({ live: new Set(), fading: new Map() });

/** The watch after an update of the board's jobs at `now`: a job seen live last time and merged now
 *  starts fading; a fading one leaves once it has shown for MERGED_SHOW_MS. Unchanged (the same
 *  object) when nothing changed. */
export function watchMerges(w: MergeWatch, jobs: readonly BoardJob[], now: number): MergeWatch {
  const fading = new Map<string, { at: number }>();
  for (const [key, f] of w.fading) if (now - f.at < MERGED_SHOW_MS) fading.set(key, f);
  for (const b of jobs) {
    if (b.job.stage === 'merged' && w.live.has(b.key) && !fading.has(b.key)) fading.set(b.key, { at: now });
  }
  const live = new Set(jobs.filter((b) => isLive(b.job)).map((b) => b.key));
  const same = fading.size === w.fading.size && [...fading.keys()].every((k) => w.fading.has(k)) && live.size === w.live.size && [...live].every((k) => w.live.has(k));
  return same ? w : { live, fading };
}

/** Whether a board job shows as its just-merged pill. */
export const isFading = (w: MergeWatch, b: BoardJob): boolean => w.fading.has(b.key) && b.job.stage === 'merged';

// ---- the right-click menus ----
// Tiny's context menu is one setting for the window, so (as on the board) the page arms it for what
// the pointer is on: a pill or a needs-you chip (marked as a board job token is, JOB_MENU_ATTR and
// JOB_MENU_PROJECT_ATTR) gets its job's menu, an epic's bracket (EPIC_MENU_ATTR and
// EPIC_MENU_PROJECT_ATTR) its epic's, and anywhere else disarms. A pill inside a bracket is the pill's.

/** What the pointer is on: a job, an epic's bracket, or neither. */
export type MenuTarget = { kind: 'job'; project: string; job: string } | { kind: 'epic'; project: string; epic: string } | null;

interface Marked {
  closest(selector: string): unknown;
}
const isMarked = (v: unknown): v is Marked => isRecord(v) && typeof v.closest === 'function';
function attr(el: unknown, name: string): string | null {
  if (!isRecord(el) || typeof el.getAttribute !== 'function') return null;
  const v: unknown = Reflect.apply(el.getAttribute, el, [name]);
  return typeof v === 'string' && v !== '' ? v : null;
}

/** The menu a pointer on `target` gets: the nearest marked job's, else the nearest bracket's epic, else none. */
export function menuAt(target: unknown): MenuTarget {
  if (!isMarked(target)) return null;
  const pill: unknown = target.closest(`[${JOB_MENU_ATTR}]`);
  const job = attr(pill, JOB_MENU_ATTR);
  const jp = attr(pill, JOB_MENU_PROJECT_ATTR);
  if (job !== null && jp !== null) return { kind: 'job', project: jp, job };
  const bracket: unknown = target.closest(`[${EPIC_MENU_ATTR}]`);
  const epic = attr(bracket, EPIC_MENU_ATTR);
  const ep = attr(bracket, EPIC_MENU_PROJECT_ATTR);
  return epic !== null && ep !== null ? { kind: 'epic', project: ep, epic } : null;
}

const sameMenu = (a: MenuTarget, b: MenuTarget): boolean =>
  a === null || b === null ? a === b : a.kind === 'job' ? b.kind === 'job' && a.project === b.project && a.job === b.job : b.kind === 'epic' && a.project === b.project && a.epic === b.epic;

export interface MenuArmer {
  /** The pointer moved onto `target`: ask when what is under it changed. */
  point(target: unknown): void;
  /** A press on `target`: when it opens the menu (the secondary button, or a control-click), ask again. */
  press(target: unknown, e: { button: number; ctrlKey: boolean }): void;
  /** The pointer left the window. */
  leave(): void;
}

/** Arms the window's menu as the pointer moves: one ask per change of what is under it, and one per opening press. */
export function menuArmer(ask: (m: MenuTarget) => void): MenuArmer {
  let armed: MenuTarget = null;
  const set = (next: MenuTarget, force: boolean): void => {
    if (!force && sameMenu(next, armed)) return;
    armed = next;
    ask(next);
  };
  return {
    point: (target) => set(menuAt(target), false),
    press: (target, e) => {
      if (e.button === 2 || (e.button === 0 && e.ctrlKey)) set(menuAt(target), true);
    },
    leave: () => set(null, false),
  };
}

// ---- the main window: a Ribbon pill's click selects its job; a project's name, its project ----

/** The open-job event's payload, checked: exactly a listed project's id and a non-empty job id.
 *  Null for anything else (the page does nothing). */
export function openJobPush(data: unknown, listed: readonly { id: string }[]): JobRef | null {
  if (!isRecord(data)) return null;
  const keys = Object.keys(data).sort();
  if (keys.length !== 2 || keys[0] !== 'id' || keys[1] !== 'project') return null;
  const { project, id } = data;
  if (typeof project !== 'string' || typeof id !== 'string' || id === '' || !listed.some((p) => p.id === project)) return null;
  return { project, id };
}

/** The open-project event's payload, checked: exactly a listed project's id (`{ project }`). Null
 *  for anything else (the page does nothing). */
export function openProjectPush(data: unknown, listed: readonly { id: string }[]): string | null {
  if (!isRecord(data)) return null;
  const keys = Object.keys(data);
  if (keys.length !== 1 || keys[0] !== 'project') return null;
  const { project } = data;
  return typeof project === 'string' && listed.some((p) => p.id === project) ? project : null;
}
