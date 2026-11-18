// The Andon service (docs/contract/v1.md "Andon service"): one Bun daemon per machine that reads every
// project listed in the Andon registry through `@factory/contract` and serves it, read-only, on
// loopback:
//   GET /projects                        → { projects: [{ id, name, root, release, machine, repositories }] } (name: config.json's `name`, else basename(root))
//   GET /projects/<pid>/board            → { jobs, config, epics } (a bad config is a 500 carrying the reason);
//                                          epics: the on-board (unsettled) epics' epic.json, in slug order
//   GET /projects/<pid>/board?settled=summary → { jobs, config, settled, epics, backlog }: unsettled jobs only, plus
//                                          settled: { count, lastMergedAt, epics } (only the exact value `summary` opts in)
//                                          and backlog: { queued, exploring }, the two counts
//   GET /projects/<pid>/settled          → { jobs, epics }, the project's settled jobs and epics only (errors as for board)
//   GET /projects/<pid>/jobs/<id>/docs   → { files: [{ path, text }] }, that job's markdown in reading order
//   GET /projects/<pid>/epics/<slug>/docs → { files: [{ path, text }] }, the epic's plan, then its member briefs in plan order
//   GET /projects/<pid>/backlog          → { queued, exploring }, the backlog's open lines and the draft briefs and plans (@factory/contract's parser)
//   GET /projects/<pid>/briefs/<slug>    → { path, text }, `briefs/<slug>.md`
//   GET /projects/<pid>/plans/<slug>     → { path, text }, `epics/<slug>.md`
//   GET /events                          → text/event-stream of `projects`, `release`, `board`, `backlog`, and `error` events
//   GET /events?settled=summary          → the same stream, with each `board` event narrow
//                                          ({ project, jobs, config, settled, epics, backlog }, as for the narrow board)
//   GET /, GET /<asset>                  → the built Andon UI (`uiDir`), read-only; a path outside it is a 404
// `board` (endpoint and event) and `docs` also serve jobs found only on the project's
// `factory/archive` branch, in the same shapes: re-projected from the archived `events.jsonl` (a
// legacy job keeps its archived `job.json`); a local `factory/jobs/<id>/` always wins. The archive
// is read from git (`rev-parse`, `ls-tree`, `cat-file` only; see archive.ts) into a cache keyed by
// the branch's tip sha, so a `jobs/` change runs no git and an archive move runs one `ls-tree` and
// one `cat-file --batch`.
// Epics are read the same way: each local `factory/jobs/epics/<slug>/epic.json` as stored (last
// good snapshot kept), and each archived-only `epics/<slug>/` re-projected with the contract's
// `projectEpic` from its archived log and plan and the board's jobs; a local epic dir always wins.
// Changes are found with fs.watch, never by polling: one recursive watch on each project's
// `factory/jobs/` (epic runtime state included), one non-recursive watch on its `factory/` (for
// `config.json` and `backlog.md`), one non-recursive watch on its `factory/epics/` (plan edits), one
// non-recursive watch on its `factory/briefs/` (brief edits), and one on the registry file's directory.
// A change to `backlog.md`, a brief, or a plan sends one `backlog` event `{ project }` per burst to
// every client, and a fresh narrow `board` event (its `backlog` counts) to narrow clients. The archive ref is watched in the git common dir (so a linked
// worktree's project works too): non-recursive watches on `refs/heads/factory/`, on `refs/heads/`
// (for `factory/` appearing), and on the common dir itself for `packed-refs` only.
// `.worktrees/` and `.lock/` are never watched or served.
// "Settled" is the contract's epic-aware rule (settled.ts). A merged job or a landed epic settles
// with no file change, so while any narrow `/events` client is connected each project has at most
// one one-shot settle timer, armed for its next crossing (an unsettled merged job with no epic, or
// an unsettled landed epic, whose jobs settle with it) and re-armed after every build; it sends a
// narrow `board` event to narrow clients only. It is not polling: with no narrow client, or no
// coming crossing, no timer is armed.
// A project's name is resolved from its config.json on every GET /projects and on connect, and
// `projects` is re-sent whenever a resolved name changes (or the registry's list does).
// Releases (release.ts): each project's `release: { installed, state }` is resolved the same way,
// from its `factory/managed.json` against the release the service runs (the clone's templates
// `package.json` version, read once at startup), and a change to either field re-sends `projects`.
// Repositories (repositories.ts): each project's `repositories`, its fetch remotes from
// `git remote -v` that parse as `{ remote, host, owner, name }`, are read on every GET /projects,
// on connect, on a registry change, at startup, and on a burst that touched its `config.json` or
// `managed.json` (never on a jobs/ change); a change in them re-sends `projects`.
//   GET /release                         → { running, onDisk, changelog } (the clone's templates
//                                          version at startup and now, and its parsed CHANGELOG.md)
// The `release` event carries the same body: on connect (after `projects`), and whenever the
// clone's `CHANGELOG.md` or `packages/templates/package.json` changes (two non-recursive watches,
// on the clone root and on `packages/templates/`).
// The board and docs readers are ported from the vendored `factory/serve.ts` (not imported).
// Peers (peers.ts; docs/contract/v1.md "Andon peers"): every service has a machine name (its tailnet
// host's first label, else its hostname's, sanitized), carried as `machine` on every `/projects`
// entry. A service that lists peers in `$ANDON_HOME/peers.json` (watched like the registry) is a
// hub: it follows each peer's own projects (`scope=local`, one hop) with two streams and serves them
// as `<pid>@<machine>` (also written `%40`) beside its own bare ids, on every endpoint and event:
//   GET /projects?scope=local            → only this machine's projects (only the exact value `local` opts in)
//   GET /events?scope=local              → only this machine's events (and a `machines` listing only itself)
//   GET /machines                        → { machines: [{ name, url, state, since, reason, release }] }, itself first
//   GET /projects/<pid>@<machine>/…      → forwarded to the peer on demand (a 502 naming it when it can't be read;
//                                          a down peer's board is its last one held)
// The `machines` event carries the same body: on connect (after `release`), and on every change.
import { createHash } from 'node:crypto';
import { watch } from 'node:fs';
import type { FSWatcher } from 'node:fs';
import { lstat, mkdir, readFile, readdir, realpath, stat } from 'node:fs/promises';
import { hostname } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { buildBacklog, isBacklogSlug, isEpicSlug, isMachineName, machineName, parseConfig, parsePlan, readPeers, readRegistry } from '@factory/contract';
import type { Backlog, Config } from '@factory/contract';
import { EMPTY_ARCHIVE, archiveTip, gitCommonDir, projectArchivedEpic, readArchive, spawnGit } from './archive';
import type { ArchiveCache, GitRunner } from './archive';
import { SOURCE_VERSION_FILE, readInstalled, readRelease, readTemplatesVersion, releaseState } from './release';
import type { ProjectRelease, ReleaseInfo } from './release';
import { readRepositories, sameRepositories } from './repositories';
import type { Repository } from './repositories';
import { MAX_DELAY_MS, nextSettle, partition, summarize } from './settled';
import { createFollower, isPid } from './peers';
import type { Follower, Form, MachineEntry, ReconnectTimers, Transport } from './peers';
import type { SettledSummary } from './settled';

export type { GitRunner } from './archive';
export type { MachineEntry, MachineState, ReconnectTimers, Transport } from './peers';
export type { ParsedRemote, Repository } from './repositories';
export type { ChangelogEntry, ChangelogRelease, ProjectRelease, ReleaseInfo, ReleaseState } from './release';

