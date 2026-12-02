// The Ribbon (brief andon-ribbon-page; the chosen design docs/design/ribbon/chosen/ribbon.html): a
// thin strip of chips along one edge of a display, in the Mac app's transparent Ribbon window
// (`?shell=mac&view=ribbon`, see sidebar.ts `appView`). It follows the same
// `GET /events?settled=summary` stream as the board (live.ts) and watches merges (widget.ts). Its
// logic lives here, pure and DOM-free; Ribbon.svelte only lays it out:
// - the view model (decisions 2 and 3): needs-you chips first, oldest first; then one chip per
//   project with live work, in the listed projects' order, holding its jobs' A2 pills and each
//   epic's members in a bracket with its "<merged>/<members>" progress; then the offline chip
//   ("Andon offline", alone, when the stream drops; "<machine> down" for each peer that is down).
//   No counts, and the only timer is a needs-you chip's wait.
// - the overflow plan (decision 7), against the width the Mac app allows, with the chips' widths
//   injected as a measure function: (1) needs-you chips drop their reason, (2) project names
//   shorten, (3) projects move into a trailing "+N projects" chip, fewest live jobs first, (4) only
//   then needs-you chips merge into one "N need you" chip, and projects come back while they fit.
//   Never a second row, never scrolling.
// - the sizing plan (decision 5): the page asks for the larger size before anything grows, and for
//   the smaller one only after the shrink has finished; `{ width: 0, height: 0 }` hides the window.
// - the batcher: live changes within BATCH_MS make one layout change.
// - the settings the Mac app passes (decision 8): the page URL's query, then pushed `ribbon` events.
// - the caller: the page's fixed Mac app methods, never a thread id, link, or path.
import type { BoardJob } from './board';
import { EPIC_MENU_METHOD } from './epicmenu';
import { isRecord } from './job';
import type { Job } from './job';
import { JOB_MENU_METHOD } from './jobmenu';
import { nowFor, placed, projectLabel } from './machines';
import { ALL, boardJobs } from './projects';
import type { ShellMode } from './sidebar';
import type { UiState } from './state';
import { fmtShort, time } from './time';
import { byRank, isFading, isLive, pillOf, whyText } from './widget';
import type { MenuTarget, MergeWatch, Pill } from './widget';

// ---- the settings (decision 8) ----

export type RibbonStyle = 'capsules' | 'bare';
export type RibbonAlign = 'left' | 'center' | 'right';
export type RibbonEdge = 'top' | 'bottom';

/** What the Mac app tells the page: its style, its alignment, its edge, and the width it may use. */
export interface RibbonSettings {
  style: RibbonStyle;
  align: RibbonAlign;
  edge: RibbonEdge;
  width: number;
}

const STYLES: readonly RibbonStyle[] = ['capsules', 'bare'];
const ALIGNS: readonly RibbonAlign[] = ['left', 'center', 'right'];
const EDGES: readonly RibbonEdge[] = ['top', 'bottom'];

/** The event the Mac app pushes with changed settings: `{ style, align, edge, width }`. */
export const RIBBON_EVENT = 'ribbon';

function oneOf<T extends string>(list: readonly T[], v: unknown): T | null {
  for (const x of list) if (x === v) return x;
  return null;
}

/** A width: a positive, finite number of points, whole; null for anything else. */
const toWidth = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 1 ? Math.round(v) : null);
const viewportWidth = (px: number): number => (Number.isFinite(px) && px > 0 ? Math.round(px) : 0);

/** The settings on the page URL (`style=capsules|bare`, `align=left|center|right`,
 *  `edge=top|bottom`, `width=<px>`); each missing or invalid value is its default: Capsules,
 *  centered, top, and the viewport's width. */
export function ribbonSettings(search: string, viewport: number): RibbonSettings {
  const q = new URLSearchParams(search);
  const w = q.get('width');
  return {
    style: oneOf(STYLES, q.get('style')) ?? 'capsules',
    align: oneOf(ALIGNS, q.get('align')) ?? 'center',
    edge: oneOf(EDGES, q.get('edge')) ?? 'top',
    width: (w !== null && /^\d+(\.\d+)?$/.test(w) ? toWidth(Number(w)) : null) ?? viewportWidth(viewport),
  };
}

/** A pushed `ribbon` event's settings: exactly `{ style, align, edge, width }`, each valid. Null for
 *  anything else (the page ignores it). */
