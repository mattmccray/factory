import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCore } from './core';
import { duration, pidAlive } from './gate';
import { gitIn, initRepo } from './gitrepo';

// `factory gate` runs as a real process (the source entry, `main.ts`), with a throwaway
// ANDON_HOME, so slots, signals, and process groups are the real thing.
const MAIN = join(import.meta.dir, 'main.ts');
const CONFIG = { schema: 'factory/v1', reviewers: ['code'], maxRound: 2, dashboard: { settleAfterHours: 24 } };

let tmp: string;
let home: string;
beforeEach(async () => {
  tmp = await realpath(await mkdtemp(join(tmpdir(), 'factory-gate-')));
  home = join(tmp, 'andon');
});
afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const exists = async (p: string): Promise<boolean> => {
  try {
    await readFile(p);
    return true;
  } catch {
    return false;
  }
};

/** A project (main checkout) named `name` with `gate` in its factory/config.json, and a job worktree. */
async function project(name: string, gate?: string[]): Promise<{ repo: string; wt: string }> {
  const repo = join(tmp, name);
  await mkdir(join(repo, 'factory'), { recursive: true });
  initRepo(repo, 'main');
  await writeFile(join(repo, 'factory', 'config.json'), JSON.stringify(gate === undefined ? CONFIG : { ...CONFIG, gate }));
  const wt = join(repo, 'factory', '.worktrees', '001-x');
  gitIn(repo, 'worktree', 'add', '--quiet', '-b', 'factory/001-x', wt);
  return { repo, wt };
}

interface Proc {
  pid: number;
  lines: string[];
  err: () => string;
  done: Promise<number>;
  kill: (sig: NodeJS.Signals) => void;
  waitFor: (pred: (lines: string[]) => boolean, ms?: number) => Promise<void>;
}

function start(cwd: string, ...args: string[]): Proc {
  const p = Bun.spawn([process.execPath, MAIN, 'gate', ...args], { cwd, env: { ...process.env, ANDON_HOME: home }, stdout: 'pipe', stderr: 'pipe' });
  const lines: string[] = [];
  let errText = '';
  const out = (async () => {
    const dec = new TextDecoder();
    let buf = '';
    for await (const chunk of p.stdout) {
      buf += dec.decode(chunk, { stream: true });
      const parts = buf.split('\n');
      buf = parts.pop() ?? '';
      lines.push(...parts);
    }
    if (buf !== '') lines.push(buf);
  })();
  const err = (async () => {
    errText = await new Response(p.stderr).text();
  })();
  const done = Promise.all([out, err, p.exited]).then(([, , code]) => code);
  return {
    pid: p.pid,
    lines,
    err: () => errText,
    done,
    kill: (sig) => p.kill(sig),
    waitFor: async (pred, ms = 10_000) => {
      const until = Date.now() + ms;
      while (!pred(lines)) {
        if (Date.now() > until) throw new Error(`timed out; output so far:\n${lines.join('\n')}`);
        await sleep(20);
      }
    },
  };
}

async function gate(cwd: string, ...args: string[]): Promise<{ code: number; out: string[]; err: string }> {
  const p = start(cwd, ...args);
  const code = await p.done;
  return { code, out: p.lines, err: p.err() };
}

const slotFiles = async (): Promise<string[]> => {
  try {
    return (await readdir(join(home, 'gate-slots'))).filter((f) => !f.startsWith('.'));
  } catch {
    return [];
  }
};

