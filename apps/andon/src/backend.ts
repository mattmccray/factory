// The Tiny JS backend adapter: the only file that touches Tiny or txiki.js. It wires the Mac app's
// runtime-neutral logic (app.ts, autostart.ts, appmenu.ts) to Tiny's `app.tray`, `app.icon`,
// `app.badge`, `app.notify`, `app.menu`, `app.store`, `app.push`, `app.shell`, `app.clipboard`,
// `app.thumbnail` (the Open in apps' icons), `app.reload` (the no-service page: see noservice.ts), the
// `app.win.open` and `app.windows` (the Settings, About, and Ribbon windows), `app.screens` and
// `app.foregroundScreen` (the Ribbon's display), the `onTray`, `onMenu`, `onNavigate`, `onSystem`, and
// `onContextMenu` hooks, and the fifteen custom `api` methods, and to
// txiki's `tjs.spawn`, `tjs.stat`, and `tjs.remove` (for curl: see curl.ts, for a project's
// right-click menu: see projectmenu.ts, for a job's: see jobmenu.ts, for the T3 Code hand-off:
// see handoff.ts, and for starting work in T3 Code: see startwork.ts). `bun run
// andon:build` bundles it into build/backend.js, the plain-JS entry tinyjs.json names.
// The windows' pages (the service-served UI) get no Tiny API but the two calls the drag regions make
// (`win.startDrag`, `win.zoom`), the events this adapter pushes (`event.statusbar`, `event.merged`,
// `event.whatsnew` for Help → What's New, the View menu's `event.needsme`, `event.settled`,
// `event.sidebar`, and `event.inspector`, and `event.startwork` for File → New Exploration… and a
// project's right-click New Exploration… and Run Next: a request the page checks, never a command),
// `projectMenu`, which takes a project id (or null) and nothing else, the Settings window's
// `getSettings` and `setSetting` (see settings.ts), which answer only when Tiny's api meta names the
// Settings window, and `handOff` (see handoff.ts), which takes a project id, a job id, an action, and
// a note, and answers only when the meta names the main window, and `jobMenu` (see jobmenu.ts),
// which takes a project id and a job id and nothing else, and answers only when the meta names the
// main window or the Ribbon window, and `setViewState` (the main window's
// page reporting its Needs Me, sidebar, and inspector booleans, answered only for the main window),
// the About window's `getAbout` (see about.ts), which answers only when the meta names the
// About window, and `startWork` (see startwork.ts), which takes a project id, an action, and a slug,
// a free-text line's title, or an idea, and answers only when the meta names the main window, and
// the About window's `closeAbout` (Escape), which takes no params and closes only the About window
// when the meta names it, and `epicMenu` (see epicmenu.ts), which takes a project id and an epic
// slug and nothing else, and answers only when the meta names the main window or the Ribbon window,
// and the Ribbon page's `openJob`, `showAndon`, `fitRibbon`, `openThread`, and `openProject` (see
// ribbon.ts), which answer only when the meta names the Ribbon window: tinyjs.json's `api` gate
// denies the rest. The Ribbon (brief andon-ribbon-window) is one remembered toggle, independent of
// the main window: turning it on opens the Ribbon window (appmenu.ts `ribbonWindow`) on one display,
// turning it off closes it, and neither ever shows, hides, or moves the main window. The Window
// menu's and the tray menu's Ribbon items show it, kept in step. For a pill's click the Mac app
// pushes the job to select to the main window's page (`event.openjob`), and for a project's name the
// project (`event.openproject`), each a request the page checks; the Ribbon page gets its settings
// and the width it may use (`event.ribbon`). The `onSystem('screens')` hook follows displays
// plugged, unplugged, and rearranged.
/// <reference path="../types/tiny.d.ts" />
/// <reference path="../types/tjs.d.ts" />
import { QUIT_ID, SHOW_ID, trayNotice, withRibbon } from './badge';
import type { TraySpec } from './badge';
import { serviceUrl, DEFAULT_PORT, INSTALL_NOTICE, pageUrl, probeService, resolvePort, waitForService } from './autostart';
import { curlArgv, responseFromCurl } from './curl';
import { getJson, reason as errorReason } from './http';
import type { Http } from './http';
import { boardPath } from './follow';
import { EPIC_NOT_ON_BOARD, EPIC_NO_SESSION, boardEpic, epicCopyFailureText, epicMenuItems, epicMenuRequest, epicOpenFailureText, epicSession, isEpicItemId, parseEpicItemId } from './epicmenu';
import { NOT_ON_BOARD, NO_SESSION, boardJob, copyFailureText, isJobItemId, jobMenuItems, jobMenuRequest, jobSession, openFailureText, parseJobItemId, threadLink } from './jobmenu';
import type { DockLook } from './lantern';
import { startApp } from './app';
import { noServicePage, windowLoad } from './noservice';
import type { App } from './app';
import { bringBackAction, oneAtATime, trayClickAction } from './trayclick';
import {
  OPEN_JOB_EVENT,
  OPEN_PROJECT_EVENT,
  RIBBON_BEHAVIOR,
  RIBBON_DISPLAY_KEY,
  RIBBON_ID,
  RIBBON_ON_KEY,
  RIBBON_WINDOW_ID,
  ribbonWindow,
  storedOn,
  ABOUT_SIZE,
  ABOUT_TITLE,
  ABOUT_WINDOW_ID,
  DEFAULT_VIEW,
  closeWindowStep,
  MERGED_EVENT,
  MERGED_ID,
  MERGED_KEY,
  SETTINGS_SIZE,
  SETTINGS_TITLE,
  SETTINGS_WINDOW_ID,
  STATUS_BAR_EVENT,
  STATUS_BAR_ID,
  STATUS_BAR_KEY,
  START_WORK_EVENT,
  WHATS_NEW_EVENT,
  aboutWindow,
  appMenu,
  menuAction,
  mergedLabel,
  mergedPayload,
  pageEventPayload,
  parseSize,
  placeOnMain,
  settingsWindow,
  statusBarLabel,
  statusBarPayload,
  storedHidden,
  viewLabelUpdates,
  whatsNewPayload,
} from './appmenu';
import type { AboutWindowOptions, Point, RibbonWindowOptions, SettingsWindowOptions, ViewState } from './appmenu';
import { aboutAnswer, fromAboutWindow, noParams } from './about';
import {
  RIBBON_EMPTY_SIZE,
  RIBBON_EVENT,
  fitRequest,
  fromRibbonWindow,
  emptiesRibbon,
  isRibbonItemId,
  openJobPayload,
  openJobRequest,
  openProjectPayload,
  openProjectRequest,
  parseRibbonItemId,
  ribbonDisplay,
  ribbonMenuItems,
  ribbonPlacement,
  ribbonPush,
  ribbonWidth,
  storedDisplay,
  usableScreen,
} from './ribbon';
import type { FitRequest, OpenJobRequest, RibbonScreen } from './ribbon';
import type { About } from './about';
import {
  DEFAULT_HANDOFF_MODE,
  DEFAULT_RIBBON_ALIGN,
  DEFAULT_RIBBON_EDGE,
  DEFAULT_RIBBON_STYLE,
  RIBBON_ALIGN_KEY,
  RIBBON_EDGE_KEY,
  RIBBON_STYLE_KEY,
  T3_HANDOFF_KEY,
  fromSettingsWindow,
  settingChange,
  settingsSnapshot,
  storedMode,
  storedRibbonAlign,
  storedRibbonEdge,
  storedRibbonStyle,
  viewStateParams,
} from './settings';
import type { HandoffMode, RibbonLook, SettingChange, Settings } from './settings';
import { draftFailureText, draftLink, draftTarget, fromMainWindow, handoffRequest, machineLabel, sendArgv, sendFailureText } from './handoff';
import type { HandoffOutcome } from './handoff';
import { backlogPath, needsBacklog, startArgv, startShape, startWorkFrom } from './startwork';
import { APP_NAMES, BUNDLE_IDS, GHOSTTY_APP, OPEN_IN_APPS, VSCODE_APP, appFallbacks, exitReason, failureText, mdfindHit, mdfindQuery, menuProject, menuRequest, projectMenuItems, resolveAction, t3Candidates } from './projectmenu';
import type { AppIcons, Availability, MenuProject, OpenInApp, ProjectAction } from './projectmenu';
import { isRemote } from './state';
import type { AppRepository } from './state';

// ---- the Tiny this adapter uses ----
// Tiny's and txiki's own declarations (vendored unedited from Tiny's template; `tinyjs
// update-project` refreshes them) type the `tjs` global and the `app` Tiny passes in. MacApp
// picks the members the Mac app calls, so its whole dependence on Tiny is listed here, in one place,
// and the test fakes stay small.

/** The fields of a window's state the tray click, the bring-back step, Close Window, and the
 *  placement of About and Settings (the main window's frame and screen: `placeOnMain`) read. */
export type MacWinState = Pick<TinyWinState, 'minimized' | 'fullscreen' | 'allSpaces' | 'visible' | 'focused' | 'x' | 'y' | 'width' | 'height' | 'outer' | 'screen' | 'local' | 'screenId'>;
/** The window ops the adapter calls. `getState` resolves null when there is no state to give. */
export type MacWindow = Pick<TinyWindowHandle, 'show' | 'restore' | 'setAllSpaces' | 'eval' | 'minimize' | 'zoom' | 'setResizable' | 'setSize' | 'setPosition' | 'setMinSize' | 'close' | 'hide' | 'setLevel' | 'setClickThrough' | 'push'> & {
  getState(): Promise<MacWinState | null>;
};
/** The backend `app` object Tiny passes to `init` and the hooks, narrowed to what the Mac app uses.
 *  `icon('')` resets the Dock icon to the bundle icon, `badge('')` clears the badge, and `done`
 *  settles when the launcher closes (⌘Q, or the app menu's Quit). */
export type MacApp = Pick<TinyApp, 'icon' | 'badge' | 'notify' | 'setHideOnClose' | 'quit' | 'push' | 'windows' | 'thumbnail' | 'reload'> &
  Partial<Pick<TinyApp, 'done'>> & {
    tray: Pick<TinyApp['tray'], 'set'>;
    menu: Pick<TinyApp['menu'], 'set' | 'update' | 'setContext'>;
    store: Pick<TinyApp['store'], 'get' | 'set'>;
    shell: Pick<TinyApp['shell'], 'open' | 'reveal'>;
    clipboard: Pick<TinyApp['clipboard'], 'write'>;
    win: Pick<TinyApp['win'], 'open'>;
    window(id: string): MacWindow;
    /** Every display (the Ribbon's): the fields ribbon.ts reads, plus the session id. */
    screens(): Promise<MacScreen[]>;
    /** The display of the focused window of any app (the Ribbon's display when it is turned on), or null. */
    foregroundScreen(): Promise<MacScreen | null>;
  };
