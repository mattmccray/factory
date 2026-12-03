import { describe, expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { HUB, LOCAL_FACTORY, LOCAL_NOTES, MINUTE, NOW, STUDIO_FACTORY, before, boardEvent, epic, machineEntry, machinesBody, streamJob, widgetEvents } from './fixtures';
import { ALL, boardJobs } from './projects';
import {
  BATCH_MS,
  CURSOR_POLL_MS,
  FIT_RIBBON_METHOD,
  FULL_PLAN,
  GLASS_PAD,
  NO_SIZE,
  OPEN_JOB_METHOD,
  OPEN_PROJECT_METHOD,
  OPEN_THREAD_METHOD,
  OVERLAY_GAP,
  OVERLAY_SHADOW,
  RIBBON_EVENT,
  SETTLE_MS,
  SHADOW_MARGIN,
  SHOW_ANDON_METHOD,
  STRIP_HEIGHT,
  batcher,
  chipPills,
  cursorAt,
  cursorPoll,
  cursorReader,
  firstWords,
  formKey,
  forms,
  isEmptyModel,
  layout,
  overflowPlan,
  overlayPlace,
  ribbonCaller,
  ribbonModel,
  ribbonPush,
  ribbonSettings,
  shortMachine,
  shortName,
  sizer,
  sizingPlan,
  stripAllowed,
  stripWidth,
  waitText,
  windowSize,
} from './ribbon';
import type { Item, Measure, Plan, ProjectChip, RibbonModel, Size, Timers } from './ribbon';
import { appView } from './sidebar';
import { applyEvent, emptyState } from './state';
import type { UiState } from './state';
import { MERGED_SHOW_MS, menuArmer, watchMerges, watchStart } from './widget';
import type { MenuTarget, MergeWatch } from './widget';

/** The state after the fleet's setup events and then `events`, applied as live.ts applies them. */
function stream(...events: Array<[string, unknown]>): UiState {
  let s = emptyState();
  for (const [event, data] of [...widgetEvents(), ...events]) s = applyEvent(s, event, data);
  return s;
}

/** An epic.json value as the stream sends it, with plan members in the given states. */
const epicJson = (slug: string, title: string, states: string[]): Record<string, unknown> => ({
  ...epic({ slug }),
  title,
  session: null,
  members: states.map((state, i) => ({ slug: `m${i}`, after: [], state, job: null, stage: null, blockedOn: [] })),
});

const live = { online: true, now: NOW };

describe('AC1: the view model', () => {
  const s = stream(
    [
      'board',
      boardEvent(
        LOCAL_FACTORY.id,
        [
          streamJob('108-gate', 'needs-human', { title: 'Peer reconnect backoff', note: 'gate red', stoppedBy: 'escalated', stoppedFrom: 'build', stageEnteredAt: before(14 * MINUTE) }),
          streamJob('109-b', 'build'),
          streamJob('110-r', 'review', { round: 1 }),
          streamJob('111-s', 'spec'),
          streamJob('112-a', 'approve', { round: 1, epic: 'ribbon', kind: 'member' }),
          streamJob('113-c', 'build', { epic: 'ribbon', kind: 'member' }),
          streamJob('100-m', 'merged', { endedAt: before(0) }),
        ],
        [epicJson('ribbon', 'Andon Ribbon', ['merged', 'merged', 'running', 'running', 'queued'])],
      ),
    ],
    ['board', boardEvent(LOCAL_NOTES.id, [streamJob('020-n', 'approve', { round: 1 })])],
    ['board', boardEvent(STUDIO_FACTORY.id, [streamJob('081-x', 'needs-human', { note: 'approver escalated: the API changed shape', stoppedFrom: 'approve', stageEnteredAt: before(40 * MINUTE) }), streamJob('082-y', 'spec')])],
    ['machines', machinesBody(machineEntry(HUB), machineEntry('studio'), machineEntry('mac-mini', 'down'))],
  );
  const m = ribbonModel(s, watchStart(), live);

  test('needs-you chips lead, oldest first: project, job id, the first words of why, and the wait', () => {
    expect(m.needs.map((n) => [n.name, n.job, n.reason, n.wait])).toEqual([
      ['factory', '081-x', 'approver escalated: the API…', '40m'],
      ['factory', '108-gate', 'gate red', '14m'],
    ]);
    expect(m.needs.map((n) => n.project)).toEqual([STUDIO_FACTORY.id, LOCAL_FACTORY.id]);
    // its tooltip: the mini view's text plus the job's title, and the wait
    expect(m.needs[1]?.tip).toBe('factory · 108-gate\nPeer reconnect backoff\nneeds you · gate red · waiting 14m');
  });

  test("then one chip per project with live work, in the listed projects' order, its non-needs-you pills in rank order", () => {
    expect(m.projects.map((p) => [p.key, p.name, p.remote])).toEqual([
      [LOCAL_FACTORY.id, 'factory', null],
      [LOCAL_NOTES.id, 'notes', null],
      [STUDIO_FACTORY.id, 'factory', 'studio'],
    ]);
    const factory = m.projects[0];
    expect(factory?.items.map((i) => (i.kind === 'pill' ? `${i.pill.id}:${i.pill.tone}` : `epic:${i.epic.slug}`))).toEqual(['110-r:review', '109-b:build', '111-s:spec', 'epic:ribbon']);
    expect(factory?.live).toBe(5);
    // a needs-you job is its own chip, never a pill in its project's chip; a merged one already there at load never shows
    expect(factory === undefined ? [] : chipPills(factory).map((p) => p.id)).not.toContain('108-gate');
    expect(factory === undefined ? [] : chipPills(factory).map((p) => p.id)).not.toContain('100-m');
  });

  test('each epic is a bracket with "<merged>/<members>" progress, its members in rank order', () => {
    const bracket = m.projects[0]?.items[3];
    if (bracket?.kind !== 'epic') throw new Error('no bracket');
    expect(bracket.epic.progress).toBe('2/5');
    expect(bracket.epic.pills.map((p) => [p.id, p.tone])).toEqual([
      ['112-a', 'approve'],
      ['113-c', 'build'],
    ]);
    expect(bracket.epic.tip).toBe('factory · epic Andon Ribbon\n2 of 5 members merged · 2 live');
    expect(bracket.epic.pills[0]?.tip).toBe('factory · 112-a · epic Andon Ribbon\n112-a\napprove · round 1');
  });

  test('quiet peers AC1: no chip for a down peer (the main window still shows its state)', () => {
    expect(m.off).toEqual([]);
    expect(layout(m, FULL_PLAN).map((i) => i.key)).toEqual([`need:${STUDIO_FACTORY.id}/081-x`, `need:${LOCAL_FACTORY.id}/108-gate`, `proj:${LOCAL_FACTORY.id}`, `proj:${LOCAL_NOTES.id}`, `proj:${STUDIO_FACTORY.id}`]);
  });

  test('quiet peers AC1: down peers with no live work or needs-you make an empty model, and the fit is { width: 0, height: 0 }', () => {
    const quiet = stream(['machines', machinesBody(machineEntry(HUB), machineEntry('studio', 'down'), machineEntry('mac-mini', 'down'))]);
    expect(quiet.machines.list.filter((x) => x.state === 'down').map((x) => x.name)).toEqual(['studio', 'mac-mini']);
    const empty = ribbonModel(quiet, watchStart(), live);
    expect(empty).toEqual({ needs: [], projects: [], off: [] });
    expect(isEmptyModel(empty)).toBe(true);
    const items = layout(empty, FULL_PLAN);
    expect(items).toEqual([]);
    expect(windowSize(stripWidth(items, () => 100), null, 1440)).toEqual(NO_SIZE);
  });

  test('quiet peers AC2: with down peers, a dropped connection still yields only "Andon offline"', () => {
    expect(ribbonModel(s, watchStart(), { online: false, now: NOW }).off).toEqual([{ kind: 'off', key: 'offline', text: 'Andon offline' }]);
  });

  test('a dropped connection yields only "Andon offline"; no board yields no chips', () => {
    expect(ribbonModel(s, watchStart(), { online: false, now: NOW })).toEqual({ needs: [], projects: [], off: [{ kind: 'off', key: 'offline', text: 'Andon offline' }] });
    expect(ribbonModel(emptyState(), watchStart(), live)).toEqual({ needs: [], projects: [], off: [] });
    expect(layout(ribbonModel(emptyState(), watchStart(), live), FULL_PLAN)).toEqual([]);
  });

  test('a just-merged pill is green, then leaves after MERGED_SHOW_MS', () => {
    const a = stream(['board', boardEvent(LOCAL_FACTORY.id, [streamJob('090-a', 'approve', { round: 1 })])]);
    const b = applyEvent(a, 'board', boardEvent(LOCAL_FACTORY.id, [streamJob('090-a', 'merged', { round: 1, endedAt: before(0) })]));
    let w: MergeWatch = watchMerges(watchStart(), boardJobs(a, ALL), 0);
    w = watchMerges(w, boardJobs(b, ALL), 1000);
    const green = ribbonModel(b, w, live).projects[0];
    expect(green === undefined ? [] : chipPills(green).map((p) => [p.id, p.tone, p.fills])).toEqual([['090-a', 'merged', ['cur', 'cur', 'cur', 'cur']]]);
    expect(green?.live).toBe(0);
    expect(ribbonModel(b, watchMerges(w, boardJobs(b, ALL), 1000 + MERGED_SHOW_MS - 1), live).projects).toHaveLength(1);
    expect(ribbonModel(b, watchMerges(w, boardJobs(b, ALL), 1000 + MERGED_SHOW_MS), live).projects).toEqual([]);
  });

  test('the text helpers: first words, the wait, short names', () => {
    expect(firstWords('gate red')).toBe('gate red');
    expect(firstWords('spec has 1 open question about scope')).toBe('spec has 1 open…');
    expect(firstWords('x'.repeat(40))).toBe(`${'x'.repeat(27)}…`);
    expect([waitText(30_000), waitText(14 * MINUTE), waitText(65 * MINUTE)]).toEqual(['0m', '14m', '1h05m']);
    expect(['factory', 'aegis', 'minerva', 'brain-cli', 't3-code', 'solidcraft'].map(shortName)).toEqual(['fac', 'aegis', 'min', 'brain', 't3', 'sol']);
    expect(shortMachine('mac-mini')).toBe('mini');
  });
});

// ---- the overflow plan ----

/** A model of `needs` needs-you jobs and projects with the given live job counts (ids p0, p1, …). */
function synthetic(needs: number, lives: number[]): RibbonModel {
  const projects: ProjectChip[] = lives.map((n, i) => ({ kind: 'project', key: `p${i}`, name: `project${i}`, remote: null, items: [], live: n }));
  return {
    needs: Array.from({ length: needs }, (_, i) => ({ kind: 'need', key: `p0/n${i}`, project: 'p0', name: 'project0', job: `n${i}`, reason: 'gate red', wait: '3m', since: i, tip: '' })),
    projects,
    off: [],
  };
}

/** The test's widths: a needs-you chip 150 (100 without its reason, 80 short too), a project 20 per
 *  live job plus 100 for its name (60 short), "+N projects" 40, "N need you" 60. */
const measure: Measure = (i: Item) => {
  switch (i.kind) {
    case 'need':
      return i.reason ? 150 : i.short ? 80 : 100;
    case 'project':
      return i.chip.live * 20 + (i.short ? 60 : 100);
    case 'more':
      return 40;
    case 'needs':
      return 60;
    case 'off':
      return 100;
  }
};

const summary = (p: Plan): string => `${p.stage}${p.reason ? '' : ' -reason'}${p.short ? ' short' : ''}${p.hidden.length > 0 ? ` +${p.hidden.join(',')}` : ''}${p.merged ? ' merged' : ''}`;

describe('AC2: the overflow plan', () => {
  // three needs-you (450 / 300 / 240), projects p0 (3 live: 160/120), p1 (1: 120/80), p2 (2: 140/100)
  const m = synthetic(3, [3, 1, 2]);
  const steps = [870, 869, 720, 719, 540, 539, 500, 499, 400, 399, 280, 279, 220, 219, 100, 50];

  test('narrowing walks the stages in order: fits, reasons dropped, short names, "+N projects" fewest live first, then "N need you" with projects back while they fit', () => {
    expect(steps.map((w) => [w, summary(overflowPlan(m, w, measure))])).toEqual([
      [870, '0'], // 450 + 420
      [869, '1 -reason'], // 300 + 420
      [720, '1 -reason'],
      [719, '2 -reason short'], // 240 + 300
      [540, '2 -reason short'],
      [539, '3 -reason short +p1'], // 240 + 120 + 100 + 40: p1 has the fewest live jobs
      [500, '3 -reason short +p1'],
      [499, '3 -reason short +p1,p2'], // 240 + 120 + 40
      [400, '3 -reason short +p1,p2'],
      [399, '3 -reason short +p1,p2,p0'], // 240 + 40
      [280, '3 -reason short +p1,p2,p0'],
      [279, '4 -reason short +p1,p2 merged'], // 60 + 120 + 40: p0 came back
      [220, '4 -reason short +p1,p2 merged'],
      [219, '4 -reason short +p1,p2,p0 merged'], // 60 + 40
      [100, '4 -reason short +p1,p2,p0 merged'],
      [50, '4 -reason short +p1,p2,p0 merged'], // as small as it gets: never a second row
    ]);
  });

  test('the plan never makes a strip wider than allowed while some plan fits, and widening walks back through the same states', () => {
    const down: string[] = [];
    const up: string[] = [];
    for (let w = 800; w >= 100; w -= 1) {
      const p = overflowPlan(m, w, measure);
      const width = stripWidth(layout(m, p), measure);
      if (width > w) expect({ w, stage: p.stage, hidden: p.hidden.length }).toEqual({ w, stage: 4, hidden: 3 }); // the smallest it gets
      if (down.at(-1) !== summary(p)) down.push(summary(p));
    }
    for (let w = 100; w <= 800; w += 1) {
      const p = overflowPlan(m, w, measure);
      if (up.at(-1) !== summary(p)) up.push(summary(p));
    }
    expect(up).toEqual([...down].reverse());
    // stages never go back down as the width narrows
    expect(down.map((d) => Number(d[0]))).toEqual([...down.map((d) => Number(d[0]))].sort());
  });

  test('ties in live jobs move by project id; with no needs-you chips, stage 3 is the last', () => {
    const tie = synthetic(0, [2, 2, 1]);
    expect(overflowPlan(tie, 279, measure).hidden).toEqual(['p2']);
    expect(overflowPlan(tie, 230, measure).hidden).toEqual(['p2', 'p0']);
    expect(summary(overflowPlan(tie, 10, measure))).toBe('3 -reason short +p2,p0,p1');
  });

  test('the layout follows the plan: one chip per form, "+N projects" trailing, "N need you" leading; the measured forms cover every plan', () => {
    const p = overflowPlan(m, 279, measure);
    const items = layout(m, p);
    expect(items.map((i) => i.kind)).toEqual(['needs', 'project', 'more']);
    const keys = new Set(forms(m).map(formKey));
    for (let w = 800; w >= 100; w -= 10) for (const i of layout(m, overflowPlan(m, w, measure))) expect({ w, form: formKey(i), known: keys.has(formKey(i)) }).toEqual({ w, form: formKey(i), known: true });
  });
});

// ---- the sizing plan, the sizer, and the batcher ----

/** A fake clock: timers fire only when the test advances it. */
function fakeClock(): Timers & { advance(ms: number): void; pending(): number } {
  let t = 0;
  let seq = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  return {
    set(fn, ms) {
      seq++;
      timers.set(seq, { at: t + ms, fn });
      return seq;
    },
    clear(h) {
      if (typeof h === 'number') timers.delete(h);
    },
    advance(ms) {
      const end = t + ms;
      for (;;) {
        const next = [...timers.entries()].filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
        if (next === undefined) break;
        timers.delete(next[0]);
        t = next[1].at;
        next[1].fn();
      }
      t = end;
    },
    pending: () => timers.size,
  };
}

describe('AC3: grow early, shrink late', () => {
  const small: Size = { width: 200, height: STRIP_HEIGHT };
  const big: Size = { width: 400, height: STRIP_HEIGHT };

  test('a larger size is asked before anything grows; a smaller one only after the shrink', () => {
    expect(sizingPlan(small, big, false)).toEqual({ now: big, later: null });
    expect(sizingPlan(big, small, false)).toEqual({ now: null, later: small });
    // wider but shorter (a tooltip hid while a chip grew): the larger of each now, the next later
    expect(sizingPlan({ width: 200, height: 80 }, big, false)).toEqual({ now: { width: 400, height: 80 }, later: big });
    expect(sizingPlan(big, big, false)).toEqual({ now: null, later: null });
    // an empty layout asks for nothing at all, after the chips shrank out
    expect(sizingPlan(big, NO_SIZE, false)).toEqual({ now: null, later: NO_SIZE });
    // instant (Reduced Motion): the next size at once, and only that
    expect(sizingPlan(big, small, true)).toEqual({ now: small, later: null });
    expect(sizingPlan(big, NO_SIZE, true)).toEqual({ now: NO_SIZE, later: null });
  });

  test('the sizer: the asked size is never below what shows at any step, and a new change cancels a pending shrink', () => {
    const clock = fakeClock();
    const asks: Size[] = [];
    const s = sizer((x) => asks.push(x), clock);
    s.update(big, 420);
    expect(asks).toEqual([big]); // grown before the chips grow in
    s.update(small, 420);
    expect(asks).toEqual([big]); // the chips are still shrinking: the window stays
    clock.advance(420 + SETTLE_MS - 1);
    expect(asks).toEqual([big]);
    clock.advance(1);
    expect(asks).toEqual([big, small]); // the shrink finished
    s.update(NO_SIZE, 420);
    s.update({ width: 300, height: STRIP_HEIGHT }, 420); // a job came back mid-shrink
    expect(asks).toEqual([big, small, { width: 300, height: STRIP_HEIGHT }]);
    clock.advance(1000);
    expect(asks).toHaveLength(3);
    s.update(NO_SIZE, 420);
    clock.advance(460);
    expect(asks.at(-1)).toEqual(NO_SIZE); // nothing to show: the window hides
    expect(s.asked()).toEqual(NO_SIZE);
  });

  test('Reduced Motion: the change and its single ask are immediate', () => {
    const clock = fakeClock();
    const asks: Size[] = [];
    const s = sizer((x) => asks.push(x), clock);
    s.update(big, 0);
    s.update(small, 0);
    expect(asks).toEqual([big, small]);
    expect(clock.pending()).toBe(0);
  });

  test('a tooltip or drop-down adds its borrowed height, released when it hides; nothing to show is { width: 0, height: 0 }', () => {
    const base = STRIP_HEIGHT + SHADOW_MARGIN.below;
    const borrowed = 50 + OVERLAY_GAP + Math.max(OVERLAY_SHADOW.above, OVERLAY_SHADOW.below);
    expect(windowSize(300, null, 1440)).toEqual({ width: 300 + 2 * GLASS_PAD + 2 * SHADOW_MARGIN.ends, height: base });
    expect(windowSize(300, { width: 180, height: 50 }, 1440)).toEqual({ width: 332, height: base + borrowed });
    expect(windowSize(100, { width: 220, height: 50 }, 1440)).toEqual({ width: 220 + 2 * OVERLAY_SHADOW.sides, height: base + borrowed }); // a tooltip wider than the strip
    expect(windowSize(100, { width: 2000, height: 50 }, 1440).width).toBe(1440);
    expect(windowSize(0, null, 1440)).toEqual(NO_SIZE);
    const clock = fakeClock();
    const asks: Size[] = [];
    const s = sizer((x) => asks.push(x), clock);
    s.update(windowSize(300, null, 1440), 0);
    s.update(windowSize(300, { width: 180, height: 50 }, 1440), 0); // the tooltip shows
    s.update(windowSize(300, null, 1440), 0); // and hides
    expect(asks.map((a) => a.height)).toEqual([base, base + borrowed, base]);
  });

  test('a tooltip sits below the strip at the top edge and above it at the bottom edge, inside the window less its shadow', () => {
    const panel = { width: 120, height: 50 };
    const win = { width: 400, height: windowSize(300, panel, 1440).height };
    const clear = STRIP_HEIGHT + SHADOW_MARGIN.below;
    expect(overlayPlace({ x: 100, width: 20 }, panel, win, 'top')).toEqual({ x: 50, y: clear + OVERLAY_GAP / 2 });
    expect(overlayPlace({ x: 100, width: 20 }, panel, win, 'bottom')).toEqual({ x: 50, y: win.height - clear - OVERLAY_GAP / 2 - panel.height });
    expect(overlayPlace({ x: 0, width: 20 }, panel, win, 'top').x).toBe(OVERLAY_SHADOW.sides);
    expect(overlayPlace({ x: 390, width: 10 }, panel, win, 'top').x).toBe(400 - 120 - OVERLAY_SHADOW.sides);
  });
});

describe('ribbon-polish AC3: room for the shadow', () => {
  test('SHADOW_MARGIN matches the capsules\' CSS shadow (0 6px 16px -6px), and OVERLAY_SHADOW the overlay\'s (0 6px 18px)', () => {
    expect(SHADOW_MARGIN).toEqual({ below: 16, ends: 10 });
    expect(SHADOW_MARGIN.below).toBe(6 + 16 - 6); // offset + blur + spread
    expect(SHADOW_MARGIN.ends).toBe(16 - 6); // blur + spread
    expect(OVERLAY_SHADOW).toEqual({ above: 18 - 6, below: 18 + 6, sides: 18 });
    const c = readFileSync(join(import.meta.dir, 'app.css'), 'utf8');
    expect(c).toContain('0 6px 16px -6px rgba(0, 0, 0, .6)');
    expect(c).toMatch(/SHADOW_MARGIN[^*]*\*\/\s*\n[^\n]*0 6px 16px -6px/); // a comment next to the shadow names the constant
    expect(c).toMatch(/OVERLAY_SHADOW[\s\S]{0,200}\.rb-tip, \.rb-drop \{[^}]*0 6px 18px/);
  });

  test('no overlay: the strip, its glass padding, and both end margins wide; the strip and the margin below tall; the same at either edge', () => {
    for (const content of [1, 87.5, 300, 900]) {
      expect(windowSize(content, null, 1440)).toEqual({ width: Math.ceil(content) + 2 * GLASS_PAD + 2 * SHADOW_MARGIN.ends, height: STRIP_HEIGHT + SHADOW_MARGIN.below });
    }
    expect(windowSize(0, { width: 100, height: 40 }, 1440)).toEqual(NO_SIZE);
    expect(windowSize(-3, null, 1440)).toEqual(NO_SIZE);
  });

  test('with an overlay, the panel and its shadow fit inside the window, clear of the strip and its shadow margin, at both edges', () => {
    for (const panel of [{ width: 120, height: 50 }, { width: 260, height: 140 }, { width: 80, height: 22 }]) {
      for (const content of [100, 400]) {
        const win = windowSize(content, panel, 1440);
        expect(win.height).toBe(STRIP_HEIGHT + SHADOW_MARGIN.below + panel.height + OVERLAY_GAP + Math.max(OVERLAY_SHADOW.above, OVERLAY_SHADOW.below));
        for (const anchor of [{ x: 0, width: 10 }, { x: win.width / 2, width: 30 }, { x: win.width - 5, width: 5 }]) {
          const top = overlayPlace(anchor, panel, win, 'top');
          expect(top.y).toBeGreaterThanOrEqual(STRIP_HEIGHT + SHADOW_MARGIN.below); // clear of the strip and its shadow
          expect(top.y + panel.height + OVERLAY_SHADOW.below).toBeLessThanOrEqual(win.height); // its shadow inside
          const bottom = overlayPlace(anchor, panel, win, 'bottom');
          expect(bottom.y - OVERLAY_SHADOW.above).toBeGreaterThanOrEqual(0);
          expect(bottom.y + panel.height).toBeLessThanOrEqual(win.height - STRIP_HEIGHT - SHADOW_MARGIN.below);
          for (const at of [top, bottom]) {
            expect(at.x).toBeGreaterThanOrEqual(OVERLAY_SHADOW.sides);
            expect(at.x + panel.width + OVERLAY_SHADOW.sides).toBeLessThanOrEqual(win.width);
          }
        }
      }
    }
  });

  test('the overflow plan is against the width less the glass padding and both end margins', () => {
    expect(stripAllowed(1000)).toBe(1000 - 2 * GLASS_PAD - 2 * SHADOW_MARGIN.ends);
    expect(stripAllowed(10)).toBe(0);
    const v = readFileSync(join(import.meta.dir, 'Ribbon.svelte'), 'utf8');
    expect(v).toContain('overflowPlan(model, stripAllowed(settings.width), measure)');
    // The strip sits inside the margin: the constants reach the stylesheet, which places it.
    expect(v).toContain('style:--rb-ends="{SHADOW_MARGIN.ends}px"');
    expect(v).toContain('style:--rb-below="{SHADOW_MARGIN.below}px"');
    const c = readFileSync(join(import.meta.dir, 'app.css'), 'utf8');
    expect(c).toMatch(/\.rb-strip \{[^}]*left: var\(--rb-ends\); right: var\(--rb-ends\)/);
    expect(c).toContain('.rb.edge-bottom .rb-strip { top: auto; bottom: var(--rb-below); }');
  });
});

/** A fake cursor reader: each read takes the next answer (repeating the last), and counts. */
function fakeCursor(answers: unknown[]): { read: () => Promise<unknown>; reads: () => number; set(...next: unknown[]): void } {
  let list = answers;
  let n = 0;
  return {
    read: () => {
      n++;
      const v = list.length > 1 ? list.shift() : list[0];
      return v instanceof Error ? Promise.reject(v) : Promise.resolve(v);
    },
    reads: () => n,
    set: (...next) => {
      list = next;
    },
  };
}
const inAt = (x: number, y: number): unknown => ({ x: 500 + x, y: 40 + y, window: { x, y, inside: true }, screen: { id: 1, x: 0, y: 0, width: 1440, height: 900, scale: 2 } });
const outAt = (): unknown => ({ x: 9, y: 9, window: { x: -400, y: 300, inside: false }, screen: { id: 1, x: 0, y: 0, width: 1440, height: 900, scale: 2 } });
/** Let the reads' promises settle. */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};
/** One poll step: the clock moves one interval, and the read it started lands. */
async function step(clock: ReturnType<typeof fakeClock>, n = 1): Promise<void> {
  for (let i = 0; i < n; i++) {
    clock.advance(CURSOR_POLL_MS);
    await settle();
  }
}