export function ribbonPush(data: unknown): RibbonSettings | null {
  if (!isRecord(data)) return null;
  if (Object.keys(data).sort().join(',') !== 'align,edge,style,width') return null;
  const style = oneOf(STYLES, data.style);
  const align = oneOf(ALIGNS, data.align);
  const edge = oneOf(EDGES, data.edge);
  const width = toWidth(data.width);
  return style === null || align === null || edge === null || width === null ? null : { style, align, edge, width };
}

// ---- the view model (decisions 2 and 3) ----

/** A job that needs you: its own red chip. */
export interface NeedChip {
  kind: 'need';
  key: string; // the board's key, `<pid>/<job id>`
  project: string; // the project id
  name: string; // the project's name
  job: string; // the job id
  reason: string; // the first words of why it waits
  wait: string; // how long it has waited ("14m"); empty when the job doesn't say
  since: number; // when it started waiting (ms), for the order; Infinity when unknown
  tip: string;
}

/** An epic's bracket in its project's chip: its member jobs' pills and its progress. */
export interface EpicGroup {
  key: string; // `<pid>/<slug>`
  project: string;
  slug: string;
  name: string; // its title, else its slug
  progress: string | null; // "<merged>/<members>", null when the board doesn't hold the epic's plan
  tip: string;
  pills: Pill[];
}

export type RowItem = { kind: 'pill'; pill: Pill } | { kind: 'epic'; epic: EpicGroup };

/** A project with live work: its name, then its pills, then its epics' brackets. */
export interface ProjectChip {
  kind: 'project';
  key: string; // the project id
  name: string;
  remote: string | null; // the machine it is remote on
  items: RowItem[];
  live: number; // its live (not just merged) jobs in the chip
}

/** The offline chip: "Andon offline", or "<machine> down". */
export interface OffChip {
  kind: 'off';
  key: string;
  text: string;
}

export interface RibbonModel {
  needs: NeedChip[];
  projects: ProjectChip[];
  off: OffChip[];
}

/** The model with nothing to show: the window hides. */
export const isEmptyModel = (m: RibbonModel): boolean => m.needs.length === 0 && m.projects.length === 0 && m.off.length === 0;

/** The first words of why a job waits: up to four words and 28 characters, with an ellipsis when cut. */
export function firstWords(text: string, words = 4, chars = 28): string {
  const all = text.trim().split(/\s+/).filter((w) => w !== '');
  const out: string[] = [];
  for (const w of all) {
    if (out.length === words || [...out, w].join(' ').length > chars) break;
    out.push(w);
  }
  if (out.length === 0) return all.length === 0 ? '' : `${(all[0] ?? '').slice(0, chars - 1)}…`;
  return out.length < all.length ? `${out.join(' ')}…` : out.join(' ');
}

/** A wait, in whole minutes under an hour ("0m", "14m"), else the compact form ("1h05m", "2d3h"). */
export const waitText = (ms: number): string => (ms < 3_600_000 ? `${Math.max(0, Math.floor(ms / 60_000))}m` : fmtShort(ms));

/** A project's short name (overflow stage 2): its first word, cut to three letters when longer than five. */
export function shortName(name: string): string {
  const first = name.split(/[-_ .]/).find((w) => w !== '') ?? name;
  return first.length <= 5 ? first : first.slice(0, 3);
}

/** A machine's short name: its last word ("mac-mini" → "mini"). */
export const shortMachine = (machine: string): string => machine.split(/[-_ .]/).filter((w) => w !== '').pop() ?? machine;

/** When a needs-human job started waiting (ms): its stage's entry, else its last span's; null when nothing says. */
function waitingSince(j: Job): number | null {
  const t = time(j.stageEnteredAt ?? j.timing?.stages.at(-1)?.enteredAt ?? null);
  return t > 0 ? t : null;
}

function needOf(s: UiState, b: BoardJob, now: number): NeedChip {
  const since = waitingSince(b.job);
  const wait = since === null ? '' : waitText(nowFor(s, b.project.id, now) - since);
  const epic = b.job.epic === null ? '' : ` · epic ${b.epic?.title ?? b.job.epic}`;
  return {
    kind: 'need',
    key: b.key,
    project: b.project.id,
    name: b.project.name,
    job: b.job.id,
    reason: firstWords(whyText(b.job)),
    wait,
    since: since ?? Number.POSITIVE_INFINITY,
    tip: `${projectLabel(b.project)} · ${b.job.id}${epic}\n${b.job.title}\nneeds you · ${whyText(b.job)}${wait === '' ? '' : ` · waiting ${wait}`}`,
  };
}

