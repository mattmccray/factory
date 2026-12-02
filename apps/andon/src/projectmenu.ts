// A project's right-click menu in the Mac app: New Exploration…, Run Next, a separator, Copy Project
// Path, Reveal in Finder, Open on <provider>, a separator, and Open in ▸ VS Code, T3 Code, Ghostty. New Exploration… and
// Run Next only ask the main window's page to act (the `startwork` event, appmenu.ts): the page opens
// its New exploration sheet, or runs its Backlog sheet's Run next, which goes through `startWork`. The page asks for a project's menu by its id alone (the one
// custom backend method, PROJECT_MENU_METHOD); everything else lives here, runtime-neutral: the item
// list and its ids, which apps are grayed out, where `t3` is looked for, each Open in app's bundle id
// and fallback `.app` locations and which item gets which icon, what a clicked item does (built only
// from the root the backend's own `/projects` feed holds), and the failure text. backend.ts sets the
// menu, checks the apps, finds their icons, and runs the actions.
// A remote project (`<pid>@<machine>`, state.ts `machineOf`) gets the same items in the same order,
// but its root is a path on its own machine, not on this Mac: Reveal in Finder and Open in's three
// apps are grayed out (the submenu labeled "Open in (on <machine>)"), and `resolveAction` refuses
// them, so no item id, stale or forged, reveals or spawns anything with that root. New
// Exploration…, Run Next, and Copy Project Path work as for a local project.
// Open on <provider> (088) opens the project's repository page in the default browser. It uses no
// path, so it works the same for a remote project: the URL is built only from the project's listed
// `repositories` (a fixed list of known hosts, an owner and a name that pass state.ts `isPart`,
// always `https://`), picking the first github.com remote by remote name, else the first usable one
// by remote name. With none, the item is a grayed-out "Open Repository". A click looks the project
// up again and builds the URL again from its listed repositories.
import { startWorkPayload } from './appmenu';
import type { StartWorkPush } from './appmenu';
import { isPart, isRecord, isRemote } from './state';
import type { AppRepository } from './state';

/** The one custom backend method the page may call (tinyjs.json's `api` gate names it). */
export const PROJECT_MENU_METHOD = 'projectMenu';

/** What an item does. */
export type ProjectItem = 'explore' | 'next' | 'copy' | 'reveal' | 'repo' | 'vscode' | 't3' | 'ghostty';
const ITEMS: readonly ProjectItem[] = ['explore', 'next', 'copy', 'reveal', 'repo', 'vscode', 't3', 'ghostty'];
const isProjectItem = (v: string): v is ProjectItem => ITEMS.some((i) => i === v);

/** The prefix of every project menu item id: `project-menu:<item>:<project id>`. */
export const ITEM_PREFIX = 'project-menu';
/** The Open in submenu's id (it is never clicked itself). */
export const OPEN_IN_ID = `${ITEM_PREFIX}:open-in`;

/** The apps' names, as `open -a` knows them. */
export const VSCODE_APP = 'Visual Studio Code';
export const GHOSTTY_APP = 'Ghostty';

/** A project the menu can act on: listed in the backend's `/projects` feed. */
export interface MenuProject {
  id: string;
  name: string;
  root: string | null;
  /** The machine of a remote project; null for a local one (state.ts `AppProject.machine`). */
  machine: string | null;
  /** The name of the machine it is on, for toasts (state.ts `AppProject.machineName`). */
  machineName: string | null;
  /** Its repositories, as its service listed them (state.ts `AppProject.repositories`). */
  repositories: readonly AppRepository[];
}

/** Which apps exist, checked when the menu is built: VS Code and Ghostty installed, and the `t3` found (or null). */
export interface Availability {
  vscode: boolean;
  ghostty: boolean;
  t3: string | null;
}

/** One item of the context menu, in the shape Tiny's `menu.setContext` takes. */
export interface ContextItem {
  id?: string;
  label?: string;
  enabled?: boolean;
  /** A checkmark (the Ribbon menu's choices). */
  checked?: boolean;
  /** ⌘ + this key, shown beside the label (the Ribbon menu's Turn Off Ribbon, ⇧⌘R). */
  key?: string;
  separator?: boolean;
  submenu?: ContextItem[];
  /** A png path drawn beside the label (a menu item's `icon`, from Tiny JS 0.68.0). */
  icon?: string;
}

