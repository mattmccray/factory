// The Mac app's menu bar: Andon (About Andon, which opens the About window in place of the stock
// About panel, and Settings…, which opens the Settings window), File (Close Window, ⌘W, which closes
// Settings or About or hides the main window, whichever is focused), the stock Edit menu,
// View (the board's view toggles: Needs Me, the Settled and Backlog sheets, the sidebar, the inspector, the status
// bar, and the Merged column; labels flip, Finder-style, to name what choosing them does), Window (Minimize, Zoom, Andon), and Help (What's New, which shows the
// main window and asks the board to open its What's New sheet, and the project on GitHub).
// File also leads with New Exploration… (⌘N), which shows the main window and asks its page to
// open the New exploration sheet (the `startwork` event, a request only: the page checks it).
// Window also ends with Mini Mode (⇧⌘M), a checkmark item that shrinks the main window to the mini
// view and back.
// The menu spec, its ids, the label for a status bar state, what a click does, how the stored status
// bar choice reads, the Settings and About windows' ids, titles, sizes, pages, and chrome, and the mini
// window's options, its window behavior, and where it opens all live here, runtime-neutral;
// backend.ts sets the menu, opens the windows, and carries out the actions.
import { serviceUrl } from './autostart';

/** The repo page Help → Factory on GitHub opens. One constant, easy to change at publication. */
export const GITHUB_URL = 'https://github.com/mattmccray/factory';

/** The event the Mac app pushes to the page with the status bar state (`{ hidden }`). */
export const STATUS_BAR_EVENT = 'statusbar';
/** The event the Mac app pushes to the page when Help → What's New is chosen (`{}`): the page opens its whole What's New sheet. */
export const WHATS_NEW_EVENT = 'whatsnew';
/** The store key holding the status bar choice: `true` when hidden. */
export const STATUS_BAR_KEY = 'statusBarHidden';
/** The event the Mac app pushes to the page with the Merged column state (`{ hidden }`). */
export const MERGED_EVENT = 'merged';
/** The store key holding the Merged column choice: `true` when hidden. */
export const MERGED_KEY = 'mergedHidden';
// The events the Mac app pushes to the main window's page for the View menu's page actions (`{}`):
// the page toggles Needs Me, opens the Settled sheet, opens the Backlog sheet, toggles the sidebar,
// or toggles the inspector.
export const NEEDS_ME_EVENT = 'needsme';
export const SETTLED_EVENT = 'settled';
export const BACKLOG_EVENT = 'backlog';
export const SIDEBAR_EVENT = 'sidebar';
export const INSPECTOR_EVENT = 'inspector';
/** The store key holding whether Andon is in mini mode: `true` when it is. A window state, not a
 *  setting: the Settings window neither reads nor changes it. */
export const MINI_MODE_KEY = 'miniMode';
/** The event the Mac app pushes to the main window's page when a mini view pill is clicked
 *  (`{ project, id }`): a request the page checks, then it selects that job. */
export const OPEN_JOB_EVENT = 'openjob';
/** The event the Mac app pushes to ask the main window's page to start work: File → New
 *  Exploration… and a project's right-click New Exploration… and Run Next. Its payload is a request
 *  only (`StartWorkPush`): the page checks it, and `startWork` stays the one path that builds a command. */
export const START_WORK_EVENT = 'startwork';
/** The startwork event's payload: open the New exploration sheet (for a project, or, with null, the
 *  one the page picks), or Run next on a project. Nothing else is ever sent. */
export type StartWorkPush = { action: 'new-exploration'; project: string | null } | { action: 'next'; project: string };
/** The payload of the startwork event: exactly the action and the project, nothing else carried. */
export const startWorkPayload = (push: StartWorkPush): StartWorkPush =>
  push.action === 'next' ? { action: 'next', project: push.project } : { action: 'new-exploration', project: push.project };
/** A View menu action the page carries out: one of the five events above. */
export type PageEvent = typeof NEEDS_ME_EVENT | typeof SETTLED_EVENT | typeof BACKLOG_EVENT | typeof SIDEBAR_EVENT | typeof INSPECTOR_EVENT;

// The ids of the clickable items.
/** Tiny's reserved id for the app menu's About item: with tinyjs.json `"about": "menu"`, a click on
 *  it fires here instead of showing the stock About panel. */