/** A display, as the Ribbon reads it (ribbon.ts `RibbonScreen`), plus Tiny's session id. */
export type MacScreen = RibbonScreen & Pick<TinyScreen, 'id'>;
/** The fields of a navigation event `onNavigate` reads. */
export type MacNavEvent = Pick<TinyNavEvent, 'window' | 'kind' | 'isMainFrame'>;
/** What the adapter hands `app.tray.set`. */
export type MacTraySpec = Parameters<MacApp['tray']['set']>[0];

/** Compile-time proof that the app Tiny passes in is a MacApp. */
type Holds<T extends true> = T;
type TinyAppIsMacApp = Holds<TinyApp extends MacApp ? true : false>;
/** Compile-time proof that the Settings window's options are options Tiny's `win.open` takes. */
type SettingsOptionsOpen = Holds<SettingsWindowOptions extends TinyOpenWindowOptions ? true : false>;
/** Compile-time proof that the About window's options are options Tiny's `win.open` takes. */
type AboutOptionsOpen = Holds<AboutWindowOptions extends TinyOpenWindowOptions ? true : false>;
/** Compile-time proof that the Ribbon window's options are options Tiny's `win.open` takes. */
type RibbonOptionsOpen = Holds<RibbonWindowOptions extends TinyOpenWindowOptions ? true : false>;
/** Compile-time proof that Tiny's screens are the screens the Ribbon's placement reads. */
type ScreensAreRibbonScreens = Holds<TinyScreen extends MacScreen ? true : false>;

// Fixed at build time by build.ts (`Bun.build` `define`): the repo the lantern images are read from.
declare const __ANDON_REPO__: string;
// Fixed at build time by build.ts, too: the Mac app's version (apps/andon/package.json `version`).
declare const __ANDON_VERSION__: string;

// ---- the lantern images ----
// By absolute path under the repo: Tiny doesn't ship `assets/` as runtime data, and the repo path
// is fixed at build time, so it works in `tinyjs dev`
// and in a built app alike.

export const assetPath = (repo: string, file: string): string => `${repo.replace(/\/+$/, '')}/apps/andon/assets/${file}`;

/** The Dock icon for a look: '' (the bundle's unlit icon.png) for idle, else the lit lantern. */
export const dockIcon = (repo: string, look: DockLook): string =>
  look === 'idle' ? '' : assetPath(repo, look === 'running' ? 'dock-running.png' : 'dock-escalated.png');

/** The tray lantern: outlined when no jobs are running, filled when they are. */
export const trayIcon = (repo: string, running: boolean): string => assetPath(repo, running ? 'tray-running.png' : 'tray-idle.png');

export function setDock(app: MacApp, repo: string, look: DockLook): void {
  if (!app.icon(dockIcon(repo, look))) console.log(`andon: could not set the ${look} Dock icon`);
}

/** Sets the tray: the spec, with its menu showing whether the Ribbon is on, and the lantern. The
 *  last one set is kept, so turning the Ribbon on or off can set it again with the new checkmark. */
export const setTray = (app: MacApp, repo: string, spec: TraySpec, running: boolean): void => {
  lastTray = { repo, spec, running };
  app.tray.set({ ...withRibbon(spec, ribbonOn), icon: trayIcon(repo, running), template: true });
};

/** No board to show (the service hasn't answered yet, or isn't installed): the idle look, no badge, and the notice. */
function showNotice(app: MacApp, repo: string, text: string): void {
  setTray(app, repo, trayNotice(text), false);
  setDock(app, repo, 'idle');
  app.badge('');
}

// ---- host pieces ----