// ---- the Open in apps' own icons ----
// Each Open in item can carry its app's own icon: the backend finds the app's `.app` (Spotlight by
// bundle id first, then the fixed locations below), asks Tiny for a thumbnail of it, and hands the
// png path in here. Nothing here touches the machine.

/** An app of the Open in submenu. */
export type OpenInApp = 'vscode' | 't3' | 'ghostty';
export const OPEN_IN_APPS: readonly OpenInApp[] = ['vscode', 't3', 'ghostty'];

/** Each app's bundle id, as Spotlight (`kMDItemCFBundleIdentifier`) and `open -b` know it. */
export const BUNDLE_IDS: Readonly<Record<OpenInApp, string>> = {
  vscode: 'com.microsoft.VSCode',
  t3: 'com.t3tools.t3code',
  ghostty: 'com.mitchellh.ghostty',
};

/** Each app's display name, for log lines. */
export const APP_NAMES: Readonly<Record<OpenInApp, string>> = { vscode: 'VS Code', t3: 'T3 Code', ghostty: 'Ghostty' };

/** The `.app` folder names each app is looked for under, in order. */
const APP_BUNDLES: Readonly<Record<OpenInApp, readonly string[]>> = {
  vscode: ['Visual Studio Code.app'],
  t3: ['T3 Code.app', 'T3 Code (Beta).app'],
  ghostty: ['Ghostty.app'],
};

/** The icon png found for each app this session; an app with none has no key. */
export type AppIcons = Partial<Record<OpenInApp, string>>;

/** The Spotlight query for an app's bundle, as one `mdfind` argument. */
export const mdfindQuery = (app: OpenInApp): string => `kMDItemCFBundleIdentifier == "${BUNDLE_IDS[app]}"`;

/** Where an app's `.app` is looked for when Spotlight has no hit, in order: under `/Applications`,
 *  then under `~/Applications` (only when `home` is absolute). */
export function appFallbacks(app: OpenInApp, home: string | undefined): string[] {
  const dirs = ['/Applications'];
  if (typeof home === 'string' && home.startsWith('/')) dirs.push(`${home.replace(/\/+$/, '')}/Applications`);
  return dirs.flatMap((d) => APP_BUNDLES[app].map((b) => `${d}/${b}`));
}

/** `mdfind`'s first hit: its first non-blank line that is an absolute path, or null. */
export function mdfindHit(stdout: string | null): string | null {
  if (stdout === null) return null;
  return (
    stdout
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l.startsWith('/')) ?? null
  );
}

/** The `.app` an app's icon comes from: `mdfind`'s first hit, else the first fallback present, else null. */
export function pickAppPath(app: OpenInApp, mdfindOut: string | null, home: string | undefined, present: (path: string) => boolean): string | null {
  return mdfindHit(mdfindOut) ?? appFallbacks(app, home).find(present) ?? null;
}

export const itemId = (item: ProjectItem, pid: string): string => `${ITEM_PREFIX}:${item}:${pid}`;

/** The item and project id an item id carries, or null when it isn't one of ours. */
export function parseItemId(id: string): { item: ProjectItem; pid: string } | null {
  const head = `${ITEM_PREFIX}:`;
  if (!id.startsWith(head)) return null;
  const rest = id.slice(head.length);
  const colon = rest.indexOf(':');
  if (colon < 0) return null;
  const item = rest.slice(0, colon);
  const pid = rest.slice(colon + 1);
  if (!isProjectItem(item) || pid === '') return null;
  return { item, pid };
}

/** Where `t3` is looked for, in order: the self-updating launcher in the home folder, then Homebrew's. */
export function t3Candidates(home: string | undefined): string[] {
  const out: string[] = [];
  if (typeof home === 'string' && home.startsWith('/')) out.push(`${home.replace(/\/+$/, '')}/.t3/bin/t3`);
  out.push('/opt/homebrew/bin/t3');
  return out;
}