export const ABOUT_ID = 'about';
export const SETTINGS_ID = 'settings';
export const CLOSE_WINDOW_ID = 'closewindow';
export const NEW_EXPLORATION_ID = 'newexploration';
export const STATUS_BAR_ID = 'statusbar';
export const NEEDS_ME_ID = 'needsme';
export const SETTLED_ID = 'settled';
export const BACKLOG_ID = 'backlog';
export const SIDEBAR_ID = 'sidebar';
export const INSPECTOR_ID = 'inspector';
export const MERGED_ID = 'merged';
export const MINIMIZE_ID = 'minimize';
export const ZOOM_ID = 'zoom';
export const SHOW_MAIN_ID = 'andon';
export const MINI_MODE_ID = 'minimode';
/** The Mini Mode item's label: one label in the Window menu and the tray menu; a checkmark shows its state. */
export const MINI_MODE_LABEL = 'Mini Mode';
/** The Window menu's Mini Mode key: ⇧⌘M (Tiny's spelling: an uppercase letter carries its own shift). */
export const MINI_MODE_KEY_EQUIVALENT = 'M';
export const WHATS_NEW_ID = 'whatsnew';
export const GITHUB_ID = 'github';

/** One menu item, in the shape the menu bar takes. */
export interface MenuItem {
  id?: string;
  label?: string;
  /** ⌘ + this key */
  key?: string;
  /** false: grayed out */
  enabled?: boolean;
  /** true: a checkmark */
  checked?: boolean;
  separator?: boolean;
}

/** One menu in the bar: one of our own (a title and items), or a stock one by role. */
export interface Menu {
  title?: string;
  role?: 'app' | 'edit' | 'help';
  items?: MenuItem[];
}

/** The main window's view state, as its page reports it (the view-state method): whether Needs Me
 *  is on, whether the sidebar is shown (the effective state, the narrow-window rule included), and
 *  whether the inspector is open. Not stored: the page reports it again after every load. */
export interface ViewState {
  needsMe: boolean;
  sidebarShown: boolean;
  inspectorOpen: boolean;
}

/** The page's view on load, before it reports: everything, the sidebar shown, no inspector. */
export const DEFAULT_VIEW: Readonly<ViewState> = { needsMe: false, sidebarShown: true, inspectorOpen: false };

/** Everything the menu bar's labels and checkmarks depend on: the three stored choices and the page's view state. */
export interface MenuState {
  statusBarHidden: boolean;
  mergedHidden: boolean;
  /** Andon is in mini mode: the Window menu's Mini Mode item is checked. */
  miniMode: boolean;
  view: ViewState;
}

// The View menu's toggle labels: each names what choosing it does.
export const statusBarLabel = (hidden: boolean): string => (hidden ? 'Show Status Bar' : 'Hide Status Bar');
export const mergedLabel = (hidden: boolean): string => (hidden ? 'Show Merged Column' : 'Hide Merged Column');
export const needsMeLabel = (on: boolean): string => (on ? 'Show All Jobs' : 'Show Only Needs Me');
export const sidebarLabel = (shown: boolean): string => (shown ? 'Hide Sidebar' : 'Show Sidebar');
export const inspectorLabel = (open: boolean): string => (open ? 'Hide Inspector' : 'Show Inspector');
/** "Show Settled…" opens the sheet; its label never flips. */
export const SETTLED_LABEL = 'Show Settled…';
/** "Show Backlog…" opens the Backlog sheet; its label never flips either. */
export const BACKLOG_LABEL = 'Show Backlog…';

/** The View menu, in order, for a state. Tiny's key spelling: an uppercase letter carries its own
 *  shift ('N' is ⇧⌘N), and `alt+`/`ctrl+` add ⌥/⌃ to ⌘. */
