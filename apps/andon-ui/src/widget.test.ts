import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ALL, boardJobs, needsHuman } from './projects';
import { HUB, LOCAL_FACTORY, LOCAL_NOTES, STUDIO_FACTORY, before, boardEvent, epic, inEpic, job, machineEntry, machinesBody, stageSpans, streamJob, tag, widgetEvents } from './fixtures';
import { applyEvent, emptyState } from './state';
import type { UiState } from './state';
import {
  DETAILED_FROM,
  DRAG_SLOP,
  EMPTY_HEIGHT,
  FIT_MAX,
  FIT_MAX_WIDTH,
  FIT_MIN,
  FIT_MIN_WIDTH,
  FIT_WIDTH,
  STANDARD_FROM,
  FIT_WIDGET_METHOD,
  MERGED_SHOW_MS,
  OPEN_JOB_METHOD,
  SHOW_ANDON_METHOD,
  currentSegment,
  detailedItems,
  fitHeight,
  fitWidth,
  miniLevel,
  naturalHeight,
  shortStatus,
  footerText,
  openJobPush,
  pillFills,
  pillLabel,
  pillOf,
  pillTip,
  pillTone,
  glassRelease,
  miniMenuArmer,
  miniMenuAt,
  pillOpens,
  pressClick,
  pressMove,
  pressStart,
  stageText,
  tipPlace,
  watchMerges,
  watchStart,
  widgetCaller,
  widgetView,
} from './widget';
import type { MergeWatch, MiniMenu, Pill, RowItem, WidgetView } from './widget';

/** The state after the fleet's setup events and then `events`, applied as live.ts applies them. */
function stream(...events: Array<[string, unknown]>): UiState {
  let s = emptyState();
  for (const [event, data] of [...widgetEvents(), ...events]) s = applyEvent(s, event, data);
  return s;
}

/** The widget as the page keeps it: each state in turn through the merge watch at its time, then the view. */
function follow(steps: Array<{ s: UiState; at: number }>): { view: WidgetView; watch: MergeWatch } {
  let watch = watchStart();
  let last = emptyState();
  for (const { s, at } of steps) {
    watch = watchMerges(watch, boardJobs(s, ALL), at);
    last = s;
  }
  return { view: widgetView(last, watch), watch };
}

const pills = (item: RowItem): Pill[] => (item.kind === 'pill' ? [item.pill] : item.epic.pills);
const rowPills = (v: WidgetView, label: string): Pill[] => v.rows.find((r) => r.label === label)?.items.flatMap(pills) ?? [];

describe('092 AC4: one row per project with live work, on every machine', () => {
  const s = stream(
    ['board', boardEvent(LOCAL_FACTORY.id, [streamJob('090-a', 'build'), streamJob('089-b', 'merged', { endedAt: before(60_000) })])],
    ['board', boardEvent(LOCAL_NOTES.id, [streamJob('012-c', 'merged', { endedAt: before(60_000) }), streamJob('013-d', 'abandoned')])],
    ['board', boardEvent(STUDIO_FACTORY.id, [streamJob('081-x', 'review', { round: 1 })])],
  );
  const v = widgetView(s, watchMerges(watchStart(), boardJobs(s, ALL), 0));

  test('a row for each project with an unsettled job, labeled with projectLabel (a remote one names its machine)', () => {
    expect(v.rows.map((r) => r.label)).toEqual(['factory', 'factory · studio']);
    expect(v.rows.map((r) => r.key)).toEqual([LOCAL_FACTORY.id, STUDIO_FACTORY.id]);
    expect(v.empty).toBe(false);
  });

  test('an idle project (only merged or abandoned jobs) has no row, and merged jobs already there at load never show', () => {
    expect(v.rows.some((r) => r.key === LOCAL_NOTES.id)).toBe(false);
    expect(rowPills(v, 'factory').map((p) => p.id)).toEqual(['090-a']);
  });

  test('with no live work anywhere, the view is empty (the small, nearly empty glass panel)', () => {
    const idle = stream(['board', boardEvent(LOCAL_NOTES.id, [streamJob('012-c', 'merged', { endedAt: before(60_000) })])]);
    expect(widgetView(idle, watchStart())).toEqual({ rows: [], footer: { needsYou: 0, live: 0, merged: 0 }, empty: true });
    expect(widgetView(emptyState(), watchStart()).empty).toBe(true);
    const view = readFileSync(join(import.meta.dir, 'MiniView.svelte'), 'utf8');
    expect(view).toContain('class:empty={view.empty}');
    expect(view).toContain('Nothing running');
  });

  test('without peers, nothing names a machine', () => {
    let solo = emptyState();
    for (const [event, data] of [['projects', { projects: [LOCAL_FACTORY] }], ['machines', machinesBody(machineEntry(HUB))], ['board', boardEvent(LOCAL_FACTORY.id, [streamJob('090-a', 'spec')])]] satisfies Array<[string, unknown]>) solo = applyEvent(solo, event, data);
    expect(widgetView(solo, watchStart()).rows.map((r) => r.label)).toEqual(['factory']);
  });
});

