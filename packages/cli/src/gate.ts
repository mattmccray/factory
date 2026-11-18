// `factory gate` (docs/contract/v1.md "CLI", "Gate slots"): runs the project's configured gate
// (`gate` in the main checkout's `factory/config.json`) in the current directory while holding one
// of the machine's gate slots, so at most `slots` full gates run at once across every project.
// - A slot is the file `$ANDON_HOME/gate-slots/<n>.json`, n in 1..slots, recording its holder. It
//   is taken by hard-linking a complete temp file to that name, which fails when it exists, so two
//   runs never take one slot and a reader never sees a partial record.
// - A slot whose holder's PID is gone is reclaimed at once, under a short per-slot `mkdir` lock so
//   two reclaimers never remove a slot a third has just taken.
// - Each command runs through `sh -c` in its own process group; the group is stopped after the
//   command exits and on SIGINT/SIGTERM, and the slot is released on every exit.
import { spawn } from 'node:child_process';
import { link, mkdir, readFile, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { cpus, loadavg } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { gateConfigPath, gateHolderText, gateSlotsDir, parseConfig, parseGateHolder, readGateConfig } from '@factory/contract';
import type { GateHolder } from '@factory/contract';
import { isNotFound } from './paths';

export interface GateIo {
  root: string; // the main checkout's factory/ directory, whose config.json holds `gate`
  cwd: string; // where the commands run (a job or epic worktree, or the main checkout)
  andonHome: string | undefined; // `$ANDON_HOME`; absent or empty: ~/.andon
  stdout: (line: string) => void;
}

const POLL_MS = 250;
const STOP_GRACE_MS = 2_000;
const RECLAIM_LOCK_STALE_MS = 10_000;
const PARTIAL_STALE_MS = 10_000;

type Stop = 'SIGINT' | 'SIGTERM';
const STOP_CODE: Record<Stop, number> = { SIGINT: 130, SIGTERM: 143 };

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const errCode = (e: unknown): string | undefined => (typeof e === 'object' && e !== null && 'code' in e && typeof e.code === 'string' ? e.code : undefined);

/** Whether a process with this PID exists (EPERM: it exists, owned by someone else). */
export function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return errCode(e) === 'EPERM';
  }
}