export function viewMenu(s: MenuState): MenuItem[] {
  return [
    { id: NEEDS_ME_ID, label: needsMeLabel(s.view.needsMe), key: 'N' },
    { id: SETTLED_ID, label: SETTLED_LABEL, key: 'S' },
    { id: BACKLOG_ID, label: BACKLOG_LABEL, key: 'B' },
    { separator: true },
    { id: SIDEBAR_ID, label: sidebarLabel(s.view.sidebarShown), key: 'ctrl+s' },
    { id: INSPECTOR_ID, label: inspectorLabel(s.view.inspectorOpen), key: 'alt+i' },
    { separator: true },
    { id: STATUS_BAR_ID, label: statusBarLabel(s.statusBarHidden), key: '/' },
    { id: MERGED_ID, label: mergedLabel(s.mergedHidden) },
  ];
}

/** The labels a view state change touches: each item whose boolean differs, with its new label. */
export function viewLabelUpdates(prev: ViewState, next: ViewState): Array<{ id: string; label: string }> {
  const out: Array<{ id: string; label: string }> = [];
  if (prev.needsMe !== next.needsMe) out.push({ id: NEEDS_ME_ID, label: needsMeLabel(next.needsMe) });
  if (prev.sidebarShown !== next.sidebarShown) out.push({ id: SIDEBAR_ID, label: sidebarLabel(next.sidebarShown) });
  if (prev.inspectorOpen !== next.inspectorOpen) out.push({ id: INSPECTOR_ID, label: inspectorLabel(next.inspectorOpen) });
  return out;
}

/** The File menu, in order: New Exploration… (⌘N), then Close Window (⌘W). New items go in this list (no other menu moves). */
export function fileMenu(): MenuItem[] {
  return [
    { id: NEW_EXPLORATION_ID, label: 'New Exploration…', key: 'n' },
    { id: CLOSE_WINDOW_ID, label: 'Close Window', key: 'w' },
  ];
}

/** The Window menu's Mini Mode checkmark item (⇧⌘M), checked while Andon is in mini mode. */
export const miniModeItem = (on: boolean): MenuItem => ({ id: MINI_MODE_ID, label: MINI_MODE_LABEL, key: MINI_MODE_KEY_EQUIVALENT, checked: on });

/** The Window menu, in order: Minimize, Zoom, Andon, then Mini Mode (checked while in mini mode). */
export function windowMenu(miniMode: boolean): MenuItem[] {
  return [{ id: MINIMIZE_ID, label: 'Minimize', key: 'm' }, { id: ZOOM_ID, label: 'Zoom' }, { separator: true }, { id: SHOW_MAIN_ID, label: 'Andon', key: '0' }, { separator: true }, miniModeItem(miniMode)];
}

/** The whole menu bar, in bar order, for a state. */
export function appMenu(s: MenuState): Menu[] {
  return [
    { role: 'app', items: [{ id: SETTINGS_ID, label: 'Settings…', key: ',', enabled: true }] },
    { title: 'File', items: fileMenu() },
    { role: 'edit' },
    { title: 'View', items: viewMenu(s) },
    {
      title: 'Window',
      items: windowMenu(s.miniMode),
    },
    { title: 'Help', role: 'help', items: [{ id: WHATS_NEW_ID, label: "What's New" }, { id: GITHUB_ID, label: 'Factory on GitHub' }] },
  ];
}

/** What a menu click does. */
export type MenuAction =
  | { kind: 'open-about' }
  | { kind: 'open-settings' }
  | { kind: 'close-window' } // close the focused Settings or About window, or hide the focused main window
  | { kind: 'toggle-status-bar' }
  | { kind: 'toggle-merged' }
  | { kind: 'toggle-mini' } // enter mini mode, or leave it (back to the full app)
  | { kind: 'page'; event: PageEvent; show: boolean } // push `event` to the page; `show`: show the main window first
  | { kind: 'minimize' }
  | { kind: 'zoom' }
  | { kind: 'show-main' }
  | { kind: 'whats-new' } // show the main window, then push WHATS_NEW_EVENT: the page routes itself
  | { kind: 'start-work'; payload: StartWorkPush } // show the main window, then push START_WORK_EVENT with `payload`
  | { kind: 'open'; url: string };