function curlHttp(base: string): Http {
  return async (path) => {
    const p = tjs.spawn(curlArgv(base + path), { stdin: 'ignore', stdout: 'pipe', stderr: 'ignore' });
    const stdout = p.stdout;
    let done = false;
    const kill = (): void => {
      if (done) return;
      done = true;
      try {
        p.kill('SIGTERM');
      } catch {
        // already gone
      }
    };
    void p.wait().then(() => {
      done = true;
    });
    if (stdout === null) {
      kill();
      throw new Error('curl gave no output stream');
    }
    return responseFromCurl(stdout, kill);
  };
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Loads the no-service page into the main window in place of the page that failed. Settles either
 *  way: a failed load is logged, and the board still loads once the service answers. */
async function showNoServicePage(app: MacApp): Promise<void> {
  try {
    await app.reload(noServicePage());
  } catch (err) {
    console.log(`andon: could not show the no-service page (${String(err)})`);
  }
}

/** The script that reloads the main window onto the service's page, in Mac-app mode. */
export const reloadScript = (port: number): string => `location.replace(${JSON.stringify(pageUrl(port))})`;

// ---- lifecycle ----

let andon: App | null = null;
let quitting = false;
/** Bumped by every init, so a probe loop from an earlier lifecycle stops. */
let lifecycle = 0;
/** The service's port, as init resolved it: the Settings window loads its page from there. */
let servicePort = DEFAULT_PORT;
/** The service's GET, as init built it: the job menu fetches a project's board through it. */
let serviceHttp: Http | null = null;

// ---- the status bar and Merged column choices, and the page's view state ----
// Both choices are read from the store once at init; every change (a View menu toggle, ⌘/, or the
// Settings window) goes through setStatusBar or setMerged, which writes it back, relabels the View
// menu, and pushes its event to every window. The main window's page only listens (after its main
// frame loads and after every change); the Settings window also asks for them (getSettings).
// The page's view state (Needs Me, the sidebar, the inspector) is the page's own: the View menu's
// items only push an event asking the page to act, and the page reports its state back
// (setViewState), which relabels those three items. It is not stored.

let statusBarHidden = false;
let mergedHidden = false;
let view: ViewState = { ...DEFAULT_VIEW };
/** The Ribbon is on: read at init with the two choices, and changed only through setRibbon. */
let ribbonOn = false;
/** The Ribbon's style, alignment, and edge: read at init, changed only through setRibbonLook. */
let look: RibbonLook = { ribbonStyle: DEFAULT_RIBBON_STYLE, ribbonAlign: DEFAULT_RIBBON_ALIGN, ribbonEdge: DEFAULT_RIBBON_EDGE };
/** The uid of the display the Ribbon belongs on (stored); null until one is chosen. */
let ribbonUid: string | null = null;
/** The last tray set (setTray), so turning the Ribbon on or off can check its item in the tray menu. */
let lastTray: { repo: string; spec: TraySpec; running: boolean } | null = null;
/** Settles once init has read the stored choices and set the menu bar. */
let statusBarRead: Promise<void> = Promise.resolve();

/** A stored hidden choice: exactly `true` is hidden; a store that fails reads as shown. */
async function readHidden(app: MacApp, key: string, what: string): Promise<boolean> {
  try {
    return storedHidden(await app.store.get(key));
  } catch (err) {
    console.log(`andon: could not read the ${what} choice (${String(err)}); showing it`);
    return false;
  }
}

/** A stored value, or undefined when the store fails (logged): the caller's default applies. */
async function readStored(app: MacApp, key: string, what: string): Promise<unknown> {
  try {
    return await app.store.get(key);
  } catch (err) {
    console.log(`andon: could not read the ${what} (${String(err)}); using the default`);
    return undefined;
  }
}

async function readStatusBar(app: MacApp, mine: number): Promise<void> {
  const [bar, merged, on, style, align, edge, display] = await Promise.all([
    readHidden(app, STATUS_BAR_KEY, 'status bar'),
    readHidden(app, MERGED_KEY, 'Merged column'),
    readStored(app, RIBBON_ON_KEY, 'Ribbon choice'),
    readStored(app, RIBBON_STYLE_KEY, 'Ribbon style'),
    readStored(app, RIBBON_ALIGN_KEY, 'Ribbon alignment'),
    readStored(app, RIBBON_EDGE_KEY, 'Ribbon edge'),
    readStored(app, RIBBON_DISPLAY_KEY, 'Ribbon display'),
  ]);
  statusBarHidden = bar;
  mergedHidden = merged;
  look = { ribbonStyle: storedRibbonStyle(style), ribbonAlign: storedRibbonAlign(align), ribbonEdge: storedRibbonEdge(edge) };
  ribbonUid = storedDisplay(display);
  // A launch with the Ribbon on: its window opens once the service answers. The old mini mode's
  // stored value is never read: the main window opens as it always does.
  ribbonOn = storedOn(on) && mine === lifecycle && !quitting;
  app.menu.set(appMenu({ statusBarHidden, mergedHidden, ribbon: ribbonOn, view }));
  if (!ribbonOn) return;
  if (lastTray !== null) setTray(app, lastTray.repo, lastTray.spec, lastTray.running); // check its tray item
  void syncRibbon(app);
}

const pushStatusBar = (app: MacApp): void => app.push(STATUS_BAR_EVENT, statusBarPayload(statusBarHidden));

/** The one path for a status bar change: the state, the store, the View menu label, and the push to
 *  every window. Setting the value it already holds changes nothing. */
async function setStatusBar(app: MacApp, hidden: boolean): Promise<void> {
  await statusBarRead;
  if (hidden === statusBarHidden) return;
  statusBarHidden = hidden;
  const saved = app.store.set(STATUS_BAR_KEY, hidden);
  app.menu.update(STATUS_BAR_ID, { label: statusBarLabel(hidden) });
  pushStatusBar(app);
  if (!(await saved)) console.log('andon: could not save the status bar choice');
}

async function toggleStatusBar(app: MacApp): Promise<void> {
  await statusBarRead;
  return setStatusBar(app, !statusBarHidden);
}

const pushMerged = (app: MacApp): void => app.push(MERGED_EVENT, mergedPayload(mergedHidden));

/** The one path for a Merged column change, as setStatusBar is for the status bar. */
async function setMerged(app: MacApp, hidden: boolean): Promise<void> {
  await statusBarRead;
  if (hidden === mergedHidden) return;
  mergedHidden = hidden;
  const saved = app.store.set(MERGED_KEY, hidden);
  app.menu.update(MERGED_ID, { label: mergedLabel(hidden) });
  pushMerged(app);
  if (!(await saved)) console.log('andon: could not save the Merged column choice');
}

async function toggleMerged(app: MacApp): Promise<void> {
  await statusBarRead;
  return setMerged(app, !mergedHidden);
}

// ---- the Ribbon (brief andon-ribbon-window) ----
// One remembered toggle, on or off (`ribbonOn`), from the Window menu (⇧⌘R), the tray menu, and the
// Ribbon menu's Turn Off Ribbon, and independent of the main window: turning it on or off never
// shows, hides, moves, or resizes the main window. On opens the Ribbon window (once the service
// answers: its page is the service's) on its display, hidden until its page's first fit
// (`fitRibbon`) shows it, once; after that it is never hidden or shown again, only sized (1×1 and
// click-through while it has nothing to show); off closes it. The display is the one with the frontmost window when the Ribbon is
// turned on (`foregroundScreen()`), remembered by uid; while it is disconnected the Ribbon is on the
// main display, and it goes back when it reconnects (`onSystem('screens')`). Its style, alignment,
// and edge are remembered settings (settings.ts), set from the Settings window or the Ribbon menu;
// each change, and each display change, pushes the page its settings and allowed width
// (`event.ribbon`) and re-places the window. The window is placed from its display's visible frame
// on every resize (ribbon.ts `ribbonPlacement`), so its pinned side or its midpoint stays put.

/** The service has answered in this lifecycle: the Ribbon page can load. */
let serviceUp = false;
/** Every open or close runs after the last one, so a quick on-off-on never opens two windows. */
let ribbonQueue: Promise<void> = Promise.resolve();
/** This lifecycle opened the Ribbon window and hasn't closed it. */
let ribbonShown = false;
/** The size the Ribbon window was last fit to (`RIBBON_EMPTY_SIZE` while it has nothing to show);
 *  null until its first fit after it opens (`openRibbon`), which is the only fit that shows it. */
let ribbonSize: FitRequest | null = null;
/** Whether the Ribbon window lets clicks through, as last set; null when not known (a window kept
 *  from before, or none open), so the next fit sets it. */
let ribbonClickThrough: boolean | null = null;
/** The displays, as last read; null until the first read. */
let screens: MacScreen[] | null = null;
/** The width the page is told when no display can be read. */
export const RIBBON_FALLBACK_WIDTH = 1024;

/** The displays now, read again (and kept); none when Tiny can't say. */
async function readScreens(app: MacApp): Promise<MacScreen[]> {
  try {
    screens = await app.screens();
  } catch (err) {
    console.log(`andon: could not list the displays (${String(err)})`);
    screens = screens ?? [];
  }
  return screens;
}

/** The displays as last read, or read now the first time. */
const knownScreens = async (app: MacApp): Promise<MacScreen[]> => screens ?? (await readScreens(app));

/** The display the Ribbon is on now: the stored one while connected, else the main display. */
const ribbonScreen = (list: readonly MacScreen[]): MacScreen | null => ribbonDisplay(list, ribbonUid);

/** Puts the Ribbon on the display with the frontmost window and stores its uid. No display to say
 *  (or a failure): the stored one, if any, stays. */
async function takeForeground(app: MacApp): Promise<void> {
  let s: MacScreen | null;
  try {
    s = await app.foregroundScreen();
  } catch (err) {
    console.log(`andon: could not find the frontmost display (${String(err)})`);
    return;
  }
  if (s === null || s.uid === '') return;
  await storeDisplay(app, s.uid);
}

async function storeDisplay(app: MacApp, uid: string): Promise<void> {
  ribbonUid = uid;
  if (!(await app.store.set(RIBBON_DISPLAY_KEY, uid))) console.log('andon: could not save the Ribbon display');
}

/** The one path for turning the Ribbon on or off: the state, the store, the Window menu's and the
 *  tray menu's checkmarks, the display (the frontmost one, when turned on), and the window. Setting
 *  the value it already holds changes nothing. The main window is never touched. */
async function setRibbon(app: MacApp, on: boolean): Promise<void> {
  await statusBarRead;
  if (on === ribbonOn || quitting) return;
  ribbonOn = on;
  const saved = app.store.set(RIBBON_ON_KEY, on);
  app.menu.update(RIBBON_ID, { checked: on });
  if (lastTray !== null) setTray(app, lastTray.repo, lastTray.spec, lastTray.running);
  if (on) await takeForeground(app);
  await syncRibbon(app);
  if (!(await saved)) console.log('andon: could not save the Ribbon choice');
}

/** The Ribbon item (Window menu, tray menu): turn the Ribbon on, or off. */
async function toggleRibbon(app: MacApp): Promise<void> {
  await statusBarRead;
  return setRibbon(app, !ribbonOn);
}

/** Opens or closes the Ribbon window to match the toggle (open only once the service answers), after any open or close still running. */
function syncRibbon(app: MacApp): Promise<void> {
  ribbonQueue = ribbonQueue.then(() => applyRibbon(app)).catch((err: unknown) => console.log(`andon: the Ribbon window failed (${String(err)})`));
  return ribbonQueue;
}

async function windowOpen(app: MacApp, id: string): Promise<boolean> {
  try {
    return (await app.windows()).includes(id);
  } catch (err) {
    console.log(`andon: could not list the windows (${String(err)})`);
    return false;
  }
}

async function applyRibbon(app: MacApp): Promise<void> {
  const want = ribbonOn && serviceUp && !quitting;
  if (want === ribbonShown) return;
  if (want) await openRibbon(app);
  else closeRibbon(app);
}

/** The width the page may use now: its display's visible width less the side margins. */
const allowedWidth = (screen: MacScreen | null): number => (screen === null ? RIBBON_FALLBACK_WIDTH : ribbonWidth(screen));

/** Opens the Ribbon window, hidden, on its page with the settings and the allowed width in the query
 *  (a launch with the Ribbon on and no display stored takes the frontmost one first), then sets it to
 *  the floating level, on every Space, and not click-through. An earlier lifecycle's window still
 *  open is kept, and told the settings. */
async function openRibbon(app: MacApp): Promise<void> {
  ribbonShown = true;
  ribbonSize = null;
  ribbonClickThrough = null;
  if (ribbonUid === null) await takeForeground(app);
  const screen = ribbonScreen(await readScreens(app));
  const width = allowedWidth(screen);
  if (await windowOpen(app, RIBBON_WINDOW_ID)) {
    app.push(RIBBON_EVENT, ribbonPush(look, width));
    return;
  }
  app.win.open(RIBBON_WINDOW_ID, ribbonWindow(servicePort, { style: look.ribbonStyle, align: look.ribbonAlign, edge: look.ribbonEdge, width }));
  const win = app.window(RIBBON_WINDOW_ID);
  win.setLevel(RIBBON_BEHAVIOR.level);
  win.setAllSpaces(RIBBON_BEHAVIOR.allSpaces);
  win.setClickThrough(RIBBON_BEHAVIOR.clickThrough);
  ribbonClickThrough = RIBBON_BEHAVIOR.clickThrough;
}

function closeRibbon(app: MacApp): void {
  ribbonShown = false;
  ribbonSize = null;
  ribbonClickThrough = null;
  app.window(RIBBON_WINDOW_ID).close();
}

/** Sets the Ribbon window's position for its size (1×1 when empty) on its display. Not open, not fit
 *  yet, or no display: nothing. */
function placeRibbon(app: MacApp, screen: MacScreen | null): void {
  if (!ribbonShown || ribbonSize === null || screen === null) return;
  const at = ribbonPlacement(screen, look.ribbonEdge, look.ribbonAlign, ribbonSize);
  app.window(RIBBON_WINDOW_ID).setPosition(at.x, at.y);
}

/** After a settings or display change: push the page its settings and allowed width (every window
 *  hears it: the Settings window keeps its choices in step), then re-place the window. */
async function relayout(app: MacApp): Promise<void> {
  const screen = ribbonScreen(await knownScreens(app));
  app.push(RIBBON_EVENT, ribbonPush(look, allowedWidth(screen)));
  placeRibbon(app, screen);
}

/** The one path for a Ribbon style, alignment, or edge change (the Settings window or the Ribbon
 *  menu): the state, the store, the push, and the window's place. The value it already holds changes nothing. */
async function setRibbonLook(app: MacApp, change: Extract<SettingChange, { key: 'ribbonStyle' | 'ribbonAlign' | 'ribbonEdge' }>): Promise<void> {
  await statusBarRead;
  if (look[change.key] === change.value) return;
  switch (change.key) {
    case 'ribbonStyle':
      look = { ...look, ribbonStyle: change.value };
      break;
    case 'ribbonAlign':
      look = { ...look, ribbonAlign: change.value };
      break;
    case 'ribbonEdge':
      look = { ...look, ribbonEdge: change.value };
      break;
  }
  const saved = app.store.set(change.key, change.value);
  await relayout(app);
  if (!(await saved)) console.log(`andon: could not save the ${change.key} choice`);
}

/** Move to display: a connected display's uid becomes the Ribbon's (stored), and it moves there. */
async function moveRibbon(app: MacApp, uid: string): Promise<void> {
  await statusBarRead;
  const list = await readScreens(app);
  if (!list.some((s) => usableScreen(s) && s.uid === uid)) return;
  await storeDisplay(app, uid);
  await relayout(app);
}

/**
 * The Ribbon page asks for its window's size: answered only for the Ribbon window (while it is
 * open) and only for a whole width and height (`fitRequest`). `{ width: 0, height: 0 }` empties the
 * window: click-through on, then 1×1 (`RIBBON_EMPTY_SIZE`), placed as usual; it is never hidden.
 * Any other size turns click-through off when it was on, then sets the size and places the window
 * for it on its display (`ribbonPlacement`). It is shown (without taking focus) only on its first
 * fit after its window opens (`openRibbon`: turned on, on again, or relaunched through `init`),
 * empty or not, which is exactly while `ribbonSize` is null. No later fit calls `show` or `hide`:
 * in Tiny JS `show` un-hides Andon and orders the panel front, pulling focus from the app in use
 * (briefs ribbon-no-focus-steal and ribbon-quiet-peers). False, with nothing done, for anything else.
 */
export async function fitRibbon(params: unknown, app: MacApp, meta: unknown): Promise<boolean> {
  if (!fromRibbonWindow(meta)) return false;
  const req = fitRequest(params);
  if (req === null || !ribbonShown) return false;
  const win = app.window(RIBBON_WINDOW_ID);
  const empty = emptiesRibbon(req);
  const size = empty ? RIBBON_EMPTY_SIZE : req;
  const screen = ribbonScreen(await knownScreens(app));
  if (!ribbonShown) return true; // closed while the displays were read
  const first = ribbonSize === null;
  if (ribbonClickThrough !== empty) {
    win.setClickThrough(empty);
    ribbonClickThrough = empty;
  }
  ribbonSize = { width: size.width, height: size.height };
  win.setSize(size.width, size.height);
  placeRibbon(app, screen);
  if (first) win.show({ activate: false });
  return true;
}

/** The main window, for anything on the Ribbon that shows it: restored when minimized (as
 *  `bringBackAction` says), then shown, which opens it when closed or hidden and brings it forward
 *  when shown. Never hidden, moved, or resized. */
async function bringForwardMain(app: MacApp): Promise<void> {
  const main = app.window('main');
  let state: MacWinState | null;
  try {
    state = await main.getState();
  } catch (err) {
    console.log(`andon: window state unavailable (${String(err)}); showing the window as is`);
    state = null;
  }
  const action = bringBackAction(state);
  try {
    if (action.restore) main.restore();
    main.show(); // opens a hidden (closed) window; brings a shown one forward
  } catch (err) {
    console.log(`andon: could not bring the main window forward (${String(err)})`);
  }
}

/** The main window on a job: shown, then asked to select it. */
async function showJob(app: MacApp, req: OpenJobRequest): Promise<void> {
  await bringForwardMain(app);
  app.window('main').push(OPEN_JOB_EVENT, openJobPayload(req));
}

/** A pill's click on the Ribbon: answered only for the Ribbon window and only for exactly a
 *  well-formed project id and job id. Shows the main window, then asks its page to select the job.
 *  False, with nothing done, for anything else. */
export async function openJob(params: unknown, app: MacApp, meta: unknown): Promise<boolean> {
  if (!fromRibbonWindow(meta)) return false;
  const req = openJobRequest(params);
  if (req === null) return false;
  await showJob(app, req);
  return true;
}

/** A double-click on the Ribbon's empty glass: answered only for the Ribbon window, with no params
 *  (none, null, or the Tiny bridge's `{}`: see `noParams`); shows the main window. False, with
 *  nothing done, for anything else. */
export async function showAndon(params: unknown, app: MacApp, meta: unknown): Promise<boolean> {
  if (!fromRibbonWindow(meta)) return false;
  if (!noParams(params)) return false;
  await bringForwardMain(app);
  return true;
}

/** A project's name on the Ribbon: answered only for the Ribbon window and only for exactly a
 *  well-formed project id. Shows the main window, then asks its page to select the project
 *  (`event.openproject`). False, with nothing done, for anything else. */
export async function openProject(params: unknown, app: MacApp, meta: unknown): Promise<boolean> {
  if (!fromRibbonWindow(meta)) return false;
  const req = openProjectRequest(params);
  if (req === null) return false;
  await bringForwardMain(app);
  app.window('main').push(OPEN_PROJECT_EVENT, openProjectPayload(req));
  return true;
}

/**
 * A needs-you chip's click: answered only for the Ribbon window and only for exactly a well-formed
 * project id and job id. The job's T3 Code thread is found as the job menu's Open in T3 Code finds
 * it (a listed project, `t3` found, the job on the board the service serves, its `session`
 * checked: `jobSession`, `threadLink`) and opened, leaving the main window alone. With no linked
 * thread (or a link that doesn't open), it does what `openJob` does. False, with nothing done, for
 * anything else.
 */
export async function openThread(params: unknown, app: MacApp, meta: unknown, host: JobMenuHost = hostJobMenu): Promise<boolean> {
  if (!fromRibbonWindow(meta)) return false;
  const req = openJobRequest(params);
  if (req === null) return false;
  const link = isListedProject(host.projects(), req.project) && (await host.findT3().catch(() => null)) !== null ? await freshLink(host, req.project, req.job) : null;
  if (link !== null && 'link' in link) {
    try {
      if ((await app.shell.open(link.link)) === true) return true;
      console.log(`andon: T3 Code did not open the thread of ${req.job}; showing it in Andon`);
    } catch (err) {
      console.log(`andon: could not open the thread of ${req.job} (${errorReason(err)}); showing it in Andon`);
    }
  }
  await showJob(app, req);
  return true;
}

/** Arms the Ribbon menu (the Ribbon window's right-click on empty glass), unless a newer menu ask came in. */
async function setRibbonMenu(app: MacApp, seq: number): Promise<void> {
  await statusBarRead;
  const list = await knownScreens(app);
  if (seq !== menuSeq) return;
  app.menu.setContext(ribbonMenuItems(look, list, ribbonScreen(list)?.uid ?? null));
}

/** A clicked Ribbon menu item: Show Andon, a style, alignment, or edge, a display, or Turn Off
 *  Ribbon. An id that resolves to nothing does nothing. */
export async function runRibbonItem(id: unknown, app: MacApp): Promise<void> {
  const item = parseRibbonItemId(id);
  if (item === null) return;
  switch (item.kind) {
    case 'show':
      return bringForwardMain(app);
    case 'off':
      return setRibbon(app, false);
    case 'display':
      return moveRibbon(app, item.uid);
    case 'setting':
      if (item.change.key === 'ribbonStyle' || item.change.key === 'ribbonAlign' || item.change.key === 'ribbonEdge') return setRibbonLook(app, item.change);
      return;
  }
}

/** A system event. `screens` (a display plugged, unplugged, rearranged, or rescaled): the displays
 *  are read again, and, with the Ribbon on, it goes where it belongs now (its stored display when
 *  connected, else the main display), re-placed, with the new allowed width pushed. Anything else: nothing. */
export async function onSystem(kind: string, _value: unknown, app: MacApp): Promise<void> {
  if (kind !== 'screens') return;
  await readScreens(app);
  await statusBarRead;
  if (!ribbonOn) return;
  await relayout(app);
}

/** The main window's page reports its view state: answered only for the main window and only for
 *  exactly the three booleans; relabels the items whose state changed and answers the state. Null,
 *  with no label changed, for anything else. */
export async function setViewState(params: unknown, app: MacApp, meta: unknown): Promise<ViewState | null> {
  if (!fromMainWindow(meta)) return null;
  const next = viewStateParams(params);
  if (next === null) return null;
  await statusBarRead;
  const updates = viewLabelUpdates(view, next);
  view = next;
  for (const u of updates) app.menu.update(u.id, { label: u.label });
  return next;
}

/** Quitting stops the app's own work (its stream and its probing), never the service: the OS service manager owns that. */
function stopAll(): void {
  quitting = true;
  andon?.stop();
  andon = null;
}

export function init(app: MacApp): void {
  quitting = false; // a fresh lifecycle (Tiny calls init once; tests call it after a Quit)
  const mine = ++lifecycle;
  const port = resolvePort(tjs.env);
  servicePort = port;
  const url = serviceUrl(port);
  const http = curlHttp(url);
  serviceHttp = http;
  const repo = __ANDON_REPO__;
  view = { ...DEFAULT_VIEW }; // the page reports its own once it loads
  serviceUp = false; // the Ribbon window opens once the service answers
  ribbonShown = false;
  ribbonSize = null;
  ribbonClickThrough = null;
  ribbonOn = false; // until the stored choice is read
  ribbonUid = null;
  look = { ribbonStyle: DEFAULT_RIBBON_STYLE, ribbonAlign: DEFAULT_RIBBON_ALIGN, ribbonEdge: DEFAULT_RIBBON_EDGE };
  screens = null;
  lastTray = null;
  statusBarRead = readStatusBar(app, mine);
  void refreshApps(app); // warm the menu's app check, so the first right-click has it
  resetIcons();
  void lookupIcons(app, OPEN_IN_APPS); // the Open in icons, in the background: the menu never waits on them
  showNotice(app, repo, 'connecting to the Andon service');
  app.setHideOnClose(true);
  // ⌘Q skips onTray: stop the app's own work before Tiny exits.
  void app.done?.then(stopAll, stopAll);

  void (async () => {
    // The Mac app starts no service: with none answering, it shows the install notice in the tray
    // and the no-service page in the window, and probes until one does (after `factory service
    // install`, or `factory service start`).
    const current = (): boolean => !quitting && mine === lifecycle;
    let page: Promise<void> = Promise.resolve();
    const found = await waitForService({
      probe: () => probeService(http),
      sleep,
      cancelled: () => !current(),
      missing: () => {
        console.log(`andon: ${INSTALL_NOTICE}`);
        showNotice(app, repo, INSTALL_NOTICE);
        if (windowLoad({ kind: 'miss' }, current()) === 'page') page = showNoServicePage(app);
      },
    });
    if (!found.answered || !current()) return;
    await page; // the board replaces the page only once the page has loaded
    if (!current()) return;
    // The window loaded tinyjs.json's URL (or the no-service page) before the service answered, or
    // on another port: load the board now, keeping `?shell=mac` so the page keeps its Mac frame.
    if (windowLoad({ kind: 'done', found, port }, true) === 'board') app.window('main').eval(reloadScript(port));
    serviceUp = true;
    void syncRibbon(app); // the Ribbon, when it was left on
    andon = startApp({
      http,
      tray: (spec, running) => setTray(app, repo, spec, running),
      dock: (look) => setDock(app, repo, look),
      badge: (text) => void app.badge(text),
      notify: (n) => void app.notify(n.title, n.body, { subtitle: n.subtitle }),
      log: (line) => console.log(line),
    });
  })();
}

/** How long a shown window stays on every Space before it is pinned back to one: long enough for
 *  the show to land on the Space the user is on, not on the window's old one. */
const SPACE_SETTLE_MS = 150;

/** A left click on the icon: show the main window in front, on this Space. It never hides it: Tiny's `focused` isn't reliable at click time
 *  (rework 2); the close button hides the window. */
const showMain = oneAtATime(async (app: MacApp): Promise<void> => {
  const main = app.window('main');
  let state: MacWinState | null;
  try {
    state = await main.getState();
  } catch (err) {
    // No state to decide on: still show the window, just without the Space move.
    console.log(`andon: window state unavailable (${String(err)}); showing the window as is`);
    main.show();
    return;
  }
  const action = trayClickAction(state);
  if (!action.moveHere) {
    if (action.restore) main.restore();
    main.show(); // brings it to the front
    return;
  }
  main.setAllSpaces(true);
  try {
    if (action.restore) main.restore();
    main.show(); // brings it to the front
    await sleep(SPACE_SETTLE_MS);
  } finally {
    main.setAllSpaces(false); // never leave the window on every Space, even when a step threw
  }
});

/** A menu item's id, or null for a left click on the icon (the tray spec sets `primaryAction`). */
export async function onTray(id: string | null, app: MacApp): Promise<void> {
  if (id === null) return showMain(app);
  if (id === SHOW_ID) app.window('main').show();
  if (id === RIBBON_ID) return toggleRibbon(app);
  if (id === QUIT_ID) {
    stopAll();
    app.quit();
  }
}

/** Settings…'s and About Andon's first step: bring the main window back, restoring it if minimized and showing it if
 *  hidden, so its child, the Settings window, is visible too. No state: show it as is. A step that
 *  throws is logged, and Settings… still goes on. */
async function bringBackMain(app: MacApp): Promise<void> {
  const main = app.window('main');
  let state: MacWinState | null;
  try {
    state = await main.getState();
  } catch (err) {
    console.log(`andon: window state unavailable (${String(err)}); showing the window as is`);
    state = null;
  }
  const action = bringBackAction(state);
  try {
    if (action.restore) main.restore();
    if (action.show) main.show();
  } catch (err) {
    console.log(`andon: could not bring the main window back (${String(err)})`);
  }
}

/** Settings…: bring the main window back, then open the Settings window (a child of it), or, when it
 *  is already open, show and focus it. One click at a time, so a quick second click can't open a
 *  second window while the first is still opening. */
/** Where a fixed-size child of the main window (About or Settings) opens: centered on the main
 *  window's current frame and kept on its screen (`placeOnMain`). An explicit position beats the one
 *  Tiny's `rememberWindows` keeps. No state to place by (null, a throw, or an unusable frame): null,
 *  so the window opens as it did before, and a log line says why. */
async function openPosition(app: MacApp, title: string, size: string): Promise<Point | null> {
  let state: MacWinState | null;
  try {
    state = await app.window('main').getState();
  } catch (err) {
    console.log(`andon: main window state unavailable (${String(err)}); opening ${title} without a position`);
    return null;
  }
  if (state === null) {
    console.log(`andon: the main window reported no state; opening ${title} without a position`);
    return null;
  }
  const at = placeOnMain(state, size);
  if (at === null) console.log(`andon: the main window's frame can't place ${title}; opening it without a position`);
  return at;
}

/** After a fixed-size child window opens: set its fixed size (a size Tiny remembers for its id
 *  could otherwise win over `size`), then make it non-resizable. */
function fixSize(app: MacApp, id: string, size: string): void {
  const win = app.window(id);
  const fixed = parseSize(size);
  if (fixed !== null) win.setSize(fixed.width, fixed.height);
  win.setResizable(false);
}

const openSettings = oneAtATime(async (app: MacApp): Promise<void> => {
  await bringBackMain(app);
  let open: string[];
  try {
    open = await app.windows();
  } catch (err) {
    console.log(`andon: could not list the windows (${String(err)})`);
    open = [];
  }
  if (open.includes(SETTINGS_WINDOW_ID)) {
    app.window(SETTINGS_WINDOW_ID).show(); // brings it to the front, above the main window, and focuses it
    return;
  }
  const at = await openPosition(app, SETTINGS_TITLE, SETTINGS_SIZE);
  app.win.open(SETTINGS_WINDOW_ID, settingsWindow(servicePort, at));
  fixSize(app, SETTINGS_WINDOW_ID, SETTINGS_SIZE);
});

/** About Andon: bring the main window back (About is its child, as Settings is), then open the About
 *  window, or, when it is already open, show and focus it. One click at a time, so a quick second
 *  click can't open a second window. */
const openAbout = oneAtATime(async (app: MacApp): Promise<void> => {
  await bringBackMain(app);
  let open: string[];
  try {
    open = await app.windows();
  } catch (err) {
    console.log(`andon: could not list the windows (${String(err)})`);
    open = [];
  }
  if (open.includes(ABOUT_WINDOW_ID)) {
    app.window(ABOUT_WINDOW_ID).show();
    return;
  }
  const at = await openPosition(app, ABOUT_TITLE, ABOUT_SIZE);
  app.win.open(ABOUT_WINDOW_ID, aboutWindow(servicePort, at));
  fixSize(app, ABOUT_WINDOW_ID, ABOUT_SIZE);
});

/** File → Close Window (⌘W): close the focused Settings or About window, or hide the focused main
 *  window as its close button does (this window alone, never the app, and never `close`, which on
 *  main quits). Focus is read from each open Andon window's `getState().focused`: a menu shortcut
 *  fires while an Andon window holds focus. No window reporting focus (or no state to read): nothing
 *  happens, never a guess. */
async function closeFrontWindow(app: MacApp): Promise<void> {
  let open: string[];
  try {
    open = await app.windows();
  } catch (err) {
    console.log(`andon: could not list the windows (${String(err)}); Close Window does nothing`);
    return;
  }
  const focused: string[] = [];
  for (const id of ['main', SETTINGS_WINDOW_ID, ABOUT_WINDOW_ID]) {
    if (!open.includes(id)) continue;
    try {
      const state = await app.window(id).getState();
      if (state !== null && state.focused === true) focused.push(id);
    } catch (err) {
      console.log(`andon: window state unavailable for ${id} (${String(err)})`);
    }
  }
  const step = closeWindowStep(focused);
  if (step === null) return;
  try {
    if (step.step === 'hide') app.window(step.id).hide({ app: false });
    else app.window(step.id).close();
  } catch (err) {
    console.log(`andon: could not close the ${step.id} window (${String(err)})`);
  }
}

/** A click in the menu bar. An id that isn't ours does nothing. */
export async function onMenu(id: string, app: MacApp): Promise<void> {
  const action = menuAction(id);
  if (action === null) return;
  switch (action.kind) {
    case 'open-about':
      return openAbout(app);
    case 'open-settings':
      return openSettings(app);
    case 'close-window':
      return closeFrontWindow(app);
    case 'toggle-status-bar':
      return toggleStatusBar(app);
    case 'toggle-merged':
      return toggleMerged(app);
    case 'toggle-ribbon':
      return toggleRibbon(app);
    case 'page':
      // Ask the board's page to act (it owns Needs Me, the Settled sheet, the sidebar, and the
      // inspector); it reports its new state back. A sheet shows the board first, as What's New does.
      if (action.show) await showMain(app);
      app.push(action.event, pageEventPayload());
      return;
    case 'minimize':
      return app.window('main').minimize();
    case 'zoom':
      return app.window('main').zoom();
    case 'show-main':
      return showMain(app); // the tray's left click: show the window in front, on this Space
    case 'whats-new':
      // Show the board as the tray click does, then ask its page to open What's New; the page routes
      // itself (its hash and history) and keeps its focused project. Nothing else is sent.
      await showMain(app);
      app.push(WHATS_NEW_EVENT, whatsNewPayload());
      return;
    case 'start-work':
      // File → New Exploration…: show the board as the tray click does (back from hidden or
      // minimized), then ask its page to open the New exploration sheet; the page picks the project.
      await showMain(app);
      app.push(START_WORK_EVENT, action.payload);
      return;
    case 'open':
      await app.shell.open(action.url);
      return;
  }
}

/** A navigation event. When the main window's page finishes loading, tell it the status bar and
 *  Merged column states. It answers no policy ask (so every navigation is allowed, as before). */
export async function onNavigate(info: MacNavEvent, app: MacApp): Promise<void> {
  if (info.window !== 'main' || info.kind !== 'finish' || info.isMainFrame === false) return;
  await statusBarRead;
  pushStatusBar(app);
  pushMerged(app);
}

// ---- a project's right-click menu ----
// Tiny's context menu is one setting for the window, not a popup at a point, so the page arms it for
// the project under the pointer (`projectMenu({ project })`) and disarms it elsewhere
// (`{ project: null }`, WebKit's own menu). The page names a project id and nothing else: the root
// comes from the backend's own `/projects` feed, and a click looks it up again.

/** The projects the menu can act on: the ones the backend follows. */
const listedProjects = (): readonly MenuProject[] => andon?.state().projects ?? [];

/** The last app check; null until the first one finishes. */
let apps: Availability | null = null;
/** The project menu set now (its project id, machine, and listed repositories, and the request that set it), or null when another menu (or none) is. */
let armedProject: { pid: string; machine: string | null; repositories: readonly AppRepository[]; seq: number } | null = null;
/** Bumped by every request (project, job, or epic), so a slower app check or board fetch can't set an older menu. */
let menuSeq = 0;
/** The job menu set now (its `<pid>/<job id>` and whether Open in T3 Code is enabled), or null when
 *  another menu (or none) is. */
let armedJob: { key: string; canOpen: boolean } | null = null;
/** The epic menu set now (its `<pid>/<slug>` and whether Open in T3 Code is enabled), or null when
 *  another menu (or none) is. */
let armedEpic: { key: string; canOpen: boolean } | null = null;

export interface RunResult {
  ok: boolean;
  reason: string;
}

/** Runs an argv to its end; ok when it exits 0, else the reason (its last stderr line, or its status). */
async function run(argv: string[]): Promise<RunResult> {
  try {
    const p = tjs.spawn(argv, { env: tjs.env, stdin: 'ignore', stdout: 'ignore', stderr: 'pipe' });
    const [status, stderr] = await Promise.all([p.wait(), p.stderr === null ? Promise.resolve('') : p.stderr.text().catch(() => '')]);
    return status.exit_status === 0 && status.term_signal === null ? { ok: true, reason: '' } : { ok: false, reason: exitReason(status.exit_status, stderr) };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  }
}

/** An executable file at this path. */
async function executable(path: string): Promise<boolean> {
  try {
    const s = await tjs.stat(path);
    return s.isFile && (s.mode & 0o111) !== 0;
  } catch {
    return false;
  }
}

/** Runs an argv to its end and gives its stdout when it exits 0; null when it fails or can't start. */
async function output(argv: string[]): Promise<string | null> {
  try {
    const p = tjs.spawn(argv, { env: tjs.env, stdin: 'ignore', stdout: 'pipe', stderr: 'ignore' });
    const [status, stdout] = await Promise.all([p.wait(), p.stdout === null ? Promise.resolve(null) : p.stdout.text().catch(() => null)]);
    return status.exit_status === 0 && status.term_signal === null ? stdout : null;
  } catch {
    return null;
  }
}

/** The first `t3` candidate that is an executable file now, or null. */
export async function findT3(): Promise<string | null> {
  const present = await Promise.all(t3Candidates(tjs.env.HOME).map(async (p) => ((await executable(p)) ? p : null)));
  return present.find((p) => p !== null) ?? null;
}

/** Which apps are there now: `open -Ra` finds VS Code and Ghostty, and `t3` is the first candidate present. */
export async function checkApps(): Promise<Availability> {
  const [vscode, ghostty, t3] = await Promise.all([run(['open', '-Ra', VSCODE_APP]).then((r) => r.ok), run(['open', '-Ra', GHOSTTY_APP]).then((r) => r.ok), findT3()]);
  return { vscode, ghostty, t3 };
}

async function refreshApps(app: MacApp): Promise<Availability> {
  try {
    const [checked, found] = await Promise.all([checkApps(), checkFound()]);
    apps = checked;
    noteFound(app, found);
  } catch (err) {
    console.log(`andon: could not check the apps for the project menu (${String(err)})`);
  }
  return apps ?? NO_APPS;
}

const NO_APPS: Availability = { vscode: false, ghostty: false, t3: null };

// ---- the Open in apps' own icons (043) ----
// Each app's `.app` is found by bundle id (Spotlight, then /Applications and ~/Applications), and
// Tiny's `thumbnail()` renders its icon to a temp png the backend owns for the session. All three are
// looked up once at launch, in the background; after that an app is looked up again only when the
// app check sees its `.app` appear (`open -Rb <bundle id>`), and its icon is dropped when it goes.
// A replaced or dropped png is deleted (best effort). The menu never waits on an icon: when a lookup
// lands, the armed project menu is set again.

/** The icon png of each app found so far. */
let icons: AppIcons = {};
/** Whether each app's `.app` was found on the last app check; null before the first. */
let found: Record<OpenInApp, boolean> | null = null;
/** Bumped per app by every lookup or drop, so a slower lookup can't land over a newer one. */
const iconSeq: Record<OpenInApp, number> = { vscode: 0, t3: 0, ghostty: 0 };

/** A fresh lifecycle: no icons (their pngs deleted), no found state, and any lookup still running ignored. */
function resetIcons(): void {
  for (const a of OPEN_IN_APPS) ++iconSeq[a];
  for (const path of Object.values(icons)) if (path !== undefined) void removePng(path);
  icons = {};
  found = null;
}

/** Whether each app's `.app` is there now, by bundle id (LaunchServices: no Spotlight, no thumbnail). */
export async function checkFound(): Promise<Record<OpenInApp, boolean>> {
  const [vscode, t3, ghostty] = await Promise.all(OPEN_IN_APPS.map((a) => run(['open', '-Rb', BUNDLE_IDS[a]]).then((r) => r.ok)));
  return { vscode: vscode === true, t3: t3 === true, ghostty: ghostty === true };
}

/** A directory at this path (a `.app` is one). */
async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await tjs.stat(path)).isDirectory;
  } catch {
    return false;
  }
}

