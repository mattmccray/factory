// The machine-wide gate queue's files (docs/contract/v1.md "Gate slots"), beside the Andon
// registry and peers file under `$ANDON_HOME` (default `~/.andon`):
// - `gate.json`, `{ "slots": <positive integer> }`, edited by hand: how many full gates may run at
//   once on this machine. A missing file means `DEFAULT_GATE_SLOTS`; anything else that isn't
//   exactly that shape is a one-line `gate.json:` reason.
// - `gate-slots/`, one file per held slot (`<n>.json`, n in 1..slots), written by `factory gate`.
// Parsing is strict, as for `projects.json` and `peers.json`: unknown keys are rejected.
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** The slot count when `gate.json` is missing. */
export const DEFAULT_GATE_SLOTS = 2;

export interface GateConfig {
  slots: number; // a positive integer
}

/** What `readGateConfig` read: the count, and whether it is the default (no `gate.json`). */
export interface GateSlots {
  slots: number;
  isDefault: boolean;
}

/** One slot file's record of its holder. */
export interface GateHolder {
  project: string; // the holder's main checkout root
  worktree: string; // the directory its gate runs in
  pid: number;
  started: string; // ISO time it took the slot
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNotFound = (e: unknown): boolean => typeof e === 'object' && e !== null && 'code' in e && e.code === 'ENOENT';
const home = (andonHome: string | undefined): string => (andonHome !== undefined && andonHome !== '' ? andonHome : join(homedir(), '.andon'));

/** The slot-count file for an `ANDON_HOME` value: `<home>/gate.json`, default `~/.andon`. */
export function gateConfigPath(andonHome: string | undefined): string {
  return join(home(andonHome), 'gate.json');
}

/** The slot directory for an `ANDON_HOME` value: `<home>/gate-slots`, default `~/.andon`. */
export function gateSlotsDir(andonHome: string | undefined): string {
  return join(home(andonHome), 'gate-slots');
}

/** Parses `gate.json`'s JSON. A non-object, an unknown key, or a `slots` that isn't a positive integer throws a one-line reason. */
export function parseGateConfig(raw: unknown): GateConfig {
  if (!isRecord(raw)) throw new Error('gate.json: must be a JSON object');
  const extra = Object.keys(raw).filter((k) => k !== 'slots');
  if (extra.length) throw new Error(`gate.json: unknown key ${extra.map((k) => `'${k}'`).join(', ')}`);
  const slots = raw.slots;
  if (typeof slots !== 'number' || !Number.isSafeInteger(slots) || slots < 1) throw new Error('gate.json: slots must be a positive integer');
  return { slots };
}

/** Reads `gate.json` at `path`. A missing file is the default count; an unreadable or invalid one throws a one-line `gate.json:` reason. */
export async function readGateConfig(path: string): Promise<GateSlots> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (e) {
    if (isNotFound(e)) return { slots: DEFAULT_GATE_SLOTS, isDefault: true };
    const code = typeof e === 'object' && e !== null && 'code' in e && typeof e.code === 'string' ? e.code : String(e);
    throw new Error(`gate.json: cannot read (${code})`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('gate.json: not valid JSON');
  }
  return { slots: parseGateConfig(raw).slots, isDefault: false };
}

/** Parses one slot file's text; null when it isn't a complete holder record. */
export function parseGateHolder(text: string): GateHolder | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(raw)) return null;
  const { project, worktree, pid, started } = raw;
  if (typeof project !== 'string' || typeof worktree !== 'string' || typeof started !== 'string') return null;
  if (typeof pid !== 'number' || !Number.isSafeInteger(pid) || pid < 1) return null;
  return { project, worktree, pid, started };
}

export const gateHolderText = (h: GateHolder): string => `${JSON.stringify(h)}\n`;