/** The action for a clicked id; null for any id that isn't ours. */
export function menuAction(id: string): MenuAction | null {
  switch (id) {
    case ABOUT_ID:
      return { kind: 'open-about' };
    case SETTINGS_ID:
      return { kind: 'open-settings' };
    case NEW_EXPLORATION_ID:
      return { kind: 'start-work', payload: startWorkPayload({ action: 'new-exploration', project: null }) }; // the page picks the project
    case CLOSE_WINDOW_ID:
      return { kind: 'close-window' };
    case STATUS_BAR_ID:
      return { kind: 'toggle-status-bar' };
    case MERGED_ID:
      return { kind: 'toggle-merged' };
    case NEEDS_ME_ID:
      return { kind: 'page', event: NEEDS_ME_EVENT, show: false };
    case SETTLED_ID:
      return { kind: 'page', event: SETTLED_EVENT, show: true }; // a sheet: show the board, as What's New does
    case BACKLOG_ID:
      return { kind: 'page', event: BACKLOG_EVENT, show: true }; // a sheet, as Settled
    case SIDEBAR_ID:
      return { kind: 'page', event: SIDEBAR_EVENT, show: false };
    case INSPECTOR_ID:
      return { kind: 'page', event: INSPECTOR_EVENT, show: false };
    case MINI_MODE_ID:
      return { kind: 'toggle-mini' };
    case MINIMIZE_ID:
      return { kind: 'minimize' };
    case ZOOM_ID:
      return { kind: 'zoom' };
    case SHOW_MAIN_ID:
      return { kind: 'show-main' };
    case WHATS_NEW_ID:
      return { kind: 'whats-new' };
    case GITHUB_ID:
      return { kind: 'open', url: GITHUB_URL };
    default:
      return null;
  }
}

/** The stored status bar choice: exactly `true` is hidden; missing or anything else is shown. */
export const storedHidden = (value: unknown): boolean => value === true;

/** The stored mini mode: exactly `true` is on; missing or anything else is off. */
export const storedOn = (value: unknown): boolean => value === true;

/** The payload of the What's New event: nothing to carry, the page opens the whole sheet. */
export const whatsNewPayload = (): Record<string, never> => ({});

/** The payload of the status bar event. */
export const statusBarPayload = (hidden: boolean): { hidden: boolean } => ({ hidden });

/** The payload of the Merged column event. */
export const mergedPayload = (hidden: boolean): { hidden: boolean } => ({ hidden });

/** The payload of a page action event: nothing to carry, the page toggles (or opens) on its own state. */
export const pageEventPayload = (): Record<string, never> => ({});

/** What Close Window does to a window: `close` Settings or About, `hide` the main window (as its
 *  close button does: Andon never quits from it). */
export interface CloseStep {
  id: string;
  step: 'close' | 'hide';
}

/** Close Window's target, from the ids of the open windows that report focus: the one Andon window
 *  among them (main, Settings, or About). None, or more than one, is null: nothing happens, never a
 *  guess. */
export function closeWindowStep(focused: readonly string[]): CloseStep | null {
  const ours = focused.filter((id) => id === 'main' || id === SETTINGS_WINDOW_ID || id === ABOUT_WINDOW_ID);
  const [id] = ours;
  if (ours.length !== 1 || id === undefined) return null;
  return { id, step: id === 'main' ? 'hide' : 'close' };
}

// ---- the Settings window ----

/** The Settings window's id: Tiny's api meta names it, and only calls from it are answered. */
export const SETTINGS_WINDOW_ID = 'settings';
export const SETTINGS_TITLE = 'Settings';
/** Fixed: the window opens at this size and can't be resized. */
export const SETTINGS_SIZE = '480x360';
/** The query that tells the page it is the Settings view (in the Mac app). */
export const SETTINGS_QUERY = '?shell=mac&view=settings';

/** The Settings page: the same index.html the service serves at `/`, in its settings view. */
export const settingsUrl = (port: number): string => `${serviceUrl(port)}/${SETTINGS_QUERY}`;

/** The Settings window's options: what `settingsWindow` returns. */
export interface SettingsWindowOptions {
  page: string;
  title: string;
  size: string;
  minSize: string;
  chrome: { frame: true; windowControls: ['close'] };
  parent: 'main';
  /** The top-left, from `placeOnMain`: an explicit position beats the one Tiny remembers. */
  x?: number;
  y?: number;
}

