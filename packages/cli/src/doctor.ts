// `factory doctor` (docs/contract/v1.md "CLI", "Managed files"): validates config.json, reports the machine's gate slot count,
// verifies managed-file hashes against factory/managed.json, notes unreviewed overlay notes,
// notes duplicate job numbers, and checks the epic plans under factory/epics/. It reports every finding instead of
// stopping at the first, and never reads a path outside the repo.
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { checkEpicSlug, epicPlanProblem, gateConfigPath, isJobId, parseConfig, parseManifest, parsePlan, parseUpgrading, readGateConfig, upgradingNotes } from '@factory/contract';
import type { Config, Manifest } from '@factory/contract';
import { isNotFound, locate } from './paths';

export interface Finding {
  ok: boolean;
  line: string;
}

const firstLine = (e: unknown): string => (e instanceof Error ? e.message : String(e)).split('\n')[0] ?? '';

const ok = (what: string): Finding => ({ ok: true, line: `ok    ${what}` });
const bad = (what: string, why: string): Finding => ({ ok: false, line: `FAIL  ${what}: ${why}` });

async function readText(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8');
  } catch (e) {
    if (isNotFound(e)) return null;
    throw e;
  }
}

// The config.json finding, and the parsed config when it is valid (null otherwise).
async function checkConfig(root: string): Promise<{ finding: Finding; config: Config | null }> {
  const fail = (why: string) => ({ finding: bad('config.json', why), config: null });
  let text: string | null;
  try {
    text = await readText(join(root, 'config.json'));
  } catch (e) {
    return fail(firstLine(e));
  }
  if (text === null) return fail('missing');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return fail('not valid JSON');
  }
  try {
    return { finding: ok('config.json'), config: parseConfig(raw) };
  } catch (e) {
    return fail(firstLine(e));
  }
}

// The overlay notes in `factory/UPGRADING.md` newer than `config.json`'s `overlayReviewed` (all of
// them when it is absent): one `note` line with the count, never a failure. No line when the count
// is 0, when there is no `factory/UPGRADING.md` (an older or unstamped install), when it can't be
// read inside the repo (the managed-hash check reports that), or when config.json is invalid (its
// FAIL says so).
async function checkOverlayNotes(root: string, config: Config | null): Promise<Finding[]> {
  if (config === null) return [];
  let data: Buffer | null;
  try {
    data = await safeRead(dirname(resolve(root)), 'factory/UPGRADING.md');
  } catch {
    return [];
  }
  if (data === null) return [];
  const since = config.overlayReviewed ?? null;
  const n = upgradingNotes(parseUpgrading(data.toString('utf8')), since).length;
  if (n === 0) return [];
  const what = since === null ? 'overlay notes unreviewed (no overlayReviewed in config.json)' : `overlay notes since v${since}`;
  return [{ ok: true, line: `note  ${what}: ${n}; run /factory customize` }];
}

// Reads a checked manifest path through the shared containment rule (`paths.ts`): it never reads
// a file that resolves outside the repo. Returns null when the file is missing.
async function safeRead(repo: string, rel: string): Promise<Buffer | null> {
  const at = await locate(repo, rel);
  try {
    return await readFile(at);
  } catch (e) {
    if (isNotFound(e)) return null;
    throw e;
  }
}

async function checkManaged(root: string): Promise<Finding[]> {
  let text: string | null;
  try {
    text = await readText(join(root, 'managed.json'));
  } catch (e) {
    return [bad('managed.json', firstLine(e))];
  }
  if (text === null) return [{ ok: true, line: 'note  unstamped install: no managed.json, hash checks skipped' }];
  let manifest: Manifest;
  try {
    manifest = parseManifest(JSON.parse(text));
  } catch (e) {
    return [bad('managed.json', e instanceof SyntaxError ? 'not valid JSON' : firstLine(e))];
  }
  const repo = dirname(resolve(root));
  const out: Finding[] = [ok(`managed.json (version ${manifest.version})`)];
  for (const [rel, want] of Object.entries(manifest.files)) {
    try {
      const data = await safeRead(repo, rel);
      if (data === null) {
        out.push(bad(rel, 'missing'));
        continue;
      }
      const got = createHash('sha256').update(data).digest('hex');
      out.push(got === want ? ok(rel) : bad(rel, 'changed (sha256 mismatch)'));
    } catch (e) {
      out.push(bad(rel, firstLine(e)));
    }
  }
  return out;
}