/** An app's `.app`: Spotlight's first hit for its bundle id, else the first fallback present, else null. */
export async function findAppBundle(which: OpenInApp): Promise<string | null> {
  const out = await output(['mdfind', mdfindQuery(which)]);
  if (out === null) console.log(`andon: mdfind failed for ${APP_NAMES[which]}; trying the Applications folders`);
  const hit = mdfindHit(out);
  if (hit !== null) return hit;
  for (const p of appFallbacks(which, tjs.env.HOME)) if (await isDirectory(p)) return p;
  return null;
}

/** An app's icon png: its `.app` found, then `app.thumbnail(<.app>, 32)`. Null, with a line logged,
 *  when there is no `.app` or the thumbnail fails. Never throws. */
export async function lookupIcon(app: MacApp, which: OpenInApp): Promise<string | null> {
  const name = APP_NAMES[which];
  let bundle: string | null;
  try {
    bundle = await findAppBundle(which);
  } catch (err) {
    console.log(`andon: could not look for ${name} (${errorReason(err)}); no icon`);
    return null;
  }
  if (bundle === null) {
    console.log(`andon: no ${name} app found; no icon`);
    return null;
  }
  try {
    const thumb = await app.thumbnail(bundle, 32);
    if (typeof thumb.path === 'string' && thumb.path !== '') return thumb.path;
    console.log(`andon: the ${name} thumbnail gave no png; no icon`);
  } catch (err) {
    console.log(`andon: could not make the ${name} icon (${errorReason(err)}); no icon`);
  }
  return null;
}

