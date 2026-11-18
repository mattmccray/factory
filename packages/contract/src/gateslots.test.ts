import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_GATE_SLOTS, gateConfigPath, gateHolderText, gateSlotsDir, parseGateConfig, parseGateHolder, readGateConfig } from './gateslots';

let home: string;
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'andon-gate-'));
});
afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

describe('gate.json and gate-slots/ (AC2)', () => {
  test('paths use ANDON_HOME, defaulting to ~/.andon', () => {
    expect(gateConfigPath('/x/y')).toBe('/x/y/gate.json');
    expect(gateSlotsDir('/x/y')).toBe('/x/y/gate-slots');
    expect(gateConfigPath(undefined)).toBe(join(homedir(), '.andon', 'gate.json'));
    expect(gateSlotsDir('')).toBe(join(homedir(), '.andon', 'gate-slots'));
  });

  test('a missing file is the default of 2', async () => {
    expect(DEFAULT_GATE_SLOTS).toBe(2);
    expect(await readGateConfig(gateConfigPath(home))).toEqual({ slots: 2, isDefault: true });
  });

  test('a valid file gives its count', async () => {
    await writeFile(gateConfigPath(home), JSON.stringify({ slots: 3 }));
    expect(await readGateConfig(gateConfigPath(home))).toEqual({ slots: 3, isDefault: false });
  });

  test('invalid files are one-line reasons', async () => {
    const cases: Array<[string, string]> = [
      ['nope', 'gate.json: not valid JSON'],
      ['[]', 'gate.json: must be a JSON object'],
      ['{"slots":0}', 'gate.json: slots must be a positive integer'],
      ['{"slots":-1}', 'gate.json: slots must be a positive integer'],
      ['{"slots":1.5}', 'gate.json: slots must be a positive integer'],
      ['{"slots":"2"}', 'gate.json: slots must be a positive integer'],
      ['{}', 'gate.json: slots must be a positive integer'],
      ['{"slots":2,"heavy":true}', "gate.json: unknown key 'heavy'"],
    ];
    for (const [text, why] of cases) {
      await writeFile(gateConfigPath(home), text);
      await expect(readGateConfig(gateConfigPath(home))).rejects.toThrow(why);
    }
  });

  test('an unreadable path is a one-line reason', async () => {
    await mkdir(gateConfigPath(home));
    await expect(readGateConfig(gateConfigPath(home))).rejects.toThrow(/^gate\.json: cannot read/);
  });

  test('parseGateConfig accepts exactly { slots }', () => {
    expect(parseGateConfig({ slots: 1 })).toEqual({ slots: 1 });
    expect(() => parseGateConfig(null)).toThrow('gate.json: must be a JSON object');
  });

  test('a holder record round-trips; a partial one is null', () => {
    const h = { project: '/p', worktree: '/p/w', pid: 42, started: '2026-11-18T00:00:00.000Z' };
    expect(parseGateHolder(gateHolderText(h))).toEqual(h);
    expect(parseGateHolder('')).toBeNull();
    expect(parseGateHolder('{"project":"/p"}')).toBeNull();
    expect(parseGateHolder(JSON.stringify({ ...h, pid: 0 }))).toBeNull();
  });
});
