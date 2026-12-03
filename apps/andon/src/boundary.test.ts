// The Mac app's boundaries: no contract, service, or UI code runs in it, its logic is runtime-neutral
// (AC5), only backend.ts names Tiny or txiki (through Tiny's own vendored types, narrowed to
// `MacApp`), the window loads the service on loopback with the page's Tiny API denied but for its
// drag regions, the status bar event the Mac app pushes (AC6), the one project menu method, the
// Settings window's two settings methods (035), the main window's hand-off method (036), the
// job menu method (040), the main window's start method (068), and its epic menu method (076), the
// Mac app pins the Tiny JS it was tested on, and the backend entry is the Bun bundle of backend.ts.
import { afterAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { BACKEND_OUT, appVersion, bundleBackend } from '../build';
import { CLOSE_ABOUT_METHOD, GET_ABOUT_METHOD } from './about';
import { BACKLOG_EVENT, INSPECTOR_EVENT, MERGED_EVENT, NEEDS_ME_EVENT, OPEN_JOB_EVENT, OPEN_PROJECT_EVENT, RIBBON_QUERY, SETTLED_EVENT, SIDEBAR_EVENT, START_WORK_EVENT, STATUS_BAR_EVENT, WHATS_NEW_EVENT, ribbonUrl } from './appmenu';
import { DEFAULT_PORT, pageUrl } from './autostart';
import { PROJECT_MENU_METHOD } from './projectmenu';
import { GET_SETTINGS_METHOD, SET_SETTING_METHOD, VIEW_STATE_METHOD } from './settings';
import { HAND_OFF_METHOD } from './handoff';
import { EPIC_MENU_METHOD } from './epicmenu';
import { JOB_MENU_METHOD } from './jobmenu';
import { START_WORK_METHOD } from './startwork';
import { FIT_RIBBON_METHOD, OPEN_JOB_METHOD, OPEN_PROJECT_METHOD, OPEN_THREAD_METHOD, RIBBON_EVENT, SHOW_ANDON_METHOD } from './ribbon';
import { isRecord } from './state';

const appDir = join(import.meta.dir, '..');
const repoDir = join(appDir, '..', '..');
const ADAPTER = 'backend.ts';
const sources = readdirSync(import.meta.dir).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));

/** Every module specifier a file names: `import ... from`, `export ... from`, a bare `import '...'`, and `import()`. */
function specifiers(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"]+)['"]/g)) if (m[1] !== undefined) out.push(m[1]);
  return out;
}

/** An import the Mac app may not make: any `@factory/*` package, the UI (`apps/andon-ui`), or the service (`andon-service`). */
const forbiddenImport = (s: string): boolean => s.startsWith('@factory/') || /(^|\/)andon-ui(\/|$)/.test(s) || s.includes('andon-service');

const readJson = (path: string): Record<string, unknown> => {
  const v: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!isRecord(v)) throw new Error(`${path} is not an object`);
  return v;
};

describe('AC5: the Mac app runs no contract, service, or UI code', () => {
  test('the scan sees the logic modules and the adapter', () => {
    expect(sources).toContain(ADAPTER);
    for (const f of ['sse.ts', 'follow.ts', 'badge.ts', 'lantern.ts', 'notify.ts', 'autostart.ts', 'trayclick.ts', 'appmenu.ts', 'projectmenu.ts', 'settings.ts', 'handoff.ts', 'jobmenu.ts', 'about.ts', 'startwork.ts', 'noservice.ts', 'ribbon.ts']) expect(sources).toContain(f);
    expect(sources).not.toContain('widget.ts');
  });

  test('the import matcher flags @factory/*, the UI, and the service, not the Mac app itself', () => {
    for (const s of ['@factory/contract', '@factory/andon-service', '@factory/andon-ui', '@factory/andon', '../../andon-ui/src/api', 'apps/andon-ui/src/live', '../../../packages/andon-service/src/index', 'andon-service']) {
      expect({ s, bad: forbiddenImport(s) }).toEqual({ s, bad: true });
    }
    for (const s of ['./sse', './app', '../build', '../../andon/src/badge', 'apps/andon/src/state']) {
      expect({ s, bad: forbiddenImport(s) }).toEqual({ s, bad: false });
    }
  });

  test('no source imports an @factory/* package, apps/andon-ui, or andon-service', () => {
    for (const f of sources) {
      const text = readFileSync(join(import.meta.dir, f), 'utf8');
      for (const s of specifiers(text)) {
        expect({ file: f, specifier: s, bad: forbiddenImport(s) }).toEqual({ file: f, specifier: s, bad: false });
      }
      expect(text).not.toMatch(/@factory\/(contract|andon-service|andon-ui)/);
    }
  });

  test('the logic modules import only each other: no bun:*, node:*, or tjs', () => {
    for (const f of sources.filter((x) => x !== ADAPTER)) {
      for (const s of specifiers(readFileSync(join(import.meta.dir, f), 'utf8'))) {
        expect({ file: f, specifier: s, local: /^\.\/[a-z]+$/.test(s) }).toEqual({ file: f, specifier: s, local: true });
      }
    }
    // the adapter's imports are local too: Tiny and txiki are globals, typed by Tiny's vendored types/
    for (const s of specifiers(readFileSync(join(import.meta.dir, ADAPTER), 'utf8'))) expect(s).toMatch(/^\.\/[a-z]+$/);
  });

  test('package.json has no dependencies and never names @factory/contract', () => {
    const pkg = readJson(join(appDir, 'package.json'));
    expect(pkg.name).toBe('@factory/andon');
    expect(pkg.private).toBe(true);
    expect(pkg.dependencies).toBeUndefined();
    expect(JSON.stringify(pkg)).not.toContain('@factory/contract');
  });
});