/** Deletes a temp png the backend owns; a failure is logged and nothing else. */
async function removePng(path: string): Promise<void> {
  try {
    await tjs.remove(path);
  } catch (err) {
    console.log(`andon: could not delete the old icon ${path} (${errorReason(err)})`);
  }
}

/** Puts an app's icon in place (or drops it, for null), deleting the png it replaces, and sets the
 *  armed project menu again when the icon changed. */
function setIcon(app: MacApp, which: OpenInApp, path: string | null): void {
  const old = icons[which];
  if (old === (path ?? undefined)) return;
  const next: AppIcons = { ...icons };
  if (path === null) delete next[which];
  else next[which] = path;
  icons = next;
  if (old !== undefined) void removePng(old);
  rearmProjectMenu(app);
}

/** Looks up these apps' icons, each on its own; each lands when it is done. */
async function lookupIcons(app: MacApp, which: readonly OpenInApp[]): Promise<void> {
  await Promise.all(
    which.map(async (a) => {
      const seq = ++iconSeq[a];
      const path = await lookupIcon(app, a);
      if (seq !== iconSeq[a]) {
        if (path !== null && path !== icons[a]) void removePng(path); // a newer lookup or drop won
        return;
      }
      setIcon(app, a, path);
    }),
  );
}

/** One app check's found/missing state: an app that appeared is looked up again, one that went has
 *  its icon dropped; an app that didn't change runs nothing. The first check only records it (the
 *  launch lookup covers it). */