export interface ServiceOptions {
  port: number; // 0 picks a free port
  registryPath: string; // `$ANDON_HOME/projects.json`
  debounceMs?: number; // the burst window before one `board` event per project (default 50)
  log?: (line: string) => void; // diagnostics (default: stderr)
  uiDir?: string; // the Andon UI build (`apps/andon/dist`), served at `/`; absent or unbuilt: `/` is a 404
  git?: GitRunner; // how git is run to read `factory/archive` (default: spawned without a shell)
  settleTimers?: SettleTimers; // how the per-project settle timers are set and cleared (default: setTimeout)
  cloneRoot?: string; // the factory clone the service runs from: its release and CHANGELOG.md; absent: `running`/`onDisk` null, `changelog` []
  versionFile?: string; // the file under `cloneRoot` whose `version` is the release (default `packages/templates/package.json`; the release bundle's is `package.json`)
  tailnetHost?: string; // this machine's MagicDNS name (`ANDON_TAILNET_HOST`), published by `tailscale serve`: the guard also accepts exactly it
  machine?: string; // this machine's name (default: derived from `tailnetHost`, else the OS hostname; `machineName`)
  peersPath?: string; // `$ANDON_HOME/peers.json`, the peers this service follows; absent: none
  transport?: Transport; // how peers are reached (default: fetch); every request is `redirect: 'manual'`
  reconnectTimers?: ReconnectTimers; // how the peer reconnect timers are set and cleared (default: setTimeout)
}

/** Sets and clears the one-shot settle timers (injectable so a test can see what is pending). */
export interface SettleTimers {
  set: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clear: (t: ReturnType<typeof setTimeout>) => void;
}

export interface Service {
  url: string;
  stop: () => Promise<void>;
}

export interface ProjectInfo {
  id: string; // first 12 hex characters of sha256(root)
  name: string; // config.json's `name` when the config is valid and sets it, else basename(root)
  root: string; // absolute repo root
  release: ProjectRelease; // its managed.json `version`, and its state against the running release
  machine: string; // the machine name of the service it is on
  repositories: Repository[]; // its fetch remotes that parse, sorted by remote name ([] when none, or not a git repo)
}

type Job = Record<string, unknown>;

interface Project {
  info: ProjectInfo;
  factory: string; // <root>/factory
  remotesDue: boolean; // its repositories are read at the next announce (startup, or a config.json or managed.json change)
  lastGood: Map<string, Job>; // per job id: the last job.json that parsed
  lastGoodEpic: Map<string, Job>; // per epic slug: the last epic.json that parsed
  factoryWatcher: FSWatcher | null;
  jobsWatcher: FSWatcher | null;
  epicsWatcher: FSWatcher | null; // `factory/epics/` (plan files), non-recursive
  briefsWatcher: FSWatcher | null; // `factory/briefs/` (brief files), non-recursive
  timer: ReturnType<typeof setTimeout> | null;
  pendingBoard: boolean; // the burst under `timer` touched the board
  pendingBacklog: boolean; // the burst under `timer` touched backlog.md, a brief, or a plan
  settleTimer: ReturnType<typeof setTimeout> | null; // armed only while a narrow `/events` client is connected
  settleDue: number; // when the settle timer's job crosses the line (ms since the epoch)
  closed: boolean;
  archive: ArchiveCache; // `factory/archive` as last read, keyed by its tip
  archiveDirty: boolean; // the archive ref may have moved since it was read
  archiveTask: Promise<void>; // the archive's setup or latest refresh; readers wait on it
  refs: { common: FSWatcher | null; heads: FSWatcher | null; factory: FSWatcher | null }; // the archive ref watches, in the git common dir
  log: (line: string) => void; // the service's diagnostics
  epicFailures: Set<string>; // `<tip> <slug>`: archived epics already logged as unprojectable at that tip
}

export const HOSTNAME = '127.0.0.1';
const DNS_LABEL = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
const DNS_NAME = new RegExp(`^(?=.{1,253}$)${DNS_LABEL}(?:\\.${DNS_LABEL})+$`);

/** A tailnet host the guard may accept: a lowercase DNS name of two or more labels, with no port,
 *  scheme, path, whitespace, or trailing dot (e.g. `studio.manticore-hue.ts.net`). */
export const isTailnetHost = (name: string): boolean => DNS_NAME.test(name);
const JOB_ID = /^\d{3}-[a-z0-9-]+$/;
const BRIEF = /^factory\/briefs\/[\w.-]+\.md$/;

/** A project's id: the first 12 hex characters of the SHA-256 of its absolute root. */
export const projectId = (root: string): string => createHash('sha256').update(root).digest('hex').slice(0, 12);

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e)).split('\n')[0] ?? '';
const isRecord = (v: unknown): v is Job => typeof v === 'object' && v !== null && !Array.isArray(v);

async function entries(dir: string) {
  return readdir(dir, { withFileTypes: true }).catch(() => []);
}

// A job.json read mid-write (or not yet written) keeps the job's last good state, so its card
// never drops out of the board. Unknown fields are kept as is (readers are tolerant).
async function readJob(p: Project, id: string): Promise<Job | undefined> {
  try {
    const job: unknown = JSON.parse(await readFile(join(p.factory, 'jobs', id, 'job.json'), 'utf8'));
    if (isRecord(job)) p.lastGood.set(id, { ...job });
  } catch {
    // missing or mid-write: fall back to the last good read
  }
  return p.lastGood.get(id);
}

// The same for an epic's epic.json, under `jobs/epics/<slug>/` (the slug is already checked).
async function readEpic(p: Project, slug: string): Promise<Job | undefined> {
  try {
    const epic: unknown = JSON.parse(await readFile(join(p.factory, 'jobs', 'epics', slug, 'epic.json'), 'utf8'));
    if (isRecord(epic)) p.lastGoodEpic.set(slug, { ...epic });
  } catch {
    // missing or mid-write: fall back to the last good read
  }
  return p.lastGoodEpic.get(slug);
}

// Read per request, parsed strictly, so an edit to config.json shows up on the next read.
async function readConfig(p: Project): Promise<Config> {
  return parseConfig(JSON.parse(await readFile(join(p.factory, 'config.json'), 'utf8')));
}

// The project's display name: the config's `name` when config.json is valid and sets one, else
// the root's basename (no factory/, no config.json, unreadable, or invalid).
async function resolveName(p: Project): Promise<string> {
  try {
    return (await readConfig(p)).name ?? basename(p.info.root);
  } catch {
    return basename(p.info.root);
  }
}