describe('gate runs the configured commands (AC1)', () => {
  test('in order, in the worktree, with the main checkout config; green exits 0', async () => {
    const log = join(tmp, 'log');
    const { wt } = await project('p', [`echo a >> ${log}; pwd > cwd-a`, `echo b >> ${log}`]);
    // A worktree's own factory/config.json is never the one read.
    await mkdir(join(wt, 'factory'), { recursive: true });
    await writeFile(join(wt, 'factory', 'config.json'), JSON.stringify({ ...CONFIG, gate: ['exit 9'] }));
    const r = await gate(wt);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(await readFile(log, 'utf8')).toBe('a\nb\n');
    expect((await readFile(join(wt, 'cwd-a'), 'utf8')).trim()).toBe(wt);
    expect(r.out).toContain(`gate: running: echo a >> ${log}; pwd > cwd-a`);
    expect(r.out.at(-1)).toMatch(/^gate: green \(2 commands in \d+s\)$/);
    expect(await slotFiles()).toEqual([]);
  });

  test('a failing command stops the gate: the next never runs, exit 1 naming it and its code', async () => {
    const { wt } = await project('p', ['exit 3', 'touch ran-b']);
    const r = await gate(wt);
    expect(r.code).toBe(1);
    expect(r.out.at(-1)).toBe('gate: failed: exit 3 exited 3');
    expect(await exists(join(wt, 'ran-b'))).toBe(false);
    expect(await slotFiles()).toEqual([]);
  });

  test('with no gate configured: none configured, no slot, exit 0', async () => {
    const { wt } = await project('p');
    const r = await gate(wt);
    expect(r).toEqual({ code: 0, out: ['gate: none configured'], err: '' });
    expect(await exists(join(home, 'gate-slots'))).toBe(false);
  });

  test('an extra argument is the usage error', async () => {
    const { wt } = await project('p', ['touch ran']);
    const r = await gate(wt, 'extra');
    expect(r).toEqual({ code: 1, out: [], err: 'usage: gate\n' });
    expect(await exists(join(wt, 'ran'))).toBe(false);
  });

  test('outside a git checkout is a one-line error', async () => {
    const r = await gate(tmp);
    expect(r.code).toBe(1);
    expect(r.err).toStartWith(`gate: ${tmp} is not inside a git checkout`);
    expect(r.err.trim().split('\n')).toHaveLength(1);
  });

  test('an invalid config.json is a one-line error and takes no slot', async () => {
    const { repo, wt } = await project('p', ['touch ran']);
    await writeFile(join(repo, 'factory', 'config.json'), '{');
    const r = await gate(wt);
    expect(r).toEqual({ code: 1, out: [], err: 'config.json: not valid JSON\n' });
    expect(await exists(join(home, 'gate-slots'))).toBe(false);
  });

  test('the installed CLI (core) reads its own root and runs in the cwd', async () => {
    const { repo, wt } = await project('p');
    const out: string[] = [];
    const err: string[] = [];
    const code = await runCore(['gate'], { root: join(repo, 'factory'), cwd: wt, env: { ANDON_HOME: home }, stdout: (l) => out.push(l), stderr: (l) => err.push(l) });
    expect({ code, out, err }).toEqual({ code: 0, out: ['gate: none configured'], err: [] });
    expect(await runCore(['gate', 'x'], { root: join(repo, 'factory'), cwd: wt, env: { ANDON_HOME: home }, stdout: (l) => out.push(l), stderr: (l) => err.push(l) })).toBe(1);
    expect(err).toEqual(['usage: gate']);
  });
});

describe('the slot count (AC2)', () => {
  test('missing is 2; { slots: 3 } is 3', async () => {
    const { wt } = await project('p', ['true']);
    expect((await gate(wt)).out).toContain('gate: took slot 1 of 2 after 0s');
    await mkdir(home, { recursive: true });
    await writeFile(join(home, 'gate.json'), JSON.stringify({ slots: 3 }));
    expect((await gate(wt)).out).toContain('gate: took slot 1 of 3 after 0s');
  });

  test('an invalid gate.json is a one-line error, exit 1, before any slot or command', async () => {
    const { wt } = await project('p', ['touch ran']);
    await mkdir(home, { recursive: true });
    const cases: Array<[string, string]> = [
      ['nope', 'gate.json: not valid JSON'],
      ['{"slots":0}', 'gate.json: slots must be a positive integer'],
      ['{"slots":-2}', 'gate.json: slots must be a positive integer'],
      ['{"slots":2.5}', 'gate.json: slots must be a positive integer'],
      ['{"slots":2,"max":4}', "gate.json: unknown key 'max'"],
    ];
    for (const [text, why] of cases) {
      await writeFile(join(home, 'gate.json'), text);
      const r = await gate(wt);
      expect(r).toEqual({ code: 1, out: [], err: `${why}\n` });
      expect(await exists(join(wt, 'ran'))).toBe(false);
      expect(await exists(join(home, 'gate-slots'))).toBe(false);
    }
  });
});