function noteFound(app: MacApp, now: Record<OpenInApp, boolean>): void {
  const before = found;
  found = now;
  if (before === null) return;
  const appeared = OPEN_IN_APPS.filter((a) => now[a] && !before[a]);
  for (const a of OPEN_IN_APPS.filter((x) => !now[x] && before[x])) {
    ++iconSeq[a];
    setIcon(app, a, null);
  }
  if (appeared.length > 0) void lookupIcons(app, appeared);
}

/** Sets the armed project menu again with the icons now known, if it is still armed and no newer request came in. */
function rearmProjectMenu(app: MacApp): void {
  const armed = armedProject;
  if (armed === null || armed.seq !== menuSeq) return;
  app.menu.setContext(projectMenuItems(armed.pid, apps ?? NO_APPS, icons, armed.machine, armed.repositories));
}

const sameApps = (a: Availability, b: Availability): boolean => a.vscode === b.vscode && a.ghostty === b.ghostty && a.t3 === b.t3;

/**
 * The page's one call: arm the window's right-click menu for a listed project with a root, or
 * restore WebKit's default menu (for null, an unknown id, or a rootless project). A malformed request
 * does nothing. The menu is set at once from the last app check, then again if a fresh check differs
 * and no newer request came in.
 */
export async function showProjectMenu(params: unknown, app: MacApp, projects: readonly MenuProject[]): Promise<void> {
  const req = menuRequest(params);
  if (req === null) return;
  const seq = ++menuSeq;
  armedJob = null;
  armedEpic = null;
  armedProject = null;
  const p = req.project === null ? null : menuProject(projects, req.project);
  if (p === null) {
    app.menu.setContext(null);
    return;
  }
  armedProject = { pid: p.id, machine: p.machine, repositories: p.repositories, seq };
  const known = apps;
  if (known !== null) app.menu.setContext(projectMenuItems(p.id, known, icons, p.machine, p.repositories));
  const fresh = await refreshApps(app);
  if (seq !== menuSeq) return;
  if (known === null || !sameApps(known, fresh)) app.menu.setContext(projectMenuItems(p.id, fresh, icons, p.machine, p.repositories));
}

/** The failure reason of an action, or null when it worked. */
async function perform(app: MacApp, action: ProjectAction, runner: (argv: string[]) => Promise<RunResult>): Promise<string | null> {
  switch (action.kind) {
    case 'push':
      // New Exploration… shows the board first; then the page is asked to act. It checks the request
      // and starts work only through `startWork`, which reports its own failures.
      if (action.show) await showMain(app);
      app.push(START_WORK_EVENT, action.payload);
      return null;
    case 'copy':
      try {
        return app.clipboard.write({ text: action.root }) ? null : 'the clipboard refused the write';
      } catch (err) {
        return err instanceof Error ? err.message : String(err);
      }
    case 'reveal':
      try {
        await app.shell.reveal(action.root);
        return null;
      } catch (err) {
        return err instanceof Error ? err.message : String(err);
      }
    case 'spawn': {
      const r = await runner(action.argv);
      return r.ok ? null : r.reason;
    }
    case 'open-url':
      // the `https://` page built from the project's listed repositories, in the default browser
      try {
        return (await app.shell.open(action.url)) === true ? null : 'the page did not open';
      } catch (err) {
        return err instanceof Error ? err.message : String(err);
      }
  }
}

/** A clicked project menu item: its project looked up again, then the action run. A failure shows one
 *  notification and logs a line; a success shows nothing. An id that resolves to nothing does nothing. */
export async function runProjectItem(id: unknown, app: MacApp, projects: readonly MenuProject[], t3: string | null, runner: (argv: string[]) => Promise<RunResult> = run): Promise<void> {
  const action = resolveAction(id, projects, t3);
  if (action === null) return;
  const reason = await perform(app, action, runner);
  if (reason === null) return;
  const text = failureText(action, reason);
  console.log(`andon: ${text}`);
  await app.notify('Andon', text);
}

// ---- the Settings window's two methods ----
// Answered only when Tiny's api meta names the Settings window (settings.ts `fromSettingsWindow`):
// from any other window they return null and change nothing.

/** The stored T3 Code hand-off mode; the default (draft) when nothing valid is stored or the store fails. */
async function readHandoffMode(app: MacApp): Promise<HandoffMode> {
  try {
    return storedMode(await app.store.get(T3_HANDOFF_KEY));
  } catch (err) {
    console.log(`andon: could not read the T3 Code choice (${String(err)}); using ${DEFAULT_HANDOFF_MODE}`);
    return DEFAULT_HANDOFF_MODE;
  }
}

/** The settings: the stored choices (the status bar once init has read it), and whether `t3` is there now. */
async function snapshot(app: MacApp): Promise<Settings> {
  await statusBarRead;
  const [t3Handoff, t3] = await Promise.all([readHandoffMode(app), findT3()]);
  return settingsSnapshot({ statusBarHidden, t3Handoff, mergedHidden, ...look }, t3 !== null);
}

/** The settings, from the stored choices (once init has read them); null for any other window. */
export async function getSettings(app: MacApp, meta: unknown): Promise<Settings | null> {
  if (!fromSettingsWindow(meta)) return null;
  return snapshot(app);
}

/** One validated change from the Settings window, applied on the shared path; then the settings.
 *  Null, with nothing changed, for any other window or a malformed change. */
export async function setSetting(params: unknown, app: MacApp, meta: unknown): Promise<Settings | null> {
  if (!fromSettingsWindow(meta)) return null;
  const change = settingChange(params);
  if (change === null) return null;
  switch (change.key) {
    case 'statusBarHidden':
      await setStatusBar(app, change.value);
      break;
    case 't3Handoff':
      if (!(await app.store.set(T3_HANDOFF_KEY, change.value))) console.log('andon: could not save the T3 Code choice');
      break;
    case 'mergedHidden':
      await setMerged(app, change.value);
      break;
    case 'ribbonStyle':
    case 'ribbonAlign':
    case 'ribbonEdge':
      await setRibbonLook(app, change);
      break;
  }
  return snapshot(app);
}