/** A duration as `<s>s` or `<m>m<ss>s`. */
export function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}s`;
}

const loadLine = (when: 'start' | 'end'): string => `gate: load ${(loadavg()[0] ?? 0).toFixed(2)} on ${cpus().length} cores (${when})`;

// Reads the config's `gate` with one-line reasons; null when none is configured.
async function readGate(root: string): Promise<readonly string[] | null> {
  const path = join(root, 'config.json');
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (e) {
    throw new Error(isNotFound(e) ? `config.json: missing at ${path}` : `config.json: cannot read (${errCode(e) ?? String(e)})`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('config.json: not valid JSON');
  }
  return parseConfig(raw).gate ?? null;
}

type SlotState = { kind: 'free' } | { kind: 'held'; holder: GateHolder } | { kind: 'partial'; ageMs: number };

async function readSlot(path: string): Promise<SlotState> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (e) {
    if (isNotFound(e)) return { kind: 'free' };
    throw e;
  }
  const holder = parseGateHolder(text);
  if (holder !== null) return { kind: 'held', holder };
  try {
    return { kind: 'partial', ageMs: Date.now() - (await stat(path)).mtimeMs };
  } catch (e) {
    if (isNotFound(e)) return { kind: 'free' };
    throw e;
  }
}

const isStale = (s: SlotState): boolean => (s.kind === 'held' ? !pidAlive(s.holder.pid) : s.kind === 'partial' && s.ageMs > PARTIAL_STALE_MS);

// Takes slot `path` for `holder` when it is free: true when taken.
async function tryTake(path: string, holder: GateHolder): Promise<boolean> {
  const tmp = join(dirname(path), `.${holder.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`);
  await writeFile(tmp, gateHolderText(holder), { flag: 'wx' });
  try {
    await link(tmp, path);
    return true;
  } catch (e) {
    if (errCode(e) === 'EEXIST') return false;
    throw e;
  } finally {
    await rm(tmp, { force: true });
  }
}

// Removes slot `path` if it is still stale, under its reclaim lock; another reclaimer holding the
// lock means this pass skips it (the next pass sees the result).
async function reclaim(path: string): Promise<void> {
  const lock = `${path}.reclaim`;
  try {
    await mkdir(lock);
  } catch (e) {
    if (errCode(e) !== 'EEXIST') throw e;
    try {
      if (Date.now() - (await stat(lock)).mtimeMs > RECLAIM_LOCK_STALE_MS) await rm(lock, { recursive: true, force: true });
    } catch (s) {
      if (!isNotFound(s)) throw s;
    }
    return;
  }
  try {
    if (isStale(await readSlot(path))) await rm(path, { force: true });
  } finally {
    await rm(lock, { recursive: true, force: true });
  }
}

// Removes the slot only while it is still this run's.
async function release(path: string, holder: GateHolder): Promise<void> {
  const now = await readSlot(path);
  if (now.kind === 'held' && now.holder.pid === holder.pid && now.holder.started === holder.started) {
    try {
      await unlink(path);
    } catch (e) {
      if (!isNotFound(e)) throw e;
    }
  }
}

const holderText = (n: number, s: SlotState): string =>
  s.kind === 'held' ? `slot ${n}: ${s.holder.project} (worktree ${s.holder.worktree}, pid ${s.holder.pid})` : `slot ${n}: (holder being written)`;

const groupAlive = (pgid: number): boolean => pidAlive(-pgid);

function signalGroup(pgid: number, sig: NodeJS.Signals): void {
  try {
    process.kill(-pgid, sig);
  } catch (e) {
    if (errCode(e) !== 'ESRCH') throw e;
  }
}

// Stops every process left in the command's group: SIGTERM, then SIGKILL after a grace period.
async function stopGroup(pgid: number): Promise<void> {
  if (!groupAlive(pgid)) return;
  signalGroup(pgid, 'SIGTERM');
  const until = Date.now() + STOP_GRACE_MS;
  while (groupAlive(pgid) && Date.now() < until) await sleep(25);
  if (groupAlive(pgid)) signalGroup(pgid, 'SIGKILL');
}

interface Stopper {
  stopped: () => Stop | null;
  next: Promise<Stop>;
  dispose: () => void;
}

// Listens for SIGINT and SIGTERM for the whole run (so the CLI never dies with a slot held).
function listen(): Stopper {
  let got: Stop | null = null;
  let resolveNext: (s: Stop) => void = () => {};
  const next = new Promise<Stop>((r) => {
    resolveNext = r;
  });
  const onInt = (): void => {
    got ??= 'SIGINT';
    resolveNext(got);
  };
  const onTerm = (): void => {
    got ??= 'SIGTERM';
    resolveNext(got);
  };
  process.on('SIGINT', onInt);
  process.on('SIGTERM', onTerm);
  return {
    stopped: () => got,
    next,
    dispose: () => {
      process.off('SIGINT', onInt);
      process.off('SIGTERM', onTerm);
    },
  };
}

type Ran = { kind: 'exit'; code: number | null; signal: string | null } | { kind: 'stopped'; stop: Stop };

// Runs one command through the shell in its own process group, stdout and stderr passed through.
async function runCommand(cmd: string, cwd: string, stopper: Stopper): Promise<Ran> {
  const child = spawn('sh', ['-c', cmd], { cwd, detached: true, stdio: ['ignore', 'inherit', 'inherit'] });
  const exited = new Promise<Ran>((r, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => r({ kind: 'exit', code, signal }));
  });
  const outcome = await Promise.race([exited, stopper.next.then((stop): Ran => ({ kind: 'stopped', stop }))]);
  if (child.pid !== undefined) await stopGroup(child.pid);
  return outcome;
}

/**
 * Runs the gate: exit 0 when every command passes (or none is configured), 1 at the first failing
 * command, 130 or 143 when stopped by SIGINT or SIGTERM. A bad `config.json` or `gate.json` throws
 * a one-line reason before any slot is taken.
 */
export async function runGate(io: GateIo): Promise<number> {
  const gate = await readGate(io.root);
  if (gate === null) {
    io.stdout('gate: none configured');
    return 0;
  }
  const { slots } = await readGateConfig(gateConfigPath(io.andonHome));
  const dir = gateSlotsDir(io.andonHome);
  const stopper = listen();
  try {
    await mkdir(dir, { recursive: true });
    const holder: GateHolder = { project: dirname(resolve(io.root)), worktree: resolve(io.cwd), pid: process.pid, started: new Date().toISOString() };
    const waitStart = Date.now();
    let taken: { n: number; path: string } | null = null;
    let shown: string | null = null;
    while (taken === null) {
      const stop = stopper.stopped();
      if (stop !== null) {
        io.stdout(`gate: stopped by ${stop} while waiting for a slot`);
        return STOP_CODE[stop];
      }
      const held: string[] = [];
      for (let n = 1; n <= slots && taken === null; n++) {
        const path = join(dir, `${n}.json`);
        let state = await readSlot(path);
        if (isStale(state)) {
          await reclaim(path);
          state = await readSlot(path);
        }
        if (state.kind === 'free') {
          if (await tryTake(path, { ...holder, started: new Date().toISOString() })) taken = { n, path };
          else held.push(`slot ${n}: (just taken)`);
        } else held.push(holderText(n, state));
      }
      if (taken !== null) break;
      const line = `gate: waiting for a slot (${held.length} of ${slots} held): ${held.join('; ')}`;
      const key = held.join('\n');
      if (key !== shown) {
        io.stdout(line);
        shown = key;
      }
      await Promise.race([sleep(POLL_MS), stopper.next]);
    }
    const mine = parseGateHolder(await readFile(taken.path, 'utf8')) ?? holder;
    let result: { code: number; line: string } | null = null;
    try {
      io.stdout(`gate: took slot ${taken.n} of ${slots} after ${duration(Date.now() - waitStart)}`);
      io.stdout(loadLine('start'));
      const runStart = Date.now();
      for (const cmd of gate) {
        io.stdout(`gate: running: ${cmd}`);
        const ran = await runCommand(cmd, io.cwd, stopper);
        if (ran.kind === 'stopped') {
          result = { code: STOP_CODE[ran.stop], line: `gate: stopped by ${ran.stop} during: ${cmd}` };
          break;
        }
        if (ran.code !== 0) {
          result = { code: 1, line: `gate: failed: ${cmd} exited ${ran.code === null ? `on ${ran.signal ?? 'a signal'}` : ran.code}` };
          break;
        }
      }
      result ??= { code: 0, line: `gate: green (${gate.length} command${gate.length === 1 ? '' : 's'} in ${duration(Date.now() - runStart)})` };
    } finally {
      await release(taken.path, mine);
      io.stdout(loadLine('end'));
    }
    io.stdout(result.line);
    return result.code;
  } finally {
    stopper.dispose();
  }
}