/**
 * The Ribbon's chips for a board state: needs-you chips, oldest first; one chip per project with
 * live work (or a job fading after its merge) in the listed projects' order; then the offline
 * chips. With the stream down (`online` false), only "Andon offline".
 */
export function ribbonModel(s: UiState, watch: MergeWatch, opts: { online: boolean; now: number }): RibbonModel {
  if (!opts.online) return { needs: [], projects: [], off: [{ kind: 'off', key: 'offline', text: 'Andon offline' }] };
  const jobs = boardJobs(s, ALL);
  const needs = jobs
    .filter((b) => b.job.stage === 'needs-human')
    .map((b) => needOf(s, b, opts.now))
    .sort((a, b) => a.since - b.since || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const projects: ProjectChip[] = [];
  for (const p of placed(s, s.projects)) {
    const mine = jobs.filter((b) => b.project.id === p.id);
    const shown: Array<{ pill: Pill; epic: string | null; live: boolean }> = [];
    for (const b of mine) {
      const fading = isFading(watch, b);
      if (!fading && (!isLive(b.job) || b.job.stage === 'needs-human')) continue;
      shown.push({ pill: pillOf(b, fading), epic: b.job.epic, live: !fading });
    }
    if (shown.length === 0) continue;
    const label = projectLabel(p.remote === undefined ? { name: p.name } : { name: p.name, remote: p.remote });
    const loose = shown.filter((x) => x.epic === null).map((x) => x.pill).sort(byRank);
    const slugs = [...new Set(shown.flatMap((x) => (x.epic === null ? [] : [x.epic])))].sort((a, b) => a.localeCompare(b));
    const epics = slugs.map((slug): EpicGroup => {
      const members = shown.filter((x) => x.epic === slug);
      const epic = mine.find((b) => b.job.epic === slug)?.epic;
      const name = epic?.title ?? slug;
      const total = epic?.members.length ?? 0;
      const merged = epic?.members.filter((m) => m.state === 'merged').length ?? 0;
      const live = members.filter((x) => x.live).length;
      const progress = total > 0 ? `${merged}/${total}` : null;
      const tip = `${label} · epic ${name}\n${progress === null ? '' : `${merged} of ${total} members merged · `}${live} live`;
      return { key: `${p.id}/${slug}`, project: p.id, slug, name, progress, tip, pills: members.map((x) => x.pill).sort(byRank) };
    });
    projects.push({
      kind: 'project',
      key: p.id,
      name: p.name,
      remote: p.remote ?? null,
      items: [...loose.map((pill): RowItem => ({ kind: 'pill', pill })), ...epics.map((epic): RowItem => ({ kind: 'epic', epic }))],
      live: shown.filter((x) => x.live).length,
    });
  }
  const off = s.machines.list.slice(1).filter((m) => m.state === 'down').map((m): OffChip => ({ kind: 'off', key: `down:${m.name}`, text: `${m.name} down` }));
  return { needs, projects, off };
}

/** Every pill in a project chip, its epics' members included, in the chip's order. */
export const chipPills = (c: ProjectChip): Pill[] => c.items.flatMap((i) => (i.kind === 'pill' ? [i.pill] : i.epic.pills));

// ---- the layout and the overflow plan (decision 7) ----

/** A chip as laid out: its form follows the overflow plan. */
export type Item =
  | { kind: 'need'; key: string; chip: NeedChip; reason: boolean; short: boolean }
  | { kind: 'needs'; key: 'needs'; list: NeedChip[] }
  | { kind: 'project'; key: string; chip: ProjectChip; short: boolean }
  | { kind: 'more'; key: 'more'; hidden: ProjectChip[] }
  | { kind: 'off'; key: string; chip: OffChip };

/** How far the strip is compressed: its stage (0 fits as is), and what each stage did. */
export interface Plan {
  stage: 0 | 1 | 2 | 3 | 4;
  reason: boolean; // needs-you chips show their reason (dropped from stage 1)
  short: boolean; // project names are short (from stage 2)
  hidden: string[]; // the projects in "+N projects", in the order they moved there (stage 3)
  merged: boolean; // needs-you chips are one "N need you" chip (stage 4)
}

export const FULL_PLAN: Plan = { stage: 0, reason: true, short: false, hidden: [], merged: false };

/** The chips a plan lays out, in order: needs-you, projects, "+N projects", then the offline chips. */
export function layout(m: RibbonModel, plan: Plan): Item[] {
  const out: Item[] = [];
  if (plan.merged && m.needs.length > 0) out.push({ kind: 'needs', key: 'needs', list: m.needs });
  else for (const chip of m.needs) out.push({ kind: 'need', key: `need:${chip.key}`, chip, reason: plan.reason, short: plan.short });
  const hidden = new Set(plan.hidden);
  for (const chip of m.projects) if (!hidden.has(chip.key)) out.push({ kind: 'project', key: `proj:${chip.key}`, chip, short: plan.short });
  const more = m.projects.filter((c) => hidden.has(c.key));
  if (more.length > 0) out.push({ kind: 'more', key: 'more', hidden: more });
  for (const chip of m.off) out.push({ kind: 'off', key: `off:${chip.key}`, chip });
  return out;
}

/** A chip's width in its form, from the page (or a test). */
export type Measure = (item: Item) => number;

/** The strip's width: its chips' widths, summed. */
export const stripWidth = (items: readonly Item[], measure: Measure): number => items.reduce((w, i) => w + measure(i), 0);

/** What a chip's width depends on, so the page measures each form once: a key per form. */
export function formKey(i: Item): string {
  switch (i.kind) {
    case 'need':
      return `${i.key}|${i.reason ? 'r' : ''}${i.short ? 's' : ''}|${i.chip.reason}|${i.chip.wait}`;
    case 'needs':
      return `needs|${i.list.length}`;
    case 'project':
      return `${i.key}|${i.short ? 's' : ''}|${chipPills(i.chip).length}|${i.chip.items.filter((x) => x.kind === 'epic').map((x) => (x.kind === 'epic' ? `${x.epic.pills.length}:${x.epic.progress ?? ''}` : '')).join(',')}`;
    case 'more':
      return `more|${i.hidden.length}`;
    case 'off':
      return `${i.key}|${i.chip.text}`;
  }
}

/** Every form a model's chips can take under any plan, each once (by `formKey`): what the page measures. */
export function forms(m: RibbonModel): Item[] {
  const out = new Map<string, Item>();
  const add = (i: Item): void => void out.set(formKey(i), i);
  for (const chip of m.needs) for (const [reason, short] of [[true, false], [false, false], [false, true]]) add({ kind: 'need', key: `need:${chip.key}`, chip, reason: reason === true, short: short === true });
  if (m.needs.length > 0) add({ kind: 'needs', key: 'needs', list: m.needs });
  for (const chip of m.projects) for (const short of [false, true]) add({ kind: 'project', key: `proj:${chip.key}`, chip, short });
  for (let n = 1; n <= m.projects.length; n++) add({ kind: 'more', key: 'more', hidden: m.projects.slice(0, n) });
  for (const chip of m.off) add({ kind: 'off', key: `off:${chip.key}`, chip });
  return [...out.values()];
}

/** The projects in the order they move into "+N projects": fewest live jobs first, ties by id. */
export const hideOrder = (m: RibbonModel): string[] =>
  [...m.projects].sort((a, b) => a.live - b.live || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)).map((c) => c.key);