describe('ribbon-polish AC1: the cursor poll runs only while the Ribbon shows and the page is unfocused', () => {
  const setup = (read: (() => Promise<unknown>) | null, st: { shown: boolean; focused: boolean }) => {
    const clock = fakeClock();
    const calls: string[] = [];
    const poll = cursorPoll<string>({
      timers: clock,
      read,
      shown: () => st.shown,
      focused: () => st.focused,
      hit: (x) => (x < 50 ? 'A' : x < 100 ? 'B' : null),
      enter: (el) => calls.push(`enter ${el}`),
      leave: (el) => calls.push(`leave ${el}`),
      out: () => calls.push('out'),
    });
    return { clock, calls, poll };
  };

  test('shown and unfocused: it reads the cursor every CURSOR_POLL_MS (100)', async () => {
    expect(CURSOR_POLL_MS).toBe(100);
    const cur = fakeCursor([outAt()]);
    const { clock, poll } = setup(cur.read, { shown: true, focused: false });
    poll.check();
    clock.advance(CURSOR_POLL_MS - 1);
    expect(cur.reads()).toBe(0);
    clock.advance(1);
    expect(cur.reads()).toBe(1);
    await settle();
    await step(clock, 4);
    expect(cur.reads()).toBe(5);
    poll.check(); // a second check doesn't start a second poll
    await step(clock);
    expect(cur.reads()).toBe(6);
    poll.stop();
    await step(clock, 3);
    expect(cur.reads()).toBe(6);
    expect(clock.pending()).toBe(0);
  });

  test('hidden, focused, a missing reader, or a rejecting one: it never reads the cursor (again)', async () => {
    for (const st of [{ shown: false, focused: false }, { shown: true, focused: true }, { shown: false, focused: true }]) {
      const cur = fakeCursor([inAt(10, 10)]);
      const { clock, poll, calls } = setup(cur.read, st);
      poll.check();
      await step(clock, 5);
      expect(cur.reads()).toBe(0);
      expect(calls).toEqual([]);
      expect(clock.pending()).toBe(0);
    }
    const none = setup(null, { shown: true, focused: false });
    none.poll.check();
    await step(none.clock, 5);
    expect(none.clock.pending()).toBe(0);
    expect(none.calls).toEqual([]);
    // A reader that rejects (or answers nonsense) is a failing reader: no poll after it, and no error.
    for (const bad of [new Error('denied'), 'nope', { window: { inside: 'yes' } }]) {
      const cur = fakeCursor([bad]);
      const { clock, poll, calls } = setup(cur.read, { shown: true, focused: false });
      poll.check();
      await step(clock, 5);
      expect(cur.reads()).toBe(1);
      expect(calls).toEqual([]);
      expect(clock.pending()).toBe(0);
      poll.check();
      await step(clock, 2);
      expect(cur.reads()).toBe(1);
    }
    // A reader that throws at once fails the same way.
    const throwing = setup(() => {
      throw new Error('gone');
    }, { shown: true, focused: false });
    throwing.poll.check();
    await step(throwing.clock, 3);
    expect(throwing.clock.pending()).toBe(0);
  });

  test('it stops when the page gains focus or the Ribbon hides, and starts again when both hold once more', async () => {
    const st = { shown: true, focused: false };
    const cur = fakeCursor([inAt(10, 10)]);
    const { clock, poll, calls } = setup(cur.read, st);
    poll.check();
    await step(clock, 2);
    expect(cur.reads()).toBe(2);
    expect(calls).toEqual(['enter A']);
    st.focused = true; // the page gains focus: the next tick stops, and leaves what it entered
    await step(clock, 3);
    expect(cur.reads()).toBe(2);
    expect(calls).toEqual(['enter A', 'leave A', 'out']);
    expect(clock.pending()).toBe(0);
    st.focused = false;
    poll.check();
    await step(clock);
    expect(cur.reads()).toBe(3);
    expect(calls.at(-1)).toBe('enter A');
    st.shown = false; // the Ribbon hides: check stops it at once
    poll.check();
    expect(calls.slice(-2)).toEqual(['leave A', 'out']);
    await step(clock, 3);
    expect(cur.reads()).toBe(3);
    st.shown = true;
    poll.check();
    await step(clock, 2);
    expect(cur.reads()).toBe(5);
    poll.stop();
  });

  test('a read that lands after the poll stopped drives nothing', async () => {
    const st = { shown: true, focused: false };
    let land: (v: unknown) => void = () => undefined;
    let reads = 0;
    const read = (): Promise<unknown> => {
      reads++;
      return new Promise((r) => {
        land = r;
      });
    };
    const { clock, poll, calls } = setup(read, st);
    poll.check();
    clock.advance(CURSOR_POLL_MS);
    expect(reads).toBe(1);
    clock.advance(CURSOR_POLL_MS); // still waiting on the first read: no second one
    expect(reads).toBe(1);
    st.focused = true;
    poll.check();
    land(inAt(10, 10));
    await settle();
    expect(calls).toEqual([]);
  });

  test("tinyjs.json's api.enable contains the wire name app.mouse, not app.mousePosition; the reader narrows window.tiny", async () => {
    const tiny: unknown = JSON.parse(readFileSync(join(import.meta.dir, '..', '..', 'andon', 'tinyjs.json'), 'utf8'));
    const enable = typeof tiny === 'object' && tiny !== null && 'api' in tiny && typeof tiny.api === 'object' && tiny.api !== null && 'enable' in tiny.api && Array.isArray(tiny.api.enable) ? tiny.api.enable : [];
    // Tiny JS's API gate matches the wire name (exactly, or by `prefix.*`), and Tiny JS's
    // `runtime/tiny.js` sends `tiny.app.mousePosition()` as `app.mouse`: pinned as a literal, so a
    // rename upstream fails here instead of refusing every read in silence.
    expect(enable).toContain('app.mouse');
    expect(enable).not.toContain('app.mousePosition');
    expect(cursorReader('mac', undefined)).toBeNull();
    expect(cursorReader('mac', { app: {} })).toBeNull();
    expect(cursorReader('mac', { app: { mousePosition: 5 } })).toBeNull();
    expect(cursorReader('browser', { app: { mousePosition: () => Promise.resolve(inAt(1, 2)) } })).toBeNull();
    const app = {
      seen: 0,
      mousePosition(this: { seen: number }): Promise<unknown> {
        this.seen++;
        return Promise.resolve(inAt(1, 2));
      },
    };
    const read = cursorReader('mac', { app });
    expect(read).not.toBeNull();
    expect(cursorAt(await read?.())).toEqual({ x: 1, y: 2 });
    expect(app.seen).toBe(1);
    const throwing = cursorReader('mac', {
      app: {
        mousePosition: () => {
          throw new Error('not allowed');
        },
      },
    });
    await expect(throwing?.()).rejects.toThrow('not allowed');
  });

  test('cursorAt: inside at window.x/y; outside for inside false or window null; undefined for anything else', () => {
    expect(cursorAt(inAt(3, 4))).toEqual({ x: 3, y: 4 });
    expect(cursorAt(outAt())).toBeNull();
    expect(cursorAt({ x: 1, y: 2, window: null })).toBeNull();
    for (const bad of [null, 5, {}, { window: 3 }, { window: { x: 1, y: 2 } }, { window: { x: 'a', y: 2, inside: true } }, { window: { x: Number.NaN, y: 2, inside: true } }]) expect(cursorAt(bad)).toBeUndefined();
  });
});