describe('092 AC5: a pill per job', () => {
  const at = (stage: string, fields: Record<string, unknown> = {}): Pill => pillOf(tag(job({ id: '050-x', stage, ...fields })));

  test('the current segment has its stage color, earlier ones dimmed, later ones empty; claimed counts as spec', () => {
    expect([at('claimed').tone, at('claimed').fills]).toEqual(['spec', ['cur', 'empty', 'empty', 'empty']]);
    expect([at('spec').tone, at('spec').fills]).toEqual(['spec', ['cur', 'empty', 'empty', 'empty']]);
    expect([at('build').tone, at('build').fills]).toEqual(['build', ['done', 'cur', 'empty', 'empty']]);
    expect([at('review').tone, at('review').fills]).toEqual(['review', ['done', 'done', 'cur', 'empty']]);
    expect([at('approve').tone, at('approve').fills]).toEqual(['approve', ['done', 'done', 'done', 'cur']]);
  });

  test("a needs-human job's current segment is the stage it stopped from, red", () => {
    const from = (fields: Record<string, unknown>): Pill => at('needs-human', fields);
    expect([from({ stoppedFrom: 'build' }).tone, from({ stoppedFrom: 'build' }).fills]).toEqual(['human', ['done', 'cur', 'empty', 'empty']]);
    expect(from({ stoppedFrom: 'spec' }).fills).toEqual(['cur', 'empty', 'empty', 'empty']);
    // no stoppedFrom: its last working stage on record
    const timed = job({ id: '050-x', stage: 'needs-human', timing: { stages: stageSpans([['spec', 3_600_000], ['build', 1_800_000], ['review', 600_000], ['needs-human', 60_000]]), agents: [] } });
    expect(currentSegment(timed)).toBe(2);
    expect(pillFills(timed, false)).toEqual(['done', 'done', 'cur', 'empty']);
    // nothing says: approve
    expect(from({}).fills).toEqual(['done', 'done', 'done', 'cur']);
    const view = readFileSync(join(import.meta.dir, 'app.css'), 'utf8');
    expect(view).toMatch(/\.dw-pill\.t-human i\.f-cur \{ background: var\(--dw-human\); \}/);
    expect(view).toMatch(/\.dw-pill\.t-human \{ box-shadow: [^}]*var\(--dw-human\)/); // the red glow
  });

  test("the pills use Andon's stage palette", () => {
    const css = readFileSync(join(import.meta.dir, 'app.css'), 'utf8');
    expect(css).toContain('--dw-spec: var(--teal); --dw-build: var(--indigo); --dw-review: var(--purple); --dw-approve: var(--blue); --dw-human: var(--red); --dw-merged: var(--green);');
  });

  test("an epic's member jobs are grouped in one bracket on their project's row, after its other pills", () => {
    const auth = { slug: 'auth', title: 'Sign-in' };
    const s = stream(
      [
        'board',
        boardEvent(
          LOCAL_FACTORY.id,
          [streamJob('090-a', 'build'), streamJob('091-b', 'review', { round: 1, epic: 'auth', kind: 'member' }), streamJob('092-c', 'spec', { epic: 'auth', kind: 'member' })],
          [{ ...epicJson(auth.slug), title: auth.title }],
        ),
      ],
    );
    const row = widgetView(s, watchStart()).rows[0];
    expect(row?.items.map((i) => i.kind)).toEqual(['pill', 'epic']);
    const bracket = row?.items[1];
    if (bracket?.kind !== 'epic') throw new Error('no bracket');
    expect(bracket.epic.key).toBe(`${LOCAL_FACTORY.id}/auth`);
    expect(bracket.epic.pills.map((p) => p.id)).toEqual(['091-b', '092-c']);
    expect(bracket.epic.tip).toBe('factory · epic Sign-in\n2 member jobs live');
  });

  test('pills on a row: needs you first, then approve, review, build, spec', () => {
    const s = stream([
      'board',
      boardEvent(LOCAL_FACTORY.id, [streamJob('001-s', 'spec'), streamJob('002-b', 'build'), streamJob('003-h', 'needs-human', { stoppedFrom: 'approve' }), streamJob('004-r', 'review', { round: 1 }), streamJob('005-a', 'approve', { round: 1 })]),
    ]);
    expect(rowPills(widgetView(s, watchStart()), 'factory').map((p) => p.tone)).toEqual(['human', 'approve', 'review', 'build', 'spec']);
  });

  test('a stage change in the stream updates the pill in place, with no reload', () => {
    const s1 = stream(['board', boardEvent(LOCAL_FACTORY.id, [streamJob('090-a', 'build')])]);
    const s2 = applyEvent(s1, 'board', boardEvent(LOCAL_FACTORY.id, [streamJob('090-a', 'review', { round: 1 })]));
    const a = follow([{ s: s1, at: 0 }]).view;
    const b = follow([
      { s: s1, at: 0 },
      { s: s2, at: 1000 },
    ]).view;
    expect(rowPills(a, 'factory').map((p) => [p.key, p.tone])).toEqual([[`${LOCAL_FACTORY.id}/090-a`, 'build']]);
    expect(rowPills(b, 'factory').map((p) => [p.key, p.tone])).toEqual([[`${LOCAL_FACTORY.id}/090-a`, 'review']]);
  });

  test('a live job that merges in the stream turns green, counts, then leaves the view', () => {
    const live = stream(['board', boardEvent(LOCAL_FACTORY.id, [streamJob('090-a', 'approve', { round: 1 })])]);
    const merged = applyEvent(live, 'board', boardEvent(LOCAL_FACTORY.id, [streamJob('090-a', 'merged', { round: 1, endedAt: before(0) })]));
    const steps = [
      { s: live, at: 0 },
      { s: merged, at: 1000 },
    ];
    const green = follow(steps).view;
    const pill = rowPills(green, 'factory')[0];
    expect([pill?.tone, pill?.fills]).toEqual(['merged', ['cur', 'cur', 'cur', 'cur']]);
    expect(green.footer).toEqual({ needsYou: 0, live: 0, merged: 1 });
    expect(green.empty).toBe(false); // a project with only a fading job keeps its row
    const still = follow([...steps, { s: merged, at: 1000 + MERGED_SHOW_MS - 1 }]).view;
    expect(rowPills(still, 'factory').map((p) => p.tone)).toEqual(['merged']);
    const gone = follow([...steps, { s: merged, at: 1000 + MERGED_SHOW_MS }]).view;
    expect(gone.rows).toEqual([]);
    expect(gone.empty).toBe(true);
    expect(gone.footer.merged).toBe(1); // merged since the page loaded
  });

  test('a needs-human job approved to merged fades the same way; an abandoned one just leaves', () => {
    const live = stream(['board', boardEvent(LOCAL_FACTORY.id, [streamJob('090-a', 'needs-human', { stoppedFrom: 'approve' }), streamJob('091-b', 'build')])]);
    const after = applyEvent(live, 'board', boardEvent(LOCAL_FACTORY.id, [streamJob('090-a', 'merged', { endedAt: before(0) }), streamJob('091-b', 'abandoned')]));
    const v = follow([
      { s: live, at: 0 },
      { s: after, at: 10 },
    ]).view;
    expect(rowPills(v, 'factory').map((p) => [p.id, p.tone])).toEqual([['090-a', 'merged']]);
  });

  test('the watch is unchanged (the same object) when nothing changed, so the page re-renders nothing', () => {
    const s = stream(['board', boardEvent(LOCAL_FACTORY.id, [streamJob('090-a', 'build')])]);
    const w = watchMerges(watchStart(), boardJobs(s, ALL), 0);
    expect(watchMerges(w, boardJobs(s, ALL), 5000)).toBe(w);
  });

  test('the page animates color, enter, exit, and reflow, and honors reduced motion', () => {
    const view = readFileSync(join(import.meta.dir, 'MiniView.svelte'), 'utf8');
    expect(view).toContain('animate:flip={{ duration: motionMs(450) }}');
    expect(view).toContain('in:scale=');
    expect(view).toContain('out:scale=');
    const css = readFileSync(join(import.meta.dir, 'app.css'), 'utf8');
    expect(css).toContain('transition: background-color .5s ease;');
  });
});

