// The tray badge: how many jobs need a human across every registered project, plus each epic
// waiting on you (`waitingOn: "you"`, as the UI's sidebar counts it), and the tray spec built from
// that count, and the tray menu (Show Andon, the Mini Mode checkmark item, Quit). Runtime-neutral.
import { MINI_MODE_ID, MINI_MODE_LABEL } from './appmenu';
import { epicsOf, waitsOnYou } from './state';
import type { AppState } from './state';

export const NEEDS_HUMAN = 'needs-human';

/** Jobs whose `stage` is `needs-human`, plus epics waiting on you, across the listed projects only. */
export function needsHumanCount(s: AppState): number {
  let n = 0;
  for (const p of s.projects) {
    for (const j of s.boards[p.id]?.jobs ?? []) if (j.stage === NEEDS_HUMAN) n++;
    n += epicsOf(s.boards[p.id]).filter(waitsOnYou).length;
  }
  return n;
}

export type TrayMenuItem = { id: string; label: string; checked?: boolean } | { separator: true };

export interface TraySpec {
  title: string;
  tooltip: string;
  menu: TrayMenuItem[];
  /** A left click fires the tray click (the window toggle); the menu opens on right- or ctrl-click. */
  primaryAction: boolean;
}

export const SHOW_ID = 'show';
export const QUIT_ID = 'quit';

/** The tray menu: Show Andon, Mini Mode (checked while Andon is in mini mode, the same item the
 *  Window menu shows), then Quit. */
export function trayMenu(miniMode: boolean): TrayMenuItem[] {
  return [{ id: SHOW_ID, label: 'Show Andon' }, { id: MINI_MODE_ID, label: MINI_MODE_LABEL, checked: miniMode }, { separator: true }, { id: QUIT_ID, label: 'Quit' }];
}

/** The tray menu out of mini mode: what every tray spec carries until the adapter sets the real
 *  state (`withMiniMode`). */
export const TRAY_MENU: TrayMenuItem[] = trayMenu(false);

const spec = (title: string, tooltip: string): TraySpec => ({ title, tooltip, menu: TRAY_MENU, primaryAction: true });

/** The title is the count (empty at 0); the tooltip says it in words. */
export const traySpec = (n: number): TraySpec =>
  n === 0 ? spec('', 'Andon: all clear') : spec(String(n), `Andon: ${n} ${n === 1 ? 'needs' : 'need'} a human`);

/** A tray spec with its menu showing whether Andon is in mini mode. */
export const withMiniMode = (spec: TraySpec, miniMode: boolean): TraySpec => ({ ...spec, menu: trayMenu(miniMode) });

/** Before the service answers, or when it never does (`reason` is the one-line failure). */
export const trayNotice = (text: string): TraySpec => spec('', `Andon: ${text}`);