describe('ribbon-poll-allowlist: a failed cursor read warns once', () => {
  const setup = (read: (() => Promise<unknown>) | null, st: { shown: boolean; focused: boolean }, withWarn = true) => {
    const clock = fakeClock();
    const calls: string[] = [];
    const warned: unknown[] = [];
    const poll = cursorPoll<string>({
      timers: clock,
      read,
      shown: () => st.shown,
      focused: () => st.focused,
      hit: (x) => (x < 50 ? 'A' : x < 100 ? 'B' : null),
      enter: (el) => calls.push(`enter ${el}`),
      leave: (el) => calls.push(`leave ${el}`),
      out: () => calls.push('out'),
      ...(withWarn ? { warn: (reason: unknown) => warned.push(reason) } : {}),
    });
    return { clock, calls, poll, warned };
  };

  test('AC3: a rejecting reader warns exactly once with the reason, and the poll stops for good', async () => {
    const refused = new Error('"app.mouse" is disabled by tinyjs.json "api"');
    const cur = fakeCursor([refused]);
    const st = { shown: true, focused: false };
    const { clock, poll, calls, warned } = setup(cur.read, st);
    poll.check();
    await step(clock);
    expect(cur.reads()).toBe(1);
    expect(warned).toEqual([refused]);
    expect(clock.pending()).toBe(0);
    await step(clock, 5);
    poll.check();
    await step(clock, 3);
    st.focused = true;
    poll.check();
    st.focused = false;
    poll.check();
    await step(clock, 3);
    expect(cur.reads()).toBe(1);
    expect(warned).toEqual([refused]);
    expect(calls).toEqual([]);
    expect(clock.pending()).toBe(0);
  });

  test('AC4: a reader that throws at once, or answers what cursorAt cannot narrow, warns exactly once and stops', async () => {
    const gone = new Error('gone');
    let thrown = 0;
    const throwing = setup(() => {
      thrown++;
      throw gone;
    }, { shown: true, focused: false });
    throwing.poll.check();
    await step(throwing.clock);
    expect(throwing.warned).toEqual([gone]);
    throwing.poll.check();
    await step(throwing.clock, 3);
    expect(thrown).toBe(1);
    expect(throwing.warned).toHaveLength(1);
    expect(throwing.clock.pending()).toBe(0);
    for (const bad of ['nope', { window: { inside: 'yes' } }, null]) {
      const cur = fakeCursor([bad]);
      const { clock, poll, calls, warned } = setup(cur.read, { shown: true, focused: false });
      poll.check();
      await step(clock);
      expect(warned).toHaveLength(1);
      poll.check();
      await step(clock, 3);
      expect(cur.reads()).toBe(1);
      expect(warned).toHaveLength(1);
      expect(calls).toEqual([]);
      expect(clock.pending()).toBe(0);
    }
  });

  test('AC5: a missing reader, or one that always answers, never warns through shown, focused, and hidden changes', async () => {
    for (const read of [null, fakeCursor([inAt(10, 10), inAt(60, 10), outAt()]).read]) {
      const st = { shown: true, focused: false };
      const { clock, poll, warned } = setup(read, st);
      poll.check();
      await step(clock, 4);
      st.focused = true;
      poll.check();
      await step(clock, 2);
      st.focused = false;
      poll.check();
      await step(clock, 2);
      st.shown = false;
      poll.check();
      await step(clock, 2);
      st.shown = true;
      poll.check();
      await step(clock, 2);
      poll.stop();
      expect(warned).toEqual([]);
    }
  });

  test('AC5: without warn, a failing reader still fails quietly and stops', async () => {
    const cur = fakeCursor([new Error('denied')]);
    const { clock, poll, warned } = setup(cur.read, { shown: true, focused: false }, false);
    poll.check();
    await step(clock, 3);
    expect(cur.reads()).toBe(1);
    expect(warned).toEqual([]);
    expect(clock.pending()).toBe(0);
  });

  test('Ribbon.svelte passes a warn that logs one console.warn line naming the refused cursor read', () => {
    const v = readFileSync(join(import.meta.dir, 'Ribbon.svelte'), 'utf8');
    expect(v).toMatch(/warn: \(reason\) => console\.warn\('Ribbon: the cursor read \(tiny\.app\.mousePosition, wire name app\.mouse\) was refused or failed; hover while Andon is inactive is off:', reason\),/);
    expect(v.match(/console\.warn\(/g)).toHaveLength(1);
  });
});

describe('ribbon-polish AC2: enter and leave follow the cursor', () => {
  test('over A, then B, then outside: enter(A); leave(A), enter(B); leave(B), a window leave; repeats call nothing', async () => {
    for (const gone of [outAt(), { x: 0, y: 0, window: null }]) {
      const clock = fakeClock();
      const calls: string[] = [];
      const cur = fakeCursor([inAt(10, 10)]);
      const poll = cursorPoll<string>({
        timers: clock,
        read: cur.read,
        shown: () => true,
        focused: () => false,
        hit: (x) => (x < 50 ? 'A' : x < 100 ? 'B' : null),
        enter: (el) => calls.push(`enter ${el}`),
        leave: (el) => calls.push(`leave ${el}`),
        out: () => calls.push('out'),
      });
      poll.check();
      await step(clock, 3);
      expect(calls).toEqual(['enter A']);
      cur.set(inAt(20, 5)); // still over A
      await step(clock, 2);
      expect(calls).toEqual(['enter A']);
      cur.set(inAt(60, 5));
      await step(clock, 3);
      expect(calls).toEqual(['enter A', 'leave A', 'enter B']);
      cur.set(gone);
      await step(clock, 3);
      expect(calls).toEqual(['enter A', 'leave A', 'enter B', 'leave B', 'out']);
      // Over glass with nothing hoverable, then back: leave only, then enter; no window leave inside.
      cur.set(inAt(10, 10));
      await step(clock);
      cur.set(inAt(200, 10));
      await step(clock, 2);
      expect(calls.slice(5)).toEqual(['enter A', 'leave A']);
      cur.set(gone);
      await step(clock, 2);
      expect(calls.slice(7)).toEqual(['out']);
      poll.stop();
    }
  });

  test('Ribbon.svelte wires the poll to the existing tooltip, drop-down, and menu handling, and toggles rb-hover', () => {
    const v = readFileSync(join(import.meta.dir, 'Ribbon.svelte'), 'utf8');
    expect(v).toContain('const poll = cursorPoll<HTMLElement>({');
    expect(v).toContain('read: cursorReader(mode, host),');
    expect(v).toContain('shown: () => sizes.asked().width > 0 && sizes.asked().height > 0,');
    expect(v).toContain('focused: () => document.hasFocus(),');
    expect(v).toContain('document.elementFromPoint(x, y)');
    // enter: the same handling as onmouseover and the menu armer's point
    expect(v).toMatch(/enter: \(el\) => \{[^}]*hover\(el, true\);[^}]*hoverIn\(el\);[^}]*arm\?\.point\(el\);/);
    // leave: as onmouseout; out: as onmouseleave and the armer's leave
    expect(v).toMatch(/leave: \(el\) => \{[^}]*hover\(el, false\);[^}]*hoverOut\(el, null\);/);
    expect(v).toMatch(/out: \(\) => \{[^}]*onmouseleave\(\);[^}]*arm\?\.leave\(\);/);
    expect(v).toContain("classList.toggle('rb-hover', on)");
    // the handlers the real events use are the ones the poll drives
    expect(v).toContain('const onmouseover = (e: MouseEvent): void => hoverIn(e.target);');
    expect(v).toContain('const onmouseout = (e: MouseEvent): void => hoverOut(e.target, e.relatedTarget);');
    // it starts and stops with focus and the size asked
    expect(v).toContain("window.addEventListener('focus', recheck);");
    expect(v).toContain("window.addEventListener('blur', recheck);");
    expect(v).toContain('poll.stop();');
  });

  test("every :hover selector in the Ribbon's section of app.css has a matching .rb-hover selector", () => {
    const c = readFileSync(join(import.meta.dir, 'app.css'), 'utf8');
    const section = c.slice(c.indexOf('/* ── the Ribbon (brief andon-ribbon-page'));
    expect(section.length).toBeGreaterThan(1000);
    const rules = [...section.matchAll(/([^{}]+)\{[^{}]*\}/g)].map((m) => (m[1] ?? '').replace(/\/\*[\s\S]*?\*\//g, '').trim());
    const selectors = new Set(rules.flatMap((r) => r.split(',').map((x) => x.trim())));
    const hovers = [...selectors].filter((x) => x.includes(':hover'));
    expect(hovers.length).toBeGreaterThanOrEqual(2);
    for (const h of hovers) expect(selectors.has(h.replaceAll(':hover', '.rb-hover'))).toBe(true);
  });
});

