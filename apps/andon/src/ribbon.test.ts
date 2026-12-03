import { describe, expect, test } from 'bun:test';
import { RIBBON_WINDOW_ID } from './appmenu';
import {
  FIT_RIBBON_METHOD,
  OPEN_JOB_METHOD,
  OPEN_PROJECT_METHOD,
  OPEN_THREAD_METHOD,
  RIBBON_EVENT,
  RIBBON_GAP,
  RIBBON_SIDE_MARGIN,
  SHOW_ANDON_METHOD,
  fitRequest,
  fromRibbonWindow,
  emptiesRibbon,
  isProjectId,
  isRibbonItemId,
  openJobPayload,
  openJobRequest,
  openProjectPayload,
  openProjectRequest,
  parseRibbonItemId,
  ribbonDisplay,
  ribbonItemId,
  ribbonMenuItems,
  ribbonPlacement,
  ribbonPush,
  ribbonWidth,
  storedDisplay,
} from './ribbon';
import type { RibbonScreen } from './ribbon';
import { RIBBON_EDGES } from './settings';
import type { RibbonLook } from './settings';

describe('the Ribbon page methods answer only the Ribbon window', () => {
  test('the method names, as the page calls them', () => {
    expect([OPEN_JOB_METHOD, SHOW_ANDON_METHOD, FIT_RIBBON_METHOD, OPEN_THREAD_METHOD, OPEN_PROJECT_METHOD]).toEqual(['openJob', 'showAndon', 'fitRibbon', 'openThread', 'openProject']);
  });

  test("meta.window must be the Ribbon window's id", () => {
    expect(RIBBON_WINDOW_ID).toBe('ribbon');
    expect(fromRibbonWindow({ window: 'ribbon' })).toBe(true);
    expect(fromRibbonWindow({ window: 'ribbon', origin: 'http://127.0.0.1:8766' })).toBe(true);
    for (const meta of [{ window: 'main' }, { window: 'settings' }, { window: 'mini' }, { window: 'Ribbon' }, { window: '' }, {}, null, undefined, 'ribbon', { window: ['ribbon'] }]) {
      expect({ meta, ok: fromRibbonWindow(meta) }).toEqual({ meta, ok: false });
    }
  });
});

describe('AC6: the open-job, open-thread, and open-project requests', () => {
  test('a project id is 12 hex digits, with @<machine> for a remote one', () => {
    for (const ok of ['aaaaaaaaaaaa', '0123456789ab', '1a2b3c4d5e6f@studio', '1a2b3c4d5e6f@mac-mini-2']) expect({ ok, valid: isProjectId(ok) }).toEqual({ ok, valid: true });
    for (const bad of ['', 'factory', 'AAAAAAAAAAAA', 'aaaaaaaaaaa', 'aaaaaaaaaaaaa', 'aaaaaaaaaaaa@', 'aaaaaaaaaaaa@-x', 'aaaaaaaaaaaa@x-', 'aaaaaaaaaaaa@Studio', 'aaaaaaaaaaaa@a/b', '../aaaaaaaaaa', 1, null]) {
      expect({ bad, valid: isProjectId(bad) }).toEqual({ bad, valid: false });
    }
  });

  test('a job request is exactly a well-formed project id and job id; anything else is refused', () => {
    expect(openJobRequest({ project: 'aaaaaaaaaaaa', job: '106-andon-ribbon-window' })).toEqual({ project: 'aaaaaaaaaaaa', job: '106-andon-ribbon-window' });
    expect(openJobRequest({ job: '001-a', project: '1a2b3c4d5e6f@studio' })).toEqual({ project: '1a2b3c4d5e6f@studio', job: '001-a' });
    const bad: unknown[] = [
      null,
      undefined,
      'aaaaaaaaaaaa/001-a',
      [],
      {},
      { project: 'aaaaaaaaaaaa' },
      { job: '001-a' },
      { project: 'aaaaaaaaaaaa', job: 'a-001' },
      { project: 'aaaaaaaaaaaa', job: '001-A' },
      { project: 'aaaaaaaaaaaa', job: '001-a/../x' },
      { project: 'factory', job: '001-a' },
      { project: 'aaaaaaaaaaaa', job: '001-a', extra: true },
      { project: 'aaaaaaaaaaaa', job: '001-a', thread: 'thread-A' },
      { project: 'aaaaaaaaaaaa', job: 1 },
    ];
    for (const p of bad) expect({ p, req: openJobRequest(p) }).toEqual({ p, req: null });
  });

  test("the main window's events carry the job's route ref, or the project, and nothing else", () => {
    expect(openJobPayload({ project: 'aaaaaaaaaaaa', job: '001-a' })).toEqual({ project: 'aaaaaaaaaaaa', id: '001-a' });
    expect(openProjectPayload({ project: 'aaaaaaaaaaaa' })).toEqual({ project: 'aaaaaaaaaaaa' });
  });

  test('a project request is exactly a well-formed project id', () => {
    expect(openProjectRequest({ project: 'aaaaaaaaaaaa' })).toEqual({ project: 'aaaaaaaaaaaa' });
    expect(openProjectRequest({ project: '1a2b3c4d5e6f@studio' })).toEqual({ project: '1a2b3c4d5e6f@studio' });
    for (const p of [null, undefined, {}, [], 'aaaaaaaaaaaa', { project: 'factory' }, { project: 'aaaaaaaaaaaa', job: '001-a' }, { project: 'aaaaaaaaaaaa', extra: 1 }, { pid: 'aaaaaaaaaaaa' }, { project: 1 }]) {
      expect({ p, req: openProjectRequest(p) }).toEqual({ p, req: null });
    }
  });
});