/** Names Tiny or txiki in code: the `tjs` or `tiny` global, or a `Tiny*` type. Not the prose word "Tiny". */
const NAMES_TINY = /\btjs\b|\btiny\b|\bTiny[A-Z]\w*/;
/** A triple-slash reference to a file under a `types/` directory. */
const TYPES_REFERENCE = /^\s*\/\/\/\s*<reference\s+path\s*=\s*["'][^"']*\btypes\//m;

describe('only backend.ts names Tiny or txiki', () => {
  test('the matcher flags the globals and Tiny types, not the prose word', () => {
    for (const code of ["tjs.spawn(['curl'], {})", 'const e = tjs.env;', 'tiny.api.call()', 'function f(app: TinyApp) {}', 'let s: TinyWinState | null', 'const t: TinyTraySpec = {}']) {
      expect({ code, flagged: NAMES_TINY.test(code) }).toEqual({ code, flagged: true });
    }
    for (const prose of ['// The Tiny JS app: the runtime-neutral part.', '/** Tiny calls init once. */', 'const tinyish = 1;', 'const myTjs = 2;', 'const Tiny = 3;']) {
      expect({ prose, flagged: NAMES_TINY.test(prose) }).toEqual({ prose, flagged: false });
    }
  });

  test('no source other than backend.ts names tjs, tiny, or a Tiny* type', () => {
    for (const f of sources.filter((x) => x !== ADAPTER)) {
      const hit = readFileSync(join(import.meta.dir, f), 'utf8').match(NAMES_TINY)?.[0] ?? null;
      expect({ file: f, names: hit }).toEqual({ file: f, names: null });
    }
  });
});

describe("backend.ts types the adapter with Tiny's vendored types, narrowed to MacApp", () => {
  const adapter = readFileSync(join(import.meta.dir, ADAPTER), 'utf8');

  test('the vendored types are present', () => {
    for (const f of ['tiny.d.ts', 'tjs.d.ts']) expect(existsSync(join(appDir, 'types', f))).toBe(true);
    expect(readdirSync(join(appDir, 'types')).sort()).toEqual(['tiny.d.ts', 'tjs.d.ts']);
  });

  test('it references both vendored files', () => {
    expect(adapter).toMatch(/^\/\/\/ <reference path="\.\.\/types\/tiny\.d\.ts" \/>$/m);
    expect(adapter).toMatch(/^\/\/\/ <reference path="\.\.\/types\/tjs\.d\.ts" \/>$/m);
  });

  test('it declares no Tiny or txiki interface or global of its own', () => {
    expect(adapter).not.toMatch(/\bdeclare\s+(const|let|var|namespace)\s+(tjs|tiny)\b/);
    for (const name of ['TjsProcess', 'Tjs', 'TinyApp', 'TinyWindow', 'TinyWinState', 'TinyTraySpec']) {
      const declared = new RegExp(`\\b(interface|type|class)\\s+${name}\\b`).test(adapter);
      expect({ name, declared }).toEqual({ name, declared: false });
    }
  });

  test("it exports MacApp, a Pick of Tiny's TinyApp, and the adapter's entry points take it", () => {
    expect(adapter).toMatch(/^export type MacApp = Pick<TinyApp, [^>]+>/m);
    expect(adapter).toMatch(/\bexport function init\(app: MacApp\)/);
    expect(adapter).toMatch(/\bexport async function onTray\(id: string \| null, app: MacApp\)/);
    expect(adapter).toMatch(/\bexport async function onMenu\(id: string, app: MacApp\)/);
    expect(adapter).toMatch(/\bexport async function onNavigate\(info: MacNavEvent, app: MacApp\)/);
    expect(adapter).toMatch(/\bexport async function onContextMenu\(id: string, app: MacApp\)/);
    expect(adapter).toMatch(/\bexport function setDock\(app: MacApp,/);
    expect(adapter).toMatch(/\bexport const setTray = \(app: MacApp,/);
    expect(adapter).toMatch(/\boneAtATime\(async \(app: MacApp\)/);
  });

  test('the reference matcher flags a types/ reference and nothing else', () => {
    expect(TYPES_REFERENCE.test('/// <reference path="../types/tiny.d.ts" />')).toBe(true);
    expect(TYPES_REFERENCE.test("x\n  /// <reference path='types/tjs.d.ts'/>")).toBe(true);
    expect(TYPES_REFERENCE.test('/// <reference types="bun" />')).toBe(false);
    expect(TYPES_REFERENCE.test('/// <reference lib="esnext.disposable" />')).toBe(false);
  });

  test('no other file in the repo references the vendored types', () => {
    const skip = new Set(['node_modules', '.git', 'jobs', '.worktrees', '.lock', 'build', 'dist', '.build']);
    const hits: string[] = [];
    const walk = (dir: string): void => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (e.isDirectory()) {
          if (!skip.has(e.name)) walk(join(dir, e.name));
        } else if (/\.(ts|tsx|mts|cts|js|mjs|svelte)$/.test(e.name) && TYPES_REFERENCE.test(readFileSync(join(dir, e.name), 'utf8'))) {
          hits.push(join(dir, e.name).slice(repoDir.length + 1));
        }
      }
    };
    walk(repoDir);
    expect(hits).toEqual(['apps/andon/src/backend.ts']);
  });

  test("the root tsconfig doesn't include the vendored types", () => {
    const cfg = readJson(join(repoDir, 'tsconfig.json'));
    expect(cfg.include).toEqual(['packages/*/src/**/*.ts', 'apps/*/src/**/*.ts', 'scripts/**/*.ts', 'factory/**/*.ts']);
  });

  // 102: Tiny 0.78's tjs.d.ts pulls in `lib="dom"`, which breaks Bun-typed code elsewhere, so the
  // Mac app is typechecked in a program of its own, and the root program leaves it out.
  test('102: the root tsconfig excludes the Mac app, which its own tsconfig checks', () => {
    const root = readJson(join(repoDir, 'tsconfig.json'));
    expect(root.exclude).toContain('apps/andon');
    const own = readJson(join(appDir, 'tsconfig.json'));
    expect(own.extends).toBe('../../tsconfig.json');
    expect(own.include).toEqual(['src/**/*.ts']);
    expect(readJson(join(appDir, 'package.json')).scripts).toMatchObject({ check: 'tsc --noEmit -p .' });
  });
});

test("065 AC3: the version fixed into the bundle is apps/andon/package.json's, not tinyjs.json's", async () => {
  expect(await appVersion()).toBe(String(readJson(join(appDir, 'package.json')).version));
  expect(await appVersion()).toMatch(/^\d+\.\d+\.\d+/);
});

describe('071 AC6: the no-service page is a string from a runtime-neutral module, and the app ships no frontend', () => {
  /** A directory at the top of apps/andon that would hold a frontend of the app's own. */
  const FRONTEND_DIRS = ['frontend', 'public', 'web', 'dist'];

  /**
   * What breaks the no-frontend rule in a list of paths relative to apps/andon: each .html, .htm,
   * or .css file at any depth, and each frontend directory (`<dir>/`) any path sits under.
   */
  function frontendViolations(paths: readonly string[]): string[] {
    const out: string[] = [];
    for (const p of paths) {
      if (/\.(html?|css)$/i.test(p)) out.push(p);
      const top = p.split('/')[0] ?? '';
      if (p.includes('/') && FRONTEND_DIRS.includes(top) && !out.includes(`${top}/`)) out.push(`${top}/`);
    }
    return out;
  }

  /** Whether git says `dir` is inside a git work tree. A `.git` check would miss a parent repo or a worktree's `.git` file. */
  function insideWorkTree(dir: string): boolean {
    const r = Bun.spawnSync(['git', 'rev-parse', '--is-inside-work-tree'], { cwd: dir, stdout: 'pipe', stderr: 'pipe' });
    return r.exitCode === 0 && new TextDecoder().decode(r.stdout).trim() === 'true';
  }

  /** Every file on disk under `dir`, relative to it and `/`-separated, skipping each `node_modules` directory. */
  function filesOnDisk(dir: string, rel = ''): string[] {
    const out: string[] = [];
    for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
      const path = rel === '' ? e.name : `${rel}/${e.name}`;
      if (e.isDirectory()) {
        if (e.name !== 'node_modules') out.push(...filesOnDisk(dir, path));
      } else out.push(path);
    }
    return out;
  }

  /**
   * The files `dir` ships, relative to it. In a git work tree, the git-tracked files (what the repo
   * ships, not build output on disk). Outside one, as in the release's `git archive` copy of HEAD,
   * the files on disk, minus the `node_modules` the release mirrors in.
   */
  function listFiles(dir: string): string[] {
    if (!insideWorkTree(dir)) return filesOnDisk(dir);
    const r = Bun.spawnSync(['git', 'ls-files', '-z'], { cwd: dir, stdout: 'pipe', stderr: 'pipe' });
    if (r.exitCode !== 0) throw new Error(`git ls-files failed in ${dir}: ${new TextDecoder().decode(r.stderr)}`);
    return new TextDecoder().decode(r.stdout).split('\0').filter((p) => p !== '');
  }

  test('the helper reports each tracked .html, .htm, or .css file at any depth', () => {
    expect(frontendViolations(['src/page.html', 'assets/Style.CSS', 'index.htm', 'a/b/c/theme.css'])).toEqual(['src/page.html', 'assets/Style.CSS', 'index.htm', 'a/b/c/theme.css']);
  });

  test('the helper reports a file under a frontend, public, web, or dist directory at the top', () => {
    for (const p of ['frontend/main.ts', 'public/logo.png', 'web/app.ts', 'dist/index.js']) {
      expect({ p, found: frontendViolations([p]) }).toEqual({ p, found: [`${p.split('/')[0]}/`] });
    }
    expect(frontendViolations(['dist/index.js', 'dist/chunk.js', 'web/index.html'])).toEqual(['dist/', 'web/index.html', 'web/']);
  });

  test('the helper reports nothing for ordinary tracked files', () => {
    expect(frontendViolations(['src/noservice.ts', 'assets/icon.png', 'tinyjs.json', 'package.json', 'src/web.ts', 'assets/dist.png', 'types/tiny.d.ts', 'src/dist/x.ts'])).toEqual([]);
  });

  test('apps/andon tracks no .html or .css file and no frontend directory', () => {
    const tracked = listFiles(appDir);
    expect(tracked.length).toBeGreaterThan(0);
    expect(tracked).toContain('tinyjs.json');
    expect(frontendViolations(tracked)).toEqual([]);
  });

  /** A fresh temp directory outside any git work tree, holding `files` (relative path to text). */
  function noGitDir(files: readonly string[]): string {
    const dir = mkdtempSync(join(tmpdir(), 'andon-boundary-'));
    tempDirs.push(dir);
    for (const f of files) {
      mkdirSync(dirname(join(dir, f)), { recursive: true });
      writeFileSync(join(dir, f), '');
    }
    expect(insideWorkTree(dir)).toBe(false);
    return dir;
  }

  const tempDirs: string[] = [];
  afterAll(() => {
    for (const d of tempDirs) rmSync(d, { recursive: true, force: true });
  });

  test.if(insideWorkTree(appDir))('in a git work tree the listing of apps/andon is git ls-files -z', () => {
    const r = Bun.spawnSync(['git', 'ls-files', '-z'], { cwd: appDir, stdout: 'pipe', stderr: 'pipe' });
    expect(r.exitCode).toBe(0);
    expect(listFiles(appDir)).toEqual(new TextDecoder().decode(r.stdout).split('\0').filter((p) => p !== ''));
  });

  test('outside a git work tree the listing is the files on disk, skipping every node_modules', () => {
    const dir = noGitDir(['tinyjs.json', 'src/a.ts', 'node_modules/pkg/index.html', 'src/nested/node_modules/x.css']);
    expect(listFiles(dir).sort()).toEqual(['src/a.ts', 'tinyjs.json']);
  });

  test('outside a git work tree the listing is as strict as the git one', () => {
    const dir = noGitDir(['web/index.html', 'src/page.css']);
    expect(frontendViolations(listFiles(dir).sort())).toEqual(['src/page.css', 'web/index.html', 'web/']);
  });

  test('tinyjs.json names no frontend or page of its own', () => {
    const cfg = readJson(join(appDir, 'tinyjs.json'));
    for (const key of ['frontend', 'page']) expect({ key, set: key in cfg }).toEqual({ key, set: false });
  });

  test('the page lives in noservice.ts, which names no Tiny or txiki; only backend.ts calls reload', () => {
    const page = readFileSync(join(import.meta.dir, 'noservice.ts'), 'utf8');
    expect(page).toMatch(/^export function noServicePage\(\): string/m);
    expect(page.match(NAMES_TINY)).toBeNull();
    for (const f of sources.filter((x) => x !== ADAPTER)) {
      expect({ file: f, reloads: /\.reload\(/.test(readFileSync(join(import.meta.dir, f), 'utf8')) }).toEqual({ file: f, reloads: false });
    }
    const adapter = readFileSync(join(import.meta.dir, ADAPTER), 'utf8');
    expect(adapter).toContain('app.reload(noServicePage())');
    expect(adapter).toMatch(/^export type MacApp = Pick<TinyApp, [^>]*'reload'[^>]*>/m);
  });
});

describe('AC6: tinyjs.json', () => {
  const cfg = readJson(join(appDir, 'tinyjs.json'));

  test('102 AC1: the Mac app pins Tiny JS 0.78.0, the version it ships on, and nothing else moved', () => {
    expect(cfg.minTinyjsVersion).toBe('0.78.0');
    expect(cfg).toEqual({
      $schema: 'https://tinyjs.app/schema/tinyjs.schema.json',
      name: 'andon',
      title: 'Andon',
      size: '1280x820',
      minSize: '1100x700',
      rememberWindows: true,
      id: 'dev.factory.andon',
      version: '0.1.0',
      minTinyjsVersion: '0.78.0',
      icon: 'assets/icon.png',
      url: 'http://127.0.0.1:8766/?shell=mac',
      chrome: { frame: false, windowControls: true, windowControlsPos: { x: 18, y: 20 }, vibrancy: 'sidebar' },
      api: {
        disable: ['*'],
        enable: [
          'win.startDrag',
          'win.zoom',
          'event.statusbar',
          'event.whatsnew',
          'event.merged',
          'event.needsme',
          'event.settled',
          'event.backlog',
          'event.sidebar',
          'event.inspector',
          'event.startwork',
          'event.openjob',
          'event.openproject',
          'event.ribbon',
          'projectMenu',
          'getSettings',
          'setSetting',
          'handOff',
          'jobMenu',
          'setViewState',
          'getAbout',
          'startWork',
          'closeAbout',
          'epicMenu',
          'openJob',
          'showAndon',
          'fitRibbon',
          'openThread',
          'openProject',
          // ribbon-polish: the Ribbon page polls the cursor while Andon is inactive. The gate matches
          // the wire name, and Tiny JS's `runtime/tiny.js` sends `tiny.app.mousePosition()` as `app.mouse`.
          'app.mouse',
        ],
      },
      about: 'menu',
      backend: 'build/backend.js',
    });
  });

  test('074 AC7: Tiny remembers each window\'s place and size, set explicitly', () => {
    expect(cfg.rememberWindows).toBe(true);
  });

  test('the main window loads the service at http://127.0.0.1:<port>/?shell=mac, the same page the reload uses', () => {
    expect(typeof cfg.url).toBe('string');
    const url = new URL(String(cfg.url));
    expect(url.protocol).toBe('http:');
    expect(url.hostname).toBe('127.0.0.1');
    expect(url.port).toMatch(/^\d+$/);
    expect(url.pathname).toBe('/');
    expect(url.search).toBe('?shell=mac');
    expect(url.hash).toBe('');
    expect(url.port).toBe(String(DEFAULT_PORT));
    expect(String(cfg.url)).toBe(pageUrl(DEFAULT_PORT));
    expect(cfg.mainWindow).not.toBe(false);
  });

  test('the window hides the title bar, keeps the native traffic lights over the sidebar, and floors its size', () => {
    expect(cfg.chrome).toEqual({ frame: false, windowControls: true, windowControlsPos: { x: 18, y: 20 }, vibrancy: 'sidebar' });
    expect(cfg.minSize).toBe('1100x700');
  });

  test('065 AC1: the app menu\'s About item fires the reserved id `about` instead of the stock panel', () => {
    expect(cfg.about).toBe('menu');
  });

  test("the api gate denies every Tiny call for the page except its drag regions, the pushed events (startwork among them, 075), projectMenu, the two settings methods, handOff, jobMenu, setViewState, getAbout, startWork, closeAbout, and epicMenu", () => {
    // Tiny's page runtime turns a mousedown on [data-tiny-drag] into `win.startDrag` (a double-click
    // into `win.zoom`), and the backend's gate checks both: they are the narrowest exception. The one
    // event the page may receive is the status bar state the backend pushes (`event.<name>` is how
    // Tiny gates a pushed event). The one backend method the page may call is the project menu's,
    // by its bare name (Tiny gates the app's own api methods that way): it takes a project id only.
    // The Settings window's two methods (035) are named the same way; the backend answers them only
    // for that window. Exactly two entries more than after andon-project-menu (033). The main window's
    // hand-off (036) is the one more after andon-settings (035): the backend answers it only for the
    // main window, and it takes a project id, a job id, an action, and a note, never a command.
    // The job menu (040) is the one more after job 037: it takes a project id and a job id, never a
    // thread id, link, or path. Help → What's New (059) adds the one more pushed event, `whatsnew`:
    // the page only receives it (it carries nothing); no page-callable method is added.
    const after035 = ['win.startDrag', 'win.zoom', 'event.statusbar', 'projectMenu', 'getSettings', 'setSetting'];
    const after037 = [...after035, 'handOff'];
    const after040 = [...after037, 'jobMenu'];
    // The View menu (063) adds five pushed events (the Merged column state, and the four page
    // actions: Needs Me, the Settled sheet, the sidebar, the inspector), which the page only
    // receives, and exactly one page-callable method, `setViewState`: the main window's page reports
    // its three view booleans, answered only for the main window.
    const after059 = ['win.startDrag', 'win.zoom', 'event.statusbar', 'event.whatsnew', ...after040.slice(3)];
    const newEvents = [`event.${MERGED_EVENT}`, `event.${NEEDS_ME_EVENT}`, `event.${SETTLED_EVENT}`, `event.${SIDEBAR_EVENT}`, `event.${INSPECTOR_EVENT}`];
    expect(newEvents).toEqual(['event.merged', 'event.needsme', 'event.settled', 'event.sidebar', 'event.inspector']);
    // The About window (065) adds exactly one page-callable method, `getAbout`, answered only for
    // the About window, and no event.
    expect(GET_ABOUT_METHOD).toBe('getAbout');
    const after063 = [...after059, ...newEvents, VIEW_STATE_METHOD];
    // Show Backlog… (067) adds exactly one pushed event, `backlog`, right after `settled`, which the
    // page only receives; no page-callable method is added.
    expect(BACKLOG_EVENT).toBe('backlog');
    const viewEvents = [`event.${MERGED_EVENT}`, `event.${NEEDS_ME_EVENT}`, `event.${SETTLED_EVENT}`, `event.${BACKLOG_EVENT}`, `event.${SIDEBAR_EVENT}`, `event.${INSPECTOR_EVENT}`];
    // Starting work (068) adds exactly one page-callable method, `startWork`, answered only for the
    // main window; it takes a project id, an action, and a slug, a free-text line's title, or an
    // idea, never a command. No event is added.
    expect(START_WORK_METHOD).toBe('startWork');
    const after067 = ['win.startDrag', 'win.zoom', `event.${STATUS_BAR_EVENT}`, `event.${WHATS_NEW_EVENT}`, ...viewEvents, PROJECT_MENU_METHOD, GET_SETTINGS_METHOD, SET_SETTING_METHOD, HAND_OFF_METHOD, JOB_MENU_METHOD, VIEW_STATE_METHOD, GET_ABOUT_METHOD];
    // Close on Escape (073) adds exactly one page-callable method, `closeAbout`, answered only for the
    // About window, with no params; it closes only that window. `win.close` stays disabled: on the
    // main window it quits the app. No event is added.
    expect(CLOSE_ABOUT_METHOD).toBe('closeAbout');
    const after068 = [...after067, START_WORK_METHOD];
    const after073 = [...after068, CLOSE_ABOUT_METHOD];
    // New Exploration… and Run Next in the menus (075) add exactly one pushed event, `startwork`,
    // right after the View menu's events, which the page only receives (a request it checks, never
    // a command); no page-callable method is added or changed.
    expect(START_WORK_EVENT).toBe('startwork');
    const at = after073.indexOf(`event.${INSPECTOR_EVENT}`) + 1;
    const after075 = [...after073.slice(0, at), `event.${START_WORK_EVENT}`, ...after073.slice(at)];
    // An epic's right-click menu (076) adds exactly one page-callable method, `epicMenu`, answered
    // only for the main window; it takes a project id and an epic slug, never a thread id, link, or
    // path. No event is added.
    expect(EPIC_MENU_METHOD).toBe('epicMenu');
    const after076 = [...after075, EPIC_MENU_METHOD];
    // The desk widget (092) adds two pushed events, right after `startwork`: `deskwidget` (the
    // setting, so the Settings window's checkbox follows the menus) and `openjob` (a pill's click: a
    // request the main window's page checks, then selects the job). And three page-callable methods,
    // each answered only for the widget window: `openJob` (a project id and a job id), `showAndon` (no
    // params), and `fitWidget` (the glass's height). No `win.*` entry is added: the widget's glass
    // drags through the existing `win.startDrag`.
    const DESK_WIDGET_EVENT = 'deskwidget';
    const FIT_WIDGET_METHOD = 'fitWidget';
    const ENTER_MINI_METHOD = 'enterMini';
    expect(OPEN_JOB_EVENT).toBe('openjob');
    expect([OPEN_JOB_METHOD, SHOW_ANDON_METHOD]).toEqual(['openJob', 'showAndon']);
    const atWork = after076.indexOf(`event.${START_WORK_EVENT}`) + 1;
    const after092 = [...after076.slice(0, atWork), `event.${DESK_WIDGET_EVENT}`, `event.${OPEN_JOB_EVENT}`, ...after076.slice(atWork), OPEN_JOB_METHOD, SHOW_ANDON_METHOD, FIT_WIDGET_METHOD];
    expect(after092.filter((e) => !after076.includes(String(e)))).toEqual(['event.deskwidget', 'event.openjob', 'openJob', 'showAndon', 'fitWidget']);
    // Mini mode (100) retired the desk widget (`deskwidget` went) and added `enterMini`.
    const after100 = [...after092.filter((e) => e !== `event.${DESK_WIDGET_EVENT}`), ENTER_MINI_METHOD];
    // The Ribbon (andon-ribbon-window) retires mini mode: `fitWidget` and `enterMini` go; two pushed
    // events are added after `openjob`, `openproject` (a project's name on the Ribbon: a request the
    // main window's page checks, then selects the project) and `ribbon` (the Ribbon page's settings
    // and allowed width); and three page-callable methods, each answered only for the Ribbon window:
    // `fitRibbon` (its window's size), `openThread` (a project id and a job id), and `openProject` (a
    // project id). `openJob` and `showAndon` now answer only the Ribbon window.
    expect([OPEN_PROJECT_EVENT, RIBBON_EVENT]).toEqual(['openproject', 'ribbon']);
    expect([FIT_RIBBON_METHOD, OPEN_THREAD_METHOD, OPEN_PROJECT_METHOD]).toEqual(['fitRibbon', 'openThread', 'openProject']);
    const atJob = after100.indexOf(`event.${OPEN_JOB_EVENT}`) + 1;
    const afterRibbon = [...after100.slice(0, atJob), `event.${OPEN_PROJECT_EVENT}`, `event.${RIBBON_EVENT}`, ...after100.slice(atJob).filter((e) => e !== FIT_WIDGET_METHOD && e !== ENTER_MINI_METHOD), FIT_RIBBON_METHOD, OPEN_THREAD_METHOD, OPEN_PROJECT_METHOD];
    expect(afterRibbon.filter((e) => !after100.includes(String(e)))).toEqual(['event.openproject', 'event.ribbon', 'fitRibbon', 'openThread', 'openProject']);
    expect(after100.filter((e) => !afterRibbon.includes(String(e)))).toEqual(['fitWidget', 'enterMini']);
    // Ribbon polish: plus exactly one Tiny JS page API, `tiny.app.mousePosition()` (the Ribbon page polls
    // the cursor while Andon is inactive, so hover works without a click first), and no method or event.
    // The gate matches the wire name, not the method: Tiny JS's `runtime/tiny.js` sends
    // `app.mousePosition()` as `app.mouse` (ribbon-poll-allowlist: `app.mousePosition` never matched).
    const MOUSE_WIRE = 'app.mouse';
    const afterPolish = [...afterRibbon, MOUSE_WIRE];
    expect(afterPolish.filter((e) => !afterRibbon.includes(String(e)))).toEqual(['app.mouse']);
    expect(cfg.api).toEqual({ disable: ['*'], enable: afterPolish });
    const enable = isRecord(cfg.api) && Array.isArray(cfg.api.enable) ? cfg.api.enable : [];
    const events = (list: readonly unknown[]): unknown[] => list.filter((e) => typeof e === 'string' && e.startsWith('event.'));
    const methods = (list: readonly unknown[]): unknown[] => list.filter((e) => typeof e === 'string' && !e.startsWith('event.') && !e.startsWith('win.') && !e.startsWith('app.'));
    // 063: the 059 list, plus the new events, plus exactly one method
    expect(after063.filter((e) => !after059.includes(String(e)))).toEqual([...newEvents, VIEW_STATE_METHOD]);
    // 065: the 063 list plus exactly one method, getAbout; 067: plus exactly one event, backlog
    expect(after067.filter((e) => !after063.includes(String(e)))).toEqual([`event.${BACKLOG_EVENT}`, GET_ABOUT_METHOD]);
    // 068: the 067 list plus exactly one method, startWork
    expect(after068.filter((e) => !after067.includes(String(e)))).toEqual([START_WORK_METHOD]);
    // 073: the 068 list plus exactly one method, closeAbout
    expect(after073.filter((e) => !after068.includes(String(e)))).toEqual([CLOSE_ABOUT_METHOD]);
    // 075: the 073 list plus exactly one event, startwork
    expect(after075.filter((e) => !after073.includes(String(e)))).toEqual([`event.${START_WORK_EVENT}`]);
    // 076: the 075 list plus exactly one method, epicMenu, and no event
    expect(after076.filter((e) => !after075.includes(String(e)))).toEqual([EPIC_MENU_METHOD]);
    // 092: the 076 list plus the two events and the three methods above; 100: less deskwidget, plus
    // enterMini; the Ribbon: less fitWidget and enterMini, plus two events and three methods
    expect(after076.every((e) => enable.includes(e))).toBe(true);
    expect(enable).toHaveLength(after076.length + 9);
    expect(enable.filter((e) => typeof e === 'string' && e.startsWith('app.'))).toEqual(['app.mouse']);
    expect(enable).not.toContain('app.mousePosition');
    expect(enable).not.toContain('event.deskwidget');
    expect(enable).not.toContain('fitWidget');
    expect(enable).not.toContain('enterMini');
    expect(enable).not.toContain('win.close');
    expect(enable.filter((e) => typeof e === 'string' && e.startsWith('win.'))).toEqual(['win.startDrag', 'win.zoom']);
    expect(methods(enable)).toEqual([...methods(after059), 'setViewState', 'getAbout', 'startWork', 'closeAbout', 'epicMenu', 'openJob', 'showAndon', 'fitRibbon', 'openThread', 'openProject']);
    expect(events(enable)).toEqual(['event.statusbar', 'event.whatsnew', ...viewEvents, 'event.startwork', 'event.openjob', 'event.openproject', 'event.ribbon']);
    expect(cfg.inject).toBeUndefined();
  });

  test('the backend exports exactly those fifteen api methods: five more than after 076 (the Ribbon\'s)', () => {
    const adapter = readFileSync(join(import.meta.dir, ADAPTER), 'utf8');
    const block = /^export const api = \{\n([\s\S]*?)^\};$/m.exec(adapter)?.[1] ?? '';
    const before = [PROJECT_MENU_METHOD, GET_SETTINGS_METHOD, SET_SETTING_METHOD, HAND_OFF_METHOD, JOB_MENU_METHOD, VIEW_STATE_METHOD, GET_ABOUT_METHOD, START_WORK_METHOD, CLOSE_ABOUT_METHOD, EPIC_MENU_METHOD];
    expect([...block.matchAll(/^  (\w+):/gm)].map((m) => m[1])).toEqual([...before, OPEN_JOB_METHOD, SHOW_ANDON_METHOD, FIT_RIBBON_METHOD, OPEN_THREAD_METHOD, OPEN_PROJECT_METHOD]);
    expect([...block.matchAll(/^  (\w+):/gm)].map((m) => m[1])).toEqual(['projectMenu', 'getSettings', 'setSetting', 'handOff', 'jobMenu', 'setViewState', 'getAbout', 'startWork', 'closeAbout', 'epicMenu', 'openJob', 'showAndon', 'fitRibbon', 'openThread', 'openProject']);
  });

  test('Ribbon AC2, AC6: each Ribbon method checks the Ribbon window first, and the page calls them by the same names', () => {
    const adapter = readFileSync(join(import.meta.dir, ADAPTER), 'utf8');
    const first = (fn: string): string | undefined => new RegExp(`export async function ${fn}\\([^)]*\\)[^{]*\\{\\n([^\\n]*)`).exec(adapter)?.[1]?.trim();
    for (const fn of ['openJob', 'showAndon', 'fitRibbon', 'openThread', 'openProject']) {
      expect({ fn, first: first(fn) }).toEqual({ fn, first: 'if (!fromRibbonWindow(meta)) return false;' });
      expect(adapter).toContain(`  ${fn}: (params: unknown, app: MacApp, meta: unknown): Promise<boolean> => ${fn}(params, app, meta),`);
    }
    const ui = readFileSync(join(repoDir, 'apps', 'andon-ui', 'src', 'ribbon.ts'), 'utf8');
    expect(ui).toContain(`export const OPEN_JOB_METHOD = '${OPEN_JOB_METHOD}';`);
    expect(ui).toContain(`export const SHOW_ANDON_METHOD = '${SHOW_ANDON_METHOD}';`);
    expect(ui).toContain(`export const FIT_RIBBON_METHOD = '${FIT_RIBBON_METHOD}';`);
    expect(ui).toContain(`export const OPEN_THREAD_METHOD = '${OPEN_THREAD_METHOD}';`);
    expect(ui).toContain(`export const OPEN_PROJECT_METHOD = '${OPEN_PROJECT_METHOD}';`);
    expect(ui).toContain(`export const RIBBON_EVENT = '${RIBBON_EVENT}';`);
  });

  test('Ribbon AC2: the Ribbon window loads the UI\'s Ribbon view from the service, the page the UI mounts for it', () => {
    expect(RIBBON_QUERY).toBe('?shell=mac&view=ribbon');
    expect(ribbonUrl(DEFAULT_PORT, { style: 'capsules', align: 'center', edge: 'top', width: 800 }).startsWith(`http://127.0.0.1:${DEFAULT_PORT}/?shell=mac&view=ribbon&`)).toBe(true);
    const ui = readFileSync(join(repoDir, 'apps', 'andon-ui', 'src', 'sidebar.ts'), 'utf8');
    expect(ui.includes("view === 'ribbon'")).toBe(true);
    expect(ui.includes("view === 'mini'")).toBe(false);
    const ribbon = readFileSync(join(repoDir, 'apps', 'andon-ui', 'src', 'ribbon.ts'), 'utf8');
    for (const q of ["q.get('style')", "q.get('align')", "q.get('edge')", "q.get('width')"]) expect(ribbon).toContain(q);
    const main = readFileSync(join(repoDir, 'apps', 'andon-ui', 'main.ts'), 'utf8');
    expect(main.includes('Ribbon')).toBe(true);
    expect(main.includes('MiniView')).toBe(false);
    expect(main.includes('DeskWidget')).toBe(false);
  });

  test('076 AC3: epicMenu checks the main window first, and the page asks by the same method name', () => {
    const adapter = readFileSync(join(import.meta.dir, ADAPTER), 'utf8');
    const body = /export async function showEpicMenu\([^)]*\)[^{]*\{\n([^\n]*)/.exec(adapter)?.[1]?.trim();
    expect(body).toBe('if (!fromMainWindow(meta) && !fromRibbonWindow(meta)) return;'); // Ribbon AC6: the Ribbon window too
    const job = /export async function showJobMenu\([^)]*\)[^{]*\{\n([^\n]*)/.exec(adapter)?.[1]?.trim();
    expect(job).toBe('if (!fromMainWindow(meta) && !fromRibbonWindow(meta)) return;');
    expect(adapter).toContain('  jobMenu: (params: unknown, app: MacApp, meta: unknown): Promise<void> => showJobMenu(params, app, meta),');
    expect(adapter).toContain('  epicMenu: (params: unknown, app: MacApp, meta: unknown): Promise<void> => showEpicMenu(params, app, meta),');
    const ui = readFileSync(join(repoDir, 'apps', 'andon-ui', 'src', 'epicmenu.ts'), 'utf8');
    expect(ui).toContain(`export const EPIC_MENU_METHOD = '${EPIC_MENU_METHOD}';`);
  });

  test('073 AC5: closeAbout checks the About window first, then that no params came, and the page closes by the same method name', () => {
    const adapter = readFileSync(join(import.meta.dir, ADAPTER), 'utf8');
    const body = /export async function closeAbout\([^)]*\)[^{]*\{\n([^\n]*)\n([^\n]*)/.exec(adapter);
    expect(body?.[1]?.trim()).toBe('if (!fromAboutWindow(meta)) return false;');
    expect(body?.[2]?.trim()).toBe('if (!noParams(params)) return false;');
    expect(adapter).toContain('  closeAbout: (params: unknown, app: MacApp, meta: unknown): Promise<boolean> => closeAbout(params, app, meta),');
    const ui = readFileSync(join(repoDir, 'apps', 'andon-ui', 'src', 'about.ts'), 'utf8');
    expect(ui).toContain(`export const CLOSE_ABOUT_METHOD = '${CLOSE_ABOUT_METHOD}';`);
  });

  test('068 AC4: startWork checks the main window first, and the page starts work by the same method name', () => {
    const adapter = readFileSync(join(import.meta.dir, ADAPTER), 'utf8');
    const body = /export async function startWork\([^)]*\)[^{]*\{\n([^\n]*)/.exec(adapter)?.[1]?.trim();
    expect(body).toBe('if (!fromMainWindow(meta)) return null;');
    expect(adapter).toContain('  startWork: (params: unknown, app: MacApp, meta: unknown): Promise<HandoffOutcome | null> => startWork(params, app, meta),');
    const ui = readFileSync(join(repoDir, 'apps', 'andon-ui', 'src', 'startwork.ts'), 'utf8');
    expect(ui).toContain(`export const START_WORK_METHOD = '${START_WORK_METHOD}';`);
  });

  test('065 AC3: getAbout checks the About window first, takes no params, and the page asks by the same method name', () => {
    const adapter = readFileSync(join(import.meta.dir, ADAPTER), 'utf8');
    const body = /export async function getAbout\([^)]*\)[^{]*\{\n([^\n]*)/.exec(adapter)?.[1]?.trim();
    expect(body).toBe('if (!fromAboutWindow(meta)) return null;');
    expect(adapter).toContain('  getAbout: (_params: unknown, _app: MacApp, meta: unknown): Promise<About | null> => getAbout(meta),');
    const ui = readFileSync(join(repoDir, 'apps', 'andon-ui', 'src', 'about.ts'), 'utf8');
    expect(ui).toContain(`export const GET_ABOUT_METHOD = '${GET_ABOUT_METHOD}';`);
  });

  test('the view-state method checks the main window first, and the page reports by the same method name', () => {
    const adapter = readFileSync(join(import.meta.dir, ADAPTER), 'utf8');
    const body = /export async function setViewState\([^)]*\)[^{]*\{\n([^\n]*)/.exec(adapter)?.[1]?.trim();
    expect(body).toBe('if (!fromMainWindow(meta)) return null;');
    expect(adapter).toContain('  setViewState: (params: unknown, app: MacApp, meta: unknown): Promise<ViewState | null> => setViewState(params, app, meta),');
    const ui = readFileSync(join(repoDir, 'apps', 'andon-ui', 'src', 'sidebar.ts'), 'utf8');
    expect(ui).toContain(`export const VIEW_STATE_METHOD = '${VIEW_STATE_METHOD}';`);
  });

  test('the job menu takes the params, the app, and the meta (it answers only the main and Ribbon windows), and the page asks by the same method name', () => {
    const adapter = readFileSync(join(import.meta.dir, ADAPTER), 'utf8');
    expect(adapter).toContain('  jobMenu: (params: unknown, app: MacApp, meta: unknown): Promise<void> => showJobMenu(params, app, meta),');
    const ui = readFileSync(join(repoDir, 'apps', 'andon-ui', 'src', 'jobmenu.ts'), 'utf8');
    expect(ui).toContain(`export const JOB_MENU_METHOD = '${JOB_MENU_METHOD}';`);
  });

  test('the hand-off checks the main window first', () => {
    const adapter = readFileSync(join(import.meta.dir, ADAPTER), 'utf8');
    const body = /export async function handOff\([^)]*\)[^{]*\{\n([^\n]*)/.exec(adapter)?.[1]?.trim();
    expect(body).toBe('if (!fromMainWindow(meta)) return null;');
    expect(adapter).toContain('  handOff: (params: unknown, app: MacApp, meta: unknown): Promise<HandoffOutcome | null> => handOff(params, app, meta),');
  });

  test('the page hands off by the same method name', () => {
    const ui = readFileSync(join(repoDir, 'apps', 'andon-ui', 'src', 'handoff.ts'), 'utf8');
    expect(ui).toContain(`export const HAND_OFF_METHOD = '${HAND_OFF_METHOD}';`);
  });

  test('both settings methods check the window first', () => {
    const adapter = readFileSync(join(import.meta.dir, ADAPTER), 'utf8');
    for (const fn of ['getSettings', 'setSetting']) {
      const body = new RegExp(`export async function ${fn}\\([^)]*\\)[^{]*\\{\\n([^\\n]*)`).exec(adapter)?.[1]?.trim();
      expect({ fn, first: body }).toEqual({ fn, first: 'if (!fromSettingsWindow(meta)) return null;' });
    }
  });

  test('the Settings page asks by the same method names', () => {
    const ui = readFileSync(join(repoDir, 'apps', 'andon-ui', 'src', 'settings.ts'), 'utf8');
    expect(ui).toContain(`export const GET_SETTINGS_METHOD = '${GET_SETTINGS_METHOD}';`);
    expect(ui).toContain(`export const SET_SETTING_METHOD = '${SET_SETTING_METHOD}';`);
  });

  test('the page asks for the project menu by the same method name', () => {
    const ui = readFileSync(join(repoDir, 'apps', 'andon-ui', 'src', 'projectmenu.ts'), 'utf8');
    expect(ui).toContain(`export const PROJECT_MENU_METHOD = '${PROJECT_MENU_METHOD}';`);
  });

  test("the page listens for the same event name the Mac app pushes", () => {
    const ui = readFileSync(join(repoDir, 'apps', 'andon-ui', 'src', 'sidebar.ts'), 'utf8');
    expect(ui).toContain(`export const STATUS_BAR_EVENT = '${STATUS_BAR_EVENT}';`);
  });

  test('the backend entry is the Bun bundle', () => {
    expect(join(appDir, String(cfg.backend))).toBe(BACKEND_OUT);
  });

  test('the app is a regular app (a Dock icon, the window shown at launch) with the unlit lantern as its icon', () => {
    expect('activation' in cfg).toBe(false);
    expect(cfg.icon).toBe('assets/icon.png');
    expect(existsSync(join(appDir, 'assets', 'icon.png'))).toBe(true);
  });
});

test('the bundle is one self-contained ESM file with the repo fixed in, and no service command (062 AC8)', async () => {
  const js = await bundleBackend({ repo: '/the/repo' });
  expect(js).not.toMatch(/^\s*import\s/m); // nothing left to resolve under txiki
  expect(js).not.toMatch(/\brequire\(/);
  expect(js).not.toContain('__ANDON_REPO__');
  expect(js).toContain('"/the/repo"');
  expect(js).not.toContain('__ANDON_BUN__');
  // 065 AC3: the app's version, apps/andon/package.json `version`, is fixed in too
  expect(js).not.toContain('__ANDON_VERSION__');
  expect(js).toContain(JSON.stringify(await appVersion()));
  expect(js).not.toContain('andon-service');
  expect(js).toContain('factory service install');
  expect(js).toMatch(/export\s*\{[^}]*\binit\b/);
  expect(js).toMatch(/export\s*\{[^}]*\bonTray\b/);
  expect(js).toMatch(/export\s*\{[^}]*\bonMenu\b/);
  expect(js).toMatch(/export\s*\{[^}]*\bonNavigate\b/);
  expect(js).toMatch(/export\s*\{[^}]*\bonContextMenu\b/);
  expect(js).toMatch(/export\s*\{[^}]*\bonSystem\b/); // the Ribbon follows displays plugged and unplugged
  expect(js).toMatch(/export\s*\{[^}]*\bapi\b/);
});

test('Ribbon AC8: decision 10 carries the approved Ribbon amendment in place of the mini mode one', () => {
  const decisions = readFileSync(join(repoDir, 'docs', 'decisions.md'), 'utf8');
  const ten = decisions.slice(decisions.indexOf('10. **Andon architecture:**'), decisions.indexOf('\n11. '));
  expect(ten.length).toBeGreaterThan(0);
  expect(ten).toContain('brief `factory/briefs/andon-ribbon-window.md`');
  expect(ten).toContain('2026-12-02');
  const flat = ten.replace(/\s+/g, ' ');
  expect(flat).toContain(
    "mini mode is retired, and the Mac app has a Ribbon, a remembered toggle independent of the main window (Window → Ribbon, ⇧⌘R, and the tray menu): a transparent strip of job chips hugging the top or bottom edge of one display, floating on every Space and hidden when nothing runs, with its style, alignment, edge, and display as remembered settings. Its view is a page of the Andon UI fed by the same `/events?settled=summary` stream as the board, so the Mac app stays thin and runs no contract code.",
  );
  expect(flat).not.toContain("main window has a mini mode");
  expect(flat).not.toContain('desktop-level window');
});

test('Ribbon AC7: no mini window, Mini Mode item, ⇧⌘M, shrink button, enterMini, fitWidget, or MINI_/WIDGET_ placement code is left', () => {
  const read = (dir: string): Array<{ file: string; text: string }> =>
    readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter((f) => /\.(ts|svelte)$/.test(f) && !f.endsWith('.test.ts') && !f.includes('node_modules') && !f.startsWith('build'))
      .sort()
      .map((f) => ({ file: f, text: readFileSync(join(dir, f), 'utf8') }));
  const files = [...read(join(appDir, 'src')), ...read(join(repoDir, 'apps', 'andon-ui', 'src'))];
  expect(files.length).toBeGreaterThan(20);
  const gone = /\bMINI_[A-Z_]+|\bWIDGET_(?:WIDTH|MIN_|MAX_|OPEN_|SIZE|MARGIN|PLACES)[A-Z_]*|\bminiWindow\b|\bMINI_WINDOW_ID\b|'mini'|\benterMini|\bENTER_MINI_METHOD\b|\bfitWidget\b|\bFIT_WIDGET\b|\bwidgetPlacement\b|\bwidgetHeightCap\b|Mini Mode|\bonshrink\b|deskWidgetPlaces/;
  for (const { file, text } of files) expect({ file, hit: gone.exec(text)?.[0] ?? null }).toEqual({ file, hit: null });
  const menus = readFileSync(join(appDir, 'src', 'appmenu.ts'), 'utf8');
  expect(menus).not.toMatch(/key: 'M'|KEY_EQUIVALENT = 'M'/);
  expect(existsSync(join(appDir, 'src', 'widget.ts'))).toBe(false);
});

test('100 AC7: no window is ever set to the desktop level', () => {
  for (const f of ['backend.ts', 'appmenu.ts']) expect({ f, desktop: readFileSync(join(import.meta.dir, f), 'utf8').includes("'desktop'") }).toEqual({ f, desktop: false });
});