const bySlugOrId = <T extends { id: string }>(a: T, b: T): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// Local jobs, then the archived jobs that have no local dir, sorted by id together; and every
// epic, local (its epic.json as stored) or archived-only (re-projected over those jobs), by slug.
async function board(p: Project): Promise<Board> {
  const config = await readConfig(p);
  await p.archiveTask;
  const ids = (await entries(join(p.factory, 'jobs')))
    .filter((d) => d.isDirectory() && JOB_ID.test(d.name))
    .map((d) => d.name);
  const local = new Set(ids);
  const read = await Promise.all(ids.map(async (id) => ({ id, job: await readJob(p, id) })));
  for (const [id, a] of p.archive.jobs) if (!local.has(id)) read.push({ id, job: { ...a.job } });
  read.sort(bySlugOrId);
  const jobs = read.map((r) => r.job).filter((j) => j !== undefined);

  const slugs = (await entries(join(p.factory, 'jobs', 'epics')))
    .filter((d) => d.isDirectory() && isEpicSlug(d.name))
    .map((d) => d.name);
  const localEpics = new Set(slugs);
  const epicRead = await Promise.all(slugs.map(async (id) => ({ id, epic: await readEpic(p, id) })));
  for (const [slug, a] of p.archive.epics) {
    if (localEpics.has(slug)) continue;
    try {
      epicRead.push({ id: slug, epic: projectArchivedEpic(a, jobs) });
    } catch (e) {
      // Logged once per archive tip, not on every board build.
      const key = `${p.archive.tip ?? ''} ${slug}`;
      if (!p.epicFailures.has(key)) {
        p.epicFailures.add(key);
        p.log(`andon: ${p.info.root}: factory/archive epics/${slug}: ${message(e)}; left out`);
      }
    }
  }
  epicRead.sort(bySlugOrId);
  const epics = new Map<string, Job>();
  for (const r of epicRead) if (r.epic !== undefined) epics.set(r.id, r.epic);
  return { jobs, config, epics };
}

// `epics` holds every epic the project has, settled or not; the payloads below split it.
type Board = { jobs: Job[]; config: Config; epics: Map<string, Job> };

// The plain form of a board: every job, its config, and the on-board (unsettled) epics, by the
// system clock.
function plain(b: Board, now: number): { jobs: Job[]; config: Config; epics: Job[] } {
  const { unsettledEpics } = partition([], b.epics, b.config.dashboard.settleAfterHours, now);
  return { jobs: b.jobs, config: b.config, epics: unsettledEpics };
}

// The narrow form of a board: its unsettled jobs, its config, the settled summary, the
// on-board epics, by the system clock, and the backlog's counts.
function narrow(b: Board, now: number, backlog: BacklogCounts): { jobs: Job[]; config: Config; settled: SettledSummary; epics: Job[]; backlog: BacklogCounts } {
  const { unsettled, settled, unsettledEpics, settledEpics } = partition(b.jobs, b.epics, b.config.dashboard.settleAfterHours, now);
  return { jobs: unsettled, config: b.config, settled: summarize(settled, settledEpics), epics: unsettledEpics, backlog };
}

type BacklogCounts = { queued: number; exploring: number };

// The settled side: the settled jobs and epics.
function settledOf(b: Board, now: number): { jobs: Job[]; epics: Job[] } {
  const { settled, settledEpics } = partition(b.jobs, b.epics, b.config.dashboard.settleAfterHours, now);
  return { jobs: settled, epics: settledEpics };
}

// The text of `rel` (relative to factory/) when it is a regular file, not a symlink, that resolves
// inside the project's factory/; null otherwise (missing, a symlink, a directory, or outside).
async function readInside(p: Project, rel: string): Promise<string | null> {
  const path = join(p.factory, rel);
  try {
    if (!(await lstat(path)).isFile()) return null;
    const [root, real] = await Promise.all([realpath(p.factory), realpath(path)]);
    if (!real.startsWith(root + sep)) return null;
    return await readFile(real, 'utf8');
  } catch {
    return null;
  }
}

// The `.md` files of `factory/<dir>/` named by a slug, as regular files inside `factory/`, by slug.
async function readDocs(p: Project, dir: 'briefs' | 'epics'): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const d of await entries(join(p.factory, dir))) {
    if (!d.isFile() || !d.name.endsWith('.md')) continue;
    const slug = d.name.slice(0, -'.md'.length);
    if (!isBacklogSlug(slug)) continue; // checked before any path is built
    const text = await readInside(p, `${dir}/${slug}.md`);
    if (text !== null) out.set(slug, text);
  }
  return out;
}

// The project's backlog: `backlog.md`'s open lines and the draft briefs and plans (the shared
// parser in `@factory/contract`). Read per request from fixed paths only; a missing or unreadable
// file is no file, never an error. Only `{ queued, exploring }`: the parser's orphans are the CLI's.
async function backlogOf(p: Project): Promise<Pick<Backlog, 'queued' | 'exploring'>> {
  const [backlog, briefs, plans] = await Promise.all([readInside(p, 'backlog.md'), readDocs(p, 'briefs'), readDocs(p, 'epics')]);
  const { queued, exploring } = buildBacklog({ backlog, briefs, plans });
  return { queued, exploring };
}

async function backlogCounts(p: Project): Promise<BacklogCounts> {
  const b = await backlogOf(p);
  return { queued: b.queued.length, exploring: b.exploring.length };
}

// An epic's docs: its plan (`epics/<slug>.md`, locally when that is a regular file, else the
// archived `plan.md`), then each member's brief (`briefs/<m>.md`, local regular files only) in
// plan order. Null when the slug has no plan locally or archived. `slug` is already checked.
async function epicDocs(p: Project, slug: string): Promise<{ files: Array<{ path: string; text: string }> } | null> {
  const path = `epics/${slug}.md`;
  let plan = await readInside(p, path);
  if (plan === null) {
    await p.archiveTask;
    plan = p.archive.epics.get(slug)?.plan ?? null;
  }
  if (plan === null) return null;
  const files = [{ path, text: plan }];
  // Member slugs are checked by the plan parser (the slug rule), so no path escapes `briefs/`.
  for (const m of parsePlan(plan).members) {
    const brief = `briefs/${m.slug}.md`;
    const text = await readInside(p, brief);
    if (text !== null) files.push({ path: brief, text });
  }
  return { files };
}

const num = (name: string): number => Number(name.match(/\d+/)?.[0] ?? 0);

// A job's docs in reading order, as paths inside its dir: `top` is its top-level file names,
// `rounds` maps each `round-<N>` dir to the `.md` file names in it.
function readingOrder(top: readonly string[], rounds: ReadonlyMap<string, string[]>, reviewers: readonly string[]): string[] {
  const reworks = top.filter((f) => /^rework-\d+\.md$/.test(f)).sort((a, b) => num(a) - num(b));
  const conflicts = top.filter((f) => /^conflict-\d+\.md$/.test(f)).sort((a, b) => num(a) - num(b));
  const gates = top.filter((f) => /^gate-\d+\.md$/.test(f)).sort((a, b) => num(a) - num(b));
  const paths = ['feature.md', 'spec.md', 'build.md', ...reworks, ...conflicts, ...gates, 'decision.md'].filter((f) => top.includes(f));
  const rank = (f: string): number => {
    const i = reviewers.indexOf(f.replace(/^review-|\.md$/g, ''));
    return i === -1 ? reviewers.length : i;
  };
  for (const round of [...rounds.keys()].filter((r) => /^round-\d+$/.test(r)).sort((a, b) => num(a) - num(b))) {
    const files = [...(rounds.get(round) ?? [])].filter((f) => f.endsWith('.md'));
    files.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
    paths.push(...files.map((f) => `${round}/${f}`));
  }
  return paths;
}