describe('ribbon-polish AC4: the pills line up', () => {
  /** The Ribbon's section of app.css. */
  const css = (): string => {
    const all = readFileSync(join(import.meta.dir, 'app.css'), 'utf8');
    return all.slice(all.indexOf('/* ── the Ribbon (brief andon-ribbon-page'));
  };
  const rulesFor = (c: string, pred: (selector: string) => boolean): string[] =>
    [...c.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => (m[1] ?? '').replace(/\/\*[\s\S]*?\*\//g, '').split(',').some((x) => pred(x.trim()))).map((m) => m[2] ?? '');

  test('the breathe animates the current segment\'s color, per tone, through color-mix, with no filter', () => {
    const c = css();
    const frames = /@keyframes rb-breathe \{([\s\S]*?)\}\s*\}/.exec(c)?.[1] ?? '';
    expect(frames).toContain('background-color');
    expect(frames).not.toContain('filter');
    const users = rulesFor(c, () => true).filter((body) => body.includes('rb-breathe'));
    expect(users.length).toBeGreaterThan(0);
    for (const body of users) expect(body).not.toContain('filter');
    for (const tone of ['spec', 'build', 'review', 'approve']) {
      expect(c).toMatch(new RegExp(`\\.rb-pill\\.t-${tone} i\\.f-cur \\{[^}]*--rb-breathe-to: color-mix\\(in srgb, var\\(--rb-${tone}\\)`));
    }
    expect(c).not.toContain('brightness(');
  });

  test('pill rows and their slots are flex boxes centered vertically, with no vertical-align; the bracket is evenly padded', () => {
    const c = css();
    for (const sel of ['.rb-pill', '.rb-pills', '.rb-pills > .rb-slot']) {
      const bodies = rulesFor(c, (x) => x === sel || x.endsWith(` ${sel}`));
      expect(bodies.length).toBeGreaterThan(0);
      for (const body of bodies) expect(body).not.toContain('vertical-align');
    }
    for (const sel of ['.rb-pills', '.rb-pills > .rb-slot']) {
      const body = rulesFor(c, (x) => x === sel).join(';');
      expect(body).toMatch(/display: (inline-)?flex/);
      expect(body).toContain('align-items: center');
    }
    const epic = rulesFor(c, (x) => x === '.rb-epic').join(';');
    const pad = /padding: ([\d.]+)px ([\d.]+)px(?: ([\d.]+)px)?(?: ([\d.]+)px)?;/.exec(epic);
    expect(pad).not.toBeNull();
    const top = pad?.[1];
    const bottom = pad?.[3] ?? pad?.[1];
    expect(top).toBe(bottom);
  });
});

describe('AC4: batching', () => {
  test('three changes within the window make one layout change and one size ask; a change after it starts a new batch', () => {
    const clock = fakeClock();
    const asks: Size[] = [];
    const s = sizer((x) => asks.push(x), clock);
    let width = 100;
    let layouts = 0;
    const b = batcher(BATCH_MS, clock, () => {
      layouts++;
      s.update({ width, height: STRIP_HEIGHT }, 420);
    });
    b.push();
    width = 140;
    clock.advance(50);
    b.push();
    width = 180;
    clock.advance(50);
    b.push();
    width = 220;
    expect(layouts).toBe(0);
    clock.advance(BATCH_MS - 100);
    expect([layouts, asks]).toEqual([1, [{ width: 220, height: STRIP_HEIGHT }]]);
    b.push();
    width = 260;
    clock.advance(BATCH_MS);
    expect([layouts, asks.length]).toEqual([2, 2]);
    b.push();
    b.stop();
    clock.advance(1000);
    expect(layouts).toBe(2);
  });
});

describe('AC5: the settings', () => {
  test('read from the query; missing or invalid values give Capsules, center, top, and the viewport width', () => {
    expect(ribbonSettings('?shell=mac&view=ribbon&style=bare&align=right&edge=bottom&width=1512', 900)).toEqual({ style: 'bare', align: 'right', edge: 'bottom', width: 1512 });
    expect(ribbonSettings('?shell=mac&view=ribbon', 1280.4)).toEqual({ style: 'capsules', align: 'center', edge: 'top', width: 1280 });
    expect(ribbonSettings('?style=Bare&align=middle&edge=left&width=-3', 800)).toEqual({ style: 'capsules', align: 'center', edge: 'top', width: 800 });
    for (const w of ['', 'abc', '0', '12px', 'NaN', 'Infinity', '1e9']) expect({ w, width: ribbonSettings(`?width=${w}`, 640).width }).toEqual({ w, width: 640 });
  });

  test('a valid ribbon push replaces them; an invalid one is ignored', () => {
    expect(RIBBON_EVENT).toBe('ribbon');
    expect(ribbonPush({ style: 'bare', align: 'left', edge: 'bottom', width: 1024 })).toEqual({ style: 'bare', align: 'left', edge: 'bottom', width: 1024 });
    for (const d of [null, 'bare', {}, { style: 'bare' }, { style: 'glass', align: 'left', edge: 'top', width: 1 }, { style: 'bare', align: 'left', edge: 'side', width: 1 }, { style: 'bare', align: 'left', edge: 'top', width: '1024' }, { style: 'bare', align: 'left', edge: 'top', width: 0 }, { style: 'bare', align: 'left', edge: 'top', width: 1024, extra: 1 }]) {
      expect({ d, s: ribbonPush(d) }).toEqual({ d, s: null });
    }
    const view = readFileSync(join(import.meta.dir, 'Ribbon.svelte'), 'utf8');
    expect(view).toContain('const offRibbon = subscribe?.(RIBBON_EVENT, (data) => {');
    expect(view).toContain('if (next !== null) settings = next;');
  });

  test('?shell=mac&view=ribbon is the Ribbon; a browser with view=ribbon is the board; view=mini no longer mounts a mini view', () => {
    for (const q of ['?shell=mac&view=ribbon', '?view=ribbon&shell=mac', '?shell=mac&view=ribbon&style=bare']) expect({ q, v: appView(q) }).toEqual({ q, v: 'ribbon' });
    for (const q of ['?view=ribbon', '?shell=browser&view=ribbon', '?shell=mac&view=mini', '?shell=mac&view=Ribbon']) expect({ q, v: appView(q) }).toEqual({ q, v: 'board' });
    const main = readFileSync(join(import.meta.dir, '..', 'main.ts'), 'utf8');
    expect(main).toContain("view === 'ribbon' ? Ribbon : App");
    expect(main).not.toContain('MiniView');
  });
});

describe('AC6: the caller', () => {
  test('a pill, a needs-you chip, a project name, a double-click on empty glass, and the fit send exactly their method and payload', () => {
    expect([OPEN_JOB_METHOD, OPEN_THREAD_METHOD, OPEN_PROJECT_METHOD, SHOW_ANDON_METHOD, FIT_RIBBON_METHOD]).toEqual(['openJob', 'openThread', 'openProject', 'showAndon', 'fitRibbon']);
    const calls: unknown[][] = [];
    const api = ribbonCaller('mac', { api: { call: async (method: string, params: unknown) => void calls.push([method, params]) } });
    api?.openJob('p1', '090-a');
    api?.openThread('p1', '108-gate');
    api?.openProject('p1');
    api?.showAndon();
    api?.fit(412, 30);
    expect(calls).toEqual([
      ['openJob', { project: 'p1', job: '090-a' }],
      ['openThread', { project: 'p1', job: '108-gate' }],
      ['openProject', { project: 'p1' }],
      ['showAndon', null],
      ['fitRibbon', { width: 412, height: 30 }],
    ]);
  });

  test('the right-click armer: a pill or needs-you chip arms jobMenu, a bracket epicMenu, empty glass jobMenu null', () => {
    const calls: unknown[][] = [];
    const api = ribbonCaller('mac', { api: { call: async (method: string, params: unknown) => void calls.push([method, params]) } });
    const el = (attrs: Record<string, string>): { closest(sel: string): unknown } => ({
      closest: (sel) => {
        const name = /^\[([\w-]+)\]$/.exec(sel)?.[1] ?? '';
        return Object.hasOwn(attrs, name) ? { getAttribute: (n: string) => attrs[n] ?? null } : null;
      },
    });
    const arm = menuArmer((m: MenuTarget) => api?.menu(m));
    arm.point(el({ 'data-job-menu': '090-a', 'data-job-menu-project': 'p1' })); // a pill
    arm.point(el({ 'data-job-menu': '108-gate', 'data-job-menu-project': 'p1' })); // a needs-you chip
    arm.point(el({ 'data-epic-menu': 'ribbon', 'data-epic-menu-project': 'p1' })); // a bracket
    arm.point(el({})); // empty glass
    expect(calls).toEqual([
      ['jobMenu', { project: 'p1', job: '090-a' }],
      ['jobMenu', { project: 'p1', job: '108-gate' }],
      ['epicMenu', { project: 'p1', epic: 'ribbon' }],
      ['jobMenu', null],
    ]);
  });

  test('null in a browser, or without Tiny; a refused or failing call is ignored', async () => {
    const host = { api: { call: async () => true } };
    expect(ribbonCaller('browser', host)).toBeNull();
    for (const h of [undefined, null, {}, { api: null }, { api: {} }, { api: { call: 'x' } }]) expect(ribbonCaller('mac', h)).toBeNull();
    for (const call of [() => Promise.reject(new Error('denied')), () => {
      throw new Error('gone');
    }]) {
      const api = ribbonCaller('mac', { api: { call } });
      expect(() => {
        api?.openJob('a', 'b');
        api?.openThread('a', 'b');
        api?.openProject('a');
        api?.showAndon();
        api?.fit(1, 1);
        api?.menu(null);
      }).not.toThrow();
    }
    await Promise.resolve();
  });

  test('the page wires each gesture to its call, marks needs-you chips for the job menu, and no fitWidget, drag, or MiniView remains', () => {
    const view = readFileSync(join(import.meta.dir, 'Ribbon.svelte'), 'utf8');
    expect(view).toContain('if (pillOpens(e)) mac?.openJob(p.project, p.id);');
    expect(view).toContain('if (pillOpens(e)) mac?.openThread(item.chip.project, item.chip.job);');
    expect(view).toContain('onclick={() => mac?.openProject(item.chip.key)}');
    expect(view).toContain("if (closestIn(e.target, 'button, .rb-drop') === null) mac?.showAndon();");
    expect(view).toContain('mac?.fit(s.width, s.height);');
    expect(view).toContain('data-job-menu={item.chip.job}');
    expect(view).toContain('data-epic-menu={it.epic.slug} data-epic-menu-project={project}');
    expect(view).toContain('menuArmer((m) => mac.menu(m))');
    const calls = [...view.matchAll(/mac\??\.(\w+)\(/g)].map((m) => m[1]);
    expect([...new Set(calls)].sort()).toEqual(['fit', 'menu', 'openJob', 'openProject', 'openThread', 'showAndon']);
    for (const gone of ['handOff', 'startWork', 'projectMenu']) expect({ gone, found: view.includes(gone) }).toEqual({ gone, found: false });
    const app = join(import.meta.dir, '..');
    const files = [join(app, 'main.ts'), ...readdirSync(import.meta.dir).filter((f) => (f.endsWith('.ts') || f.endsWith('.svelte') || f.endsWith('.css')) && !f.endsWith('.test.ts')).map((f) => join(import.meta.dir, f))];
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      expect({ file, hit: /fitWidget|FIT_WIDGET|startDrag|MiniView|DRAG_SLOP|\.dw[-\s{.]/.exec(text)?.[0] ?? null }).toEqual({ file, hit: null });
    }
  });
});

describe('the view lays the logic out', () => {
  const view = (): string => readFileSync(join(import.meta.dir, 'Ribbon.svelte'), 'utf8');
  const css = (): string => readFileSync(join(import.meta.dir, 'app.css'), 'utf8');

  test('it follows the live stream with the summary, batches, grows before laying out, and honors Reduced Motion', () => {
    const v = view();
    expect(v).toContain('const live = startLive({');
    expect(v).toContain("online = st !== 'down';");
    expect(v).toContain('const batch = batcher(BATCH_MS, timers, relayout);');
    expect(v.indexOf('sizes.update(windowSize(content, overlaySize(), settings.width), ms); // grow first')).toBeLessThan(v.indexOf('shown = next.map('));
    expect(v).toContain('const ms = motionMs(MOTION_MS);');
    expect(v).toContain('in:slotIn={{ width: s.width, duration: dur() }} out:slotOut={{ duration: dur() }}');
    expect(css()).toContain('@media (prefers-reduced-motion: reduce) { *, *::before { animation: none !important; transition: none !important; } }');
  });

  test('both styles: Capsules a glass capsule per chip with needs-you solid red; Bare a shadow, a pulsing red dot, and a red-tinted reason', () => {
    const c = css();
    expect(view()).toContain('class="rb st-{settings.style} edge-{settings.edge} al-{settings.align}"');
    expect(c).toContain('.rb.st-capsules .rb-chips > .rb-slot > .rb-need { background: rgba(200, 40, 34, .85); color: #fff; }');
    expect(c).toContain('.rb.st-bare .rb-need .why { color: #ffb4ad; }');
    expect(c).toMatch(/\.rb\.st-bare \.rb-need \.dot \{[^}]*animation: rb-pulse/);
    expect(c).toContain('--rb-spec: var(--teal); --rb-build: var(--indigo); --rb-review: var(--purple); --rb-approve: var(--blue); --rb-human: var(--red); --rb-merged: var(--green);');
    expect(c).toContain('.rb-drop .rb-row .rb-pills { gap: 5px; }'); // drop-down pills spaced apart
  });
});

describe('AC8: the design doc names the Ribbon', () => {
  test('docs/design/andon-overview/design.md names the Ribbon where it named the mini view', () => {
    const doc = readFileSync(join(import.meta.dir, '..', '..', '..', 'docs', 'design', 'andon-overview', 'design.md'), 'utf8');
    expect(doc).toContain('the Ribbon (`docs/design/ribbon/`)');
    expect(doc).not.toMatch(/mini view/i);
  });
});