/** The first `t3` candidate that is present, or null. */
export function pickT3(home: string | undefined, present: (path: string) => boolean): string | null {
  return t3Candidates(home).find(present) ?? null;
}

/** An Open in item, carrying its app's icon when one was found (enabled or not). */
function openInItem(pid: string, app: OpenInApp, enabled: boolean, icons: AppIcons): ContextItem {
  const item: ContextItem = { id: itemId(app, pid), label: APP_NAMES[app], enabled };
  const icon = icons[app];
  if (icon !== undefined) item.icon = icon;
  return item;
}

// ---- the project's repository page (088) ----

/** The hosts whose repository page the menu opens, each with its label: `https://<host>/<owner>/<name>`.
 *  Matched exactly against the lowercased host, so a host with a port is none of them. */
export const REPOSITORY_HOSTS: readonly { host: string; label: string }[] = [
  { host: 'github.com', label: 'GitHub' },
  { host: 'bitbucket.org', label: 'Bitbucket' },
  { host: 'gitlab.com', label: 'GitLab' },
  { host: 'git.cafe', label: 'git.cafe' },
];

/** The host preferred when a project has several usable remotes. */
const PREFERRED_HOST = 'github.com';

/** A repository's web page, and the provider's label. */
export interface RepositoryLink {
  url: string;
  provider: string;
}

const byRemote = (a: AppRepository, b: AppRepository): number => (a.remote < b.remote ? -1 : a.remote > b.remote ? 1 : 0);

/**
 * The page the Open on item opens: among the repositories on a known host whose owner and name are
 * plain path parts, the first github.com one by remote name, else the first one by remote name.
 * Null with none.
 */
export function repositoryLink(repos: readonly AppRepository[]): RepositoryLink | null {
  const usable = repos
    .flatMap((r) => {
      const known = REPOSITORY_HOSTS.find((h) => h.host === r.host.toLowerCase());
      return known !== undefined && isPart(r.owner) && isPart(r.name) ? [{ repo: r, known }] : [];
    })
    .sort((a, b) => byRemote(a.repo, b.repo));
  const pick = usable.find((u) => u.known.host === PREFERRED_HOST) ?? usable[0];
  if (pick === undefined) return null;
  return { url: `https://${pick.known.host}/${pick.repo.owner}/${pick.repo.name}`, provider: pick.known.label };
}

/** The Open on item: "Open on <provider>", or a grayed-out "Open Repository" with no usable remote. */
function repoItem(pid: string, repos: readonly AppRepository[]): ContextItem {
  const link = repositoryLink(repos);
  return link === null ? { id: itemId('repo', pid), label: 'Open Repository', enabled: false } : { id: itemId('repo', pid), label: `Open on ${link.provider}` };
}

/** The Open in submenu's label: "Open in", or "Open in (on <machine>)" for a remote project. */
export const openInLabel = (machine: string | null): string => (machine === null ? 'Open in' : `Open in (on ${machine})`);

/** A project's menu, for the apps that are there, with the Open in icons found so far, and its Open
 *  on item from its listed repositories. For a remote project (`machine` set) Reveal in Finder and
 *  every Open in app are grayed out, whatever the app check found, and the submenu's label names the
 *  machine; its Open on item is as for a local one. */
export function projectMenuItems(pid: string, apps: Availability, icons: AppIcons = {}, machine: string | null = null, repositories: readonly AppRepository[] = []): ContextItem[] {
  const here = machine === null;
  const reveal: ContextItem = { id: itemId('reveal', pid), label: 'Reveal in Finder' };
  if (!here) reveal.enabled = false;
  return [
    { id: itemId('explore', pid), label: 'New Exploration…' },
    { id: itemId('next', pid), label: 'Run Next' },
    { separator: true },
    { id: itemId('copy', pid), label: 'Copy Project Path' },
    reveal,
    repoItem(pid, repositories),
    { separator: true },
    {
      id: OPEN_IN_ID,
      label: openInLabel(machine),
      submenu: [
        openInItem(pid, 'vscode', here && apps.vscode, icons),
        openInItem(pid, 't3', here && apps.t3 !== null, icons),
        openInItem(pid, 'ghostty', here && apps.ghostty, icons),
      ],
    },
  ];
}