/** How the Settings window opens: a standard titled frame (not the main window's frameless chrome)
 *  with only the close button (a fixed-size settings window has nothing to minimize or zoom), the
 *  settings page on the service's port, at its fixed size, as a child of the main window: it stays
 *  above the board and moves, hides, and minimizes with it, while the board stays usable (not modal).
 *  `parent` is open-time only in Tiny, so it is here, not set afterward. */
export const settingsWindow = (port: number, at: Point | null = null): SettingsWindowOptions => {
  const base: SettingsWindowOptions = {
    page: settingsUrl(port),
    title: SETTINGS_TITLE,
    size: SETTINGS_SIZE,
    minSize: SETTINGS_SIZE,
    chrome: { frame: true, windowControls: ['close'] },
    parent: 'main',
  };
  return at === null ? base : { ...base, x: at.x, y: at.y };
};

// ---- the About window ----

/** The About window's id: Tiny's api meta names it, and only calls from it are answered (about.ts). */
export const ABOUT_WINDOW_ID = 'about';
export const ABOUT_TITLE = 'About Andon';
/** Fixed: the window opens at this size and can't be resized. The art (2:1) spans its width. */
export const ABOUT_SIZE = '440x400';
/** The query that tells the page it is the about view (in the Mac app). */
export const ABOUT_QUERY = '?shell=mac&view=about';

/** The About page: the same index.html the service serves at `/`, in its about view. */
export const aboutUrl = (port: number): string => `${serviceUrl(port)}/${ABOUT_QUERY}`;

/** The About window's options: what `aboutWindow` returns. */
export interface AboutWindowOptions {
  page: string;
  title: string;
  size: string;
  minSize: string;
  chrome: { frame: false; windowControls: ['close'] };
  parent: 'main';
  /** The top-left, from `placeOnMain`, as Settings has. */
  x?: number;
  y?: number;
}

/** How the About window opens: frameless, so the art runs to the top edge (its page makes the art
 *  band the drag area), with only the close button, at Tiny's default spot over the art (nothing to
 *  minimize or zoom in a fixed-size window); the about page on the service's port, at its fixed
 *  size, as a child of the main window, as Settings is: it stays above the board and moves, hides,
 *  and minimizes with it. `parent` is open-time only in Tiny, so it is here, not set afterward. */
export const aboutWindow = (port: number, at: Point | null = null): AboutWindowOptions => {
  const base: AboutWindowOptions = {
    page: aboutUrl(port),
    title: ABOUT_TITLE,
    size: ABOUT_SIZE,
    minSize: ABOUT_SIZE,
    chrome: { frame: false, windowControls: ['close'] },
    parent: 'main',
  };
  return at === null ? base : { ...base, x: at.x, y: at.y };
};

// ---- where About and Settings open ----
// Tiny's `rememberWindows` applies to every window id, so About and Settings would reopen wherever
// they were last left. Both are fixed-size children of the main window: each open passes an explicit
// x/y (which always beats a remembered one), centered on the main window and kept on its screen.

/** A rect in Tiny's top-left screen coordinates, in points. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
/** A width and height, in points. */
export interface Size {
  width: number;
  height: number;
}
/** A top-left, in Tiny's screen coordinates, in points. */
export interface Point {
  x: number;
  y: number;
}

/** A `'WxH'` size (as `ABOUT_SIZE` and `SETTINGS_SIZE` are) in points; null for anything else. */
export function parseSize(size: string): Size | null {
  const m = /^(\d+)x(\d+)$/.exec(size);
  if (m === null) return null;
  const width = Number(m[1]);
  const height = Number(m[2]);
  return width > 0 && height > 0 ? { width, height } : null;
}

/** One axis: the start that centers `len` on `[mainAt, mainAt + mainLen]`, clamped to
 *  `[screenAt, screenAt + screenLen - len]`, in whole points. Longer than the screen: the screen's start. */
function placeAxis(mainAt: number, mainLen: number, screenAt: number, screenLen: number, len: number): number {
  const lo = Math.ceil(screenAt);
  const hi = Math.floor(screenAt + screenLen - len);
  if (hi < lo) return lo;
  return Math.min(Math.max(Math.round(mainAt + (mainLen - len) / 2), lo), hi);
}

/** Where a fixed-size child window opens: its top-left, centered on the main window's frame, then
 *  clamped so its whole `child` rect stays inside `screen` (the full frame, not its visible area). A
 *  child larger than the screen, on an axis, is pinned to the screen's top or left edge. Whole points. */
