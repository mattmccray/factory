// `backlog` (job 095): the read-only overview of the work not started yet, Queued, Exploring, and
// Orphans, through the CLI's `run` and the installed CLI's `runCore`.
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { formatBacklog } from './backlog';
import { USAGE, runCore } from './core';
import { run } from './index';

const CONFIG = { schema: 'factory/v1', reviewers: ['security', 'code'], maxRound: 2, dashboard: { settleAfterHours: 24 } };

let tmp: string;
let root: string; // the project's factory/ directory
beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'factory-backlog-'));
  root = join(tmp, 'project', 'factory');
  await mkdir(root, { recursive: true });
  await writeFile(join(root, 'config.json'), JSON.stringify(CONFIG));
});
afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

interface Result {
  code: number;
  out: string[];
  err: string[];
}
async function cli(...argv: string[]): Promise<Result> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await run(argv, { root, stdout: (l) => out.push(l), stderr: (l) => err.push(l) });
  return { code, out, err };
}
async function core(...argv: string[]): Promise<Result> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runCore(argv, { root, stdout: (l) => out.push(l), stderr: (l) => err.push(l) });
  return { code, out, err };
}

const writeAt = async (rel: string, text: string): Promise<void> => {
  const path = join(root, rel);
  await mkdir(join(path, '..'), { recursive: true });
  await writeFile(path, text);
};
const doc = (title: string, status: string, extra = ''): string => `# ${title}\n\n- Status: ${status}\n${extra}`;
const plan = (title: string, status: string, members: string[]): string => doc(title, status, `\n## Members\n${members.map((m) => `- \`${m}\``).join('\n')}\n`);

// Every file under factory/, with its bytes, so `backlog` can be checked to write nothing.
async function snapshot(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const f of await readdir(root, { recursive: true, withFileTypes: true })) {
    const p = join(f.parentPath, f.name);
    out[p] = f.isFile() ? await readFile(p, 'utf8') : '<dir>';
  }
  return out;
}

const BACKLOG = [
  '# Factory backlog',
  '',
  '- [x] Shipped — it shipped — brief: factory/briefs/shipped.md → 001-shipped',
  '- [ ] Queued brief — the brief is done — brief: factory/briefs/queued-brief.md',
  '- [x] Running brief — it runs — brief: factory/briefs/running-brief.md → 002-running-brief',
  '- [ ] Queued epic — the epic lands — epic: factory/epics/big-epic.md',
  '- [x] Running epic — it runs — epic: factory/epics/running-epic.md → epic running-epic',
  '- [ ] Free text — what done looks like',
  '- [ ] No separator at all',
  '- [ ] Bad slug — done text — brief: factory/briefs/Bad_Slug.md',
  '',
].join('\n');

async function fixture(): Promise<void> {
  await writeAt('backlog.md', BACKLOG);
  await writeAt('briefs/shipped.md', doc('Shipped', 'done'));
  await writeAt('briefs/queued-brief.md', doc('The queued brief', 'ready', '- Abandoned: 2026-10-01: ran out of rounds\n'));
  await writeAt('briefs/running-brief.md', doc('Running brief', 'ready'));
  await writeAt('briefs/a-draft.md', doc('A draft', 'draft'));
  await writeAt('briefs/done-brief.md', doc('Done brief', 'done'));
  await writeAt('briefs/dropped-brief.md', doc('Dropped brief', 'abandoned'));
  await writeAt('briefs/standalone.md', doc('Standalone abandoned', 'ready', '- Abandoned: 2026-11-01: out of rounds\n- Abandoned: 2026-11-03: again\n'));
  await writeAt('briefs/live-member.md', doc('Live member', 'ready'));
  await writeAt('briefs/ready-member.md', doc('Ready member', 'ready'));
  await writeAt('briefs/draft-member.md', doc('Draft-plan member', 'ready'));
  await writeAt('briefs/dead-member.md', doc('Dead member', 'ready'));
  await writeAt('epics/big-epic.md', plan('Big epic', 'ready', ['live-member', 'other']));
  await writeAt('epics/running-epic.md', plan('Running epic', 'ready', []));
  await writeAt('epics/spare-plan.md', plan('Spare plan', 'ready', ['ready-member']));
  await writeAt('epics/draft-plan.md', plan('Draft plan', 'draft', ['draft-member']));
  await writeAt('epics/dead-plan.md', plan('Dead plan', 'abandoned', ['dead-member']));
  await writeAt('epics/done-plan.md', plan('Done plan', 'done', ['x']));
}

describe('backlog (AC4)', () => {
  test('prints Queued, Exploring, and Orphans in order, in the documented format', async () => {
    await fixture();
    const r = await cli('backlog');
    expect(r.err).toEqual([]);
    expect(r.code).toBe(0);
    expect(r.out).toEqual([
      'Queued',
      '  brief queued-brief: Queued brief — the brief is done',
      '    abandoned: 2026-10-01: ran out of rounds',
      '  epic big-epic (2 members): Queued epic — the epic lands',
      '  text: Free text — what done looks like',
      '  text: No separator at all',
      '  text: Bad slug — done text — brief: factory/briefs/Bad_Slug.md',
      'Exploring',
      '  brief a-draft: A draft',
      '  epic draft-plan (1 members): Draft plan',
      'Orphans',
      '  brief dead-member: Dead member',
      '  brief standalone: Standalone abandoned',
      '    abandoned: 2026-11-01: out of rounds',
      '    abandoned: 2026-11-03: again',
      '  epic spare-plan (1 members): Spare plan',
    ]);
    const all = r.out.join('\n');
    for (const hidden of ['Shipped', 'Running brief', 'Running epic', 'Done brief', 'Dropped brief', 'Live member', 'Ready member', 'Draft-plan member', 'Dead plan', 'Done plan']) {
      expect(all).not.toContain(hidden);
    }
  });

  test('the installed CLI (runCore) prints the same lines', async () => {
    await fixture();
    expect(await core('backlog')).toEqual(await cli('backlog'));
  });

  test('formatBacklog: an empty group is (none)', () => {
    expect(formatBacklog({ queued: [], exploring: [], orphans: [] })).toEqual(['Queued', '  (none)', 'Exploring', '  (none)', 'Orphans', '  (none)']);
  });
});

describe('backlog in an empty project (AC5)', () => {
  test('no backlog.md, briefs/, or epics/: three (none) groups, exit 0, nothing written', async () => {
    const before = await snapshot();
    const r = await cli('backlog');
    expect(r).toEqual({ code: 0, out: ['Queued', '  (none)', 'Exploring', '  (none)', 'Orphans', '  (none)'], err: [] });
    expect(await snapshot()).toEqual(before);
  });

  test('a group with no items prints (none) beside groups that have some', async () => {
    await writeAt('briefs/lonely.md', doc('Lonely', 'ready'));
    const r = await cli('backlog');
    expect(r.out).toEqual(['Queued', '  (none)', 'Exploring', '  (none)', 'Orphans', '  brief lonely: Lonely']);
  });

  test('the full fixture is read without writing anything under factory/', async () => {
    await fixture();
    const before = await snapshot();
    expect((await cli('backlog')).code).toBe(0);
    expect(await snapshot()).toEqual(before);
  });

  test('tolerant reads: a symlinked backlog.md or brief, a non-slug file name, and a directory named like a brief are absent', async () => {
    await writeFile(join(tmp, 'outside.md'), '- [ ] SECRET — x\n');
    await writeFile(join(tmp, 'outside-brief.md'), doc('SECRET', 'ready'));
    await symlink(join(tmp, 'outside.md'), join(root, 'backlog.md'));
    await mkdir(join(root, 'briefs', 'dir-brief.md'), { recursive: true });
    await symlink(join(tmp, 'outside-brief.md'), join(root, 'briefs', 'linked.md'));
    await writeAt('briefs/Not_A_Slug.md', doc('Bad name', 'ready'));
    const r = await cli('backlog');
    expect(r).toEqual({ code: 0, out: ['Queued', '  (none)', 'Exploring', '  (none)', 'Orphans', '  (none)'], err: [] });
  });

  test('a bad config.json does not stop a read-only backlog', async () => {
    await writeFile(join(root, 'config.json'), '{ not json');
    expect((await cli('backlog')).code).toBe(0);
  });
});

describe('backlog usage (AC6)', () => {
  test('an extra argument is a usage error: exit 1, one stderr line, nothing on stdout', async () => {
    for (const r of [await cli('backlog', 'extra'), await core('backlog', 'extra')]) {
      expect(r).toEqual({ code: 1, out: [], err: ['usage: backlog'] });
    }
    expect(USAGE.backlog).toBe('usage: backlog');
  });
});