describe('AC2: the fit request', () => {
  test('exactly a whole width and height, both at least 1, or both 0 (hide)', () => {
    expect(fitRequest({ width: 420, height: 34 })).toEqual({ width: 420, height: 34 });
    expect(fitRequest({ height: 1, width: 1 })).toEqual({ width: 1, height: 1 });
    expect(fitRequest({ width: 0, height: 0 })).toEqual({ width: 0, height: 0 });
    expect(emptiesRibbon({ width: 0, height: 0 })).toBe(true);
    expect(emptiesRibbon({ width: 420, height: 34 })).toBe(false);
    const bad: unknown[] = [
      null,
      undefined,
      {},
      [420, 34],
      { width: 420 },
      { height: 34 },
      { width: 420, height: 34, x: 0 },
      { width: 420.5, height: 34 },
      { width: 420, height: 34.5 },
      { width: 0, height: 34 },
      { width: 420, height: 0 },
      { width: -1, height: 34 },
      { width: 420, height: -34 },
      { width: '420', height: 34 },
      { width: 420, height: Number.NaN },
      { width: Number.POSITIVE_INFINITY, height: 34 },
      { width: 100000, height: 34 },
    ];
    for (const p of bad) expect({ p, req: fitRequest(p) }).toEqual({ p, req: null });
  });
});

/** The main display: a 1728x1117 frame with a 25-point menu bar and a 70-point Dock at the bottom. */
const MAIN: RibbonScreen = { uid: 'MAIN', name: 'Built-in Retina Display', primary: true, x: 0, y: 0, width: 1728, height: 1117, visible: { x: 0, y: 25, width: 1728, height: 1022 } };
/** The same display with the Dock hidden: the visible frame runs to the screen's bottom. */
const DOCK_HIDDEN: RibbonScreen = { ...MAIN, visible: { x: 0, y: 25, width: 1728, height: 1092 } };
/** A second display, left of the main one, with a Dock on its left side. */
const SIDE: RibbonScreen = { uid: 'SIDE', name: 'Studio Display', primary: false, x: -2560, y: -200, width: 2560, height: 1440, visible: { x: -2480, y: -175, width: 2480, height: 1415 } };

