// The Ribbon window's logic, runtime-neutral (brief andon-ribbon-window): its page's backend methods
// (their names, the window check each makes first, and the checks on what the page sends), where the
// window sits on its display (decision 3), which display that is (decision 4), the `ribbon` push
// with the page's settings and allowed width (decision 5), and the Ribbon menu on empty glass.
// backend.ts answers the page's calls only for the Ribbon window, sizes, places, and shows it, and
// carries out the menu's items.
// The Ribbon page names a project id and a job id (a pill: `openJob`; a needs-you chip:
// `openThread`), a project id (a project's name: `openProject`), nothing (a double-click on empty
// glass: `showAndon`), or its window's size (`fitRibbon`), and nothing else: never a thread id, a
// link, or a path.
// The id checks are reimplemented here, on purpose: contract code must not run in the Mac app
// (boundary.test.ts).
import { RIBBON_KEY_EQUIVALENT, RIBBON_WINDOW_ID } from './appmenu';
import type { Point, Rect } from './appmenu';
import { JOB_ID_PATTERN } from './jobmenu';
import type { ContextItem } from './projectmenu';
import { RIBBON_ALIGNS, RIBBON_EDGES, RIBBON_STYLES, isRibbonAlign, isRibbonEdge, isRibbonStyle } from './settings';
import type { RibbonAlign, RibbonEdge, RibbonLook, RibbonStyle, SettingChange } from './settings';
import { isRecord } from './state';

// ---- the page's methods ----

/** The Ribbon page's backend methods (tinyjs.json's `api` gate names each). */
export const OPEN_JOB_METHOD = 'openJob';
export const SHOW_ANDON_METHOD = 'showAndon';
export const OPEN_THREAD_METHOD = 'openThread';
export const OPEN_PROJECT_METHOD = 'openProject';
export const FIT_RIBBON_METHOD = 'fitRibbon';

/** The call came from the Ribbon window: Tiny's api meta names its id. Anything else is refused. */
export const fromRibbonWindow = (meta: unknown): boolean => isRecord(meta) && meta.window === RIBBON_WINDOW_ID;

/** A project id as the service lists it: 12 hex digits (the hash of its root), and, for a project on
 *  another machine, `@` and that machine's name (lowercase letters, digits, and inner hyphens). */
export const PROJECT_ID_PATTERN = /^[0-9a-f]{12}(?:@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)?$/;
export const isProjectId = (v: unknown): v is string => typeof v === 'string' && PROJECT_ID_PATTERN.test(v);

/** A pill's or a needs-you chip's click: the job's project id and its id. */
export interface OpenJobRequest {
  project: string;
  job: string;
}

/** The page's open-job (or open-thread) request: exactly a well-formed project id and a job id of
 *  the factory form. Null for anything else, including a request that carries any other field. */
export function openJobRequest(params: unknown): OpenJobRequest | null {
  if (!isRecord(params)) return null;
  const keys = Object.keys(params).sort();
  if (keys.length !== 2 || keys[0] !== 'job' || keys[1] !== 'project') return null;
  const { project, job } = params;
  if (!isProjectId(project) || typeof job !== 'string' || !JOB_ID_PATTERN.test(job)) return null;
  return { project, job };
}

/** The payload of the open-job event to the main window's page: the job's route ref (`{ project, id }`), nothing else. */
export const openJobPayload = (req: OpenJobRequest): { project: string; id: string } => ({ project: req.project, id: req.job });

/** The page's open-project request: exactly a well-formed project id. Null for anything else. */
export function openProjectRequest(params: unknown): { project: string } | null {
  if (!isRecord(params)) return null;
  const keys = Object.keys(params);
  if (keys.length !== 1 || keys[0] !== 'project') return null;
  const { project } = params;
  return isProjectId(project) ? { project } : null;
}

/** The payload of the open-project event to the main window's page: `{ project }`, nothing else. */
export const openProjectPayload = (req: { project: string }): { project: string } => ({ project: req.project });

/** The largest side a Ribbon window may be asked for, in points: far past any display. */
export const RIBBON_MAX_SIDE = 16384;

/** What the page asks the Ribbon window's size to be; `{ width: 0, height: 0 }` empties it (see `RIBBON_EMPTY_SIZE`). */
export interface FitRequest {
  width: number;
  height: number;
}

