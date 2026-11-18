import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { chmod, cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { type Config, parseConfig, parseManifest } from '@factory/contract';
import { VERSION, cliStampLine, contractStampLine, renderClaudeCode, testingStampLine, upgradingStampLine } from '@factory/templates';
import { gitIn, initRepo } from './gitrepo';
import { SOURCE_RELEASE, installedContract, installedTesting, installedUpgrading } from './bundle';
import type { ReleaseFiles } from './bundle';
import { CUSTOMIZE_LINE, DEFAULT_CONFIG, GITIGNORE_LINES, overlayNoteLines, runInstalledDoctor, upgrade, withRuntimeIgnores } from './install';
import type { DoctorRunner } from './install';
import { USAGE, run } from './index';
import type { Origin } from './index';
import { protectedReason } from './paths';

const REPO = join(import.meta.dir, '..', '..', '..');
const sha = (data: string | Buffer): string => createHash('sha256').update(data).digest('hex');

let tmp: string;
let dir: string;
beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'factory-install-'));
  dir = join(tmp, 'project');
  await mkdir(dir);
});
afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

interface Result {
  code: number;
  out: string[];
  err: string[];
}
async function cli(project: string, ...argv: string[]): Promise<Result> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await run(argv, { root: join(project, 'factory'), stdout: (l) => out.push(l), stderr: (l) => err.push(l) });
  return { code, out, err };
}
const doctorCode = async (project: string): Promise<number> => (await cli(project, 'doctor')).code;
// The lines the project's installed `factory/cli.ts doctor` prints, run on its own.
async function installedDoctor(project: string): Promise<string[]> {
  const p = Bun.spawn([process.execPath, 'factory/cli.ts', 'doctor'], { cwd: project, stdout: 'pipe', stderr: 'pipe' });
  const [out] = await Promise.all([new Response(p.stdout).text(), p.exited]);
  return out.split('\n').filter((l) => l !== '');
}

// Every file and directory under `root`, with each file's hash and each symlink's target, so a
// refusal can be checked as a byte-for-byte no-op.
async function snapshot(root: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const e of await readdir(root, { recursive: true, withFileTypes: true })) {
    const abs = join(e.parentPath, e.name);
    const rel = abs.slice(root.length + 1);
    if (e.isDirectory()) out[`${rel}/`] = '';
    else if (e.isSymbolicLink()) out[rel] = `-> link`;
    else out[rel] = sha(await readFile(abs));
  }
  return out;
}

const writeAt = async (root: string, rel: string, text: string): Promise<void> => {
  await mkdir(dirname(join(root, rel)), { recursive: true });
  await writeFile(join(root, rel), text);
};
const text = (root: string, rel: string): Promise<string> => readFile(join(root, rel), 'utf8');
const manifestOf = async (root: string) => parseManifest(JSON.parse(await text(root, 'factory/managed.json')));
const configWith = (reviewers: string[]): string => `${JSON.stringify({ ...DEFAULT_CONFIG, reviewers })}\n`;
const agent = (k: string): string => `.claude/agents/factory-${k}.md`;
// The overlay notes `upgrade` prints after its summary when it upgrades from `old`, read from this
// source tree's `docs/upgrading.md` (whatever its `## Unreleased` holds today).
const notesSince = async (old: string): Promise<string[]> => overlayNoteLines(await installedUpgrading(), old, VERSION);
// The managed paths beyond the render: the installed CLI, contract, testing guide, and overlay notes.
const DOCS = ['factory/CONTRACT.md', 'factory/TESTING.md', 'factory/UPGRADING.md', 'factory/cli.ts'];

describe('init on an empty project (AC1)', () => {
  test('writes the render, CLI, contract, default config, and a manifest of exactly those files', async () => {
    const r = await cli(dir, 'init');
    expect(r.err).toEqual([]);
    expect(r.code).toBe(0);

    const config: Config = parseConfig(JSON.parse(await text(dir, 'factory/config.json')));
    expect(config).toEqual(parseConfig(DEFAULT_CONFIG));
    expect(JSON.parse(await text(dir, 'factory/config.json'))).toEqual({
      schema: 'factory/v1',
      reviewers: ['code'],
      maxRound: 2,
      dashboard: { settleAfterHours: 24 },
      overlayReviewed: VERSION,
    });

    // The default config's bytes are fixed: no `name` (a folder name baked in would be wrong for
    // other clones), and `overlayReviewed` at the installed version (job 099: nothing to review).
    expect(await text(dir, 'factory/config.json')).toBe(
      `{\n  "schema": "factory/v1",\n  "reviewers": [\n    "code"\n  ],\n  "maxRound": 2,\n  "dashboard": {\n    "settleAfterHours": 24\n  },\n  "overlayReviewed": "${VERSION}"\n}\n`,
    );
    expect('name' in config).toBe(false);

    const { files } = renderClaudeCode({ config });
    for (const [path, want] of Object.entries(files)) expect({ path, text: await text(dir, path) }).toEqual({ path, text: want });

    const contract = await text(dir, 'factory/CONTRACT.md');
    expect(contract).toBe(`${contractStampLine()}\n${await text(REPO, 'docs/contract/v1.md')}`);
    expect(await text(dir, 'factory/TESTING.md')).toBe(`${testingStampLine()}\n${await text(REPO, 'docs/testing.md')}`);
    expect(await text(dir, 'factory/UPGRADING.md')).toBe(`${upgradingStampLine()}\n${await text(REPO, 'docs/upgrading.md')}`);

    const manifest = await manifestOf(dir);
    expect(manifest.version).toBe(VERSION);
    expect(Object.keys(manifest.files).sort()).toEqual([...Object.keys(files), ...DOCS].sort());
    for (const [path, hash] of Object.entries(manifest.files)) expect({ path, hash }).toEqual({ path, hash: sha(await readFile(join(dir, path))) });

    const ignore = (await text(dir, '.gitignore')).split('\n');
    for (const line of GITIGNORE_LINES) expect(ignore).toContain(line);

    expect(await cli(dir, 'doctor')).toMatchObject({ code: 0, err: [] });
  });

  test('a second empty project gets a byte-identical managed.json', async () => {
    const other = join(tmp, 'other');
    await mkdir(other);
    expect((await cli(dir, 'init')).code).toBe(0);
    expect((await cli(other, 'init')).code).toBe(0);
    expect(await text(other, 'factory/managed.json')).toBe(await text(dir, 'factory/managed.json'));
  });

  test('.gitignore lines are appended once, keeping existing content', async () => {
    await writeFile(join(dir, '.gitignore'), 'node_modules/\n/factory/jobs\n');
    expect((await cli(dir, 'init')).code).toBe(0);
    const ignore = await text(dir, '.gitignore');
    expect(ignore).toStartWith('node_modules/\n/factory/jobs\n');
    expect(ignore.split('\n').filter((l) => l.includes('factory/jobs'))).toHaveLength(1);
    expect(ignore).toContain('factory/.lock/\n');
    expect(ignore).toContain('factory/.worktrees/\n');
    expect(withRuntimeIgnores(ignore)).toBeNull();
    expect(withRuntimeIgnores('a')).toBe(`a\n\n# Factory runtime state\n${GITIGNORE_LINES.map((l) => `${l}\n`).join('')}`);
  });
});