/**
 * The least compressed plan whose strip fits `allowed` (the strip's own width, the glass's padding
 * already taken off), walking the stages in order; each stage is reversed as room returns (the plan
 * is a function of the width alone). Past stage 4 with every project hidden, the strip is as small
 * as it gets: it never wraps or scrolls.
 */
export function overflowPlan(m: RibbonModel, allowed: number, measure: Measure): Plan {
  const fits = (p: Plan): boolean => stripWidth(layout(m, p), measure) <= allowed;
  if (fits(FULL_PLAN)) return FULL_PLAN;
  const noReason: Plan = { ...FULL_PLAN, stage: 1, reason: false };
  if (fits(noReason)) return noReason;
  const short: Plan = { ...noReason, stage: 2, short: true };
  if (fits(short)) return short;
  const order = hideOrder(m);
  const hidden: string[] = [];
  for (const key of order) {
    hidden.push(key);
    const p: Plan = { ...short, stage: 3, hidden: [...hidden] };
    if (fits(p)) return p;
  }
  if (m.needs.length === 0) return { ...short, stage: 3, hidden };
  // Stage 4: the needs-you chips merge, and projects come back (the last hidden first) while they fit.
  const back = [...hidden];
  while (back.length > 0) {
    const tryHidden = back.slice(0, -1);
    if (!fits({ ...short, stage: 4, merged: true, hidden: tryHidden })) break;
    back.pop();
  }
  return { ...short, stage: 4, merged: true, hidden: back };
}