// A command that holds its slot until `<tmp>/release-<tag>` exists.
const holdUntil = (tag: string): string => `touch ${join(tmp, `started-${tag}`)}; while [ ! -f ${join(tmp, `release-${tag}`)} ]; do sleep 0.05; done`;

describe('waiting for a slot (AC3)', () => {
  test('a run beyond N waits, names every holder, and starts when a slot frees', async () => {
    const a = await project('a', [holdUntil('a')]);
    const b = await project('b', [holdUntil('b')]);
    const c = await project('c', [`touch ${join(tmp, 'started-c')}`]);
    const pa = start(a.wt);
    await pa.waitFor((l) => l.some((x) => x.startsWith('gate: took slot')));
    const pb = start(b.wt);
    await pb.waitFor((l) => l.some((x) => x.startsWith('gate: took slot')));
    const pc = start(c.wt);
    await pc.waitFor((l) => l.some((x) => x.startsWith('gate: waiting')));
    await sleep(600); // several polls: still waiting, and the line is not repeated
    expect(await exists(join(tmp, 'started-c'))).toBe(false);
    const waiting = pc.lines.filter((x) => x.startsWith('gate: waiting'));
    expect(waiting).toHaveLength(1);
    const [line] = waiting;
    expect(line).toStartWith('gate: waiting for a slot (2 of 2 held): ');
    for (const [p, proc] of [[a, pa], [b, pb]] as const) {
      expect(line).toContain(`${p.repo} (worktree ${p.wt}, pid ${proc.pid})`);
    }
    await writeFile(join(tmp, 'release-a'), '');
    expect(await pa.done).toBe(0);
    expect(await pc.done).toBe(0);
    expect(await exists(join(tmp, 'started-c'))).toBe(true);
    expect(pc.lines).toContainEqual(expect.stringMatching(/^gate: took slot 1 of 2 after \d+s$/));
    await writeFile(join(tmp, 'release-b'), '');
    expect(await pb.done).toBe(0);
    expect(await slotFiles()).toEqual([]);
  }, 30_000);

  test('at no moment do more than N runs execute commands', async () => {
    await mkdir(home, { recursive: true });
    await writeFile(join(home, 'gate.json'), JSON.stringify({ slots: 2 }));
    const running = join(tmp, 'running');
    const seen = join(tmp, 'seen');
    await mkdir(running);
    const runs = await Promise.all(
      ['p1', 'p2', 'p3', 'p4', 'p5'].map((n) => project(n, [`touch ${running}/${n}; ls ${running} | wc -l >> ${seen}; sleep 0.3; ls ${running} | wc -l >> ${seen}; rm ${running}/${n}`])),
    );
    const codes = await Promise.all(runs.map((r) => start(r.wt).done));
    expect(codes).toEqual([0, 0, 0, 0, 0]);
    const counts = (await readFile(seen, 'utf8')).trim().split('\n').map((s) => Number(s.trim()));
    expect(counts).toHaveLength(10);
    expect(Math.max(...counts)).toBeLessThanOrEqual(2);
    expect(Math.max(...counts)).toBe(2);
  }, 30_000);
});

// A PID that no longer runs: a child that has exited.
async function deadPid(): Promise<number> {
  const p = Bun.spawn(['true']);
  await p.exited;
  expect(pidAlive(p.pid)).toBe(false);
  return p.pid;
}

describe('a stale slot (AC4)', () => {
  test('a slot whose holder PID is gone is reclaimed at once', async () => {
    await mkdir(join(home, 'gate-slots'), { recursive: true });
    await writeFile(join(home, 'gate.json'), JSON.stringify({ slots: 1 }));
    const pid = await deadPid();
    await writeFile(join(home, 'gate-slots', '1.json'), JSON.stringify({ project: '/gone', worktree: '/gone/wt', pid, started: '2026-11-18T00:00:00.000Z' }));
    const { wt } = await project('p', ['true']);
    const r = await gate(wt);
    expect(r.code).toBe(0);
    expect(r.out.some((l) => l.startsWith('gate: waiting'))).toBe(false);
    expect(r.out).toContain('gate: took slot 1 of 1 after 0s');
    expect(await slotFiles()).toEqual([]);
  });
});