describe('the installed CLI is self-contained (AC2)', () => {
  test('runs doctor, claim, and event with bun alone, rooted at its own directory', async () => {
    initRepo(dir, 'trunk');
    expect((await cli(dir, 'init')).code).toBe(0);
    const entries = await readdir(dir);
    expect(entries).not.toContain('node_modules');
    expect(entries).not.toContain('package.json');

    const spawn = async (...args: string[]) => {
      const p = Bun.spawn([process.execPath, 'factory/cli.ts', ...args], { cwd: dir, stdout: 'pipe', stderr: 'pipe' });
      const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
      return { out, err, code };
    };
    const doc = await spawn('doctor');
    expect(doc.err).toBe('');
    expect(doc.code).toBe(0);
    const claimed = await spawn('claim', 'smoke-test');
    expect(claimed).toEqual({ out: '001-smoke-test\n', err: '', code: 0 });
    expect(await spawn('claim', 'second')).toEqual({ out: '002-second\n', err: '', code: 0 });
    const old = await spawn('event', '003-x', 'job.claimed');
    expect(old.code).toBe(1);
    expect(old.err).toContain('claim <slug>');
    expect(await readdir(join(dir, 'factory', 'jobs'))).not.toContain('003-x');
    const ev = await spawn('event', '001-smoke-test', 'stage.entered', 'stage=spec');
    expect(ev).toEqual({ out: 'spec\n', err: '', code: 0 });
    const job = await readdir(join(dir, 'factory', 'jobs', '001-smoke-test'));
    expect(job).toContain('events.jsonl');
    expect(job).toContain('job.json');
    expect(JSON.parse(await text(dir, 'factory/jobs/001-smoke-test/job.json'))).toMatchObject({ target: 'trunk' });

    const unknown = await spawn('init');
    expect(unknown.code).toBe(1);
    expect(unknown.err).toBe(`${USAGE.all}\n`);
    expect(unknown.err).toContain('claim <slug>');
    expect(await spawn('claim')).toEqual({ out: '', err: `${USAGE.claim}\n`, code: 1 });

    expect((await text(dir, 'factory/cli.ts')).split('\n')[0]).toBe(cliStampLine());
    expect(cliStampLine()).toStartWith(`// factory ${VERSION} `);
    expect((await text(dir, 'factory/CONTRACT.md')).split('\n')[0]).toBe(contractStampLine());
    expect(contractStampLine()).toStartWith(`<!-- factory ${VERSION} `);
  });
});

describe('init refusals (AC3)', () => {
  const refuses = async (want: RegExp): Promise<string> => {
    const before = await snapshot(dir);
    const r = await cli(dir, 'init');
    expect(r.code).toBe(1);
    expect(r.out).toEqual([]);
    expect(r.err).toHaveLength(1);
    expect(r.err[0]).toMatch(want);
    expect(await snapshot(dir)).toEqual(before);
    return r.err[0] ?? '';
  };

  test('(a) managed.json exists: says to use upgrade', async () => {
    await writeAt(dir, 'factory/managed.json', '{}');
    await refuses(/factory\/managed\.json exists.*upgrade/);
  });

  test('(b) a different file at a managed path is named; --force overwrites it', async () => {
    await writeAt(dir, agent('builder'), 'hand-written\n');
    await writeAt(dir, '.claude/skills/factory/SKILL.md', 'mine\n');
    const reason = await refuses(/--force/);
    expect(reason).toContain(agent('builder'));
    expect(reason).toContain('.claude/skills/factory/SKILL.md');

    expect((await cli(dir, 'init', '--force')).code).toBe(0);
    expect(await text(dir, agent('builder'))).toBe(renderClaudeCode({ config: parseConfig(DEFAULT_CONFIG) }).files[agent('builder')] ?? '');
    expect(await doctorCode(dir)).toBe(0);
  });

  test('a file with identical bytes at a managed path is not a conflict', async () => {
    const files = renderClaudeCode({ config: parseConfig(DEFAULT_CONFIG) }).files;
    await writeAt(dir, agent('builder'), files[agent('builder')] ?? '');
    expect((await cli(dir, 'init')).code).toBe(0);
  });

  test('(c) an invalid config.json (unknown key)', async () => {
    await writeAt(dir, 'factory/config.json', JSON.stringify({ ...DEFAULT_CONFIG, extra: 1 }));
    await refuses(/^init: factory\/config\.json: unknown key 'extra'$/);
  });

  test('(c) a config.json that is not JSON', async () => {
    await writeAt(dir, 'factory/config.json', '{');
    await refuses(/^init: factory\/config\.json: not valid JSON$/);
  });

  test('an existing valid config is kept byte-identical and drives the render', async () => {
    const cfg = `{ "schema": "factory/v1", "reviewers": ["alpha"], "maxRound": 3, "dashboard": { "settleAfterHours": 1 } }`;
    await writeAt(dir, 'factory/config.json', cfg);
    expect((await cli(dir, 'init')).code).toBe(0);
    expect(await text(dir, 'factory/config.json')).toBe(cfg);
    expect(await text(dir, agent('alpha'))).toContain('factory-alpha');
    expect(Object.keys((await manifestOf(dir)).files)).toContain(agent('alpha'));
    expect(Object.keys((await manifestOf(dir)).files)).not.toContain(agent('code'));
  });

  test('a managed path whose directory links outside the project is refused, --force or not', async () => {
    await mkdir(join(tmp, 'elsewhere'));
    await mkdir(join(dir, '.claude'));
    await symlink(join(tmp, 'elsewhere'), join(dir, '.claude', 'agents'));
    for (const argv of [['init'], ['init', '--force']]) {
      const r = await cli(dir, ...argv);
      expect(r.code).toBe(1);
      expect(r.err[0]).toMatch(/^init: refusing \.claude\/agents\/factory-[a-z-]+\.md: resolves outside the repo$/);
    }
    expect(await readdir(join(tmp, 'elsewhere'))).toEqual([]);
    expect(await readdir(join(dir, '.claude'))).toEqual(['agents']);
  });
});