// ---- the window's size (decision 5) ----

export interface Size {
  width: number;
  height: number;
}

/** The strip's height in the window (its 24px chips and their room), and the glass's side padding. */
export const STRIP_HEIGHT = 30;
export const GLASS_PAD = 6;
/** The room between the strip and a tooltip or drop-down, which shows in borrowed height. */
export const OVERLAY_GAP = 10;
/** The chips' width animation, and the batching window (the prototype's starting values). */
export const MOTION_MS = 420;
export const BATCH_MS = 150;
/** How long after the motion the shrink is asked, so the chips have finished shrinking. */
export const SETTLE_MS = 40;

export const NO_SIZE: Size = { width: 0, height: 0 };

/**
 * The window's size for a strip `content` wide (0: nothing to show) and a shown tooltip or
 * drop-down (`overlay`, its own size, or null): the strip and the glass's padding, wide enough for
 * the overlay too, within `allowed`; the strip's height plus the overlay's borrowed height. Nothing
 * to show is `{ width: 0, height: 0 }` (the window hides).
 */
export function windowSize(content: number, overlay: Size | null, allowed: number): Size {
  if (!(content > 0)) return NO_SIZE;
  const width = Math.max(Math.ceil(content) + 2 * GLASS_PAD, overlay === null ? 0 : Math.ceil(overlay.width) + 2 * GLASS_PAD);
  return { width: Math.min(width, Math.max(allowed, Math.ceil(content) + 2 * GLASS_PAD)), height: STRIP_HEIGHT + (overlay === null ? 0 : Math.ceil(overlay.height) + OVERLAY_GAP) };
}

const sameSize = (a: Size, b: Size): boolean => a.width === b.width && a.height === b.height;

/** What to ask the Mac app for: `now`, before the layout changes (the larger of the two sizes in
 *  each direction, so nothing grows past the window), and `later`, after the motion (the next
 *  size, once the shrink has finished). Instant changes (Reduced Motion, or a tooltip hiding) ask
 *  for the next size at once, and only that. Null: nothing to ask. */
export function sizingPlan(asked: Size, next: Size, instant: boolean): { now: Size | null; later: Size | null } {
  if (instant) return { now: sameSize(asked, next) ? null : next, later: null };
  const grow = next.width === 0 && next.height === 0 ? asked : { width: Math.max(asked.width, next.width), height: Math.max(asked.height, next.height) };
  return { now: sameSize(grow, asked) ? null : grow, later: sameSize(grow, next) ? null : next };
}

/** The timers a sizer or batcher runs on: the page's, or a test's fake clock. */
export interface Timers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export interface Sizer {
  /** The layout is changing to one that needs `next`, its motion taking `ms` (0: instant). */
  update(next: Size, ms: number): void;
  /** The size last asked for: the page lays the glass out in it. */
  asked(): Size;
  stop(): void;
}

/** Asks the Mac app for the window's size, grow early, shrink late (`sizingPlan`): a new update
 *  cancels a pending shrink, so the size asked is never below what is shown. */
export function sizer(ask: (s: Size) => void, timers: Timers): Sizer {
  let asked: Size = NO_SIZE;
  let pending: unknown = null;
  const set = (s: Size): void => {
    asked = s;
    ask(s);
  };
  return {
    update(next, ms) {
      if (pending !== null) timers.clear(pending);
      pending = null;
      const plan = sizingPlan(asked, next, ms <= 0);
      if (plan.now !== null) set(plan.now);
      const later = plan.later;
      if (later !== null)
        pending = timers.set(() => {
          pending = null;
          set(later);
        }, ms + SETTLE_MS);
    },
    asked: () => asked,
    stop() {
      if (pending !== null) timers.clear(pending);
      pending = null;
    },
  };
}

// ---- batching ----

export interface Batcher {
  /** A change arrived: it lands with the batch it falls in. */
  push(): void;
  stop(): void;
}