// The command backgrounds a long sleep (its pid in `<wt>/child`), then `tail`.
const spawning = (tail: string): string => `sleep 30 >/dev/null 2>&1 & echo $! > child; ${tail}`;
const childPid = async (wt: string): Promise<number> => Number((await readFile(join(wt, 'child'), 'utf8')).trim());

describe('release and cleanup on every exit (AC5)', () => {
  for (const [what, tail, want] of [
    ['passes', 'exit 0', 0],
    ['fails', 'exit 4', 1],
  ] as const) {
    test(`a run that ${what}: slot removed, children stopped, exit ${want}`, async () => {
      const { wt } = await project('p', [spawning(tail)]);
      const r = await gate(wt);
      expect(r.code).toBe(want);
      expect(pidAlive(await childPid(wt))).toBe(false);
      expect(await slotFiles()).toEqual([]);
    });
  }

  for (const [sig, want] of [
    ['SIGINT', 130],
    ['SIGTERM', 143],
  ] as const) {
    test(`a run stopped by ${sig}: slot removed, children stopped, exit ${want}`, async () => {
      const { wt } = await project('p', [spawning('sleep 30'), 'touch ran-next']);
      const p = start(wt);
      await p.waitFor(() => p.lines.some((l) => l.startsWith('gate: running')));
      while (!(await exists(join(wt, 'child')))) await sleep(20);
      expect(await slotFiles()).toEqual(['1.json']);
      const child = await childPid(wt);
      expect(pidAlive(child)).toBe(true);
      p.kill(sig);
      expect(await p.done).toBe(want);
      expect(pidAlive(child)).toBe(false);
      expect(await exists(join(wt, 'ran-next'))).toBe(false);
      expect(await slotFiles()).toEqual([]);
      expect(p.lines).toContain(`gate: stopped by ${sig} during: ${spawning('sleep 30')}`);
    });
  }

  test('a run stopped while waiting exits without a slot', async () => {
    await mkdir(home, { recursive: true });
    await writeFile(join(home, 'gate.json'), JSON.stringify({ slots: 1 }));
    const a = await project('a', [holdUntil('a')]);
    const b = await project('b', ['touch ran']);
    const pa = start(a.wt);
    await pa.waitFor((l) => l.some((x) => x.startsWith('gate: took slot')));
    const pb = start(b.wt);
    await pb.waitFor((l) => l.some((x) => x.startsWith('gate: waiting')));
    pb.kill('SIGTERM');
    expect(await pb.done).toBe(143);
    expect(await exists(join(b.wt, 'ran'))).toBe(false);
    expect(await slotFiles()).toEqual(['1.json']);
    await writeFile(join(tmp, 'release-a'), '');
    expect(await pa.done).toBe(0);
    expect(await slotFiles()).toEqual([]);
  }, 20_000);
});

describe('load lines (AC6)', () => {
  test('a run that takes a slot prints the load and core count at start and end', async () => {
    for (const cmd of ['true', 'exit 2']) {
      const { wt } = await project(`p-${cmd.replace(' ', '')}`, [cmd]);
      const { out } = await gate(wt);
      const start = out.findIndex((l) => /^gate: load \d+\.\d\d on \d+ cores \(start\)$/.test(l));
      const end = out.findIndex((l) => /^gate: load \d+\.\d\d on \d+ cores \(end\)$/.test(l));
      expect(start).toBeGreaterThan(0);
      expect(end).toBeGreaterThan(start);
      expect(end).toBe(out.length - 2); // the final line is green or failing
    }
  });
});

test('duration formats seconds and minutes', () => {
  expect(duration(0)).toBe('0s');
  expect(duration(59_400)).toBe('59s');
  expect(duration(65_000)).toBe('1m05s');
});