/** An epic.json value as the stream sends it (the fixture's, as JSON). */
const epicJson = (slug: string): Record<string, unknown> => {
  const e = epic({ slug });
  return { schema: 'factory/v1', ...e, session: null };
};

describe('092 AC6: the tooltip and the footer', () => {
  test('a pill names the project (with its machine when remote), the job id, its epic, and the stage with its round', () => {
    expect(pillTip(tag(job({ id: '090-a', stage: 'review', round: 2 }), { id: LOCAL_FACTORY.id, name: 'factory' }), false)).toBe('factory · 090-a\nreview · round 2');
    expect(pillTip({ ...tag(job({ id: '081-x', stage: 'build', round: 1 })), project: { id: STUDIO_FACTORY.id, name: 'factory', remote: 'studio' } }, false)).toBe('factory · studio · 081-x\nbuild · round 1 fixes');
    const e = epic({ slug: 'auth', title: 'Sign-in' });
    expect(pillTip(inEpic({ id: '091-b', stage: 'spec' }, e, { id: LOCAL_FACTORY.id, name: 'factory' }), false)).toBe('factory · 091-b · epic Sign-in\nspec');
    // an epic the board doesn't hold: its slug
    expect(pillTip(tag(job({ id: '091-b', stage: 'approve', round: 1, epic: 'auth', kind: 'member' }), { id: LOCAL_FACTORY.id, name: 'factory' }), false)).toBe('factory · 091-b · epic auth\napprove · round 1');
    expect(stageText(job({ id: '001-a', stage: 'build', round: 0 }), false)).toBe('build');
    expect(stageText(job({ id: '001-a', stage: 'claimed' }), false)).toBe('claimed');
    expect(stageText(job({ id: '001-a', stage: 'merged' }), true)).toBe('just merged');
  });

  test("for a needs-human job, why it needs you: its card's note", () => {
    const tip = pillTip(tag(job({ id: '090-a', stage: 'needs-human', note: 'approver escalated: the API changed\nmore detail', stoppedBy: 'escalated', stoppedFrom: 'approve' }), { id: LOCAL_FACTORY.id, name: 'factory' }), false);
    expect(tip).toBe('factory · 090-a\nneeds you · approver escalated: the API changed');
    expect(stageText(job({ id: '001-a', stage: 'needs-human', stoppedBy: 'merge-failed', stoppedFrom: 'approve' }), false)).toBe('needs you · the merge failed');
    expect(stageText(job({ id: '001-a', stage: 'needs-human', stoppedBy: 'escalated', stoppedFrom: 'build' }), false)).toBe('needs you · escalated');
    expect(stageText(job({ id: '001-a', stage: 'needs-human', note: 'x'.repeat(200) }), false)).toHaveLength('needs you · '.length + 120);
    expect(pillLabel(pillOf(tag(job({ id: '090-a', stage: 'spec' }), { id: LOCAL_FACTORY.id, name: 'factory' })))).toBe('factory · 090-a, spec');
  });

  test('the footer reads "<n> needs you" (the tray badge\'s count: needs-human jobs plus epics waiting on you), the live count, and the merged count', () => {
    const s = stream(
      ['board', boardEvent(LOCAL_FACTORY.id, [streamJob('090-a', 'needs-human', { stoppedFrom: 'build' }), streamJob('091-b', 'build')], [{ ...epicJson('auth'), state: 'waiting', waitingOn: 'you' }])],
      ['board', boardEvent(STUDIO_FACTORY.id, [streamJob('081-x', 'needs-human', { stoppedFrom: 'review' }), streamJob('080-y', 'merged', { endedAt: before(0) })])],
    );
    const v = widgetView(s, watchStart());
    expect(v.footer).toEqual({ needsYou: 3, live: 3, merged: 0 });
    expect(v.footer.needsYou).toBe(needsHuman(s).total);
    expect(footerText(v.footer)).toEqual({ needs: '3 needs you', counts: '3 live · 0 merged' });
  });
});