/** Batches changes: the first change opens a window of `ms`, and every change inside it lands in
 *  one `flush` at its end; a change after the window opens the next batch. */
export function batcher(ms: number, timers: Timers, flush: () => void): Batcher {
  let pending: unknown = null;
  return {
    push() {
      if (pending !== null) return;
      pending = timers.set(() => {
        pending = null;
        flush();
      }, ms);
    },
    stop() {
      if (pending !== null) timers.clear(pending);
      pending = null;
    },
  };
}

// ---- tooltips and drop-downs, in borrowed height ----

/** Where a tooltip or drop-down sits in the window: centered on its anchor (`x`, `width` in the
 *  window) and kept inside the window's width; below the strip at the top edge, above it at the bottom edge. */
export function overlayPlace(anchor: { x: number; width: number }, panel: Size, win: Size, edge: RibbonEdge, margin = 2): { x: number; y: number } {
  const x = Math.round(Math.max(margin, Math.min(anchor.x + anchor.width / 2 - panel.width / 2, win.width - panel.width - margin)));
  const y = edge === 'top' ? STRIP_HEIGHT + OVERLAY_GAP / 2 : win.height - STRIP_HEIGHT - OVERLAY_GAP / 2 - panel.height;
  return { x, y: Math.round(Math.max(0, y)) };
}

// ---- the Mac app ----

/** The Ribbon's Mac app backend methods of its own (tinyjs.json's `api` gate enables each by name). */
export const OPEN_JOB_METHOD = 'openJob';
export const SHOW_ANDON_METHOD = 'showAndon';
export const OPEN_THREAD_METHOD = 'openThread';
export const OPEN_PROJECT_METHOD = 'openProject';
export const FIT_RIBBON_METHOD = 'fitRibbon';

/** What the Ribbon asks of the Mac app. Each call's failure is ignored (nothing happens). */
export interface RibbonApi {
  /** A pill: the main window on its job. */
  openJob(project: string, job: string): void;
  /** A needs-you chip: its job's T3 Code thread (the Mac app finds it; else the main window on the job). */
  openThread(project: string, job: string): void;
  /** A project's name: the main window on that project. */
  openProject(project: string): void;
  /** A double-click on empty glass: the main window. */
  showAndon(): void;
  /** The window's size, whole points (`{ width: 0, height: 0 }` hides it). */
  fit(width: number, height: number): void;
  /** Arms the window's right-click menu: a job's, an epic's, or (null) none, the Ribbon menu. */
  menu(m: MenuTarget): void;
}

/**
 * How the Ribbon talks to the Mac app: Tiny's backend call, only ever with the fixed method names
 * and exact payloads (`{ project, job }`, `{ project }`, nothing, `{ width, height }`; the board's
 * job and epic menus with `{ project, job }`, `{ project, epic }`, or null to disarm), never a thread
 * id, link, or path. Found by narrowing the page's `window.tiny` (passed in as `unknown`). Null in a
 * browser, or when it isn't there.
 */
export function ribbonCaller(mode: ShellMode, host: unknown): RibbonApi | null {
  if (mode !== 'mac' || !isRecord(host) || !isRecord(host.api)) return null;
  const api = host.api;
  const call = api.call;
  if (typeof call !== 'function') return null;
  const send = (f: () => unknown): void => {
    try {
      const r = f();
      if (r instanceof Promise) r.catch(() => undefined);
    } catch {
      // the Mac app couldn't take it: nothing happens
    }
  };
  return {
    openJob: (project, job) => send(() => Reflect.apply(call, api, [OPEN_JOB_METHOD, { project, job }])),
    openThread: (project, job) => send(() => Reflect.apply(call, api, [OPEN_THREAD_METHOD, { project, job }])),
    openProject: (project) => send(() => Reflect.apply(call, api, [OPEN_PROJECT_METHOD, { project }])),
    showAndon: () => send(() => Reflect.apply(call, api, [SHOW_ANDON_METHOD, null])),
    fit: (width, height) => send(() => Reflect.apply(call, api, [FIT_RIBBON_METHOD, { width, height }])),
    menu: (m) => send(() => Reflect.apply(call, api, m === null ? [JOB_MENU_METHOD, null] : m.kind === 'job' ? [JOB_MENU_METHOD, { project: m.project, job: m.job }] : [EPIC_MENU_METHOD, { project: m.project, epic: m.epic }])),
  };
}