// ---- handing a needs-human command to T3 Code (036) ----
// Answered only when Tiny's api meta names the main window (handoff.ts `fromMainWindow`). The page
// has already copied its own command; this builds the command again from the checked request, and,
// as the T3 Code setting says, opens it as a draft or sends it to a new thread (in the project
// folder), each as an argv with no shell. A request that fails a check does nothing and answers
// null. A draft names the project's repository from its listed `repositories` (handoff.ts
// `draftTarget`: T3 Code's primary remote, on the allowlist, and no other listed project's), for a
// local or a remote project alike; no `git` runs here. A remote project's root isn't on this Mac,
// so send mode opens its draft instead (`t3 thread start` reaches only this Mac's T3 Code), and
// nothing ever runs with its root.

/** What the hand-off needs from the host; tests pass fakes. */
export interface HandoffHost {
  projects(): readonly MenuProject[];
  findT3(): Promise<string | null>;
  run(argv: string[]): Promise<RunResult>;
}

/** The real host: the listed projects, the `t3` lookup, and the runner. */
export const hostHandoff: HandoffHost = {
  projects: () => listedProjects(),
  findT3: () => findT3(),
  run: (argv) => run(argv),
};

/** One failure: logged, and one notification. */
async function notifyFailure(app: MacApp, text: string): Promise<void> {
  console.log(`andon: ${text}`);
  await app.notify('Andon', text);
}

/** The hand-off running now, if any: a second click while one runs is dropped (answers null). */
let handing = false;

/**
 * Hands `command` to T3 Code for a checked project, by the mode, once `t3` is found: send mode for
 * a local project runs `send` (its `t3 thread start` argv); draft mode, and send mode for a remote
 * project, open the draft by `draftTarget` (answering "no-github-remote", "several-machines", or
 * "github-not-primary", with nothing run, when it can't). A failed open or send notifies, and answers "copy-only" (the page copied).
 */
async function deliver(app: MacApp, host: HandoffHost, mode: 'draft' | 'send', project: MenuProject, command: string, send: string[]): Promise<HandoffOutcome> {
  if (mode === 'send' && !isRemote(project)) {
    const r = await host.run(send);
    if (r.ok) return 'sent';
    await notifyFailure(app, sendFailureText(r.reason));
    return 'copy-only';
  }
  const target = draftTarget(project, host.projects());
  if (target.kind === 'no-github-remote') return 'no-github-remote';
  if (target.kind === 'several-machines') return { outcome: 'several-machines', project: project.name, machines: target.machines };
  if (target.kind === 'not-primary') return { outcome: 'github-not-primary', project: project.name, primary: target.primary, github: target.github };
  const r = await host.run(['open', draftLink(command, target.repo)]);
  if (!r.ok) {
    await notifyFailure(app, draftFailureText(r.reason));
    return 'copy-only';
  }
  return mode === 'send' ? { outcome: 'drafted-not-sent', machine: machineLabel(project) } : 'drafted';
}

/**
 * The main window's hand-off: the request checked (handoff.ts `handoffRequest`), then, by the T3 Code
 * setting, a draft opened (`open <prompt link>`, only with a unique GitHub `repo`; `deliver`) or,
 * for a local project, the command sent (`<t3> thread start --title "<action> <job>" <root>
 * <command>`); a remote project in send mode gets the draft instead. Copy mode, or no `t3`: nothing
 * runs, "copy-only". A failed open or send notifies, and answers "copy-only" (the page copied).
 * Null, with nothing run, opened, or notified, for any other window, a request that fails a check,
 * or a hand-off already running.
 */
export async function handOff(params: unknown, app: MacApp, meta: unknown, host: HandoffHost = hostHandoff): Promise<HandoffOutcome | null> {
  if (!fromMainWindow(meta)) return null;
  const h = handoffRequest(params, host.projects());
  if (h === null || handing) return null;
  handing = true;
  try {
    const mode = await readHandoffMode(app);
    if (mode === 'copy') return 'copy-only';
    const t3 = await host.findT3();
    if (t3 === null) return 'copy-only';
    return await deliver(app, host, mode, h.project, h.command, sendArgv(t3, h));
  } finally {
    handing = false;
  }
}

// ---- starting work in T3 Code (brief t3-start-work) ----
// Answered only when Tiny's api meta names the main window, like the hand-off. The page has already
// copied its own command; this checks the request (startwork.ts), reads the service's live
// `GET /projects/<pid>/backlog` over HTTP when the action names an item, builds the command again
// from the service's copy, and then drafts, sends, or only copies exactly as `handOff` does (a remote
// project's backlog is read through the hub, as any read is; its start drafts, never sends).

/** What starting work needs from the host: the hand-off's, plus the project's live backlog. */
export interface StartWorkHost extends HandoffHost {
  /** The project's backlog payload from the service that listed it; rejects when it can't be read. */
  backlog(pid: string): Promise<unknown>;
}

/** The real host: the hand-off's, and the backlog from the local service. */
export const hostStartWork: StartWorkHost = {
  ...hostHandoff,
  backlog: async (pid) => {
    if (serviceHttp === null) throw new Error('the Andon service is not running');
    return getJson(serviceHttp, backlogPath(pid));
  },
};

/** The start running now, if any: a second start while one runs is dropped (answers null). */
let starting = false;

/**
 * The main window's start: the request's shape checked (startwork.ts `startShape`), the backlog
 * fetched when its action names an item, the item checked in its group and the command built
 * (`startWorkFrom`), then, by the T3 Code setting, a draft opened (`open <prompt link>`, only with a
 * unique GitHub `repo`) or, for a local project, the command sent (`<t3> thread start --title <title>
 * <root> <command>`), exactly as `handOff` (`deliver`). Copy mode, or no `t3`: nothing runs,
 * "copy-only". A failed open or send notifies, and answers "copy-only".
 * Null, with nothing run, opened, or notified, for any other window, a request that fails a check, a
 * backlog fetch that fails, or a start already running.
 */
export async function startWork(params: unknown, app: MacApp, meta: unknown, host: StartWorkHost = hostStartWork): Promise<HandoffOutcome | null> {
  if (!fromMainWindow(meta)) return null;
  const shape = startShape(params, host.projects());
  if (shape === null || starting) return null;
  starting = true;
  try {
    let backlog: unknown = null;
    if (needsBacklog(shape)) {
      try {
        backlog = await host.backlog(shape.project.id);
      } catch (err) {
        console.log(`andon: could not fetch the backlog to start work in ${shape.project.name} (${errorReason(err)})`);
        return null;
      }
    }
    const w = startWorkFrom(shape, backlog);
    if (w === null) return null;
    const mode = await readHandoffMode(app);
    if (mode === 'copy') return 'copy-only';
    const t3 = await host.findT3();
    if (t3 === null) return 'copy-only';
    return await deliver(app, host, mode, w.project, w.command, startArgv(t3, w));
  } finally {
    starting = false;
  }
}

// ---- a job's right-click menu (040) ----
// Armed like the project menu: the page names the job under the pointer by its project id and job id
// (`jobMenu({ project, job })`), and nothing else. The project must be in the backend's `/projects`
// list and the job id of the factory form; the job and its `session` come from the project's board,
// fetched from the service over its HTTP (never from files), and the link is built only from that
// `session`. A click fetches the board again and checks everything again.

/** What the job menu needs from the host; tests pass fakes. */
export interface JobMenuHost {
  projects(): readonly MenuProject[];
  /** The project's board payload from the service that listed it; rejects when it can't be read. */
  board(pid: string): Promise<unknown>;
  findT3(): Promise<string | null>;
}

/** The real host: the listed projects, the board from the local service, and the `t3` lookup. */
export const hostJobMenu: JobMenuHost = {
  projects: () => listedProjects(),
  board: async (pid) => {
    if (serviceHttp === null) throw new Error('the Andon service is not running');
    return getJson(serviceHttp, boardPath(pid));
  },
  findT3: () => findT3(),
};

const isListedProject = (projects: readonly MenuProject[], pid: string): boolean => projects.some((p) => p.id === pid);

/**
 * The page's job menu ask: for a listed project and a job id of the factory form, the menu (Open in
 * T3 Code grayed out until the board and the `t3` lookup say it can open), then, once the board is
 * fetched, Open in T3 Code enabled only when `t3` is found and the job's `session` passes the check.
 * A job missing from the board restores WebKit's menu. A malformed request, an unknown project, or a
 * bad job id restores WebKit's menu too. A newer ask (of either menu) wins over a slower fetch.
 */
export async function showJobMenu(params: unknown, app: MacApp, meta: unknown, host: JobMenuHost = hostJobMenu): Promise<void> {
  if (!fromMainWindow(meta) && !fromRibbonWindow(meta)) return;
  const seq = ++menuSeq;
  armedProject = null;
  armedEpic = null;
  if (fromRibbonWindow(meta) && noParams(params)) {
    // The Ribbon's disarm (`jobMenu(null)`, `{}` through the bridge): its own menu on empty glass.
    armedJob = null;
    return setRibbonMenu(app, seq);
  }
  const req = jobMenuRequest(params);
  if (req === null || !isListedProject(host.projects(), req.project)) {
    armedJob = null;
    app.menu.setContext(null);
    return;
  }
  const key = `${req.project}/${req.job}`;
  // The same job asked again (the opening press): keep its menu as it is until the fresh answer.
  if (armedJob?.key !== key) setJobMenu(app, req.project, req.job, false);
  const [fetched, t3] = await Promise.all([
    host.board(req.project).then(
      (board): { ok: true; board: unknown } => ({ ok: true, board }),
      (err: unknown): { ok: false } => {
        console.log(`andon: could not fetch the board for the job menu of ${req.job} (${errorReason(err)})`);
        return { ok: false };
      },
    ),
    host.findT3().catch(() => null),
  ]);
  if (seq !== menuSeq) return;
  // A board that answered without the job: no such job to name, so WebKit's menu. A failed fetch keeps
  // the menu, grayed out (Copy Job ID still works).
  const job = fetched.ok ? boardJob(fetched.board, req.job) : null;
  if (fetched.ok && job === null) {
    armedJob = null;
    app.menu.setContext(null);
    return;
  }
  const canOpen = t3 !== null && job !== null && jobSession(job) !== null;
  if (armedJob?.key !== key || armedJob.canOpen !== canOpen) setJobMenu(app, req.project, req.job, canOpen);
}

