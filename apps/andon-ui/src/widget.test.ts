// The A2 pill and the merge watch (092), the right-click armer (100 AC3), and the main window's
// open-job check (092 AC7), as the Ribbon uses them (the Ribbon's own tests are ribbon.test.ts).
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ALL, boardJobs } from './projects';
import { LOCAL_FACTORY, STUDIO_FACTORY, before, boardEvent, epic, inEpic, job, stageSpans, streamJob, tag, widgetEvents } from './fixtures';
import { applyEvent, emptyState } from './state';
import type { UiState } from './state';
import { MERGED_SHOW_MS, byRank, currentSegment, isFading, menuArmer, menuAt, openJobPush, openProjectPush, pillFills, pillLabel, pillOf, pillOpens, pillTip, pillTone, stageText, watchMerges, watchStart } from './widget';
import type { MenuTarget, MergeWatch, Pill } from './widget';

/** The state after the fleet's setup events and then `events`, applied as live.ts applies them. */
function stream(...events: Array<[string, unknown]>): UiState {
  let s = emptyState();
  for (const [event, data] of [...widgetEvents(), ...events]) s = applyEvent(s, event, data);
  return s;
}

/** Each state in turn through the merge watch at its time. */
function follow(steps: Array<{ s: UiState; at: number }>): MergeWatch {
  let w = watchStart();
  for (const { s, at } of steps) w = watchMerges(w, boardJobs(s, ALL), at);
  return w;
}

/** The keys of the jobs showing as just merged. */
const fadingKeys = (s: UiState, w: MergeWatch): string[] => boardJobs(s, ALL).filter((b) => isFading(w, b)).map((b) => b.key);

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
    const css = readFileSync(join(import.meta.dir, 'app.css'), 'utf8');
    expect(css).toContain('.rb-pill.t-human i.f-cur { background: var(--rb-human); }');
  });

  test("the pills use Andon's stage palette, and their colors animate", () => {
    const css = readFileSync(join(import.meta.dir, 'app.css'), 'utf8');
    expect(css).toContain('--rb-spec: var(--teal); --rb-build: var(--indigo); --rb-review: var(--purple); --rb-approve: var(--blue); --rb-human: var(--red); --rb-merged: var(--green);');
    expect(css).toContain('transition: background-color .5s ease;');
  });

  test('pill order: needs you first, then approve, review, build, spec; a just-merged pill keeps approve\'s place', () => {
    const pills = ['spec', 'build', 'needs-human', 'review', 'approve'].map((stage, i) => pillOf(tag(job({ id: `00${i}-x`, stage, stoppedFrom: stage === 'needs-human' ? 'approve' : null }))));
    expect([...pills].sort(byRank).map((p) => p.tone)).toEqual(['human', 'approve', 'review', 'build', 'spec']);
    expect(pillTone(job({ id: '001-a', stage: 'merged' }), true)).toBe('merged');
    expect(pillFills(job({ id: '001-a', stage: 'merged' }), true)).toEqual(['cur', 'cur', 'cur', 'cur']);
  });
});

describe('092 AC5: watching merges', () => {
  test('a live job that merges in the stream fades for MERGED_SHOW_MS, then leaves', () => {
    const live = stream(['board', boardEvent(LOCAL_FACTORY.id, [streamJob('090-a', 'approve', { round: 1 })])]);
    const merged = applyEvent(live, 'board', boardEvent(LOCAL_FACTORY.id, [streamJob('090-a', 'merged', { round: 1, endedAt: before(0) })]));
    const steps = [
      { s: live, at: 0 },
      { s: merged, at: 1000 },
    ];
    expect(fadingKeys(merged, follow(steps))).toEqual([`${LOCAL_FACTORY.id}/090-a`]);
    expect(fadingKeys(merged, follow([...steps, { s: merged, at: 1000 + MERGED_SHOW_MS - 1 }]))).toEqual([`${LOCAL_FACTORY.id}/090-a`]);
    expect(fadingKeys(merged, follow([...steps, { s: merged, at: 1000 + MERGED_SHOW_MS }]))).toEqual([]);
  });

  test('a job already merged at load never fades; an abandoned one just leaves', () => {
    const s = stream(['board', boardEvent(LOCAL_FACTORY.id, [streamJob('089-b', 'merged', { endedAt: before(60_000) })])]);
    expect(fadingKeys(s, follow([{ s, at: 0 }]))).toEqual([]);
    const a = stream(['board', boardEvent(LOCAL_FACTORY.id, [streamJob('091-b', 'build')])]);
    const b = applyEvent(a, 'board', boardEvent(LOCAL_FACTORY.id, [streamJob('091-b', 'abandoned')]));
    expect(fadingKeys(b, follow([{ s: a, at: 0 }, { s: b, at: 10 }]))).toEqual([]);
  });

  test('the watch is unchanged (the same object) when nothing changed', () => {
    const s = stream(['board', boardEvent(LOCAL_FACTORY.id, [streamJob('090-a', 'build')])]);
    const w = watchMerges(watchStart(), boardJobs(s, ALL), 0);
    expect(watchMerges(w, boardJobs(s, ALL), 5000)).toBe(w);
  });
});