// The brief the job names, relative to factory/, when it exists locally as a regular file.
async function briefPath(p: Project, job: Job | undefined): Promise<string | null> {
  const brief = job?.brief;
  if (typeof brief !== 'string' || !BRIEF.test(brief)) return null;
  const rel = brief.replace(/^factory\//, '');
  const info = await lstat(join(p.factory, rel)).catch(() => null);
  return info?.isFile() === true ? rel : null;
}

// `id` is already checked against JOB_ID. Paths in `files` are relative to factory/. A local job
// dir is read from disk; with none, an archived job is served from the cache (no git per request).
async function docs(p: Project, id: string): Promise<{ files: Array<{ path: string; text: string }> }> {
  const { reviewers } = await readConfig(p);
  const dir = join(p.factory, 'jobs', id);
  const info = await lstat(dir).catch(() => null);
  if (info === null || !info.isDirectory()) {
    await p.archiveTask;
    const archived = info === null || !info.isSymbolicLink() ? p.archive.jobs.get(id) : undefined;
    if (archived === undefined) return { files: [] }; // never through a symlinked job dir
    const top: string[] = [];
    const rounds = new Map<string, string[]>();
    for (const rel of archived.files.keys()) {
      const [head, name, ...rest] = rel.split('/');
      if (head === undefined) continue;
      if (name === undefined) top.push(head);
      else if (rest.length === 0) rounds.set(head, [...(rounds.get(head) ?? []), name]);
    }
    const files = readingOrder(top, rounds, reviewers).map((rel) => ({ path: `jobs/${id}/${rel}`, text: archived.files.get(rel) ?? '' }));
    const brief = await briefPath(p, archived.job);
    if (brief !== null) files.unshift({ path: brief, text: await readFile(join(p.factory, brief), 'utf8') });
    return { files };
  }
  const top = (await entries(dir)).filter((d) => d.isFile()).map((d) => d.name);
  const rounds = new Map<string, string[]>();
  for (const d of await entries(dir)) {
    if (!d.isDirectory() || !/^round-\d+$/.test(d.name)) continue;
    rounds.set(d.name, (await entries(join(dir, d.name))).filter((f) => f.isFile()).map((f) => f.name));
  }
  const paths = readingOrder(top, rounds, reviewers).map((rel) => `jobs/${id}/${rel}`);
  const brief = await briefPath(p, await readJob(p, id));
  if (brief !== null) paths.unshift(brief);
  const files = await Promise.all(paths.map(async (path) => ({ path, text: await readFile(join(p.factory, path), 'utf8') })));
  return { files };
}

const NO_STORE = { 'cache-control': 'no-store' };
const json = (body: unknown): Response => Response.json(body, { headers: NO_STORE });
const text = (body: string, status: number): Response => new Response(body, { status, headers: NO_STORE });
const notFound = (): Response => text('Not found', 404);

/** The Content-Security-Policy sent on successful UI route responses only (docs/contract/v1.md "Andon service"). */
export const UI_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

// A file of the built UI. `/` is its index.html. The decoded path must resolve inside `uiDir`,
// before and after following symlinks, and name a regular file; anything else is a 404 (null).
async function uiFile(uiDir: string, pathname: string): Promise<Response | null> {
  let rel: string;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    return null; // malformed escape
  }
  if (rel.includes('\0')) return null;
  if (rel === '/') rel = '/index.html';
  const root = await realpath(uiDir).catch(() => null);
  if (root === null) return null; // no build
  const inside = (p: string): boolean => p.startsWith(root + sep);
  const target = resolve(root, `.${rel}`);
  if (!inside(target)) return null;
  const real = await realpath(target).catch(() => null);
  if (real === null || !inside(real)) return null; // missing, or a symlink out of the build
  if ((await stat(real).catch(() => null))?.isFile() !== true) return null;
  const file = Bun.file(real);
  return new Response(file, { headers: { ...NO_STORE, 'content-type': file.type, 'content-security-policy': UI_CSP } });
}

type Client = ReadableStreamDefaultController<Uint8Array>;
// A `/events` client: its `board` form, and whether it asked for this machine's data only (`scope=local`).
type ClientInfo = { form: Form; local: boolean };
// Who a broadcast goes to: every client, or only the `scope=local` ones or the others.
type Scope = 'every' | 'local' | 'merged';
const encoder = new TextEncoder();
const frame = (event: string, data: unknown): Uint8Array => encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