function setJobMenu(app: MacApp, pid: string, job: string, canOpen: boolean): void {
  armedJob = { key: `${pid}/${job}`, canOpen };
  app.menu.setContext(jobMenuItems(pid, job, canOpen));
}

/** The thread link for a job, from a freshly fetched board, or the reason there is none. */
async function freshLink(host: JobMenuHost, pid: string, job: string): Promise<{ link: string } | { reason: string }> {
  let board: unknown;
  try {
    board = await host.board(pid);
  } catch (err) {
    return { reason: errorReason(err) };
  }
  const j = boardJob(board, job);
  if (j === null) return { reason: NOT_ON_BOARD };
  const session = jobSession(j);
  if (session === null) return { reason: NO_SESSION };
  return { link: threadLink(session) };
}

/**
 * A clicked job menu item. Its id is checked (ours, a listed project, a job id of the factory form),
 * then Copy Job ID writes that job id, and Open in T3 Code, with `t3` found, fetches the board again,
 * checks the job's `session` again, and opens the link built from it. A failure shows one
 * notification and logs a line; an id that resolves to nothing, or no `t3` found, does nothing.
 */
export async function runJobItem(id: unknown, app: MacApp, host: JobMenuHost = hostJobMenu): Promise<void> {
  const parsed = parseJobItemId(id);
  if (parsed === null || !isListedProject(host.projects(), parsed.pid)) return;
  const { item, pid, job } = parsed;
  if (item === 'copy') {
    let failed: string | null;
    try {
      failed = app.clipboard.write({ text: job }) ? null : 'the clipboard refused the write';
    } catch (err) {
      failed = errorReason(err);
    }
    if (failed !== null) await notifyFailure(app, copyFailureText(job, failed));
    return;
  }
  if ((await host.findT3().catch(() => null)) === null) return;
  const found = await freshLink(host, pid, job);
  if ('reason' in found) return notifyFailure(app, openFailureText(job, found.reason));
  let failed: string | null;
  try {
    failed = (await app.shell.open(found.link)) === true ? null : 'T3 Code did not open the link';
  } catch (err) {
    failed = errorReason(err);
  }
  if (failed !== null) await notifyFailure(app, openFailureText(job, failed));
}

// ---- an epic's right-click menu (076) ----
// The job menu's twin, on an epic's name in its sub-lane: the page names the epic by its project id
// and slug (`epicMenu({ project, epic })`), and nothing else, and only the main window and the
// Ribbon window are answered.
// The epic and its `session` come from the project's board (its `epics`, each the epic's
// `epic.json`), fetched from the service as the job menu does, and the link is built only from that
// `session`, by the job menu's own check and `threadLink`. A click fetches the board again and
// checks everything again.

/**
 * The main window's epic menu ask: for a listed project and an epic slug of the contract's form, the
 * menu (Open in T3 Code grayed out until the board and the `t3` lookup say it can open), then, once
 * the board is fetched, Open in T3 Code enabled only when `t3` is found and the epic's `session`
 * passes the check. An epic missing from the board, a malformed request, or an unknown project
 * restores WebKit's menu; a failed fetch keeps the menu grayed. Any window but the main window and
 * the Ribbon window (or no meta) is not answered at all. A newer ask (of any menu) wins over a slower fetch.
 */
export async function showEpicMenu(params: unknown, app: MacApp, meta: unknown, host: JobMenuHost = hostJobMenu): Promise<void> {
  if (!fromMainWindow(meta) && !fromRibbonWindow(meta)) return;
  const seq = ++menuSeq;
  armedProject = null;
  armedJob = null;
  const req = epicMenuRequest(params);
  if (req === null || !isListedProject(host.projects(), req.project)) {
    armedEpic = null;
    app.menu.setContext(null);
    return;
  }
  const key = `${req.project}/${req.epic}`;
  // The same epic asked again (the opening press): keep its menu as it is until the fresh answer.
  if (armedEpic?.key !== key) setEpicMenu(app, req.project, req.epic, false);
  const [fetched, t3] = await Promise.all([
    host.board(req.project).then(
      (board): { ok: true; board: unknown } => ({ ok: true, board }),
      (err: unknown): { ok: false } => {
        console.log(`andon: could not fetch the board for the epic menu of ${req.epic} (${errorReason(err)})`);
        return { ok: false };
      },
    ),
    host.findT3().catch(() => null),
  ]);
  if (seq !== menuSeq) return;
  // A board that answered without the epic: no such epic to name, so WebKit's menu. A failed fetch
  // keeps the menu, grayed out (Copy Epic Name still works).
  const epic = fetched.ok ? boardEpic(fetched.board, req.epic) : null;
  if (fetched.ok && epic === null) {
    armedEpic = null;
    app.menu.setContext(null);
    return;
  }
  const canOpen = t3 !== null && epic !== null && epicSession(epic) !== null;
  if (armedEpic?.key !== key || armedEpic.canOpen !== canOpen) setEpicMenu(app, req.project, req.epic, canOpen);
}

function setEpicMenu(app: MacApp, pid: string, epic: string, canOpen: boolean): void {
  armedEpic = { key: `${pid}/${epic}`, canOpen };
  app.menu.setContext(epicMenuItems(pid, epic, canOpen));
}

/** The thread link for an epic, from a freshly fetched board, or the reason there is none. */
async function freshEpicLink(host: JobMenuHost, pid: string, slug: string): Promise<{ link: string } | { reason: string }> {
  let board: unknown;
  try {
    board = await host.board(pid);
  } catch (err) {
    return { reason: errorReason(err) };
  }
  const e = boardEpic(board, slug);
  if (e === null) return { reason: EPIC_NOT_ON_BOARD };
  const session = epicSession(e);
  if (session === null) return { reason: EPIC_NO_SESSION };
  return { link: threadLink(session) };
}

/**
 * A clicked epic menu item. Its id is checked (ours, a listed project, an epic slug of the contract's
 * form), then Copy Epic Name writes that slug, and Open in T3 Code, with `t3` found, fetches the board
 * again, checks the epic's `session` again, and opens the link built from it. A failure shows one
 * notification and logs a line; an id that resolves to nothing, or no `t3` found, does nothing.
 */
export async function runEpicItem(id: unknown, app: MacApp, host: JobMenuHost = hostJobMenu): Promise<void> {
  const parsed = parseEpicItemId(id);
  if (parsed === null || !isListedProject(host.projects(), parsed.pid)) return;
  const { item, pid, epic } = parsed;
  if (item === 'copy') {
    let failed: string | null;
    try {
      failed = app.clipboard.write({ text: epic }) ? null : 'the clipboard refused the write';
    } catch (err) {
      failed = errorReason(err);
    }
    if (failed !== null) await notifyFailure(app, epicCopyFailureText(epic, failed));
    return;
  }
  if ((await host.findT3().catch(() => null)) === null) return;
  const found = await freshEpicLink(host, pid, epic);
  if ('reason' in found) return notifyFailure(app, epicOpenFailureText(epic, found.reason));
  let failed: string | null;
  try {
    failed = (await app.shell.open(found.link)) === true ? null : 'T3 Code did not open the link';
  } catch (err) {
    failed = errorReason(err);
  }
  if (failed !== null) await notifyFailure(app, epicOpenFailureText(epic, failed));
}

// ---- the About window's two methods ----

/** The Mac app's version and the GitHub URL; null for any window but About. */
export async function getAbout(meta: unknown): Promise<About | null> {
  if (!fromAboutWindow(meta)) return null;
  return aboutAnswer(__ANDON_VERSION__);
}

/** Escape on the about view: close the About window, only for a call from it, with no params (none,
 *  null, or the Tiny bridge's `{}`: see `noParams`). True when it closed; false when refused (any
 *  other window, malformed meta, or params with a key). */
export async function closeAbout(params: unknown, app: MacApp, meta: unknown): Promise<boolean> {
  if (!fromAboutWindow(meta)) return false;
  if (!noParams(params)) return false;
  app.window(ABOUT_WINDOW_ID).close();
  return true;
}

/** The pages' api: `projectMenu`, `getSettings`, `setSetting`, `handOff`, `jobMenu`, `setViewState`, `getAbout`, `startWork`, `closeAbout`, `epicMenu`, and the Ribbon's `openJob`, `showAndon`, `fitRibbon`, `openThread`, and `openProject` (tinyjs.json's gate enables each by name). */
export const api = {
  projectMenu: (params: unknown, app: MacApp): Promise<void> => showProjectMenu(params, app, listedProjects()),
  getSettings: (_params: unknown, app: MacApp, meta: unknown): Promise<Settings | null> => getSettings(app, meta),
  setSetting: (params: unknown, app: MacApp, meta: unknown): Promise<Settings | null> => setSetting(params, app, meta),
  handOff: (params: unknown, app: MacApp, meta: unknown): Promise<HandoffOutcome | null> => handOff(params, app, meta),
  jobMenu: (params: unknown, app: MacApp, meta: unknown): Promise<void> => showJobMenu(params, app, meta),
  setViewState: (params: unknown, app: MacApp, meta: unknown): Promise<ViewState | null> => setViewState(params, app, meta),
  getAbout: (_params: unknown, _app: MacApp, meta: unknown): Promise<About | null> => getAbout(meta),
  startWork: (params: unknown, app: MacApp, meta: unknown): Promise<HandoffOutcome | null> => startWork(params, app, meta),
  closeAbout: (params: unknown, app: MacApp, meta: unknown): Promise<boolean> => closeAbout(params, app, meta),
  epicMenu: (params: unknown, app: MacApp, meta: unknown): Promise<void> => showEpicMenu(params, app, meta),
  openJob: (params: unknown, app: MacApp, meta: unknown): Promise<boolean> => openJob(params, app, meta),
  showAndon: (params: unknown, app: MacApp, meta: unknown): Promise<boolean> => showAndon(params, app, meta),
  fitRibbon: (params: unknown, app: MacApp, meta: unknown): Promise<boolean> => fitRibbon(params, app, meta),
  openThread: (params: unknown, app: MacApp, meta: unknown): Promise<boolean> => openThread(params, app, meta),
  openProject: (params: unknown, app: MacApp, meta: unknown): Promise<boolean> => openProject(params, app, meta),
};

/** A click in the right-click menu: a `ribbon-menu:` id goes to the Ribbon menu, an `epic-menu:` id
 *  to the epic menu, a `job-menu:` id to the job menu, every other id to the project menu. */
export async function onContextMenu(id: string, app: MacApp): Promise<void> {
  if (isRibbonItemId(id)) return runRibbonItem(id, app);
  if (isEpicItemId(id)) return runEpicItem(id, app);
  if (isJobItemId(id)) return runJobItem(id, app);
  await runProjectItem(id, app, listedProjects(), apps?.t3 ?? null);
}