describe('upgrade (AC4)', () => {
  const OVERLAY = ['factory/config.json', 'factory/roles/alpha.md', 'factory/backlog.md', 'factory/briefs/x.md', 'factory/jobs/001-a-b/events.jsonl'];

  beforeEach(async () => {
    await writeAt(dir, 'factory/config.json', configWith(['alpha']));
    expect((await cli(dir, 'init')).code).toBe(0);
    await writeAt(dir, 'factory/roles/alpha.md', 'alpha rules\n');
    await writeAt(dir, 'factory/backlog.md', '# Backlog\n');
    await writeAt(dir, 'factory/briefs/x.md', 'brief\n');
    await writeAt(dir, 'factory/jobs/001-a-b/events.jsonl', '{"ts":"x","type":"job.claimed"}\n');
  });

  test('a reviewer swap writes the new agent, deletes the old, and leaves the overlay alone', async () => {
    await writeAt(dir, 'factory/config.json', configWith(['beta']));
    const before = await snapshot(dir);
    const r = await cli(dir, 'upgrade');
    expect(r.err).toEqual([]);
    expect(r.code).toBe(0);

    const config = parseConfig(JSON.parse(await text(dir, 'factory/config.json')));
    const { files } = renderClaudeCode({ config });
    expect(await text(dir, agent('beta'))).toBe(files[agent('beta')] ?? '');
    expect(await Bun.file(join(dir, agent('alpha'))).exists()).toBe(false);
    expect(Object.keys((await manifestOf(dir)).files).sort()).toEqual([...Object.keys(files), ...DOCS].sort());
    const after = await snapshot(dir);
    for (const rel of OVERLAY) expect({ rel, hash: after[rel] }).toEqual({ rel, hash: before[rel] });
    expect(await doctorCode(dir)).toBe(0);

    const settled = await snapshot(dir);
    expect((await cli(dir, 'upgrade')).code).toBe(0);
    expect(await snapshot(dir)).toEqual(settled);
  });

  test('a roles change rewrites only the affected agents, and managed.json matches them', async () => {
    const roles = { builder: { runner: 'claude', model: 'sonnet' }, alpha: { runner: 'claude', model: 'sonnet' } };
    await writeAt(dir, 'factory/config.json', `${JSON.stringify({ ...DEFAULT_CONFIG, reviewers: ['alpha'], roles })}\n`);
    const before = await snapshot(dir);
    const oldManifest = await manifestOf(dir);
    const r = await cli(dir, 'upgrade');
    expect(r.err).toEqual([]);
    expect(r.code).toBe(0);

    const after = await snapshot(dir);
    const changed = Object.keys(after).filter((rel) => after[rel] !== before[rel]).sort();
    expect(changed).toEqual([agent('alpha'), agent('builder'), 'factory/managed.json'].sort());
    expect(await text(dir, agent('builder'))).toContain('\nmodel: sonnet\n');
    expect(await text(dir, agent('alpha'))).toContain('\nmodel: sonnet\n');
    expect(await text(dir, agent('approver'))).toContain('\nmodel: opus\n');

    const newManifest = await manifestOf(dir);
    for (const [rel, hash] of Object.entries(newManifest.files)) {
      expect({ rel, hash }).toEqual({ rel, hash: sha(await readFile(join(dir, rel))) });
      if (rel !== agent('alpha') && rel !== agent('builder')) expect({ rel, hash }).toEqual({ rel, hash: oldManifest.files[rel] ?? '' });
    }
    expect(Object.keys(newManifest.files).sort()).toEqual(Object.keys(oldManifest.files).sort());
    expect(await doctorCode(dir)).toBe(0);
  });

  const crafted = async (extra: Record<string, string>): Promise<void> => {
    const m = await manifestOf(dir);
    await writeFile(join(dir, 'factory/managed.json'), JSON.stringify({ ...m, files: { ...m.files, ...extra } }));
  };

  test('an old manifest listing a path with .. is refused and nothing is deleted', async () => {
    await writeFile(join(tmp, 'victim.txt'), 'keep');
    await crafted({ '../victim.txt': sha('keep') });
    const before = await snapshot(tmp);
    const r = await cli(dir, 'upgrade');
    expect(r.code).toBe(1);
    expect(r.err[0]).toContain('../victim.txt');
    expect(await snapshot(tmp)).toEqual(before);
  });

  test('an old manifest listing a path that resolves outside is refused, even with --force', async () => {
    await writeFile(join(tmp, 'victim.txt'), 'keep');
    await symlink(join(tmp, 'victim.txt'), join(dir, '.claude', 'agents', 'factory-gone.md'));
    await crafted({ '.claude/agents/factory-gone.md': sha('keep') });
    const before = await snapshot(tmp);
    for (const argv of [['upgrade'], ['upgrade', '--force']]) {
      const r = await cli(dir, ...argv);
      expect(r.code).toBe(1);
      expect(r.err).toEqual(['upgrade: refusing .claude/agents/factory-gone.md: resolves outside the repo']);
    }
    expect(await snapshot(tmp)).toEqual(before);
    expect(await text(tmp, 'victim.txt')).toBe('keep');
  });

  test('a managed path routed into the overlay by an in-repo directory symlink is refused', async () => {
    await mkdir(join(dir, 'factory', 'roles', 'sub'), { recursive: true });
    await writeAt(dir, 'factory/roles/sub/factory-gone.md', 'overlay\n');
    await symlink(join(dir, 'factory', 'roles', 'sub'), join(dir, '.claude', 'linked'));
    await crafted({ '.claude/linked/factory-gone.md': sha('overlay\n') });
    const before = await snapshot(dir);
    const r = await cli(dir, 'upgrade', '--force');
    expect(r.code).toBe(1);
    expect(r.err[0]).toStartWith('upgrade: refusing .claude/linked/factory-gone.md: resolves to a path that is overlay');
    expect(await snapshot(dir)).toEqual(before);
  });

  test('an old manifest listing overlay or runtime state is refused, even with --force', async () => {
    for (const rel of ['factory/config.json', 'factory/roles/alpha.md', 'factory/./Backlog.md', 'factory/jobs/001-a-b/events.jsonl', 'factory/epics/x.md', 'factory/Epics/x.md', '.git/HEAD']) {
      await writeFile(join(dir, 'factory/managed.json'), JSON.stringify({ ...(await manifestOf(dir)), files: { [rel]: sha('x') } }));
      const before = await snapshot(dir);
      const r = await cli(dir, 'upgrade', '--force');
      expect(r.code).toBe(1);
      expect(r.err[0]).toStartWith(`upgrade: refusing ${rel}: is overlay`);
      expect(await snapshot(dir)).toEqual(before);
    }
  });
});