describe('AC3: where the Ribbon sits', () => {
  const size = { width: 400, height: 34 };

  test('top: the gap below the visible frame\'s top (just below the menu bar); bottom: the gap above its bottom (just above the Dock)', () => {
    expect(RIBBON_GAP).toBeGreaterThan(0);
    expect(ribbonPlacement(MAIN, 'top', 'center', size).y).toBe(25 + RIBBON_GAP);
    expect(ribbonPlacement(MAIN, 'bottom', 'center', size).y).toBe(25 + 1022 - RIBBON_GAP - 34);
    // the Dock hidden: the visible frame's bottom is the screen's bottom
    expect(ribbonPlacement(DOCK_HIDDEN, 'bottom', 'center', size).y).toBe(1117 - RIBBON_GAP - 34);
    expect(ribbonPlacement(SIDE, 'top', 'left', size).y).toBe(-175 + RIBBON_GAP);
    expect(ribbonPlacement(SIDE, 'bottom', 'right', size).y).toBe(-175 + 1415 - RIBBON_GAP - 34);
  });

  test('left and right keep the side margin in from that side of the visible frame; center is on its midpoint', () => {
    expect(RIBBON_SIDE_MARGIN).toBeGreaterThan(0);
    for (const edge of RIBBON_EDGES) {
      for (const s of [MAIN, DOCK_HIDDEN, SIDE]) {
        const v = s.visible;
        expect(ribbonPlacement(s, edge, 'left', size).x).toBe(v.x + RIBBON_SIDE_MARGIN);
        expect(ribbonPlacement(s, edge, 'right', size).x + size.width).toBe(v.x + v.width - RIBBON_SIDE_MARGIN);
        const c = ribbonPlacement(s, edge, 'center', size);
        expect(c.x + size.width / 2).toBe(v.x + v.width / 2);
      }
    }
  });

  test('a centered window resized from w1 to w2 moves x by (w1 - w2) / 2; left and right keep their pinned side', () => {
    for (const s of [MAIN, SIDE]) {
      const resizes: Array<[number, number]> = [
        [400, 520],
        [520, 300],
        [64, 1200],
      ];
      for (const [w1, w2] of resizes) {
        const a = ribbonPlacement(s, 'top', 'center', { width: w1, height: 34 });
        const b = ribbonPlacement(s, 'top', 'center', { width: w2, height: 34 });
        expect(b.x - a.x).toBe((w1 - w2) / 2);
        expect(b.y).toBe(a.y);
        expect(ribbonPlacement(s, 'top', 'left', { width: w2, height: 34 }).x).toBe(ribbonPlacement(s, 'top', 'left', { width: w1, height: 34 }).x);
        const r1 = ribbonPlacement(s, 'top', 'right', { width: w1, height: 34 });
        const r2 = ribbonPlacement(s, 'top', 'right', { width: w2, height: 34 });
        expect(r2.x + w2).toBe(r1.x + w1);
      }
    }
    // a taller window at the bottom grows upward: its bottom stays put
    const short = ribbonPlacement(MAIN, 'bottom', 'center', { width: 400, height: 34 });
    const tall = ribbonPlacement(MAIN, 'bottom', 'center', { width: 400, height: 200 });
    expect(tall.y + 200).toBe(short.y + 34);
  });

  test('the placement is in whole points', () => {
    const p = ribbonPlacement(MAIN, 'top', 'center', { width: 401, height: 34 });
    expect(Number.isInteger(p.x) && Number.isInteger(p.y)).toBe(true);
  });

  test('the allowed width is the visible width less both side margins', () => {
    expect(ribbonWidth(MAIN)).toBe(1728 - 2 * RIBBON_SIDE_MARGIN);
    expect(ribbonWidth(SIDE)).toBe(2480 - 2 * RIBBON_SIDE_MARGIN);
  });
});

describe('AC4: which display', () => {
  test('the stored display while connected; else the main display; else the first usable one; none usable: null', () => {
    expect(ribbonDisplay([MAIN, SIDE], 'SIDE')).toBe(SIDE);
    expect(ribbonDisplay([MAIN, SIDE], 'MAIN')).toBe(MAIN);
    expect(ribbonDisplay([SIDE, MAIN], 'GONE')).toBe(MAIN);
    expect(ribbonDisplay([SIDE, MAIN], null)).toBe(MAIN);
    const notPrimary = { ...SIDE, uid: 'OTHER' };
    expect(ribbonDisplay([notPrimary, SIDE], 'GONE')).toBe(notPrimary);
    expect(ribbonDisplay([], 'MAIN')).toBeNull();
    expect(ribbonDisplay([{ ...MAIN, visible: { x: 0, y: 0, width: 0, height: 0 } }], 'MAIN')).toBeNull();
  });

  test('a stored uid is a non-empty string; anything else is none', () => {
    expect(storedDisplay('MAIN')).toBe('MAIN');
    for (const v of [null, undefined, '', 1, {}, ['MAIN']]) expect({ v, d: storedDisplay(v) }).toEqual({ v, d: null });
  });
});

describe('AC5: the ribbon push', () => {
  test('exactly { style, align, edge, width }', () => {
    expect(RIBBON_EVENT).toBe('ribbon');
    const look: RibbonLook = { ribbonStyle: 'bare', ribbonAlign: 'right', ribbonEdge: 'bottom' };
    expect(ribbonPush(look, 1704)).toEqual({ style: 'bare', align: 'right', edge: 'bottom', width: 1704 });
    expect(Object.keys(ribbonPush(look, 1)).sort()).toEqual(['align', 'edge', 'style', 'width']);
  });
});