/** The page's request: a project id, or null to restore the default menu. Null when malformed. */
export function menuRequest(params: unknown): { project: string | null } | null {
  if (!isRecord(params)) return null;
  const p = params.project;
  if (p === null) return { project: null };
  return typeof p === 'string' && p !== '' ? { project: p } : null;
}

/** The listed project with this id and a root, or null. */
export function menuProject(projects: readonly MenuProject[], pid: string): (MenuProject & { root: string }) | null {
  const p = projects.find((x) => x.id === pid);
  if (p === undefined || p.root === null || p.root === '') return null;
  return { ...p, root: p.root };
}

/** What a clicked item does: copy or reveal the root, run an argv, open a repository's `https://`
 *  page, or ask the page to start work (`show`: show the main window first). */
export type ProjectAction =
  | { kind: 'push'; payload: StartWorkPush; show: boolean; project: string }
  | { kind: 'copy'; root: string; project: string }
  | { kind: 'reveal'; root: string; project: string }
  | { kind: 'spawn'; argv: string[]; app: string; project: string }
  | { kind: 'open-url'; url: string; provider: string; project: string };

const display = (p: MenuProject): string => (p.name === '' ? p.id : p.name);

/** The items that act on the root on this Mac: refused for a remote project. */
const LOCAL_ONLY: readonly ProjectItem[] = ['reveal', 'vscode', 't3', 'ghostty'];

/**
 * The action for a clicked item id: its project looked up again in the backend's list, its root
 * from there. Null (nothing runs) for an id that isn't ours, a project that isn't listed or has no
 * root, T3 Code with no `t3` found, Reveal in Finder or an Open in app on a remote project, and Open
 * on a project whose listed repositories give no usable remote (the URL is built from them again).
 */
export function resolveAction(id: unknown, projects: readonly MenuProject[], t3: string | null): ProjectAction | null {
  if (typeof id !== 'string') return null;
  const parsed = parseItemId(id);
  if (parsed === null) return null;
  const p = menuProject(projects, parsed.pid);
  if (p === null) return null;
  if (isRemote(p) && LOCAL_ONLY.includes(parsed.item)) return null; // its root isn't on this Mac
  const project = display(p);
  switch (parsed.item) {
    case 'explore':
      return { kind: 'push', payload: startWorkPayload({ action: 'new-exploration', project: p.id }), show: true, project };
    case 'next':
      return { kind: 'push', payload: startWorkPayload({ action: 'next', project: p.id }), show: false, project };
    case 'copy':
      return { kind: 'copy', root: p.root, project };
    case 'reveal':
      return { kind: 'reveal', root: p.root, project };
    case 'vscode':
      return { kind: 'spawn', argv: ['open', '-a', VSCODE_APP, p.root], app: 'VS Code', project };
    case 't3':
      return t3 === null ? null : { kind: 'spawn', argv: [t3, 'app', p.root], app: 'T3 Code', project };
    case 'ghostty':
      return { kind: 'spawn', argv: ['open', '-a', GHOSTTY_APP, p.root], app: 'Ghostty', project };
    case 'repo': {
      const link = repositoryLink(p.repositories);
      return link === null ? null : { kind: 'open-url', url: link.url, provider: link.provider, project };
    }
  }
}

/** The notification text for an action that failed. */
export function failureText(action: ProjectAction, reason: string): string {
  switch (action.kind) {
    case 'push':
      return `Couldn't start work in ${action.project}: ${reason}`;
    case 'copy':
      return `Couldn't copy the path of ${action.project}: ${reason}`;
    case 'reveal':
      return `Couldn't reveal ${action.project} in Finder: ${reason}`;
    case 'spawn':
      return `Couldn't open ${action.project} in ${action.app}: ${reason}`;
    case 'open-url':
      return `Couldn't open ${action.project} on ${action.provider}: ${reason}`;
  }
}

/** A failed command's reason: the last line it wrote to stderr, or its exit status. */
export function exitReason(status: number, stderr: string): string {
  const last = stderr
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '')
    .at(-1);
  return last ?? `exited with status ${status}`;
}