describe('upgrade refusals and usage (AC5)', () => {
  beforeEach(async () => {
    expect((await cli(dir, 'init')).code).toBe(0);
  });
  const refuses = async (argv: string[], want: RegExp): Promise<void> => {
    const before = await snapshot(dir);
    const r = await cli(dir, ...argv);
    expect(r.code).toBe(1);
    expect(r.out).toEqual([]);
    expect(r.err).toHaveLength(1);
    expect(r.err[0]).toMatch(want);
    expect(await snapshot(dir)).toEqual(before);
  };

  test('an edited managed file is named; --force restores the rendered bytes', async () => {
    const pristine = await text(dir, agent('builder'));
    await writeFile(join(dir, agent('builder')), `${pristine}local edit\n`);
    await refuses(['upgrade'], /factory-builder\.md \(changed\).*--force/);
    expect((await cli(dir, 'upgrade', '--force')).code).toBe(0);
    expect(await text(dir, agent('builder'))).toBe(pristine);
    expect(await doctorCode(dir)).toBe(0);
  });

  test('a deleted managed file is named', async () => {
    await unlink(join(dir, 'factory/CONTRACT.md'));
    await refuses(['upgrade'], /factory\/CONTRACT\.md \(missing\)/);
  });

  test('a new render path holding an unmanaged file is named', async () => {
    await writeAt(dir, agent('beta'), 'mine\n');
    await writeFile(join(dir, 'factory/config.json'), configWith(['code', 'beta']));
    await refuses(['upgrade'], /factory-beta\.md \(unmanaged\)/);
  });

  test('no managed.json says to run init', async () => {
    await unlink(join(dir, 'factory/managed.json'));
    await refuses(['upgrade'], /^upgrade: no factory\/managed\.json: .*use init$/);
  });

  test('an invalid config is refused', async () => {
    await writeFile(join(dir, 'factory/config.json'), JSON.stringify({ ...DEFAULT_CONFIG, extra: 1 }));
    await refuses(['upgrade'], /^upgrade: factory\/config\.json: unknown key 'extra'$/);
  });

  for (const argv of [['init', '--forse'], ['init', 'x'], ['init', '--force', '--force'], ['init', '--commit'], ['init', '--force', '--commit']]) {
    test(`usage error: ${argv.join(' ')}`, async () => {
      await refuses(argv, /^usage: init \[--force\]$/);
    });
  }
  for (const argv of [
    ['upgrade', '-f'],
    ['upgrade', '--force', 'x'],
    ['upgrade', '--force', '--force'],
    ['upgrade', '--commit', '--commit'],
    ['upgrade', '--commit', '--force', '--commit'],
    ['upgrade', '--commit', 'x'],
    ['upgrade', '-c'],
    ['upgrade', '--commit=yes'],
  ]) {
    test(`usage error: ${argv.join(' ')}`, async () => {
      await refuses(argv, /^usage: upgrade \[--force\] \[--commit\]$/);
      expect(USAGE.upgrade).toBe('usage: upgrade [--force] [--commit]');
    });
  }
});