export function childPosition(main: Rect, screen: Rect, child: Size): Point {
  return {
    x: placeAxis(main.x, main.width, screen.x, screen.width, child.width),
    y: placeAxis(main.y, main.height, screen.y, screen.height, child.height),
  };
}

/** The fields of the main window's state (as the window state reports it) the placement reads. */
export interface MainPlacementState {
  x: number;
  y: number;
  outer: { width: number; height: number };
  screen: { width: number; height: number };
  local: { x: number; y: number };
}

/** The main window's frame (its outer footprint: `x`, `y`, `outer`) and its screen's frame (the
 *  screen `getState` reports, whose origin is `x - local.x`, `y - local.y`). Null when a number
 *  isn't finite, or a size isn't positive: nothing to place by. */
export function mainFrames(state: MainPlacementState): { main: Rect; screen: Rect } | null {
  const nums = [state.x, state.y, state.outer.width, state.outer.height, state.screen.width, state.screen.height, state.local.x, state.local.y];
  if (!nums.every(Number.isFinite)) return null;
  if (state.outer.width <= 0 || state.outer.height <= 0 || state.screen.width <= 0 || state.screen.height <= 0) return null;
  return {
    main: { x: state.x, y: state.y, width: state.outer.width, height: state.outer.height },
    screen: { x: state.x - state.local.x, y: state.y - state.local.y, width: state.screen.width, height: state.screen.height },
  };
}

/** Where a child window of `size` (`'WxH'`) opens, for the main window's state: `childPosition` over
 *  `mainFrames`. The child's footprint is its fixed size (its outer size isn't known before it opens).
 *  Null when the state or the size gives nothing to place by. */
export function placeOnMain(state: MainPlacementState, size: string): Point | null {
  const frames = mainFrames(state);
  const child = parseSize(size);
  if (frames === null || child === null) return null;
  return childPosition(frames.main, frames.screen, child);
}

// ---- the mini window ----
// Mini mode's compact view of the board: the Andon UI's mini view in a window of its own, shown in
// place of the hidden main window. It is transparent and frameless with no window controls, a
// non-activating panel (so it is kept out of the Window menu's window list and ⌘` cycling), and,
// once open, at the `floating` level (above normal windows) on every Space, fullscreen apps
// included, never click-through. Its width is resized by hand within 240–640 points (the height
// follows the page's content, up to a cap from its display). Its place and its width are remembered
// per display (the desk widget's places, so they carry over); the first time, it opens 332 points
// wide in the top-right corner of the main window's display.

/** The mini window's id: Tiny's api meta names it, and only calls from it are answered (widget.ts). */
export const MINI_WINDOW_ID = 'mini';
export const MINI_TITLE = 'Andon Mini';
/** The width it opens at the first time on a display (no width remembered there). The width is
 *  resized by hand (Tiny's native edge grips) within these bounds; the page reports its own width,
 *  clamped to them, with its content height (`fitWidget`), and the window is set to exactly that. */
export const WIDGET_WIDTH = 332;
export const WIDGET_MIN_WIDTH = 240;
export const WIDGET_MAX_WIDTH = 640;
/** The height follows the page's content, between these bounds (and the display's cap: `widgetHeightCap`). */
export const WIDGET_MIN_HEIGHT = 48;
export const WIDGET_MAX_HEIGHT = 720;
/** The height it opens at, before its page reports its own: the nearly empty glass panel. */
export const WIDGET_OPEN_HEIGHT = 64;
/** The size it opens at the first time on a display. */
export const WIDGET_SIZE = `${WIDGET_WIDTH}x${WIDGET_OPEN_HEIGHT}`;
/** The query that tells the page it is the mini view (in the Mac app). */
export const MINI_QUERY = '?shell=mac&view=mini';
/** The store key holding where the mini view sits on each display (the desk widget's key, kept so
 *  the places it remembered carry over). */
export const WIDGET_PLACES_KEY = 'deskWidgetPlaces';
/** The first placement's gap from its display's top-right corner (below the menu bar), in points. */
export const WIDGET_MARGIN = 20;