describe('AC5, AC6: the Ribbon menu', () => {
  const look: RibbonLook = { ribbonStyle: 'capsules', ribbonAlign: 'center', ribbonEdge: 'top' };

  test('Show Andon, Style, Align, Edge, Move to display, Turn Off Ribbon (⇧⌘R), with the current choices checked', () => {
    const items = ribbonMenuItems(look, [MAIN, SIDE], 'SIDE');
    expect(items.map((i) => i.label ?? '—')).toEqual(['Show Andon', '—', 'Style', 'Align', 'Edge', 'Move to display', '—', 'Turn Off Ribbon']);
    expect(items.at(-1)).toEqual({ id: 'ribbon-menu:off', label: 'Turn Off Ribbon', key: 'R' });
    const sub = (label: string): unknown => items.find((i) => i.label === label)?.submenu;
    expect(sub('Style')).toEqual([
      { id: 'ribbon-menu:style:capsules', label: 'Capsules', checked: true },
      { id: 'ribbon-menu:style:bare', label: 'Bare', checked: false },
    ]);
    expect(sub('Align')).toEqual([
      { id: 'ribbon-menu:align:left', label: 'Left', checked: false },
      { id: 'ribbon-menu:align:center', label: 'Center', checked: true },
      { id: 'ribbon-menu:align:right', label: 'Right', checked: false },
    ]);
    expect(sub('Edge')).toEqual([
      { id: 'ribbon-menu:edge:top', label: 'Top', checked: true },
      { id: 'ribbon-menu:edge:bottom', label: 'Bottom', checked: false },
    ]);
    expect(sub('Move to display')).toEqual([
      { id: 'ribbon-menu:display:MAIN', label: 'Built-in Retina Display', checked: false },
      { id: 'ribbon-menu:display:SIDE', label: 'Studio Display', checked: true },
    ]);
    const other = ribbonMenuItems({ ribbonStyle: 'bare', ribbonAlign: 'left', ribbonEdge: 'bottom' }, [{ ...MAIN, name: null }], 'MAIN');
    expect(other.find((i) => i.label === 'Style')?.submenu?.find((i) => i.checked === true)?.label).toBe('Bare');
    expect(other.find((i) => i.label === 'Align')?.submenu?.find((i) => i.checked === true)?.label).toBe('Left');
    expect(other.find((i) => i.label === 'Edge')?.submenu?.find((i) => i.checked === true)?.label).toBe('Bottom');
    expect(other.find((i) => i.label === 'Move to display')?.submenu).toEqual([{ id: 'ribbon-menu:display:MAIN', label: 'Display 1', checked: true }]);
  });

  test('every item id parses back to its action; anything else is null', () => {
    expect(parseRibbonItemId(ribbonItemId('show'))).toEqual({ kind: 'show' });
    expect(parseRibbonItemId(ribbonItemId('off'))).toEqual({ kind: 'off' });
    expect(parseRibbonItemId('ribbon-menu:style:bare')).toEqual({ kind: 'setting', change: { key: 'ribbonStyle', value: 'bare' } });
    expect(parseRibbonItemId('ribbon-menu:align:right')).toEqual({ kind: 'setting', change: { key: 'ribbonAlign', value: 'right' } });
    expect(parseRibbonItemId('ribbon-menu:edge:bottom')).toEqual({ kind: 'setting', change: { key: 'ribbonEdge', value: 'bottom' } });
    expect(parseRibbonItemId('ribbon-menu:display:SIDE')).toEqual({ kind: 'display', uid: 'SIDE' });
    for (const id of ['ribbon-menu:', 'ribbon-menu:style', 'ribbon-menu:style:Bare', 'ribbon-menu:align:middle', 'ribbon-menu:edge:left', 'ribbon-menu:display:', 'ribbon-menu:nope:x', 'job-menu:copy:aaaaaaaaaaaa:001-a', 'show', 1, null]) {
      expect({ id, item: parseRibbonItemId(id) }).toEqual({ id, item: null });
    }
    expect(isRibbonItemId('ribbon-menu:off')).toBe(true);
    expect(isRibbonItemId('job-menu:copy:x:y')).toBe(false);
  });
});
