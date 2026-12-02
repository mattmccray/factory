import { describe, expect, test } from 'bun:test';
import { WIDGET_MAX_HEIGHT, WIDGET_MAX_WIDTH, WIDGET_MIN_HEIGHT, WIDGET_MIN_WIDTH } from './appmenu';
import { ENTER_MINI_METHOD, FIT_WIDGET_METHOD, OPEN_JOB_METHOD, SHOW_ANDON_METHOD, fitRequest, fromMiniWindow, isProjectId, openJobPayload, openJobRequest } from './widget';

describe('100 AC2: the mini view methods answer only the mini window', () => {
  test('the method names', () => {
    expect([OPEN_JOB_METHOD, SHOW_ANDON_METHOD, FIT_WIDGET_METHOD, ENTER_MINI_METHOD]).toEqual(['openJob', 'showAndon', 'fitWidget', 'enterMini']);
  });

  test("meta.window must be the mini window's id", () => {
    expect(fromMiniWindow({ window: 'mini' })).toBe(true);
    expect(fromMiniWindow({ window: 'mini', origin: 'http://127.0.0.1:8766' })).toBe(true);
    for (const meta of [{ window: 'main' }, { window: 'settings' }, { window: 'widget' }, { window: 'Mini' }, { window: '' }, {}, null, undefined, 'mini', { window: ['mini'] }]) {
      expect({ meta, ok: fromMiniWindow(meta) }).toEqual({ meta, ok: false });
    }
  });
});

describe('092 AC7: the open-job request', () => {
  test('a project id is 12 hex digits, with @<machine> for a remote one', () => {
    for (const ok of ['aaaaaaaaaaaa', '0123456789ab', '1a2b3c4d5e6f@studio', '1a2b3c4d5e6f@mac-mini-2']) expect({ ok, valid: isProjectId(ok) }).toEqual({ ok, valid: true });
    for (const bad of ['', 'factory', 'AAAAAAAAAAAA', 'aaaaaaaaaaa', 'aaaaaaaaaaaaa', 'aaaaaaaaaaaa@', 'aaaaaaaaaaaa@-x', 'aaaaaaaaaaaa@x-', 'aaaaaaaaaaaa@Studio', 'aaaaaaaaaaaa@a/b', '../aaaaaaaaaa', 1, null]) {
      expect({ bad, valid: isProjectId(bad) }).toEqual({ bad, valid: false });
    }
  });

  test('exactly a well-formed project id and job id; anything else is refused', () => {
    expect(openJobRequest({ project: 'aaaaaaaaaaaa', job: '092-andon-desk-widget' })).toEqual({ project: 'aaaaaaaaaaaa', job: '092-andon-desk-widget' });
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
      { project: 'aaaaaaaaaaaa', job: 1 },
    ];
    for (const p of bad) expect({ p, req: openJobRequest(p) }).toEqual({ p, req: null });
  });

  test("the main window's event carries the job's route ref and nothing else", () => {
    expect(openJobPayload({ project: 'aaaaaaaaaaaa', job: '001-a' })).toEqual({ project: 'aaaaaaaaaaaa', id: '001-a' });
  });
});

describe('104 AC1: the fit request', () => {
  test('the width bounds are 240–640', () => {
    expect([WIDGET_MIN_WIDTH, WIDGET_MAX_WIDTH]).toEqual([240, 640]);
  });

  test('exactly a whole width within 240–640 and a whole height within the bounds', () => {
    expect(fitRequest({ width: 332, height: WIDGET_MIN_HEIGHT })).toEqual({ width: 332, height: WIDGET_MIN_HEIGHT });
    expect(fitRequest({ height: WIDGET_MAX_HEIGHT, width: WIDGET_MAX_WIDTH })).toEqual({ width: WIDGET_MAX_WIDTH, height: WIDGET_MAX_HEIGHT });
    expect(fitRequest({ width: WIDGET_MIN_WIDTH, height: 158 })).toEqual({ width: WIDGET_MIN_WIDTH, height: 158 });
    const bad: unknown[] = [
      null,
      {},
      [332, 100],
      { height: 158 }, // missing width (the fit before 104)
      { width: 332 }, // missing height
      { width: 332, height: 158, x: 0 }, // extra
      { width: 332.5, height: 158 }, // fractional
      { width: 332, height: 100.5 },
      { width: WIDGET_MIN_WIDTH - 1, height: 158 }, // out of range
      { width: WIDGET_MAX_WIDTH + 1, height: 158 },
      { width: 332, height: WIDGET_MIN_HEIGHT - 1 },
      { width: 332, height: WIDGET_MAX_HEIGHT + 1 },
      { width: '332', height: 158 },
      { width: 332, height: Number.NaN },
      { width: Number.POSITIVE_INFINITY, height: 158 },
    ];
    for (const p of bad) expect({ p, req: fitRequest(p) }).toEqual({ p, req: null });
  });
});