// A job number held by more than one job dir is a `note`, never a failure: existing duplicates
// keep working, and renaming one would break its branch, worktree, and log. Only dirs whose names
// match the job-id pattern count.
async function checkJobNumbers(root: string): Promise<Finding[]> {
  let names: string[];
  try {
    names = (await readdir(join(root, 'jobs'), { withFileTypes: true })).filter((d) => d.isDirectory() && isJobId(d.name)).map((d) => d.name);
  } catch (e) {
    if (isNotFound(e)) return [];
    return [bad('jobs/', firstLine(e))];
  }
  const byNumber = new Map<string, string[]>();
  for (const name of names.sort()) {
    const n = name.slice(0, 3);
    byNumber.set(n, [...(byNumber.get(n) ?? []), name]);
  }
  return [...byNumber.entries()]
    .filter(([, ids]) => ids.length > 1)
    .map(([n, ids]) => ({ ok: true, line: `note: job number ${n} is used by ${ids.join(', ')}` }));
}

// Each plan `factory/epics/<slug>.md`, in name order, by the one plan parser: a `ready` plan (or
// one with no readable status) that `epic start` would refuse on plan grounds is a FAIL with the
// same one-line reason; a `draft` plan's parse errors are notes; `done` and `abandoned` plans are
// skipped. A plan that isn't a regular file (a symlink) is never read.
async function checkPlans(root: string): Promise<Finding[]> {
  let entries;
  try {
    entries = (await readdir(join(root, 'epics'), { withFileTypes: true })).filter((d) => d.name.endsWith('.md')).sort((a, b) => (a.name < b.name ? -1 : 1));
  } catch (e) {
    if (isNotFound(e)) return [];
    return [bad('factory/epics/', firstLine(e))];
  }
  const out: Finding[] = [];
  for (const e of entries) {
    const rel = `factory/epics/${e.name}`;
    if (!e.isFile()) {
      out.push(bad(rel, 'not a regular file (a symlink is never followed)'));
      continue;
    }
    const slug = e.name.slice(0, -'.md'.length);
    let plan;
    try {
      plan = parsePlan(await readFile(join(root, 'epics', e.name), 'utf8'));
    } catch (err) {
      out.push(bad(rel, firstLine(err)));
      continue;
    }
    if (plan.status === 'done' || plan.status === 'abandoned') continue;
    let slugError: string | null = null;
    try {
      checkEpicSlug(slug);
    } catch (err) {
      slugError = firstLine(err);
    }
    if (plan.status === 'draft') {
      const notes = [...(slugError === null ? [] : [slugError]), ...plan.errors];
      if (notes.length === 0) out.push(ok(`${rel} (draft)`));
      for (const n of notes) out.push({ ok: true, line: `note  ${rel}: ${n}` });
      continue;
    }
    if (slugError !== null) {
      out.push(bad(rel, slugError));
      continue;
    }
    try {
      const problem = await epicPlanProblem(root, slug);
      out.push(problem === null ? ok(rel) : bad(rel, problem));
    } catch (err) {
      out.push(bad(rel, firstLine(err)));
    }
  }
  return out;
}

// The machine's gate slot count, `$ANDON_HOME/gate.json` (docs/contract/v1.md "Gate slots"): the
// count `factory gate` would use, `(default)` when the file is missing, or the reason it would refuse.
async function checkGateSlots(andonHome: string | undefined): Promise<Finding> {
  try {
    const { slots, isDefault } = await readGateConfig(gateConfigPath(andonHome));
    return ok(`gate slots: ${slots}${isDefault ? ' (default)' : ''}`);
  } catch (e) {
    return bad('gate.json', firstLine(e).replace(/^gate\.json: /, ''));
  }
}

export interface DoctorOptions {
  andonHome?: string | undefined; // `$ANDON_HOME`, where `gate.json` is; absent or empty: ~/.andon
}

// `root` is the factory/ directory; manifest paths are relative to its parent (the repo root).
export async function doctor(root: string, opts: DoctorOptions = {}): Promise<Finding[]> {
  const { finding, config } = await checkConfig(root);
  return [
    finding,
    await checkGateSlots(opts.andonHome),
    ...(await checkManaged(root)),
    ...(await checkOverlayNotes(root, config)),
    ...(await checkJobNumbers(root)),
    ...(await checkPlans(root)),
  ];
}