const whole = (v: unknown, lo: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= RIBBON_MAX_SIDE;

/** The page's fit request: exactly a whole-point `width` and `height`, both 0 (nothing to show) or
 *  both at least 1 (that size). Null for anything else (a missing, extra, fractional,
 *  negative, or oversized field, or one side 0 without the other). */
export function fitRequest(params: unknown): FitRequest | null {
  if (!isRecord(params)) return null;
  const keys = Object.keys(params).sort();
  if (keys.length !== 2 || keys[0] !== 'height' || keys[1] !== 'width') return null;
  const { width, height } = params;
  if (width === 0 && height === 0) return { width: 0, height: 0 };
  if (!whole(width, 1) || !whole(height, 1)) return null;
  return { width, height };
}

/** The fit asks for nothing to show: the window is emptied, never hidden (brief ribbon-quiet-peers). */
export const emptiesRibbon = (f: FitRequest): boolean => f.width === 0 && f.height === 0;

/** The size of an empty Ribbon window: 1×1, click-through, placed as usual. It stays shown, so the
 *  next content never needs a `show`, which in Tiny JS un-hides Andon and pulls focus. */
export const RIBBON_EMPTY_SIZE: Readonly<FitRequest> = { width: 1, height: 1 };

// ---- where the window sits (decision 3) ----

/** The gap between the Ribbon and its edge of the visible frame (the menu bar, or the Dock), in points. */
export const RIBBON_GAP = 4;
/** The side margin a left- or right-aligned Ribbon keeps from its side of the visible frame, in points
 *  (and, on both sides, what the allowed width leaves out). */
export const RIBBON_SIDE_MARGIN = 12;

/** A display, as the Ribbon reads it: its stable id, its name, whether it is the main display, its
 *  frame, and its visible frame (minus the menu bar and the Dock), in Tiny's top-left screen
 *  coordinates. */
export interface RibbonScreen extends Rect {
  uid: string;
  name: string | null;
  primary: boolean;
  visible: Rect;
}

const usable = (r: Rect): boolean => [r.x, r.y, r.width, r.height].every(Number.isFinite) && r.width > 0 && r.height > 0;

/** A display Tiny reported with a usable frame and visible frame. */
export const usableScreen = (s: RibbonScreen): boolean => s.uid !== '' && usable(s) && usable(s.visible);

/**
 * Where the Ribbon window's top-left goes, for its display's frame and visible frame, its edge, its
 * alignment, and its size, in whole points: at the top, `RIBBON_GAP` below the visible frame's top
 * (just below the menu bar); at the bottom, `RIBBON_GAP` above the visible frame's bottom (just above
 * the Dock, or the screen's bottom when the Dock hides); left and right `RIBBON_SIDE_MARGIN` in from
 * that side of the visible frame; centered on the visible frame's midpoint. So a resize keeps the
 * pinned side (or the midpoint) where it was.
 */
export function ribbonPlacement(screen: Pick<RibbonScreen, 'x' | 'y' | 'width' | 'height' | 'visible'>, edge: RibbonEdge, align: RibbonAlign, size: FitRequest): Point {
  const v = screen.visible;
  const y = edge === 'top' ? v.y + RIBBON_GAP : v.y + v.height - RIBBON_GAP - size.height;
  const x = align === 'left' ? v.x + RIBBON_SIDE_MARGIN : align === 'right' ? v.x + v.width - RIBBON_SIDE_MARGIN - size.width : v.x + (v.width - size.width) / 2;
  return { x: Math.round(x), y: Math.round(y) };
}

/** The width the page may use on a display: its visible width less both side margins, whole points, at least 1. */
export const ribbonWidth = (screen: Pick<RibbonScreen, 'visible'>): number => Math.max(1, Math.floor(screen.visible.width - 2 * RIBBON_SIDE_MARGIN));

// ---- which display (decision 4) ----

/**
 * The display the Ribbon is on: the stored one (by uid) while it is connected, else the main display,
 * else the first usable one. Null when no display gives a usable frame. The stored uid is never
 * replaced by the fallback, so the Ribbon comes back when its display reconnects.
 */
export function ribbonDisplay<S extends RibbonScreen>(screens: readonly S[], stored: string | null): S | null {
  const ok = screens.filter(usableScreen);
  return (stored === null ? undefined : ok.find((s) => s.uid === stored)) ?? ok.find((s) => s.primary) ?? ok[0] ?? null;
}

/** A stored display uid: a non-empty string, else null. */
export const storedDisplay = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

// ---- the `ribbon` push (decision 5) ----

/** The event the Mac app pushes with the Ribbon's settings: `{ style, align, edge, width }`. */
export const RIBBON_EVENT = 'ribbon';

/** What the Ribbon page gets: its style, its alignment, its edge, and the width it may use. */
export interface RibbonPush {
  style: RibbonStyle;
  align: RibbonAlign;
  edge: RibbonEdge;
  width: number;
}

/** The `ribbon` event's payload: exactly `{ style, align, edge, width }`. */
export const ribbonPush = (look: RibbonLook, width: number): RibbonPush => ({ style: look.ribbonStyle, align: look.ribbonAlign, edge: look.ribbonEdge, width });

// ---- the Ribbon menu ----
// The Ribbon window's right-click menu on empty glass (the page disarms the job and epic menus with
// `jobMenu(null)`): Show Andon, Style, Align, Edge, Move to display, Turn Off Ribbon (⇧⌘R).

export const RIBBON_ITEM_PREFIX = 'ribbon-menu';
const STYLE_LABELS: Record<RibbonStyle, string> = { capsules: 'Capsules', bare: 'Bare' };
const ALIGN_LABELS: Record<RibbonAlign, string> = { left: 'Left', center: 'Center', right: 'Right' };
const EDGE_LABELS: Record<RibbonEdge, string> = { top: 'Top', bottom: 'Bottom' };

/** A Ribbon menu item's id: `ribbon-menu:<what>` or `ribbon-menu:<what>:<value>`. */
export const ribbonItemId = (what: 'show' | 'off' | 'style' | 'align' | 'edge' | 'display', value?: string): string =>
  value === undefined ? `${RIBBON_ITEM_PREFIX}:${what}` : `${RIBBON_ITEM_PREFIX}:${what}:${value}`;

export const isRibbonItemId = (id: string): boolean => id.startsWith(`${RIBBON_ITEM_PREFIX}:`);

/** A display's label in Move to display: its name, else "Display <n>" by its place in the list. */
const displayLabel = (s: RibbonScreen, i: number): string => (s.name !== null && s.name.trim() !== '' ? s.name : `Display ${i + 1}`);

/** The Ribbon menu, for the settings, the connected displays, and the uid of the one it is on. */
export function ribbonMenuItems(look: RibbonLook, screens: readonly RibbonScreen[], current: string | null): ContextItem[] {
  const ok = screens.filter(usableScreen);
  return [
    { id: ribbonItemId('show'), label: 'Show Andon' },
    { separator: true },
    { label: 'Style', submenu: RIBBON_STYLES.map((v) => ({ id: ribbonItemId('style', v), label: STYLE_LABELS[v], checked: look.ribbonStyle === v })) },
    { label: 'Align', submenu: RIBBON_ALIGNS.map((v) => ({ id: ribbonItemId('align', v), label: ALIGN_LABELS[v], checked: look.ribbonAlign === v })) },
    { label: 'Edge', submenu: RIBBON_EDGES.map((v) => ({ id: ribbonItemId('edge', v), label: EDGE_LABELS[v], checked: look.ribbonEdge === v })) },
    { label: 'Move to display', enabled: ok.length > 0, submenu: ok.map((s, i) => ({ id: ribbonItemId('display', s.uid), label: displayLabel(s, i), checked: s.uid === current })) },
    { separator: true },
    { id: ribbonItemId('off'), label: 'Turn Off Ribbon', key: RIBBON_KEY_EQUIVALENT },
  ];
}

/** What a clicked Ribbon menu item does. */
export type RibbonItem = { kind: 'show' } | { kind: 'off' } | { kind: 'setting'; change: SettingChange } | { kind: 'display'; uid: string };

/** A clicked Ribbon menu item's action, checked: one of ours with a valid value. Null for anything else. */
export function parseRibbonItemId(id: unknown): RibbonItem | null {
  if (typeof id !== 'string' || !isRibbonItemId(id)) return null;
  const rest = id.slice(RIBBON_ITEM_PREFIX.length + 1);
  if (rest === 'show') return { kind: 'show' };
  if (rest === 'off') return { kind: 'off' };
  const at = rest.indexOf(':');
  if (at < 0) return null;
  const what = rest.slice(0, at);
  const value = rest.slice(at + 1);
  if (what === 'style' && isRibbonStyle(value)) return { kind: 'setting', change: { key: 'ribbonStyle', value } };
  if (what === 'align' && isRibbonAlign(value)) return { kind: 'setting', change: { key: 'ribbonAlign', value } };
  if (what === 'edge' && isRibbonEdge(value)) return { kind: 'setting', change: { key: 'ribbonEdge', value } };
  if (what === 'display' && value !== '') return { kind: 'display', uid: value };
  return null;
}