/** The mini page: the same index.html the service serves at `/`, in its mini view. */
export const miniUrl = (port: number): string => `${serviceUrl(port)}/${MINI_QUERY}`;

/** The mini window's options: what `miniWindow` returns. */
export interface MiniWindowOptions {
  page: string;
  title: string;
  size: string;
  chrome: { frame: false; windowControls: []; transparent: true; vibrancy: false; panel: true; acceptsFirstMouse: true };
  /** The top-left, from `widgetPlacement`: an explicit position beats the one Tiny remembers. */
  x?: number;
  y?: number;
}

/** How the mini window opens, at `width` (its display's remembered width; 332 the first time) and
 *  the nearly empty panel's height: frameless and transparent with no window controls, so only the
 *  page's glass shows (resizable, so Tiny's native edge grips resize its width); a non-activating panel (open-time only in Tiny), which keeps it out of the
 *  Window menu's window list and ⌘` cycling; the first click reaches the page (a pill or the glass);
 *  not a child of the main window (it stays up while the board is hidden). */
export const miniWindow = (port: number, at: Point | null = null, width: number = WIDGET_WIDTH): MiniWindowOptions => {
  const base: MiniWindowOptions = {
    page: miniUrl(port),
    title: MINI_TITLE,
    size: `${widgetWidth(width) ?? WIDGET_WIDTH}x${WIDGET_OPEN_HEIGHT}`,
    chrome: { frame: false, windowControls: [], transparent: true, vibrancy: false, panel: true, acceptsFirstMouse: true },
  };
  return at === null ? base : { ...base, x: at.x, y: at.y };
};

/** What the mini window is set to right after it opens: the `floating` level (above normal windows),
 *  on every Space (fullscreen apps' too), and never click-through, so it always takes the mouse. */
export interface MiniBehavior {
  level: 'floating';
  allSpaces: true;
  clickThrough: false;
}
export const MINI_BEHAVIOR: Readonly<MiniBehavior> = { level: 'floating', allSpaces: true, clickThrough: false };

/** A display, as the placement reads it: its stable id, whether it is the main display, its frame,
 *  and its visible frame (minus the menu bar and the Dock), in Tiny's top-left screen coordinates. */
export interface WidgetScreen extends Rect {
  uid: string;
  primary: boolean;
  visible: Rect;
}

/** The whole width within the mini view's bounds, for a finite number (rounded, then clamped);
 *  null for anything else. */
export function widgetWidth(v: unknown): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  return Math.min(WIDGET_MAX_WIDTH, Math.max(WIDGET_MIN_WIDTH, Math.round(v)));
}

/** The tallest the mini window gets on a display: the smaller of `WIDGET_MAX_HEIGHT` and the
 *  display's visible height minus twice `WIDGET_MARGIN`, never below `WIDGET_MIN_HEIGHT`, in whole
 *  points. No usable visible frame: `WIDGET_MAX_HEIGHT`. */
export function widgetHeightCap(visible: Rect | null): number {
  if (visible === null || !usable(visible)) return WIDGET_MAX_HEIGHT;
  return Math.max(WIDGET_MIN_HEIGHT, Math.min(WIDGET_MAX_HEIGHT, Math.floor(visible.height - 2 * WIDGET_MARGIN)));
}

/** Where the mini view was on a display: its top-left relative to the display's frame, and its
 *  width there (absent: none remembered, it opens at `WIDGET_WIDTH`). */
export interface Spot extends Point {
  width?: number;
}

/** Where the mini view was left: on each display (by its uid), its top-left relative to that display's
 *  frame and its width there, and the display it was on last. */
export interface WidgetPlaces {
  last: string | null;
  spots: Record<string, Spot>;
}

export const NO_PLACES: Readonly<WidgetPlaces> = { last: null, spots: {} };
/** At most this many displays are remembered; the oldest entries give way. */
export const MAX_PLACES = 16;

const finitePoint = (v: unknown): Point | null => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const x: unknown = Reflect.get(v, 'x');
  const y: unknown = Reflect.get(v, 'y');
  return typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y) ? { x: Math.round(x), y: Math.round(y) } : null;
};

/** A spot: the point, with the width when there is a usable one. */
const spotOf = (p: Point, width: number | null): Spot => (width === null ? p : { ...p, width });