describe('092 AC7: the widget page asks the Mac app', () => {
  test('null in a browser, or when Tiny or its api.call is missing', () => {
    const host = { api: { call: async () => true } };
    expect(widgetCaller('browser', host)).toBeNull();
    for (const h of [undefined, null, {}, { api: null }, { api: {} }, { api: { call: 'x' } }]) expect(widgetCaller('mac', h)).toBeNull();
  });

  test('100 AC2: a pill calls openJob with its project and job id, the glass\'s double-click and the expand button call showAndon with nothing, the fit calls fitWidget with the height', () => {
    expect([OPEN_JOB_METHOD, SHOW_ANDON_METHOD, FIT_WIDGET_METHOD]).toEqual(['openJob', 'showAndon', 'fitWidget']);
    const calls: unknown[][] = [];
    const api = widgetCaller('mac', { api: { call: async (method: string, params: unknown) => void calls.push([method, params]) } });
    api?.openJob(LOCAL_FACTORY.id, '090-a');
    api?.showAndon();
    api?.fit(332, 158);
    expect(calls).toEqual([
      ['openJob', { project: LOCAL_FACTORY.id, job: '090-a' }],
      ['showAndon', null],
      ['fitWidget', { width: 332, height: 158 }],
    ]);
    const view = readFileSync(join(import.meta.dir, 'MiniView.svelte'), 'utf8');
    expect(view).toContain('if (pillOpens(e)) mac?.openJob(p.project, p.id);');
    expect(view).toContain("if (done === 'expand') mac?.showAndon();");
    expect(view).toMatch(/<button type="button" class="dw-expand"[^>]*onclick=\{\(\) => mac\.showAndon\(\)\}>/);
    // the expand button shows in a corner on hover (and on focus)
    const css = readFileSync(join(import.meta.dir, 'app.css'), 'utf8');
    expect(css).toContain('.dw:hover .dw-expand, .dw-expand:focus-visible { opacity: 1; }');
    expect(css).toMatch(/\.dw-expand \{ position: absolute; top: 8px; right: 8px;/);
  });

  test('a refused or failing call is ignored', async () => {
    for (const call of [() => Promise.reject(new Error('denied')), () => {
      throw new Error('gone');
    }]) {
      const api = widgetCaller('mac', { api: { call } });
      expect(() => api?.openJob('a', 'b')).not.toThrow();
      expect(() => api?.showAndon()).not.toThrow();
      expect(() => api?.fit(332, 100)).not.toThrow();
      expect(() => api?.menu({ kind: 'job', project: 'a', job: 'b' })).not.toThrow();
      expect(() => api?.menu(null)).not.toThrow();
    }
    await new Promise((r) => setTimeout(r, 0));
  });

  test('a drag uses Tiny\'s own window drag; without it, nothing happens', async () => {
    let dragged = 0;
    await widgetCaller('mac', { api: { call: async () => true }, win: { startDrag: async () => void dragged++ } })?.drag();
    expect(dragged).toBe(1);
    await widgetCaller('mac', { api: { call: async () => true } })?.drag();
    await widgetCaller('mac', { api: { call: async () => true }, win: { startDrag: async () => Promise.reject(new Error('no')) } })?.drag();
    expect(dragged).toBe(1);
  });

  test('a press on the glass is a click until it moves past the slop, then a drag (once)', () => {
    const p = pressStart(100, 100);
    const small = pressMove(p, 100 + DRAG_SLOP - 1, 100);
    expect(small.drag).toBe(false);
    expect(pressClick(small.press)).toBe(true);
    const far = pressMove(small.press, 100 + DRAG_SLOP, 100 + 1);
    expect(far.drag).toBe(true);
    expect(pressClick(far.press)).toBe(false);
    expect(pressMove(far.press, 300, 300).drag).toBe(false);
  });

  test('100 AC2: a single click on the glass stays in mini mode, a double-click expands, a drag reports its place', () => {
    const click = pressStart(100, 100);
    expect(glassRelease(click, 1)).toBe('none');
    expect(glassRelease(click, 0)).toBe('none');
    expect(glassRelease(click, 2)).toBe('expand');
    expect(glassRelease(click, 3)).toBe('expand');
    const dragged = pressMove(click, 100 + DRAG_SLOP, 100).press;
    expect(glassRelease(dragged, 1)).toBe('fit');
    expect(glassRelease(dragged, 2)).toBe('fit'); // a drag never expands
    // a control-click on a pill opens its menu, not its job
    expect(pillOpens({ button: 0, ctrlKey: false })).toBe(true);
    for (const e of [{ button: 0, ctrlKey: true }, { button: 2, ctrlKey: false }, { button: 1, ctrlKey: false }]) expect({ e, opens: pillOpens(e) }).toEqual({ e, opens: false });
    const view = readFileSync(join(import.meta.dir, 'MiniView.svelte'), 'utf8');
    expect(view).toContain('const done = glassRelease(press, e.detail);');
    expect(view).toContain('if (e.button !== 0 || e.ctrlKey || onPill(e.target)) return;');
  });

  test('the fit height is whole points within the Mac app\'s bounds', () => {
    expect([fitHeight(157.2), fitHeight(10), fitHeight(5000), fitHeight(Number.NaN)]).toEqual([158, FIT_MIN, FIT_MAX, FIT_MIN]);
    const mac = readFileSync(join(import.meta.dir, '..', '..', 'andon', 'src', 'appmenu.ts'), 'utf8');
    expect(mac).toContain(`export const WIDGET_MIN_HEIGHT = ${FIT_MIN};`);
    expect(mac).toContain(`export const WIDGET_MAX_HEIGHT = ${FIT_MAX};`);
  });

  test('the tooltip sits over the pill, inside the glass: above when there is room, else below, kept off the edges', () => {
    const glass = { width: 332, height: 158 };
    const tip = { width: 160, height: 34 };
    expect(tipPlace({ x: 100, y: 80, width: 40, height: 12 }, glass, tip)).toEqual({ x: 40, y: 40 });
    expect(tipPlace({ x: 100, y: 14, width: 40, height: 12 }, glass, tip)).toEqual({ x: 40, y: 32 });
    expect(tipPlace({ x: 2, y: 80, width: 40, height: 12 }, glass, tip)).toEqual({ x: 6, y: 40 });
    expect(tipPlace({ x: 300, y: 80, width: 30, height: 12 }, glass, tip)).toEqual({ x: 332 - 160 - 6, y: 40 });
  });
});

describe('092 AC7: the main window selects the job a pill asks for', () => {
  const listed = [{ id: LOCAL_FACTORY.id }, { id: STUDIO_FACTORY.id }];

  test('exactly a listed project and a job id; anything else does nothing', () => {
    expect(openJobPush({ project: LOCAL_FACTORY.id, id: '090-a' }, listed)).toEqual({ project: LOCAL_FACTORY.id, id: '090-a' });
    for (const d of [null, {}, { project: LOCAL_FACTORY.id }, { project: 'unlisted', id: '090-a' }, { project: LOCAL_FACTORY.id, id: '' }, { project: LOCAL_FACTORY.id, id: 1 }, { project: LOCAL_FACTORY.id, id: '090-a', extra: 1 }]) {
      expect({ d, ref: openJobPush(d, listed) }).toEqual({ d, ref: null });
    }
  });

  test('the board subscribes to openjob and opens the job by its route key', () => {
    const app = readFileSync(join(import.meta.dir, 'App.svelte'), 'utf8');
    expect(app).toContain('const offOpenJob = subscribe?.(OPEN_JOB_EVENT, (data) => {');
    expect(app).toContain('if (ref !== null) openJob(jobKey(ref));');
  });

});

/** A fake element: its own attributes, and the ancestors `closest` finds by attribute (itself first). */
interface FakeEl {
  attrs: Record<string, string>;
  parent: FakeEl | null;
  getAttribute(name: string): string | null;
  closest(selector: string): FakeEl | null;
}
function el(attrs: Record<string, string>, parent: FakeEl | null = null): FakeEl {
  const self: FakeEl = {
    attrs,
    parent,
    getAttribute: (name) => (Object.hasOwn(attrs, name) ? (attrs[name] ?? null) : null),
    closest: (selector) => {
      const name = /^\[([\w-]+)\]$/.exec(selector)?.[1] ?? '';
      for (let at: FakeEl | null = self; at !== null; at = at.parent) if (Object.hasOwn(at.attrs, name)) return at;
      return null;
    },
  };
  return self;
}

describe("100 AC3: a pill's or an epic bracket's right-click menu", () => {
  const bracket = el({ 'data-epic-menu': 'mini-mode', 'data-epic-menu-project': LOCAL_FACTORY.id });
  const loose = el({ 'data-job-menu': '100-a', 'data-job-menu-project': LOCAL_FACTORY.id });
  const member = el({ 'data-job-menu': '100-b', 'data-job-menu-project': LOCAL_FACTORY.id }, bracket);
  const segment = el({}, loose);

  test('a pill is its job, a pill inside a bracket is still its own job, the bracket around it is the epic, the rest is nothing', () => {
    expect(miniMenuAt(loose)).toEqual({ kind: 'job', project: LOCAL_FACTORY.id, job: '100-a' });
    expect(miniMenuAt(segment)).toEqual({ kind: 'job', project: LOCAL_FACTORY.id, job: '100-a' });
    expect(miniMenuAt(member)).toEqual({ kind: 'job', project: LOCAL_FACTORY.id, job: '100-b' });
    expect(miniMenuAt(bracket)).toEqual({ kind: 'epic', project: LOCAL_FACTORY.id, epic: 'mini-mode' });
    for (const t of [el({}), null, undefined, 'x', {}, el({ 'data-job-menu': '100-a' })]) expect({ t, m: miniMenuAt(t) }).toEqual({ t, m: null });
  });

  test('the armer asks once per change of what is under the pointer, again on an opening press, and disarms on leaving', () => {
    const asks: MiniMenu[] = [];
    const arm = miniMenuArmer((m) => asks.push(m));
    arm.point(loose);
    arm.point(segment); // the same pill: no new ask
    arm.press(loose, { button: 2, ctrlKey: false }); // the opening press: ask again
    arm.press(loose, { button: 0, ctrlKey: false }); // a plain click: no ask
    arm.press(bracket, { button: 0, ctrlKey: true }); // a control-click opens it too
    arm.point(el({}));
    arm.leave(); // already disarmed: nothing
    expect(asks).toEqual([
      { kind: 'job', project: LOCAL_FACTORY.id, job: '100-a' },
      { kind: 'job', project: LOCAL_FACTORY.id, job: '100-a' },
      { kind: 'epic', project: LOCAL_FACTORY.id, epic: 'mini-mode' },
      null,
    ]);
  });

  test('the caller asks the board\'s jobMenu and epicMenu, and disarms with jobMenu(null); no other method', () => {
    const calls: unknown[][] = [];
    const api = widgetCaller('mac', { api: { call: async (method: string, params: unknown) => void calls.push([method, params]) } });
    api?.menu({ kind: 'job', project: LOCAL_FACTORY.id, job: '100-a' });
    api?.menu({ kind: 'epic', project: LOCAL_FACTORY.id, epic: 'mini-mode' });
    api?.menu(null);
    expect(calls).toEqual([
      ['jobMenu', { project: LOCAL_FACTORY.id, job: '100-a' }],
      ['epicMenu', { project: LOCAL_FACTORY.id, epic: 'mini-mode' }],
      ['jobMenu', null],
    ]);
  });

  test('the page marks pills and brackets, and offers no other action', () => {
    const view = readFileSync(join(import.meta.dir, 'MiniView.svelte'), 'utf8');
    expect(view).toContain('data-job-menu={p.id}');
    expect(view).toContain('data-job-menu-project={p.project}');
    expect(view).toContain('data-epic-menu={item.epic.slug} data-epic-menu-project={row.key}');
    expect(view).toContain('miniMenuArmer((m) => mac.menu(m))');
    for (const gone of ['handOff', 'startWork', 'approve', 'rework', 'abandon', 'Start Work', 'projectMenu']) expect({ gone, found: view.includes(gone) }).toEqual({ gone, found: false });
    const calls = [...view.matchAll(/mac\??\.(\w+)\(/g)].map((m) => m[1]);
    expect([...new Set(calls)].sort()).toEqual(['drag', 'fit', 'menu', 'openJob', 'showAndon']);
  });
});

test('pillTone and pillFills for a just-merged pill', () => {
  const j = job({ id: '001-a', stage: 'merged' });
  expect(pillTone(j, true)).toBe('merged');
  expect(pillFills(j, true)).toEqual(['cur', 'cur', 'cur', 'cur']);
});

// ---- a resizable mini view (104) ----

const css = (): string => readFileSync(join(import.meta.dir, 'app.css'), 'utf8');
const miniView = (): string => readFileSync(join(import.meta.dir, 'MiniView.svelte'), 'utf8');
/** The body of the first CSS rule whose selector is exactly `selector`. */
const rule = (selector: string): string => {
  const at = css().indexOf(`\n${selector} {`);
  if (at < 0) return '';
  const open = css().indexOf('{', at);
  return css().slice(open + 1, css().indexOf('}', open));
};

describe('104 AC1: width-only resizing, the page side', () => {
  test("the page clamps its own width to 240–640, whole points: 200 is 240, 900 is 640", () => {
    expect([fitWidth(200), fitWidth(900), fitWidth(332), fitWidth(480.4), fitWidth(Number.NaN)]).toEqual([240, 640, 332, 480, FIT_WIDTH]);
    expect([FIT_MIN_WIDTH, FIT_MAX_WIDTH, FIT_WIDTH]).toEqual([240, 640, 332]);
  });

  test("the UI's width bounds match the Mac app's constants", () => {
    const mac = readFileSync(join(import.meta.dir, '..', '..', 'andon', 'src', 'appmenu.ts'), 'utf8');
    expect(mac).toContain(`export const WIDGET_MIN_WIDTH = ${FIT_MIN_WIDTH};`);
    expect(mac).toContain(`export const WIDGET_MAX_WIDTH = ${FIT_MAX_WIDTH};`);
    expect(mac).toContain(`export const WIDGET_WIDTH = ${FIT_WIDTH};`);
  });

  test('the page reports its clamped width and natural height, and on every resize, so a drag that changed the height settles back', () => {
    const view = miniView();
    expect(view).toContain('const next = { width: fitWidth(window.innerWidth), height: fitHeight(measure()) };');
    expect(view).toContain('mac?.fit(next.width, next.height);');
    expect(view).toContain('<svelte:window {onmousemove} {onmouseup} {onresize} />');
    expect(view).toMatch(/function onresize\(\): void \{\n\s+width = window\.innerWidth;\n\s+report\(true\);/);
    // the glass fills the window's width
    expect(rule('.dw')).toContain('left: 0; right: 0;');
    expect(rule('.dw')).not.toContain('width: 332px');
  });
});

describe('104 AC2: a true height fit', () => {
  test('no 158px floor: .dw has no min-height but the empty panel keeps its 64px', () => {
    expect(rule('.dw')).not.toContain('min-height');
    expect(css()).not.toContain('min-height: 158px');
    expect(rule('.dw.empty')).toBe(' min-height: 64px; ');
    expect(EMPTY_HEIGHT).toBe(64);
  });

  test("the natural height is the rows' full height plus the glass's room around them; the empty panel's when empty", () => {
    // one project row (16) + the glass's padding (14 + 34) + the rows' margins that cancel their padding (-10 - 10, in the 36 scroll height)
    expect(naturalHeight({ empty: false, rows: 36, around: 48 - 20 })).toBe(64);
    expect(naturalHeight({ empty: false, rows: 2000, around: 28 })).toBe(2028); // never clipped by the window: the Mac app caps it
    expect(fitHeight(naturalHeight({ empty: false, rows: 2000, around: 28 }))).toBe(FIT_MAX);
    expect(naturalHeight({ empty: true, rows: 20, around: 28 })).toBe(EMPTY_HEIGHT);
    expect(naturalHeight({ empty: true, rows: 80, around: 28 })).toBe(108); // a row still fading out
    expect(naturalHeight({ empty: false, rows: Number.NaN, around: 28 })).toBe(0);
    const view = miniView();
    expect(view).toContain('rows: rowsEl.scrollHeight');
    expect(view).toContain('bind:this={rowsEl}');
  });

  test('past the cap the rows scroll and the footer stays pinned', () => {
    expect(rule('.dw')).toContain('display: flex; flex-direction: column; max-height: 100vh;');
    const rows = css().match(/\n\.dw-rows \{ flex: 0 1 auto; min-height: 0;[^}]*\}/)?.[0] ?? '';
    expect(rows).toContain('overflow-y: auto;');
    expect(rule('.dw-foot')).toContain('position: absolute;');
    expect(rule('.dw-foot')).toContain('bottom: 11px;');
  });

  test('when jobs come or go, or the width changes, the height follows', () => {
    const view = miniView();
    expect(view).toMatch(/\$effect\(\(\) => \{\n\s+void view;\n\s+report\(\);/);
    expect(view).toContain('ro?.observe(rowsEl);');
  });
});

describe('104 AC3: the level is chosen by width', () => {
  test('240–299 compact, 300–459 standard, 460–640 detailed, at the boundaries too', () => {
    expect([STANDARD_FROM, DETAILED_FROM]).toEqual([300, 460]);
    const at = (w: number): [number, string] => [w, miniLevel(w)];
    expect([240, 299, 300, 332, 459, 460, 640].map(at)).toEqual([
      [240, 'compact'],
      [299, 'compact'],
      [300, 'standard'],
      [332, 'standard'],
      [459, 'standard'],
      [460, 'detailed'],
      [640, 'detailed'],
    ]);
    expect(miniView()).toContain('const level = $derived(miniLevel(fitWidth(width)));');
  });

  test("at 332 the page renders today's view: the same rows, labels, pills, and footer markup", () => {
    const view = miniView();
    // the standard level adds no class to the glass
    expect(view).toContain(`<div class="dw" class:empty={view.empty} class:compact={level === 'compact'} class:detailed={level === 'detailed'} bind:this={glass} {onmousedown}>`);
    // the row, its label, and its pills as before 104
    expect(view).toContain('<div class="dw-row" animate:flip={{ duration: motionMs(450) }} in:fade={{ duration: motionMs(300) }} out:fade={{ duration: motionMs(300) }}>\n        <div class="dw-label">{row.label}</div>');
    expect(view).toContain(`{:else}
        <div class="dw-pills">
          {#each row.items as item (itemKey(item))}
            <span class="dw-item" animate:flip={{ duration: motionMs(450) }} in:scale={{ duration: motionMs(420), start: 0.4 }} out:scale={{ duration: motionMs(420), start: 0.6 }}>
              {#if item.kind === 'pill'}
                {@render pill(item.pill)}
              {:else}
                <span class="dw-epic" role="group" aria-label={item.epic.tip.replace('\\n', ', ')} data-epic-menu={item.epic.slug} data-epic-menu-project={row.key}>`);
    expect(view).toContain(`<footer class="dw-foot" aria-hidden={view.empty}>
    <span><b class:zero={view.footer.needsYou === 0}>{view.footer.needsYou}</b> needs you</span>
    <span>{foot.counts}</span>
  </footer>`);
    // the label and row styles at standard are as before; the levels' own rules are scoped to them
    expect(rule('.dw-label')).toBe(' width: 84px; flex: none; font-size: 10.5px; font-weight: 600; color: var(--label2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; ');
    expect(rule('.dw-row')).toBe(' display: flex; align-items: center; gap: 8px; min-height: 16px; ');
    for (const m of css().matchAll(/\n([^\n{]*\.dw-(?:label|row)\b[^\n{]*)\{/g)) {
      const sel = m[1]?.trim() ?? '';
      expect({ sel, scoped: sel === '.dw-label' || sel === '.dw-row' || sel.startsWith('.dw.compact ') || sel.startsWith('.dw.detailed ') }).toEqual({ sel, scoped: true });
    }
  });
});

describe('104 AC4: compact and detailed show the right content', () => {
  test('compact: pills only, the label shortened to 56px', () => {
    expect(rule('.dw.compact .dw-label')).toBe(' width: 56px; ');
  });

  const auth = { slug: 'auth', title: 'Sign-in' };
  const live = stream([
    'board',
    boardEvent(
      LOCAL_FACTORY.id,
      [
        streamJob('090-a', 'review', { round: 2, title: 'Add the export endpoint' }),
        streamJob('093-h', 'needs-human', { stoppedFrom: 'approve', stoppedBy: 'escalated', note: 'approver escalated: the API changed\nmore', title: 'Rework the API' }),
        streamJob('094-m', 'approve', { round: 1, title: 'Ship it' }),
        streamJob('091-b', 'build', { round: 1, epic: 'auth', kind: 'member', title: 'Sign-in form' }),
        streamJob('092-c', 'spec', { epic: 'auth', kind: 'member', title: 'Sessions' }),
      ],
      [{ ...epicJson(auth.slug), title: auth.title }],
    ),
  ]);
  const merged = applyEvent(live, 'board', boardEvent(LOCAL_FACTORY.id, [
    streamJob('090-a', 'review', { round: 2, title: 'Add the export endpoint' }),
    streamJob('093-h', 'needs-human', { stoppedFrom: 'approve', stoppedBy: 'escalated', note: 'approver escalated: the API changed\nmore', title: 'Rework the API' }),
    streamJob('094-m', 'merged', { round: 1, endedAt: before(0), title: 'Ship it' }),
    streamJob('091-b', 'build', { round: 1, epic: 'auth', kind: 'member', title: 'Sign-in form' }),
    streamJob('092-c', 'spec', { epic: 'auth', kind: 'member', title: 'Sessions' }),
  ], [{ ...epicJson(auth.slug), title: auth.title }]));
  const v = follow([
    { s: live, at: 0 },
    { s: merged, at: 1000 },
  ]).view;

  test('detailed: one line per job with its pill, title, and short status; an epic is its name with its members indented under it', () => {
    const row = v.rows[0];
    if (row === undefined) throw new Error('no row');
    const items = detailedItems(row);
    const shape = items.map((i) => (i.kind === 'job' ? ['job', i.line.pill.id, i.line.title, i.line.status, i.line.urgent, i.line.indent] : ['epic', i.name, i.slug, i.lines.map((l) => [l.pill.id, l.title, l.status, l.urgent, l.indent])]));
    expect(shape).toEqual([
      ['job', '093-h', 'Rework the API', 'approver escalated: the API changed', true, false], // why it needs you, red
      ['job', '094-m', 'Ship it', 'just merged', false, false], // a fading pill
      ['job', '090-a', 'Add the export endpoint', 'review · round 2', false, false], // stage and round, as stageText
      ['epic', 'Sign-in', 'auth', [
        ['091-b', 'Sign-in form', 'build · round 1 fixes', false, true],
        ['092-c', 'Sessions', 'spec', false, true],
      ]],
    ]);
    // each line carries its pill: the same pill the standard level shows
    const first = items[0];
    expect(first?.kind === 'job' ? first.line.pill : null).toEqual(row.items[0]?.kind === 'pill' ? row.items[0].pill : null);
    const epicItem = items[3];
    expect(epicItem?.kind === 'epic' ? epicItem.key : null).toBe(`${LOCAL_FACTORY.id}/auth`);
  });

  test('the short status: stageText for a working job, "just merged" for a fading one, why it needs you for a needs-human one', () => {
    const working = job({ id: '001-a', stage: 'approve', round: 1 });
    expect(shortStatus(working, false)).toBe(stageText(working, false));
    expect(shortStatus(job({ id: '001-a', stage: 'merged' }), true)).toBe('just merged');
    expect(shortStatus(job({ id: '001-a', stage: 'needs-human', stoppedBy: 'merge-failed', stoppedFrom: 'approve' }), false)).toBe('the merge failed');
    expect(pillOf(tag(job({ id: '001-a', stage: 'needs-human', title: 'T' }))).urgent).toBe(true);
    expect(pillOf(tag(job({ id: '001-a', stage: 'build', title: 'T' }))).urgent).toBe(false);
  });

  test('long titles are truncated with an ellipsis; an urgent status renders red; members are indented', () => {
    expect(rule('.dw-title')).toContain('white-space: nowrap; overflow: hidden; text-overflow: ellipsis;');
    expect(rule('.dw-status')).toContain('text-overflow: ellipsis;');
    expect(rule('.dw-status.urgent')).toBe(' color: var(--red-ink); ');
    expect(rule('.dw-line.indent')).toBe(' padding-left: 12px; ');
    const view = miniView();
    expect(view).toContain('<span class="dw-title">{l.title}</span>');
    expect(view).toContain('<span class="dw-status" class:urgent={l.urgent}>{l.status}</span>');
    expect(view).toContain('<div class="dw-line" class:indent={l.indent}');
  });
});

describe('104 AC5: the interactions work the same at every level', () => {
  // the detailed level's markup: a group (epic marks) > its name, and its lines (job marks) > the pill, title, and status
  const group = el({ 'data-epic-menu': 'auth', 'data-epic-menu-project': LOCAL_FACTORY.id });
  const name = el({}, group);
  const memberLine = el({ 'data-job-menu': '091-b', 'data-job-menu-project': LOCAL_FACTORY.id }, group);
  const memberPill = el({ 'data-job-menu': '091-b', 'data-job-menu-project': LOCAL_FACTORY.id }, memberLine);
  const memberTitle = el({}, memberLine);
  const looseLine = el({ 'data-job-menu': '090-a', 'data-job-menu-project': LOCAL_FACTORY.id });
  const looseStatus = el({}, looseLine);
  const looseSegment = el({}, el({ 'data-job-menu': '090-a', 'data-job-menu-project': LOCAL_FACTORY.id }, looseLine));

  test("miniMenuAt: a target inside a detailed line is that line's job; one on an epic's name is its epic", () => {
    expect(miniMenuAt(looseStatus)).toEqual({ kind: 'job', project: LOCAL_FACTORY.id, job: '090-a' });
    expect(miniMenuAt(looseSegment)).toEqual({ kind: 'job', project: LOCAL_FACTORY.id, job: '090-a' });
    expect(miniMenuAt(memberTitle)).toEqual({ kind: 'job', project: LOCAL_FACTORY.id, job: '091-b' });
    expect(miniMenuAt(memberPill)).toEqual({ kind: 'job', project: LOCAL_FACTORY.id, job: '091-b' });
    expect(miniMenuAt(name)).toEqual({ kind: 'epic', project: LOCAL_FACTORY.id, epic: 'auth' });
    expect(miniMenuAt(group)).toEqual({ kind: 'epic', project: LOCAL_FACTORY.id, epic: 'auth' });
  });

  test('every level renders pills through one snippet (menu marks, click, hover), lines and groups carry the same marks, and the footer is shared', () => {
    const view = miniView();
    expect(view).toContain('<div class="dw-line" class:indent={l.indent} data-job-menu={l.pill.id} data-job-menu-project={l.pill.project}>\n    {@render pill(l.pill)}');
    expect(view).toContain('data-epic-menu={item.slug} data-epic-menu-project={row.key}>\n                <div class="dw-group-name">{item.name}</div>');
    // one pill snippet: its marks, its click, and its hover, at every level
    expect([...view.matchAll(/\{#snippet pill\(/g)]).toHaveLength(1);
    expect([...view.matchAll(/data-job-menu=\{p\.id\}/g)]).toHaveLength(1);
    expect([...view.matchAll(/onclick=\{\(e\) => \{\n\s+if \(pillOpens\(e\)\) mac\?\.openJob\(p\.project, p\.id\);/g)]).toHaveLength(1);
    expect(view).toContain('onmouseenter={(e) => onhover(p, e.currentTarget)}');
    // the footer and the expand button sit outside the level branches: one each
    expect([...view.matchAll(/<footer class="dw-foot"/g)]).toHaveLength(1);
    expect([...view.matchAll(/class="dw-expand"/g)]).toHaveLength(1);
  });
});