describe('upgrade --commit', () => {
  const OLD = '0.0.1-old';
  const head = (): string => gitIn(dir, 'rev-parse', 'HEAD');
  const staged = (): string => gitIn(dir, 'diff', '--cached', '--name-only');
  const unstaged = (): string => gitIn(dir, 'diff', '--name-only');
  const count = (): number => Number(gitIn(dir, 'rev-list', '--count', 'HEAD'));
  // The paths HEAD's commit changed, as `<status>\t<path>` lines, sorted.
  const committed = (): string[] => gitIn(dir, 'diff-tree', '--no-commit-id', '--name-status', '-r', 'HEAD').split('\n').filter((l) => l !== '').sort();
  // The work tree minus `.git/`, so a refusal can be checked as a no-op on disk.
  const files = async (): Promise<Record<string, string>> => Object.fromEntries(Object.entries(await snapshot(dir)).filter(([rel]) => !rel.startsWith('.git/')));
  const changedSince = (before: Record<string, string>, after: Record<string, string>): string[] =>
    [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((rel) => !rel.endsWith('/') && before[rel] !== after[rel]).sort();

  // An installed project in a git repo with everything committed, a local identity, and its own
  // hooks directory (so a machine-wide hooksPath never runs here). The manifest's version is set
  // to OLD, so the commit's subject shows where `<old>` comes from.
  beforeEach(async () => {
    initRepo(dir);
    for (const [k, v] of [['user.name', 'factory-test'], ['user.email', 'test@example.invalid'], ['commit.gpgsign', 'false'], ['core.hooksPath', join(dir, '.git', 'hooks')]] as const) gitIn(dir, 'config', k, v);
    await writeAt(dir, 'factory/config.json', configWith(['alpha']));
    expect((await cli(dir, 'init')).code).toBe(0);
    await writeFile(join(dir, 'factory/managed.json'), JSON.stringify({ ...(await manifestOf(dir)), version: OLD }));
    gitIn(dir, 'add', '-A');
    gitIn(dir, 'commit', '--quiet', '-m', 'install');
  });

  test('AC1: one commit, the upgrade subject with no trailer, exactly the written files and managed.json', async () => {
    await writeAt(dir, 'factory/config.json', configWith(['alpha', 'beta']));
    gitIn(dir, 'commit', '--quiet', '-am', 'add beta');
    const before = await files();
    const n = count();
    const r = await cli(dir, 'upgrade', '--commit');
    expect(r.err).toEqual([]);
    expect(r.code).toBe(0);
    expect(count()).toBe(n + 1);
    expect(gitIn(dir, 'log', '-1', '--format=%B')).toBe(`chore(factory): upgrade factory ${OLD} -> ${VERSION}`);
    const changed = changedSince(before, await files());
    expect(changed).toContain(agent('beta'));
    expect(changed).toContain('factory/managed.json');
    expect(committed().map((l) => l.split('\t')[1])).toEqual(changed);
    const written = changed.filter((rel) => rel !== 'factory/managed.json').length;
    expect(r.out).toEqual([`upgraded factory ${OLD} -> ${VERSION}: ${written} written, 0 removed`, ...(await notesSince(OLD)), ...(await installedDoctor(dir)), `committed ${gitIn(dir, 'rev-parse', '--short', 'HEAD')}`]);
    expect(gitIn(dir, 'status', '--porcelain')).toBe('');
    expect(await doctorCode(dir)).toBe(0);
  });

  test('AC2: a staged and an unstaged change elsewhere stay out of the commit and keep their state', async () => {
    await writeAt(dir, 'src/x.ts', 'export const x = 1;\n');
    gitIn(dir, 'add', 'src/x.ts');
    await writeAt(dir, 'factory/config.json', configWith(['alpha', 'beta']));
    const r = await cli(dir, 'upgrade', '--commit');
    expect(r.err).toEqual([]);
    expect(r.code).toBe(0);
    const paths = committed().map((l) => l.split('\t')[1]);
    expect(paths).not.toContain('src/x.ts');
    expect(paths).not.toContain('factory/config.json');
    expect(paths).toContain(agent('beta'));
    expect(staged()).toBe('src/x.ts');
    expect(unstaged()).toBe('factory/config.json');
  });

  test('AC3: a reviewer swap commits the deletion of the old agent and the new, untracked agent', async () => {
    await writeAt(dir, 'factory/config.json', configWith(['beta']));
    expect(gitIn(dir, 'ls-files', '--', agent('beta'))).toBe('');
    const r = await cli(dir, 'upgrade', '--commit');
    expect(r.err).toEqual([]);
    expect(r.code).toBe(0);
    expect(r.out[0]).toEndWith(', 1 removed');
    const lines = committed();
    expect(lines).toContain(`D\t${agent('alpha')}`);
    expect(lines).toContain(`A\t${agent('beta')}`);
    expect(lines).toContain('M\tfactory/managed.json');
    expect(staged()).toBe('');
    expect(unstaged()).toBe('factory/config.json');
  });

  test('AC4: an install that is already current makes no commit and says nothing to commit', async () => {
    expect((await cli(dir, 'upgrade')).code).toBe(0);
    gitIn(dir, 'commit', '--quiet', '-am', 'current');
    const at = head();
    const r = await cli(dir, 'upgrade', '--commit');
    expect(r).toEqual({ code: 0, out: [`upgraded factory ${VERSION} -> ${VERSION}: 0 written, 0 removed`, ...(await notesSince(VERSION)), ...(await installedDoctor(dir)), 'nothing to commit'], err: [] });
    expect(head()).toBe(at);
    expect(gitIn(dir, 'status', '--porcelain')).toBe('');
  });

  const refusesIn = async (want: RegExp): Promise<void> => {
    await writeAt(dir, 'factory/config.json', configWith(['beta']));
    const before = await files();
    const r = await cli(dir, 'upgrade', '--commit');
    expect(r.code).toBe(1);
    expect(r.out).toEqual([]);
    expect(r.err).toHaveLength(1);
    expect(r.err[0]).toMatch(want);
    expect(await files()).toEqual(before);
  };

  test('AC5: outside any git work tree it refuses and writes nothing', async () => {
    await rm(join(dir, '.git'), { recursive: true, force: true });
    await refusesIn(/^upgrade --commit: refusing, .* is not inside a git work tree$/);
  });

  test('AC5: a detached HEAD is refused', async () => {
    gitIn(dir, 'checkout', '--quiet', '--detach');
    await refusesIn(/^upgrade --commit: refusing, HEAD is detached/);
  });

  test('AC5: a merge in progress is refused', async () => {
    gitIn(dir, 'checkout', '--quiet', '-b', 'other');
    await writeAt(dir, 'notes.txt', 'theirs\n');
    gitIn(dir, 'add', 'notes.txt');
    gitIn(dir, 'commit', '--quiet', '-m', 'theirs');
    gitIn(dir, 'checkout', '--quiet', 'main');
    await writeAt(dir, 'notes.txt', 'ours\n');
    gitIn(dir, 'add', 'notes.txt');
    gitIn(dir, 'commit', '--quiet', '-m', 'ours');
    expect(() => gitIn(dir, 'merge', '--quiet', 'other')).toThrow();
    expect(await Bun.file(join(dir, '.git', 'MERGE_HEAD')).exists()).toBe(true);
    await refusesIn(/^upgrade --commit: refusing, a merge is in progress$/);
  });

  for (const [marker, state] of [
    ['rebase-merge/', 'a rebase'],
    ['rebase-apply/', 'a rebase'],
    ['CHERRY_PICK_HEAD', 'a cherry-pick'],
    ['REVERT_HEAD', 'a revert'],
  ] as const) {
    test(`AC5: ${state} in progress (${marker}) is refused`, async () => {
      if (marker.endsWith('/')) await mkdir(join(dir, '.git', marker));
      else await writeFile(join(dir, '.git', marker), `${head()}\n`);
      await refusesIn(new RegExp(`^upgrade --commit: refusing, ${state} is in progress$`));
    });
  }

  test('AC6: a rejecting pre-commit hook runs; the files stay written, doctor passes, no commit, one stderr line', async () => {
    await writeAt(dir, '.git/hooks/pre-commit', `#!/bin/sh\ntouch "${join(dir, 'hook-ran')}"\necho "pre-commit says no" >&2\nexit 1\n`);
    await chmod(join(dir, '.git', 'hooks', 'pre-commit'), 0o755);
    await writeAt(dir, 'factory/config.json', configWith(['beta']));
    const at = head();
    const r = await cli(dir, 'upgrade', '--commit');
    expect(r.code).toBe(1);
    expect(r.out).toEqual([expect.stringMatching(new RegExp(`^upgraded factory ${OLD} -> ${VERSION}: `)), ...(await notesSince(OLD)), ...(await installedDoctor(dir))]);
    expect(r.err).toHaveLength(1);
    const line = r.err[0] ?? '';
    expect(line).toContain(`upgraded factory ${OLD} -> ${VERSION}: `);
    expect(line).toContain('pre-commit says no');
    expect(line).toContain('commit the upgraded files by hand');
    expect(await Bun.file(join(dir, 'hook-ran')).exists()).toBe(true);
    expect(head()).toBe(at);
    expect(await Bun.file(join(dir, agent('beta'))).exists()).toBe(true);
    expect(await Bun.file(join(dir, agent('alpha'))).exists()).toBe(false);
    expect((await manifestOf(dir)).version).toBe(VERSION);
    expect(await doctorCode(dir)).toBe(0);
  });

  test('AC7: plain upgrade in a git repo makes no commit and prints only the summary and doctor', async () => {
    await writeAt(dir, 'factory/config.json', configWith(['beta']));
    const at = head();
    const r = await cli(dir, 'upgrade');
    expect(r.err).toEqual([]);
    expect(r.code).toBe(0);
    expect(r.out).toEqual([`upgraded factory ${OLD} -> ${VERSION}: ${r.out[0]?.split(': ')[1] ?? ''}`, ...(await notesSince(OLD)), ...(await installedDoctor(dir))]);
    expect(r.out[0]).toEndWith(', 1 removed');
    expect(head()).toBe(at);
  });

  test('AC7: plain upgrade outside git still works, and a detached HEAD is not checked', async () => {
    gitIn(dir, 'checkout', '--quiet', '--detach');
    await writeAt(dir, 'factory/config.json', configWith(['beta']));
    expect((await cli(dir, 'upgrade')).code).toBe(0);
    await rm(join(dir, '.git'), { recursive: true, force: true });
    await writeAt(dir, 'factory/config.json', configWith(['gamma']));
    const r = await cli(dir, 'upgrade');
    expect(r.err).toEqual([]);
    expect(r.code).toBe(0);
    expect(r.out).toEqual([expect.stringMatching(/^upgraded factory /), ...(await notesSince(VERSION)), ...(await installedDoctor(dir))]);
  });

  for (const flags of [['--force', '--commit'], ['--commit', '--force']]) {
    test(`AC7: ${flags.join(' ')} is accepted and --force still replaces an edited file`, async () => {
      await writeFile(join(dir, agent('builder')), 'local edit\n');
      gitIn(dir, 'commit', '--quiet', '-am', 'edit');
      expect((await cli(dir, 'upgrade', '--commit')).code).toBe(1);
      const r = await cli(dir, 'upgrade', ...flags);
      expect(r.err).toEqual([]);
      expect(r.code).toBe(0);
      expect(r.out.at(-1)).toBe(`committed ${gitIn(dir, 'rev-parse', '--short', 'HEAD')}`);
      expect(committed().map((l) => l.split('\t')[1])).toEqual([agent('builder'), 'factory/managed.json'].sort());
      expect(gitIn(dir, 'status', '--porcelain')).toBe('');
    });
  }
});

describe('upgrade runs the installed doctor', () => {
  const SUMMARY = new RegExp(`^upgraded factory \\S+ -> ${VERSION.replace(/\./g, '\\.')}: \\d+ written, \\d+ removed$`);
  // A release whose installed CLI is `cli` (the contract from source), so a test controls what the
  // freshly written `factory/cli.ts` does when upgrade runs it.
  const releaseWith = (cli: string): Origin => {
    const files: ReleaseFiles = { ...SOURCE_RELEASE, cli: async () => cli };
    return { kind: 'release', root: tmp, files };
  };
  async function cliFrom(origin: Origin, ...argv: string[]): Promise<Result> {
    const out: string[] = [];
    const err: string[] = [];
    const code = await run(argv, { root: join(dir, 'factory'), stdout: (l) => out.push(l), stderr: (l) => err.push(l) }, origin);
    return { code, out, err };
  }
  // A plan doctor fails: it has no `- Status:` line, so it reads as ready and broken.
  const brokenPlan = (): Promise<void> => writeAt(dir, 'factory/epics/nostatus.md', '# Epic\n');
  const SAMPLE_FAIL = 'FAIL  factory/epics/nostatus.md: plan factory/epics/nostatus.md has no "- Status:" line';

  beforeEach(async () => {
    await writeAt(dir, 'factory/config.json', configWith(['alpha']));
    expect((await cli(dir, 'init')).code).toBe(0);
  });

  test('AC1: the summary, then the installed doctor\'s lines, exit 0; also when nothing changed', async () => {
    await writeAt(dir, 'factory/config.json', configWith(['beta']));
    const r = await cli(dir, 'upgrade');
    expect(r.err).toEqual([]);
    expect(r.code).toBe(0);
    expect(r.out[0]).toMatch(/: 1 written, 1 removed$/);
    const lines = await installedDoctor(dir);
    expect(lines).toContain('ok    config.json');
    const notes = await notesSince(VERSION);
    expect(r.out).toEqual([r.out[0] ?? '', ...notes, ...lines]);

    const again = await cli(dir, 'upgrade');
    expect(again).toEqual({ code: 0, out: [`upgraded factory ${VERSION} -> ${VERSION}: 0 written, 0 removed`, ...notes, ...lines], err: [] });
  });

  test('AC1: doctor is the freshly written factory/cli.ts, run with process.execPath from the project root', async () => {
    const stub = "console.log('ok    stub ' + JSON.stringify([process.execPath, process.cwd(), process.argv.slice(2)]));\n";
    const r = await cliFrom(releaseWith(stub), 'upgrade');
    expect(r.err).toEqual([]);
    expect(r.code).toBe(0);
    expect(r.out).toEqual([expect.stringMatching(/: 1 written, 0 removed$/), ...(await notesSince(VERSION)), `ok    stub ${JSON.stringify([process.execPath, await realpath(dir), ['doctor']])}`]);
  });

  test('AC2: a FAIL exits 1, keeps the upgraded files and managed.json, and the last line names the summary', async () => {
    await brokenPlan();
    await writeAt(dir, 'factory/config.json', configWith(['beta']));
    const r = await cli(dir, 'upgrade');
    expect(r.code).toBe(1);
    expect(r.out[0]).toMatch(SUMMARY);
    expect(r.out).toContain(SAMPLE_FAIL);
    expect(r.out.slice(1)).toEqual([...(await notesSince(VERSION)), ...(await installedDoctor(dir))]);
    expect(r.err).toEqual([`upgrade: ${r.out[0] ?? ''}, but doctor failed (1 FAIL line, exit 1)`]);
    expect(await Bun.file(join(dir, agent('beta'))).exists()).toBe(true);
    expect(await Bun.file(join(dir, agent('alpha'))).exists()).toBe(false);
    const manifest = await manifestOf(dir);
    expect(Object.keys(manifest.files)).toContain(agent('beta'));
    for (const [path, hash] of Object.entries(manifest.files)) expect({ path, hash }).toEqual({ path, hash: sha(await readFile(join(dir, path))) });
  });

  test('AC3: an installed CLI that throws on load exits 1 the same way, with the new files written', async () => {
    const broken = "throw new Error('broken bundle');\n";
    const r = await cliFrom(releaseWith(broken), 'upgrade');
    expect(r.code).toBe(1);
    expect(r.out[0]).toMatch(SUMMARY);
    expect(r.out.join('\n')).toContain('broken bundle');
    expect(r.err).toHaveLength(1);
    expect(r.err[0]).toMatch(/^upgrade: upgraded factory .*: 1 written, 0 removed, but doctor failed \(exit 1\)$/);
    expect(await text(dir, 'factory/cli.ts')).toBe(broken);
    expect((await manifestOf(dir)).files['factory/cli.ts']).toBe(sha(broken));
  });

  test('AC3: a doctor that does not start, or exits non-zero with no FAIL line, fails the upgrade', async () => {
    const lines: string[] = [];
    const opts = { force: false, stdout: (l: string) => lines.push(l) };
    const wont: DoctorRunner = async () => {
      throw new Error('spawn bun ENOENT');
    };
    const root = join(dir, 'factory');
    await expect(upgrade(root, { ...opts, doctor: wont })).rejects.toThrow(/^upgrade: upgraded factory .*: 0 written, 0 removed, but doctor failed \(it did not start: spawn bun ENOENT\)$/);
    const quiet: DoctorRunner = async (_repo, line) => {
      line('ok    config.json');
      return 3;
    };
    await expect(upgrade(root, { ...opts, doctor: quiet })).rejects.toThrow(/, but doctor failed \(exit 3\)$/);
  });

  test('AC4: ok and note lines only exit 0', async () => {
    for (const id of ['005-a', '005-b']) await writeAt(dir, `factory/jobs/${id}/events.jsonl`, '');
    const r = await cli(dir, 'upgrade');
    expect(r.err).toEqual([]);
    expect(r.code).toBe(0);
    expect(r.out).toContain('note: job number 005 is used by 005-a, 005-b');
    const noted: DoctorRunner = async (_repo, line) => {
      line('ok    config.json');
      line('note  factory/epics/wip.md: ## Members line 3 is malformed');
      return 0;
    };
    const lines: string[] = [];
    await upgrade(join(dir, 'factory'), { force: false, stdout: (l) => lines.push(l), doctor: noted });
    expect(lines.slice(1)).toEqual([...(await notesSince(VERSION)), 'ok    config.json', 'note  factory/epics/wip.md: ## Members line 3 is malformed']);
  });

  test('AC6: a refusal or a usage error runs no doctor and prints only its one-line reason', async () => {
    let runs = 0;
    const counted: DoctorRunner = async () => {
      runs += 1;
      return 0;
    };
    const root = join(dir, 'factory');
    await writeFile(join(dir, agent('builder')), 'local edit\n');
    await expect(upgrade(root, { force: false, stdout: () => {}, doctor: counted })).rejects.toThrow(/factory-builder\.md \(changed\)/);
    await writeAt(dir, 'factory/config.json', '{"schema":"factory/v1","extra":1}\n');
    await expect(upgrade(root, { force: true, stdout: () => {}, doctor: counted })).rejects.toThrow(/^upgrade: factory\/config\.json: /);
    await expect(upgrade(root, { force: true, commit: true, stdout: () => {}, doctor: counted })).rejects.toThrow(/^upgrade --commit: refusing, /);
    await unlink(join(dir, 'factory/managed.json'));
    await expect(upgrade(root, { force: true, stdout: () => {}, doctor: counted })).rejects.toThrow(/use init$/);
    expect(runs).toBe(0);
    for (const argv of [['upgrade'], ['upgrade', '--bogus']]) {
      const r = await cli(dir, ...argv);
      expect(r).toMatchObject({ code: 1, out: [] });
      expect(r.err).toHaveLength(1);
    }
  });
});

describe('upgrade --commit runs doctor before the commit (AC5)', () => {
  const head = (): string => gitIn(dir, 'rev-parse', 'HEAD');
  beforeEach(async () => {
    initRepo(dir);
    for (const [k, v] of [['user.name', 'factory-test'], ['user.email', 'test@example.invalid'], ['commit.gpgsign', 'false'], ['core.hooksPath', join(dir, '.git', 'hooks')]] as const) gitIn(dir, 'config', k, v);
    await writeAt(dir, 'factory/config.json', configWith(['alpha']));
    expect((await cli(dir, 'init')).code).toBe(0);
    gitIn(dir, 'add', '-A');
    gitIn(dir, 'commit', '--quiet', '-m', 'install');
    await writeAt(dir, 'factory/config.json', configWith(['beta']));
  });

  test('a passing doctor: the summary, doctor\'s lines, then committed <sha>', async () => {
    const r = await cli(dir, 'upgrade', '--commit');
    expect(r.err).toEqual([]);
    expect(r.code).toBe(0);
    expect(r.out).toEqual([expect.stringMatching(/: 1 written, 1 removed$/), ...(await notesSince(VERSION)), ...(await installedDoctor(dir)), `committed ${gitIn(dir, 'rev-parse', '--short', 'HEAD')}`]);
  });

  test('a failing doctor: no commit, exit 1, and the last line says to commit by hand once doctor passes', async () => {
    await writeAt(dir, 'factory/epics/nostatus.md', '# Epic\n');
    const at = head();
    const r = await cli(dir, 'upgrade', '--commit');
    expect(r.code).toBe(1);
    expect(head()).toBe(at);
    expect(r.out.at(-1)).toMatch(/^FAIL {2}factory\/epics\/nostatus\.md: /);
    expect(r.out.some((l) => l.startsWith('committed '))).toBe(false);
    expect(r.err).toEqual([`upgrade: ${r.out[0] ?? ''}, but doctor failed (1 FAIL line, exit 1); commit the upgraded files by hand once doctor passes`]);
    expect(await Bun.file(join(dir, agent('beta'))).exists()).toBe(true);
    expect(gitIn(dir, 'status', '--porcelain')).not.toBe('');
  });
});

describe('runInstalledDoctor', () => {
  test('passes each stdout and stderr line through, a last line with no newline included, and returns the exit code', async () => {
    await writeAt(dir, 'factory/cli.ts', "process.stdout.write('one\\ntw');\nawait Bun.sleep(20);\nprocess.stdout.write('o\\nthree');\nconsole.error('err line');\nprocess.exit(4);\n");
    const lines: string[] = [];
    expect(await runInstalledDoctor(dir, (l) => lines.push(l))).toBe(4);
    expect(lines.filter((l) => l !== 'err line')).toEqual(['one', 'two', 'three']);
    expect(lines).toContain('err line');
  });
});

describe('self-upgrade of a copy of this repo (AC6)', () => {
  test('init --force adopts the vendored v0; overlay, orphans, and jobs are untouched; upgrade is a no-op', async () => {
    const copy = join(tmp, 'factory-repo');
    await mkdir(copy);
    await cp(join(REPO, '.claude', 'skills', 'factory'), join(copy, '.claude', 'skills', 'factory'), { recursive: true });
    for (const f of await readdir(join(REPO, '.claude', 'agents'))) {
      if (f.startsWith('factory-')) await cp(join(REPO, '.claude', 'agents', f), join(copy, '.claude', 'agents', f));
    }
    for (const f of ['cli.ts', 'config.json', 'CONTRACT.md']) await cp(join(REPO, 'factory', f), join(copy, 'factory', f));
    // Stand-ins for the vendored v0 orphans (unmanaged files init and upgrade must leave alone), so
    // the test never reads them from this checkout.
    const ORPHANS = ['factory/lib/state.ts', 'factory/serve.ts', 'factory/dashboard.html'];
    for (const rel of ORPHANS) await writeAt(copy, rel, `// stand-in orphan: ${rel}\n`);
    await writeAt(copy, 'factory/jobs/001-old-job/events.jsonl', '{"ts":"x","type":"job.claimed"}\n');
    await writeAt(copy, 'factory/jobs/001-old-job/job.json', '{}\n');
    await writeFile(join(copy, '.gitignore'), await text(REPO, '.gitignore'));
    expect(JSON.parse(await text(copy, 'factory/config.json')).reviewers).toEqual(['security', 'code', 'contract', 'ui']);

    const kept = (s: Record<string, string>): Record<string, string> =>
      Object.fromEntries(
        Object.entries(s).filter(([rel]) => ['factory/config.json', 'factory/serve.ts', 'factory/dashboard.html', '.gitignore'].includes(rel) || rel.startsWith('factory/lib') || rel.startsWith('factory/jobs')),
      );
    const before = kept(await snapshot(copy));
    for (const rel of [...ORPHANS, 'factory/config.json', '.gitignore', 'factory/jobs/001-old-job/events.jsonl', 'factory/jobs/001-old-job/job.json'])
      expect(Object.keys(before)).toContain(rel);

    // Make the copy stale on purpose, so the refusal never depends on whether this repo's installed
    // copy has been upgraded to the current templates.
    await writeFile(join(copy, agent('code')), `${await text(copy, agent('code'))}\nedited by the AC6 test\n`);
    const refused = await cli(copy, 'init');
    expect(refused.code).toBe(1); // a managed file differs, so init alone refuses
    expect(refused.err.join('\n')).toContain(agent('code'));
    const r = await cli(copy, 'init', '--force');
    expect(r.err).toEqual([]);
    expect(r.code).toBe(0);
    expect(await doctorCode(copy)).toBe(0);
    expect(kept(await snapshot(copy))).toEqual(before);
    expect(Object.keys((await manifestOf(copy)).files)).toContain(agent('contract'));

    const settled = await snapshot(copy);
    const up = await cli(copy, 'upgrade');
    expect(up.err).toEqual([]);
    expect(up.code).toBe(0);
    expect(await snapshot(copy)).toEqual(settled);
  });
});

describe('protectedReason', () => {
  test('refuses overlay, runtime, and VCS paths in any spelling; allows managed paths', () => {
    for (const p of ['factory/config.json', 'factory/managed.json', 'factory/roles/x.md', 'factory//jobs/1', 'FACTORY/Briefs/x.md', 'factory/.lock', '.git/config', 'a/../factory/backlog.md', 'factory/epics', 'factory/epics/x.md', 'factory/./EPICS/x.md'])
      expect({ p, refused: protectedReason(p) !== null }).toEqual({ p, refused: true });
    for (const p of ['factory/cli.ts', 'factory/CONTRACT.md', '.claude/agents/factory-x.md', 'factory/rolesx.md', 'factory/epicsx.md'])
      expect({ p, why: protectedReason(p) }).toEqual({ p, why: null });
  });
});

describe('the testing guide and the overlay notes (job 099)', () => {
  test('AC1: init installs both, stamped, listed with matching hashes; doctor FAILs either when edited or missing; upgrade rewrites them', async () => {
    expect((await cli(dir, 'init')).code).toBe(0);
    const manifest = await manifestOf(dir);
    for (const [rel, line] of [
      ['factory/TESTING.md', testingStampLine()],
      ['factory/UPGRADING.md', upgradingStampLine()],
    ] as const) {
      const body = await text(dir, rel);
      expect(body.split('\n')[0]).toBe(line);
      expect(line).toStartWith(`<!-- factory ${VERSION} · managed file, do not edit`);
      expect(manifest.files[rel]).toBe(sha(body));
    }
    expect(await installedTesting()).toBe(await text(dir, 'factory/TESTING.md'));
    expect(await installedUpgrading()).toBe(await text(dir, 'factory/UPGRADING.md'));
    const ok = await cli(dir, 'doctor');
    expect(ok.code).toBe(0);
    expect(ok.out).toContain('ok    factory/TESTING.md');
    expect(ok.out).toContain('ok    factory/UPGRADING.md');

    await writeFile(join(dir, 'factory/TESTING.md'), 'edited\n');
    await unlink(join(dir, 'factory/UPGRADING.md'));
    const bad = await cli(dir, 'doctor');
    expect(bad.code).toBe(1);
    expect(bad.out).toContain('FAIL  factory/TESTING.md: changed (sha256 mismatch)');
    expect(bad.out).toContain('FAIL  factory/UPGRADING.md: missing');

    expect((await cli(dir, 'upgrade')).code).toBe(1);
    const forced = await cli(dir, 'upgrade', '--force');
    expect(forced.code).toBe(0);
    expect(forced.out[0]).toMatch(/: 2 written, 0 removed$/);
    expect(await text(dir, 'factory/TESTING.md')).toBe(await installedTesting());
    expect(await text(dir, 'factory/UPGRADING.md')).toBe(await installedUpgrading());
  });

  test('AC2: init sets overlayReviewed to the installed version in a new config; an existing config stays byte-for-byte', async () => {
    expect((await cli(dir, 'init')).code).toBe(0);
    expect(parseConfig(JSON.parse(await text(dir, 'factory/config.json'))).overlayReviewed).toBe(VERSION);

    const other = join(tmp, 'other');
    const mine = '{"schema":"factory/v1","reviewers":["code"],"maxRound":2,"dashboard":{"settleAfterHours":24}}';
    await writeAt(other, 'factory/config.json', mine);
    expect((await cli(other, 'init')).code).toBe(0);
    expect(await text(other, 'factory/config.json')).toBe(mine);
  });

  describe('upgrade prints the overlay notes between the old and new versions (AC4)', () => {
    const NOTES = (newest: string): string =>
      [
        '# Overlay notes',
        '',
        'Preamble.',
        '',
        '## Unreleased',
        '',
        `## v${newest} (2026-12-01)`,
        '',
        '- Newest changed: check it.',
        '',
        '## v0.0.2 (2026-11-20)',
        '',
        '- Middle changed: check it.',
        '',
        '## v0.0.1 (2026-11-14)',
        '',
        '- Oldest changed.',
        '',
      ].join('\n');
    const withNotes = (notes: string): Origin => ({ kind: 'release', root: tmp, files: { ...SOURCE_RELEASE, upgrading: async () => `${upgradingStampLine()}\n${notes}` } });
    async function upgradeFrom(old: string, notes: string): Promise<Result> {
      await writeAt(dir, 'factory/config.json', configWith(['alpha']));
      expect((await cli(dir, 'init')).code).toBe(0);
      const m = await manifestOf(dir);
      await writeAt(dir, 'factory/managed.json', `${JSON.stringify({ ...m, version: old }, null, 2)}\n`);
      const out: string[] = [];
      const err: string[] = [];
      const code = await run(['upgrade'], { root: join(dir, 'factory'), stdout: (l) => out.push(l), stderr: (l) => err.push(l) }, withNotes(notes));
      return { code, out, err };
    }

    test('the sections newer than the old version, newest first, then the customize line', () => {
      const lines = overlayNoteLines(NOTES('0.9.0').replace('0.0.2', '0.8.0').replace('0.0.1', '0.7.0'), '0.7.0', '0.9.0');
      expect(lines).toEqual(['', '## v0.9.0 (2026-12-01)', '', '- Newest changed: check it.', '', '## v0.8.0 (2026-11-20)', '', '- Middle changed: check it.', '', CUSTOMIZE_LINE]);
      expect(CUSTOMIZE_LINE).toContain('/factory customize');
      expect(overlayNoteLines(NOTES('0.9.0'), '0.9.0', '0.9.0')).toEqual([]);
    });

    test('after the summary line, before doctor; the old version\'s own section is left out', async () => {
      const r = await upgradeFrom('0.0.1', NOTES(VERSION));
      expect(r.err).toEqual([]);
      expect(r.code).toBe(0);
      expect(r.out[0]).toMatch(new RegExp(`^upgraded factory 0\\.0\\.1 -> ${VERSION.replace(/\./g, '\\.')}: 1 written, 0 removed$`));
      expect(r.out.slice(1, 11)).toEqual(['', `## v${VERSION} (2026-12-01)`, '', '- Newest changed: check it.', '', '## v0.0.2 (2026-11-20)', '', '- Middle changed: check it.', '', CUSTOMIZE_LINE]);
      expect(r.out.join('\n')).not.toContain('Oldest changed');
      expect(r.out.slice(11)).toEqual(await installedDoctor(dir));
    });

    test('no section newer than the old version: nothing beyond the summary and doctor', async () => {
      const r = await upgradeFrom(VERSION, NOTES(VERSION));
      expect(r.code).toBe(0);
      expect(r.out).toEqual([`upgraded factory ${VERSION} -> ${VERSION}: 1 written, 0 removed`, ...(await installedDoctor(dir))]);
      expect(r.out.join('\n')).not.toContain('/factory customize');
    });
  });
});