/** The stored places, narrowed: a malformed store (or none) is no places; a malformed entry is
 *  dropped. A spot's width is kept whole within the bounds (clamped), or dropped when it isn't a
 *  finite number (the spot keeps its place); a spot stored before widths were remembered has none. */
export function storedPlaces(v: unknown): WidgetPlaces {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return { last: null, spots: {} };
  const last: unknown = Reflect.get(v, 'last');
  const raw: unknown = Reflect.get(v, 'spots');
  const kept: Array<[string, Spot]> = [];
  if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
    for (const [uid, spot] of Object.entries(raw)) {
      const p = finitePoint(spot);
      if (uid === '' || p === null || typeof spot !== 'object' || spot === null) continue;
      kept.push([uid, spotOf(p, widgetWidth(Reflect.get(spot, 'width')))]);
    }
  }
  // own data properties only (a uid such as `__proto__` stays an ordinary key)
  return { last: typeof last === 'string' && last !== '' ? last : null, spots: Object.fromEntries(kept.slice(-MAX_PLACES)) };
}

/** The places after the mini view was seen at `local` (relative to its display's frame) on display
 *  `uid`, `width` wide (whole, within the bounds). No usable width: the width remembered there, if any. */
export function rememberPlace(places: WidgetPlaces, uid: string, local: Point, width: number | null = null): WidgetPlaces {
  const p = finitePoint(local);
  if (uid === '' || p === null) return places;
  const was = Object.hasOwn(places.spots, uid) ? places.spots[uid]?.width : undefined;
  const w = widgetWidth(width) ?? was ?? null;
  const kept: Array<[string, Spot]> = [...Object.entries(places.spots).filter(([k]) => k !== uid), [uid, spotOf(p, w)]];
  return { last: uid, spots: Object.fromEntries(kept.slice(-MAX_PLACES)) }; // the newest last; the oldest give way
}

/** One axis: `at`, clamped so `[at, at + len]` stays inside `[lo, lo + span]`, in whole points;
 *  longer than the span: the span's start. */
function clampAxis(at: number, len: number, lo: number, span: number): number {
  const min = Math.ceil(lo);
  const max = Math.floor(lo + span - len);
  if (max < min) return min;
  return Math.min(Math.max(Math.round(at), min), max);
}

const usable = (r: Rect): boolean => [r.x, r.y, r.width, r.height].every(Number.isFinite) && r.width > 0 && r.height > 0;

/** Where the mini window opens: its top-left and its width. */
export interface WidgetPlacement extends Point {
  width: number;
}

/**
 * Where the mini view opens, `height` tall: on the display it was left on last (when that display is
 * connected), else `home` (the uid of the display the main window is on, when connected), else the
 * main display. On that display, at the width remembered there (`WIDGET_WIDTH` when none), and at its
 * remembered spot when there is one, kept inside the display's visible frame at that width; else in
 * the visible frame's top-right corner, `WIDGET_MARGIN` in from its edges. Null when no display gives
 * a usable frame: the window opens where Tiny puts it.
 */
export function widgetPlacement(screens: readonly WidgetScreen[], places: WidgetPlaces, height: number, home: string | null = null): WidgetPlacement | null {
  const ok = screens.filter((s) => usable(s) && usable(s.visible));
  const lastOn = places.last === null ? undefined : ok.find((s) => s.uid === places.last);
  const homeOn = home === null ? undefined : ok.find((s) => s.uid === home);
  const screen = lastOn ?? homeOn ?? ok.find((s) => s.primary) ?? ok[0];
  if (screen === undefined) return null;
  const v = screen.visible;
  const spot = Object.hasOwn(places.spots, screen.uid) ? places.spots[screen.uid] : undefined;
  const width = widgetWidth(spot?.width) ?? WIDGET_WIDTH;
  if (spot !== undefined) {
    return { x: clampAxis(screen.x + spot.x, width, v.x, v.width), y: clampAxis(screen.y + spot.y, height, v.y, v.height), width };
  }
  return { x: clampAxis(v.x + v.width - width - WIDGET_MARGIN, width, v.x, v.width), y: clampAxis(v.y + WIDGET_MARGIN, height, v.y, v.height), width };
}