describe('the tooltip: the mini view\'s text plus the job\'s title', () => {
  test('a pill names the project (with its machine when remote), the job id, its epic, its title, and the stage with its round', () => {
    expect(pillTip(tag(job({ id: '090-a', title: 'Export CSV', stage: 'review', round: 2 }), { id: LOCAL_FACTORY.id, name: 'factory' }), false)).toBe('factory · 090-a\nExport CSV\nreview · round 2');
    expect(pillTip({ ...tag(job({ id: '081-x', title: 'T', stage: 'build', round: 1 })), project: { id: STUDIO_FACTORY.id, name: 'factory', remote: 'studio' } }, false)).toBe('factory · studio · 081-x\nT\nbuild · round 1 fixes');
    const e = epic({ slug: 'auth', title: 'Sign-in' });
    expect(pillTip(inEpic({ id: '091-b', title: 'T', stage: 'spec' }, e, { id: LOCAL_FACTORY.id, name: 'factory' }), false)).toBe('factory · 091-b · epic Sign-in\nT\nspec');
    // an epic the board doesn't hold: its slug
    expect(pillTip(tag(job({ id: '091-b', title: 'T', stage: 'approve', round: 1, epic: 'auth', kind: 'member' }), { id: LOCAL_FACTORY.id, name: 'factory' }), false)).toBe('factory · 091-b · epic auth\nT\napprove · round 1');
    expect(stageText(job({ id: '001-a', stage: 'build', round: 0 }), false)).toBe('build');
    expect(stageText(job({ id: '001-a', stage: 'claimed' }), false)).toBe('claimed');
    expect(stageText(job({ id: '001-a', stage: 'merged' }), true)).toBe('just merged');
  });

  test("for a needs-human job, why it needs you: its card's note", () => {
    const tip = pillTip(tag(job({ id: '090-a', title: 'T', stage: 'needs-human', note: 'approver escalated: the API changed\nmore detail', stoppedBy: 'escalated', stoppedFrom: 'approve' }), { id: LOCAL_FACTORY.id, name: 'factory' }), false);
    expect(tip).toBe('factory · 090-a\nT\nneeds you · approver escalated: the API changed');
    expect(stageText(job({ id: '001-a', stage: 'needs-human', stoppedBy: 'merge-failed', stoppedFrom: 'approve' }), false)).toBe('needs you · the merge failed');
    expect(stageText(job({ id: '001-a', stage: 'needs-human', stoppedBy: 'escalated', stoppedFrom: 'build' }), false)).toBe('needs you · escalated');
    expect(stageText(job({ id: '001-a', stage: 'needs-human', note: 'x'.repeat(200) }), false)).toHaveLength('needs you · '.length + 120);
    expect(pillLabel(pillOf(tag(job({ id: '090-a', title: 'T', stage: 'spec' }), { id: LOCAL_FACTORY.id, name: 'factory' })))).toBe('factory · 090-a, T, spec');
  });

  test('a pill opens its job only for a plain primary click: a control-click opens its menu', () => {
    expect(pillOpens({ button: 0, ctrlKey: false })).toBe(true);
    for (const e of [{ button: 0, ctrlKey: true }, { button: 2, ctrlKey: false }, { button: 1, ctrlKey: false }]) expect({ e, opens: pillOpens(e) }).toEqual({ e, opens: false });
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

describe('Ribbon AC6: the main window selects the project a Ribbon project name asks for', () => {
  const listed = [{ id: LOCAL_FACTORY.id }, { id: STUDIO_FACTORY.id }];

  test('exactly a listed project; anything else does nothing', () => {
    expect(openProjectPush({ project: LOCAL_FACTORY.id }, listed)).toBe(LOCAL_FACTORY.id);
    expect(openProjectPush({ project: STUDIO_FACTORY.id }, listed)).toBe(STUDIO_FACTORY.id);
    for (const d of [null, undefined, {}, [], LOCAL_FACTORY.id, { project: 'unlisted' }, { project: 1 }, { project: LOCAL_FACTORY.id, id: '090-a' }, { project: LOCAL_FACTORY.id, extra: 1 }, { pid: LOCAL_FACTORY.id }]) {
      expect({ d, pid: openProjectPush(d, listed) }).toEqual({ d, pid: null });
    }
  });

  test('the board subscribes to openproject and selects the project, as its sidebar row does', () => {
    const app = readFileSync(join(import.meta.dir, 'App.svelte'), 'utf8');
    expect(app).toContain('const offOpenProject = subscribe?.(OPEN_PROJECT_EVENT, (data) => {');
    expect(app).toContain('const pid = openProjectPush(data, ui.projects);');
    expect(app).toContain('if (pid !== null) select(pid);');
    expect(app).toContain('offOpenProject?.();');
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
  const bracket = el({ 'data-epic-menu': 'ribbon', 'data-epic-menu-project': LOCAL_FACTORY.id });
  const loose = el({ 'data-job-menu': '100-a', 'data-job-menu-project': LOCAL_FACTORY.id });
  const member = el({ 'data-job-menu': '100-b', 'data-job-menu-project': LOCAL_FACTORY.id }, bracket);
  const segment = el({}, loose);

  test('a pill is its job, a pill inside a bracket is still its own job, the bracket around it is the epic, the rest is nothing', () => {
    expect(menuAt(loose)).toEqual({ kind: 'job', project: LOCAL_FACTORY.id, job: '100-a' });
    expect(menuAt(segment)).toEqual({ kind: 'job', project: LOCAL_FACTORY.id, job: '100-a' });
    expect(menuAt(member)).toEqual({ kind: 'job', project: LOCAL_FACTORY.id, job: '100-b' });
    expect(menuAt(bracket)).toEqual({ kind: 'epic', project: LOCAL_FACTORY.id, epic: 'ribbon' });
    for (const t of [el({}), null, undefined, 'x', {}, el({ 'data-job-menu': '100-a' })]) expect({ t, m: menuAt(t) }).toEqual({ t, m: null });
  });

  test('the armer asks once per change of what is under the pointer, again on an opening press, and disarms on leaving', () => {
    const asks: MenuTarget[] = [];
    const arm = menuArmer((m) => asks.push(m));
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
      { kind: 'epic', project: LOCAL_FACTORY.id, epic: 'ribbon' },
      null,
    ]);
  });
});