/** Starts the service on `127.0.0.1:<port>`. Throws, listening on nothing, when `tailnetHost` isn't a tailnet host. */
export async function startService(opts: ServiceOptions): Promise<Service> {
  const tailnetHost = opts.tailnetHost;
  if (tailnetHost !== undefined && !isTailnetHost(tailnetHost)) throw new Error(`andon: the tailnet host must be a lowercase DNS name, got ${JSON.stringify(tailnetHost)}`);
  const machine = opts.machine ?? machineName(tailnetHost ?? hostname());
  if (!isMachineName(machine)) throw new Error(`andon: the machine name must be lowercase letters, digits, and inner '-', got ${JSON.stringify(machine)}`);
  const startedAt = new Date().toISOString();
  const debounceMs = opts.debounceMs ?? 50;
  const log = opts.log ?? ((line: string) => console.error(line));
  const git = opts.git ?? spawnGit;
  const timers: SettleTimers = opts.settleTimers ?? { set: (fn, ms) => setTimeout(fn, ms), clear: (t) => clearTimeout(t) };
  const clients = new Map<Client, ClientInfo>();
  let projects = new Map<string, Project>();
  let stopped = false;

  // The release this service runs: the clone's templates version, read once, now.
  const versionFile = opts.versionFile ?? SOURCE_VERSION_FILE;
  const running = await readTemplatesVersion(opts.cloneRoot, versionFile);
  const resolveRelease = async (p: Project): Promise<ProjectRelease> => {
    const installed = await readInstalled(p.factory);
    return { installed, state: releaseState(installed, running) };
  };

  // Resolves every project's name and release and returns the local list. `info` holds what connected
  // clients were last sent: when a resolved name or release differs from it (or `force`, for a
  // registry change), the list is sent to every connected client as a `projects` event: the local
  // list to `scope=local` clients, the merged list (this machine's, then each peer's) to the rest.
  // `peers` (a peer's projects changed) sends the merged list to the rest even when the local list
  // is unchanged. `remotes: 'all'` re-reads every project's repositories; `'due'` only those marked
  // due. Runs one at a time, so clients always end on the latest list.
  let announcing: Promise<unknown> = Promise.resolve();
  function announce(force: boolean, peers = false, remotes: 'all' | 'due' = 'due'): Promise<ProjectInfo[]> {
    const run = announcing.then(async () => {
      const open = [...projects.values()];
      const resolveRepositories = (p: Project): Promise<Repository[] | null> => {
        if (remotes !== 'all' && !p.remotesDue) return Promise.resolve(null);
        p.remotesDue = false;
        return readRepositories(git, p.info.root);
      };
      const [names, releases, repos] = await Promise.all([Promise.all(open.map(resolveName)), Promise.all(open.map(resolveRelease)), Promise.all(open.map(resolveRepositories))]);
      let changed = force;
      const current = open.filter((p, i) => {
        const name = names[i] ?? basename(p.info.root);
        if (name !== p.info.name) {
          p.info.name = name;
          changed = true;
        }
        const release = releases[i] ?? { installed: null, state: 'unknown' };
        if (release.installed !== p.info.release.installed || release.state !== p.info.release.state) {
          p.info.release = release;
          changed = true;
        }
        const repositories = repos[i] ?? null;
        if (repositories !== null && !sameRepositories(repositories, p.info.repositories)) {
          p.info.repositories = repositories;
          changed = true;
        }
        return !p.closed;
      });
      const list = current.map((p) => ({ ...p.info, release: { ...p.info.release }, repositories: p.info.repositories.map((r) => ({ ...r })) }));
      if (changed) broadcast('projects', { projects: list }, undefined, 'local');
      if (changed || peers) broadcast('projects', { projects: merged(list) }, undefined, 'merged');
      return list;
    });
    announcing = run.catch(() => undefined);
    return run;
  }

  const hasForm = (form: Form): boolean => [...clients.values()].some((c) => c.form === form);

  // Removes a client; when it was the last narrow one, every settle timer is cleared.
  function removeClient(c: Client): void {
    if (!clients.delete(c)) return;
    if (!hasForm('narrow')) for (const p of projects.values()) clearSettle(p);
  }

  // Sends to every client, or only to those of one form, and of one scope.
  function broadcast(event: string, data: unknown, form?: Form, scope: Scope = 'every'): void {
    const bytes = frame(event, data);
    for (const [c, info] of [...clients]) {
      if (form !== undefined && info.form !== form) continue;
      if ((scope === 'local' && !info.local) || (scope === 'merged' && info.local)) continue;
      try {
        c.enqueue(bytes);
      } catch {
        removeClient(c);
      }
    }
  }

  function clearSettle(p: Project): void {
    if (p.settleTimer !== null) timers.clear(p.settleTimer);
    p.settleTimer = null;
  }

  // Re-arms the project's settle timer from a fresh build: one one-shot deadline, for its next
  // unsettled merged job, and only while a narrow client is connected. A longer delay than
  // setTimeout accepts is clamped; firing early just rebuilds and re-arms.
  function armSettle(p: Project, b: Board): void {
    clearSettle(p);
    if (p.closed || stopped || !hasForm('narrow')) return;
    const now = Date.now();
    const delay = nextSettle(b.jobs, b.epics, b.config.dashboard.settleAfterHours, now);
    if (delay === null) return;
    p.settleDue = now + delay;
    p.settleTimer = timers.set(() => {
      p.settleTimer = null;
      void settleFired(p);
    }, Math.min(delay, MAX_DELAY_MS));
  }

  // A build for arming only (a narrow client's first connect, a project opened while one is
  // connected). A bad config arms nothing: its error event comes from the config change itself.
  async function armFromBuild(p: Project): Promise<void> {
    try {
      await archiveReady(p);
      const b = await board(p);
      if (!p.closed) armSettle(p, b);
    } catch {
      clearSettle(p);
    }
  }

  // The settle timer fired: narrow clients get a fresh narrow `board` event (plain clients none),
  // unless it fired early (a clamped delay), and the timer is re-armed from the same build.
  async function settleFired(p: Project): Promise<void> {
    if (p.closed || !hasForm('narrow')) return;
    try {
      await archiveReady(p);
      const b = await board(p);
      if (p.closed) return;
      const now = Date.now();
      if (now >= p.settleDue) broadcast('board', { project: p.info.id, ...narrow(b, now, await backlogCounts(p)) }, 'narrow');
      armSettle(p, b);
    } catch {
      clearSettle(p);
    }
  }

  // Re-reads the archive tip, and the archive itself only when the tip moved. A git failure keeps
  // the last read (and is logged); a missing branch is no archived jobs, and is not an error.
  async function readArchiveOf(p: Project): Promise<void> {
    if (p.closed) return;
    try {
      const tip = await archiveTip(git, p.info.root);
      if (tip === p.archive.tip || p.closed) return;
      const next = tip === null ? EMPTY_ARCHIVE : await readArchive(git, p.info.root, tip, log);
      if (!p.closed) {
        p.archive = next;
        p.epicFailures.clear();
      }
    } catch (e) {
      if (!p.closed) log(`andon: ${p.info.root}: reading factory/archive: ${message(e)}`);
    }
  }

  // One refresh at a time per project; `board` and `docs` wait on the latest.
  function refreshArchive(p: Project): Promise<void> {
    p.archiveDirty = false;
    p.archiveTask = p.archiveTask.then(() => readArchiveOf(p));
    return p.archiveTask;
  }
  const archiveReady = (p: Project): Promise<void> => (p.archiveDirty ? refreshArchive(p) : p.archiveTask);

  // One burst's events: a `backlog` event to every client when backlog.md, a brief, or a plan
  // changed; then the board, to plain clients when the board changed and to narrow clients when
  // either did (their `backlog` counts ride the narrow board).
  async function emitBoard(p: Project, boardChanged: boolean, backlogChanged: boolean): Promise<void> {
    if (p.closed || clients.size === 0) return;
    if (backlogChanged) broadcast('backlog', { project: p.info.id });
    const toPlain = boardChanged && hasForm('plain');
    const toNarrow = hasForm('narrow');
    if (!toPlain && !toNarrow) return;
    try {
      await archiveReady(p);
      const b = await board(p);
      const counts = toNarrow ? await backlogCounts(p) : null;
      if (!p.closed) {
        // Each form is built only when a client of that form is connected.
        const now = Date.now();
        if (toPlain) broadcast('board', { project: p.info.id, ...plain(b, now) }, 'plain');
        if (counts !== null) broadcast('board', { project: p.info.id, ...narrow(b, now, counts) }, 'narrow');
        armSettle(p, b);
      }
    } catch (e) {
      clearSettle(p);
      // A backlog-only burst sends no error: the config change itself sends that.
      if (!p.closed && boardChanged) broadcast('error', { project: p.info.id, reason: `config.json: ${message(e)}` });
    }
    // A config.json edit may have changed the project's resolved name, a managed.json write its release.
    if (!p.closed) await announce(false);
  }

  // One burst per project: the first change starts the window, the rest join it, and each marks
  // what it touched (`board`, the default, or `backlog`).
  function schedule(p: Project, what: 'board' | 'backlog' | 'both' = 'board'): void {
    if (p.closed) return;
    if (what !== 'backlog') p.pendingBoard = true;
    if (what !== 'board') p.pendingBacklog = true;
    if (p.timer !== null) return;
    p.timer = setTimeout(() => {
      p.timer = null;
      const boardChanged = p.pendingBoard;
      const backlogChanged = p.pendingBacklog;
      p.pendingBoard = false;
      p.pendingBacklog = false;
      void emitBoard(p, boardChanged, backlogChanged);
    }, debounceMs);
  }

  function watchJobs(p: Project): void {
    if (p.closed || p.jobsWatcher !== null) return;
    try {
      const w = watch(join(p.factory, 'jobs'), { recursive: true }, () => schedule(p));
      w.on('error', () => {
        w.close();
        if (p.jobsWatcher === w) p.jobsWatcher = null;
      });
      p.jobsWatcher = w;
    } catch {
      // no factory/jobs/ yet: the factory/ watch attaches it when it appears
    }
  }

  // Plan files: a non-recursive watch on `factory/epics/`, attached when it appears.
  function watchEpics(p: Project): void {
    if (p.closed || p.epicsWatcher !== null) return;
    p.epicsWatcher = watchDir(join(p.factory, 'epics'), () => schedule(p, 'both'), (w) => {
      if (p.epicsWatcher === w) p.epicsWatcher = null;
    });
  }

  // Brief files: a non-recursive watch on `factory/briefs/`, attached when it appears.
  function watchBriefs(p: Project): void {
    if (p.closed || p.briefsWatcher !== null) return;
    p.briefsWatcher = watchDir(join(p.factory, 'briefs'), () => schedule(p, 'backlog'), (w) => {
      if (p.briefsWatcher === w) p.briefsWatcher = null;
    });
  }

  // The archive ref may have moved: the next `board` (event or request) re-reads the tip first.
  function refMoved(p: Project): void {
    p.archiveDirty = true;
    schedule(p);
  }

  // A non-recursive watch on `dir`, calling `on` with each changed entry's name (null: unknown).
  // A missing dir is no watch (null).
  function watchDir(dir: string, on: (name: string | null) => void, drop: (w: FSWatcher) => void): FSWatcher | null {
    try {
      const w = watch(dir, (_event, name) => on(name));
      w.on('error', () => {
        w.close();
        drop(w);
      });
      return w;
    } catch {
      return null;
    }
  }

  // `refs/heads/factory/` holds the loose archive ref (and job branches, whose moves re-read only
  // the tip). It is re-attached whenever `refs/heads/` sees `factory` appear or be replaced.
  function watchFactoryRefs(p: Project, common: string): void {
    if (p.closed) return;
    p.refs.factory?.close();
    p.refs.factory = watchDir(join(common, 'refs', 'heads', 'factory'), () => refMoved(p), (w) => {
      if (p.refs.factory === w) p.refs.factory = null;
    });
  }

  function watchRefs(p: Project, common: string): void {
    p.refs.common = watchDir(common, (name) => {
      if (name === null || name === 'packed-refs') refMoved(p);
    }, (w) => {
      if (p.refs.common === w) p.refs.common = null;
    });
    p.refs.heads = watchDir(join(common, 'refs', 'heads'), (name) => {
      if (name !== null && name !== 'factory') return;
      watchFactoryRefs(p, common);
      refMoved(p);
    }, (w) => {
      if (p.refs.heads === w) p.refs.heads = null;
    });
    watchFactoryRefs(p, common);
  }

  // Finds the git common dir once, starts the ref watches, then reads the archive. Not a git repo
  // (or no git): no archive, no watches, and nothing logged.
  async function openArchive(p: Project): Promise<void> {
    const common = await gitCommonDir(git, p.info.root);
    if (common === null || p.closed) return;
    watchRefs(p, common);
    await readArchiveOf(p);
  }

  function openProject(root: string): Project {
    const p: Project = {
      info: { id: projectId(root), name: basename(root), root, release: { installed: null, state: 'unknown' }, machine, repositories: [] },
      factory: join(root, 'factory'),
      remotesDue: true,
      lastGood: new Map(),
      lastGoodEpic: new Map(),
      factoryWatcher: null,
      jobsWatcher: null,
      epicsWatcher: null,
      briefsWatcher: null,
      timer: null,
      pendingBoard: false,
      pendingBacklog: false,
      settleTimer: null,
      settleDue: 0,
      closed: false,
      archive: EMPTY_ARCHIVE,
      archiveDirty: false,
      archiveTask: Promise.resolve(),
      refs: { common: null, heads: null, factory: null },
      log,
      epicFailures: new Set(),
    };
    p.archiveTask = openArchive(p);
    try {
      // Non-recursive: sees config.json, managed.json, backlog.md, and jobs/, epics/, and briefs/
      // appearing, never anything inside .worktrees/ or .lock/. Dot-named entries (those two, and
      // temp files) are ignored.
      const w = watch(p.factory, (_event, filename) => {
        if (filename !== null && filename.startsWith('.')) return;
        if (filename === 'config.json' || filename === 'managed.json') p.remotesDue = true;
        if (filename === null || filename === 'jobs') watchJobs(p);
        if (filename === null || filename === 'epics') watchEpics(p);
        if (filename === null || filename === 'briefs') watchBriefs(p);
        if (filename === 'backlog.md' || filename === 'briefs') schedule(p, 'backlog');
        else if (filename === null || filename === 'epics') schedule(p, 'both');
        else schedule(p);
      });
      w.on('error', () => {
        w.close();
        if (p.factoryWatcher === w) p.factoryWatcher = null;
      });
      p.factoryWatcher = w;
    } catch {
      // no factory/: the project is still listed, just not watched
    }
    watchJobs(p);
    watchEpics(p);
    watchBriefs(p);
    return p;
  }

  function closeProject(p: Project): void {
    p.closed = true;
    p.factoryWatcher?.close();
    p.jobsWatcher?.close();
    p.epicsWatcher?.close();
    p.briefsWatcher?.close();
    p.factoryWatcher = null;
    p.jobsWatcher = null;
    p.epicsWatcher = null;
    p.briefsWatcher = null;
    for (const w of [p.refs.common, p.refs.heads, p.refs.factory]) w?.close();
    p.refs = { common: null, heads: null, factory: null };
    if (p.timer !== null) clearTimeout(p.timer);
    p.timer = null;
    clearSettle(p);
  }

  // Re-reads the registry. An unreadable or invalid registry keeps the current list.
  async function loadRegistry(): Promise<void> {
    if (stopped) return;
    let roots: string[];
    try {
      roots = (await readRegistry(opts.registryPath)).projects.map((p) => p.root);
    } catch (e) {
      log(`andon: ${opts.registryPath}: ${message(e)}`);
      return;
    }
    if (stopped) return;
    const before = [...projects.keys()].join(',');
    const next = new Map<string, Project>();
    const opened: Project[] = [];
    for (const root of roots) {
      const id = projectId(root);
      const known = projects.get(id);
      if (known !== undefined) next.set(id, known);
      else {
        const p = openProject(root);
        opened.push(p);
        next.set(id, p);
      }
    }
    for (const [id, p] of projects) if (!next.has(id)) closeProject(p);
    projects = next;
    // A project opened while a narrow client is connected gets its settle timer now.
    if (hasForm('narrow')) for (const p of opened) void armFromBuild(p);
    if ([...projects.keys()].join(',') !== before) await announce(true, false, 'all');
  }

  let reloading: Promise<void> = Promise.resolve();
  let registryTimer: ReturnType<typeof setTimeout> | null = null;
  const reload = (): Promise<void> => {
    reloading = reloading.then(loadRegistry);
    return reloading;
  };
  function scheduleRegistry(): void {
    if (stopped || registryTimer !== null) return;
    registryTimer = setTimeout(() => {
      registryTimer = null;
      void reload();
    }, debounceMs);
  }

  // ---- peers (peers.ts) ----

  const reconnectTimers: ReconnectTimers = opts.reconnectTimers ?? { set: (fn, ms) => setTimeout(fn, ms), clear: (t) => clearTimeout(t) };
  const transport: Transport = opts.transport ?? ((u, init) => fetch(u, init));
  let followers: Follower[] = [];

  // This machine's projects, then each merged peer's, in peers.json order.
  const merged = (local: ProjectInfo[]): unknown[] => [...local, ...followers.flatMap((f) => f.projects())];

  let boundPort = 0;
  const ownEntry = (): MachineEntry => ({
    name: machine,
    url: tailnetHost === undefined ? `http://${HOSTNAME}:${boundPort}` : `https://${tailnetHost}:${boundPort}`,
    state: 'live',
    since: startedAt,
    reason: null,
    release: running,
  });
  const machinesBody = (): { machines: MachineEntry[] } => ({ machines: [ownEntry(), ...followers.map((f) => f.entry())] });

  // A follower's machine entry changed: every merged client gets a fresh `machines` event (sent
  // after the current tick, so one change of several fields is one event).
  let machinesQueued = false;
  function machinesChanged(): void {
    if (stopped || machinesQueued) return;
    machinesQueued = true;
    queueMicrotask(() => {
      machinesQueued = false;
      if (!stopped) broadcast('machines', machinesBody(), undefined, 'merged');
    });
  }

  // A peer's name is refused when it is this machine's, or an earlier listed peer's (one not in
  // error); a later peer that has it is put in error instead.
  function claim(f: Follower, name: string): string | null {
    if (name === machine) return `${f.url} reports this hub's own machine name ${name}`;
    const i = followers.indexOf(f);
    for (const [j, g] of followers.entries()) {
      if (g === f || g.entry().state === 'error' || g.name() !== name || !g.merged()) continue;
      if (j < i) return `${f.url} reports the name ${name}, already the name of ${g.url}`;
      g.clash(`${g.url} reports the name ${name}, already the name of ${f.url}`);
    }
    return null;
  }

  function follow(url: string): Follower {
    return createFollower({
      url,
      transport,
      timers: reconnectTimers,
      hooks: {
        changed: machinesChanged,
        projects: () => {
          if (!stopped) void announce(false, true);
        },
        event: (form, event, data) => {
          if (!stopped) broadcast(event, data, form, 'merged');
        },
        claim,
        log,
      },
    });
  }

  // Re-reads peers.json. An unreadable or invalid file keeps the current peers (one line logged).
  // A change applies with no restart: new peers are followed, removed ones dropped, and every
  // merged client gets fresh `machines` and `projects` events.
  async function loadPeers(): Promise<void> {
    if (stopped || opts.peersPath === undefined) return;
    let urls: string[];
    try {
      urls = (await readPeers(opts.peersPath)).peers.map((p) => p.url);
    } catch (e) {
      log(`andon: ${opts.peersPath}: ${message(e)}; keeping the current peers`);
      return;
    }
    if (stopped) return;
    const before = followers.map((f) => f.url).join(',');
    if (urls.join(',') === before) return;
    const known = new Map(followers.map((f) => [f.url, f]));
    const next = urls.map((u) => known.get(u) ?? follow(u));
    for (const f of followers) if (!urls.includes(f.url)) f.stop();
    const fresh = next.filter((f) => !known.has(f.url));
    followers = next;
    // A peer in error for a name clash may be clear now (the other one left, or moved).
    for (const f of next) if (f.clashed()) f.restart();
    for (const f of fresh) f.start();
    broadcast('machines', machinesBody(), undefined, 'merged');
    await announce(false, true);
  }

  let peersLoading: Promise<void> = Promise.resolve();
  let peersTimer: ReturnType<typeof setTimeout> | null = null;
  const reloadPeers = (): Promise<void> => {
    peersLoading = peersLoading.then(loadPeers);
    return peersLoading;
  };
  function schedulePeers(): void {
    if (stopped || opts.peersPath === undefined || peersTimer !== null) return;
    peersTimer = setTimeout(() => {
      peersTimer = null;
      void reloadPeers();
    }, debounceMs);
  }

  // A forwarded read's target: a local project, or a peer's (`<pid>@<machine>`, `@` also written
  // `%40`); null (a 404, with no request sent) for an unknown local id, a part before `@` that isn't
  // 12 lowercase hex, a second `@`, or a machine that isn't a listed peer's (in error: unknown).
  type Target = { kind: 'local'; p: Project } | { kind: 'peer'; f: Follower; pid: string };
  function target(raw: string): Target | null {
    const id = raw.replace(/%40/gi, '@');
    const at = id.indexOf('@');
    if (at === -1) {
      const p = projects.get(id);
      return p === undefined ? null : { kind: 'local', p };
    }
    const pid = id.slice(0, at);
    const name = id.slice(at + 1);
    if (!isPid(pid) || name === '' || name.includes('@')) return null;
    const f = followers.find((g) => g.entry().state !== 'error' && g.name() === name);
    return f === undefined ? null : { kind: 'peer', f, pid };
  }

  // A peer project's board: forwarded while the peer is live; else the last board of the asked
  // form the hub holds, or a 502 naming the machine.
  async function peerBoard(f: Follower, pid: string, search: string, form: Form): Promise<Response> {
    if (f.entry().state === 'live') return f.forward(`/projects/${pid}/board`, search, form);
    const held = f.board(pid, form);
    if (held !== undefined) return json(held);
    return text(`${f.name()} is ${f.entry().state}, and the hub holds no board for ${pid}@${f.name()}`, 502);
  }

  // Watch the registry's directory (the file itself is replaced by rename on every write), and the
  // peers file's the same way (one watch when they share a directory, as they do by default).
  const registryDir = dirname(opts.registryPath);
  const peersDir = opts.peersPath === undefined ? null : dirname(opts.peersPath);
  const homeWatchers: FSWatcher[] = [];
  function watchHome(dir: string, on: () => void): void {
    try {
      const w = watch(dir, () => on());
      w.on('error', (e) => log(`andon: watching ${dir}: ${message(e)}`));
      homeWatchers.push(w);
    } catch (e) {
      log(`andon: cannot watch ${dir}: ${message(e)}`);
    }
  }
  const made = async (dir: string): Promise<boolean> =>
    mkdir(dir, { recursive: true }).then(
      () => true,
      (e: unknown) => {
        log(`andon: cannot watch ${dir}: ${message(e)}`);
        return false;
      },
    );
  if (await made(registryDir)) {
    watchHome(registryDir, () => {
      scheduleRegistry();
      if (peersDir === registryDir) schedulePeers();
    });
  }
  if (peersDir !== null && peersDir !== registryDir && (await made(peersDir))) watchHome(peersDir, schedulePeers);
  await reload();

  // The clone's release files: `CHANGELOG.md` in its root and the version file (`package.json` in
  // `packages/templates/`, or the bundle's root), each a non-recursive watch, debounced to one
  // `release` event per burst.
  let releaseTimer: ReturnType<typeof setTimeout> | null = null;
  const releaseBody = (): Promise<ReleaseInfo> => readRelease(opts.cloneRoot, running, versionFile);
  async function emitRelease(): Promise<void> {
    if (stopped || clients.size === 0) return;
    const body = await releaseBody();
    if (!stopped) broadcast('release', body);
  }
  function scheduleRelease(): void {
    if (stopped || releaseTimer !== null) return;
    releaseTimer = setTimeout(() => {
      releaseTimer = null;
      void emitRelease();
    }, debounceMs);
  }
  const cloneWatchers = new Set<FSWatcher>();
  function watchClone(dir: string, files: readonly string[]): void {
    const w = watchDir(dir, (name) => {
      if (name === null || files.includes(name)) scheduleRelease();
    }, (dropped) => cloneWatchers.delete(dropped));
    if (w !== null) cloneWatchers.add(w);
  }
  if (opts.cloneRoot !== undefined) {
    // One watch per directory: the bundle's version file sits in the root beside `CHANGELOG.md`.
    const root = resolve(opts.cloneRoot);
    const versionAt = resolve(root, versionFile);
    if (dirname(versionAt) === root) watchClone(root, ['CHANGELOG.md', basename(versionAt)]);
    else {
      watchClone(root, ['CHANGELOG.md']);
      watchClone(dirname(versionAt), [basename(versionAt)]);
    }
  }

  // The connecting client gets the freshly resolved list (any change is first sent to the others),
  // merged with the peers' unless it asked for `scope=local`. Then it gets the `release` event, and
  // the `machines` event (a `scope=local` client's lists only this machine).
  async function events(req: Request, form: Form, local: boolean): Promise<Response> {
    const own = await announce(false, false, 'all');
    const list = local ? own : merged(own);
    const release = await releaseBody();
    const machinesNow = local ? { machines: [ownEntry()] } : machinesBody();
    let self: Client | null = null;
    const drop = (): void => {
      if (self === null) return;
      removeClient(self);
      try {
        self.close();
      } catch {
        // already closed
      }
    };
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        self = c;
        const first = form === 'narrow' && !hasForm('narrow');
        clients.set(c, { form, local });
        c.enqueue(frame('projects', { projects: list }));
        c.enqueue(frame('release', release));
        c.enqueue(frame('machines', machinesNow));
        // The first narrow client arms every project's settle timer (later ones find them armed).
        if (first) for (const p of projects.values()) void armFromBuild(p);
      },
      cancel() {
        if (self !== null) removeClient(self);
      },
    });
    req.signal.addEventListener('abort', drop);
    return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' } });
  }

  // DNS-rebinding guard: loopback binding alone does not stop a page whose hostname resolves to
  // 127.0.0.1, so the Host must name this service, and an Origin, when sent, must be this service's.
  // With a tailnet host, `tailscale serve` (HTTPS on the same port) passes the client's Host
  // through: exactly `<name>:<port>` is also this service, and `https://<name>:<port>` its Origin.
  function trusted(req: Request): boolean {
    const loopback = [`127.0.0.1:${boundPort}`, `localhost:${boundPort}`];
    const tailnet = tailnetHost === undefined ? [] : [`${tailnetHost}:${boundPort}`];
    const host = req.headers.get('host')?.toLowerCase();
    if (host === undefined || !(loopback.includes(host) || tailnet.includes(host))) return false;
    const origin = req.headers.get('origin')?.toLowerCase();
    if (origin === undefined) return true;
    return loopback.some((h) => origin === `http://${h}`) || tailnet.some((h) => origin === `https://${h}`);
  }

  async function handle(req: Request): Promise<Response> {
    if (!trusted(req)) return text('Forbidden', 403);
    if (req.method !== 'GET') return text('Method not allowed', 405);
    const url = new URL(req.url);
    const { pathname } = url;
    // Only the exact value `summary` opts in; no parameter, or any other value, is the plain form.
    const summary = url.searchParams.get('settled') === 'summary';
    // Likewise only the exact value `local` narrows `/projects` and `/events` to this machine.
    const local = url.searchParams.get('scope') === 'local';
    if (pathname === '/projects') {
      const own = await announce(false, false, 'all');
      return json({ projects: local ? own : merged(own) });
    }
    if (pathname === '/events') return events(req, summary ? 'narrow' : 'plain', local);
    if (pathname === '/release') return json(await releaseBody());
    if (pathname === '/machines') return json(machinesBody());

    const b = pathname.match(/^\/projects\/([^/]+)\/(board|settled)$/);
    if (b !== null) {
      const t = target(b[1] ?? '');
      if (t === null) return notFound();
      if (t.kind === 'peer') return b[2] === 'board' ? peerBoard(t.f, t.pid, url.search, summary ? 'narrow' : 'plain') : t.f.forward(`/projects/${t.pid}/settled`, url.search);
      const p = t.p;
      try {
        await archiveReady(p);
        const full = await board(p);
        const now = Date.now();
        if (b[2] === 'settled') return json(settledOf(full, now));
        return json(summary ? narrow(full, now, await backlogCounts(p)) : plain(full, now));
      } catch (e) {
        return text(`config.json: ${message(e)}`, 500);
      }
    }

    const d = pathname.match(/^\/projects\/([^/]+)\/jobs\/([^/]+)\/docs$/);
    if (d !== null) {
      const t = target(d[1] ?? '');
      const id = d[2] ?? '';
      if (t === null || !JOB_ID.test(id)) return notFound(); // checked before any path is built, or any request sent
      if (t.kind === 'peer') return t.f.forward(`/projects/${t.pid}/jobs/${id}/docs`, url.search);
      const p = t.p;
      try {
        await archiveReady(p);
        return json(await docs(p, id));
      } catch (e) {
        return text(`config.json: ${message(e)}`, 500);
      }
    }

    const e = pathname.match(/^\/projects\/([^/]+)\/epics\/([^/]+)\/docs$/);
    if (e !== null) {
      const t = target(e[1] ?? '');
      const slug = e[2] ?? '';
      if (t === null || !isEpicSlug(slug)) return notFound(); // checked before any path is built, or any request sent
      if (t.kind === 'peer') return t.f.forward(`/projects/${t.pid}/epics/${slug}/docs`, url.search);
      const p = t.p;
      try {
        await archiveReady(p);
        const docs = await epicDocs(p, slug);
        return docs === null ? notFound() : json(docs);
      } catch (e) {
        return text(`epic docs: ${message(e)}`, 500);
      }
    }

    const bl = pathname.match(/^\/projects\/([^/]+)\/backlog$/);
    if (bl !== null) {
      const t = target(bl[1] ?? '');
      if (t === null) return notFound();
      if (t.kind === 'peer') return t.f.forward(`/projects/${t.pid}/backlog`, url.search);
      return json(await backlogOf(t.p));
    }

    // A brief's or plan's text. The slug is checked (on the raw path, never decoded) before any
    // path is built, and the file is read only as a regular file inside factory/.
    const f = pathname.match(/^\/projects\/([^/]+)\/(briefs|plans)\/([^/]+)$/);
    if (f !== null) {
      const t = target(f[1] ?? '');
      const slug = f[3] ?? '';
      if (t === null || !isBacklogSlug(slug)) return notFound();
      if (t.kind === 'peer') return t.f.forward(`/projects/${t.pid}/${f[2] ?? ''}/${slug}`, url.search);
      const p = t.p;
      const path = `${f[2] === 'briefs' ? 'briefs' : 'epics'}/${slug}.md`;
      const body = await readInside(p, path);
      return body === null ? notFound() : json({ path, text: body });
    }
    if (opts.uiDir !== undefined) return (await uiFile(opts.uiDir, pathname)) ?? notFound();
    return notFound();
  }

  const server = Bun.serve({
    hostname: HOSTNAME,
    port: opts.port,
    idleTimeout: 0, // an event stream stays open with no traffic
    fetch: handle,
  });
  boundPort = server.port ?? 0;
  await reloadPeers();

  return {
    url: `http://${HOSTNAME}:${server.port}`,
    async stop() {
      stopped = true;
      if (registryTimer !== null) clearTimeout(registryTimer);
      if (peersTimer !== null) clearTimeout(peersTimer);
      for (const w of homeWatchers) w.close();
      for (const f of followers) f.stop();
      if (releaseTimer !== null) clearTimeout(releaseTimer);
      for (const w of cloneWatchers) w.close();
      cloneWatchers.clear();
      const open = [...projects.values()];
      for (const p of open) closeProject(p);
      await Promise.all(open.map((p) => p.archiveTask)); // no git process outlives the service
      for (const c of clients.keys()) {
        try {
          c.close();
        } catch {
          // already closed
        }
      }
      clients.clear();
      await server.stop(true);
    },
  };
}
