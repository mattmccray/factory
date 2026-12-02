// The Mac app's stored settings, runtime-neutral: the keys and their types, the snapshot the Settings
// window reads (built from the stored values, plus whether `t3` was found), the validation for a
// change it asks for, and the window check both methods make first. backend.ts owns the stored
// values, answers the two methods only for the Settings window, and keeps the menu bar and every
// window in step.
import { MERGED_KEY, STATUS_BAR_KEY, SETTINGS_WINDOW_ID, storedHidden } from './appmenu';
import type { ViewState } from './appmenu';
import { isRecord } from './state';

/** The two backend methods the Settings window calls (tinyjs.json's `api` gate names them). */
export const GET_SETTINGS_METHOD = 'getSettings';
export const SET_SETTING_METHOD = 'setSetting';
/** The one backend method the main window's page calls to report its view state (Needs Me, the
 *  sidebar, the inspector), so the View menu's labels follow the page. Answered only for the main window. */
export const VIEW_STATE_METHOD = 'setViewState';

/** What the needs-human box's Approve and the sheets' Copy do besides copying (036): open a draft in
 *  T3 Code, send it in T3 Code right away, or copy only. */
export type HandoffMode = 'draft' | 'send' | 'copy';
export const HANDOFF_MODES: readonly HandoffMode[] = ['draft', 'send', 'copy'];
export const DEFAULT_HANDOFF_MODE: HandoffMode = 'draft';
/** The T3 Code setting's store key. */
export const T3_HANDOFF_KEY = 't3Handoff';

const isHandoffMode = (v: unknown): v is HandoffMode => HANDOFF_MODES.some((m) => m === v);

/** A stored hand-off mode: one of the three, else (nothing stored, or anything else) the default. */
export const storedMode = (v: unknown): HandoffMode => (isHandoffMode(v) ? v : DEFAULT_HANDOFF_MODE);

// ---- the Ribbon's three settings (brief andon-ribbon-window, decision 5) ----

/** The Ribbon's look: capsules (the default) or bare. */
export type RibbonStyle = 'capsules' | 'bare';
/** Where the Ribbon sits along its edge: centered (the default), left, or right. */
export type RibbonAlign = 'left' | 'center' | 'right';
/** Which edge of its display the Ribbon hugs: the top (the default) or the bottom. */
export type RibbonEdge = 'top' | 'bottom';

export const RIBBON_STYLES: readonly RibbonStyle[] = ['capsules', 'bare'];
export const RIBBON_ALIGNS: readonly RibbonAlign[] = ['left', 'center', 'right'];
export const RIBBON_EDGES: readonly RibbonEdge[] = ['top', 'bottom'];
export const DEFAULT_RIBBON_STYLE: RibbonStyle = 'capsules';
export const DEFAULT_RIBBON_ALIGN: RibbonAlign = 'center';
export const DEFAULT_RIBBON_EDGE: RibbonEdge = 'top';
/** The three settings' store keys. */
export const RIBBON_STYLE_KEY = 'ribbonStyle';
export const RIBBON_ALIGN_KEY = 'ribbonAlign';
export const RIBBON_EDGE_KEY = 'ribbonEdge';

export const isRibbonStyle = (v: unknown): v is RibbonStyle => RIBBON_STYLES.some((x) => x === v);
export const isRibbonAlign = (v: unknown): v is RibbonAlign => RIBBON_ALIGNS.some((x) => x === v);
export const isRibbonEdge = (v: unknown): v is RibbonEdge => RIBBON_EDGES.some((x) => x === v);

/** A stored value: one of its choices, else (nothing stored, or anything else) the default. */
export const storedRibbonStyle = (v: unknown): RibbonStyle => (isRibbonStyle(v) ? v : DEFAULT_RIBBON_STYLE);
export const storedRibbonAlign = (v: unknown): RibbonAlign => (isRibbonAlign(v) ? v : DEFAULT_RIBBON_ALIGN);
export const storedRibbonEdge = (v: unknown): RibbonEdge => (isRibbonEdge(v) ? v : DEFAULT_RIBBON_EDGE);

/** The Ribbon's three settings together. */
export interface RibbonLook {
  ribbonStyle: RibbonStyle;
  ribbonAlign: RibbonAlign;
  ribbonEdge: RibbonEdge;
}

/** Every stored setting, by its store key, with its type. */
export interface StoredSettings extends RibbonLook {
  statusBarHidden: boolean;
  t3Handoff: HandoffMode;
  mergedHidden: boolean;
}
export type SettingKey = keyof StoredSettings;

/** What the Settings window reads: the stored settings, and whether the Mac app found `t3`. */
export interface Settings extends StoredSettings {
  t3Found: boolean;
}

/** The keys, in order. `statusBarHidden` is STATUS_BAR_KEY, so the choice stored before carries over;
 *  `mergedHidden` is MERGED_KEY; then the Ribbon's style, alignment, and edge. (Whether the Ribbon
 *  is on is a window state, not a setting: it isn't here.) */
export const SETTING_KEYS: readonly SettingKey[] = [STATUS_BAR_KEY, T3_HANDOFF_KEY, MERGED_KEY, RIBBON_STYLE_KEY, RIBBON_ALIGN_KEY, RIBBON_EDGE_KEY];

/** One change the Settings window may ask for: a known key and a value of its type. */
export type SettingChange =
  | { key: 'statusBarHidden'; value: boolean }
  | { key: 't3Handoff'; value: HandoffMode }
  | { key: 'mergedHidden'; value: boolean }
  | { key: 'ribbonStyle'; value: RibbonStyle }
  | { key: 'ribbonAlign'; value: RibbonAlign }
  | { key: 'ribbonEdge'; value: RibbonEdge };

/** The snapshot from the stored values: exactly `true` means hidden (the status bar, the Merged
 *  column), anything else (or nothing) shown; a hand-off mode that isn't one of the three is the default,
 *  draft; a Ribbon style, alignment, or edge that isn't one of its choices is its default (Capsules,
 *  centered, top). */
export const settingsSnapshot = (stored: Readonly<Partial<Record<SettingKey, unknown>>>, t3Found: boolean): Settings => ({
  statusBarHidden: storedHidden(stored.statusBarHidden),
  t3Handoff: storedMode(stored.t3Handoff),
  mergedHidden: storedHidden(stored.mergedHidden),
  ribbonStyle: storedRibbonStyle(stored.ribbonStyle),
  ribbonAlign: storedRibbonAlign(stored.ribbonAlign),
  ribbonEdge: storedRibbonEdge(stored.ribbonEdge),
  t3Found,
});

/**
 * A "set" request, validated: a plain object with exactly `key` and `value`, a known key, and a value
 * of that key's type. Null for anything else (malformed, an unknown key, the wrong type, extra keys).
 */
export function settingChange(params: unknown): SettingChange | null {
  if (!isRecord(params)) return null;
  const keys = Object.keys(params);
  if (keys.length !== 2 || !keys.includes('key') || !keys.includes('value')) return null;
  const { key, value } = params;
  if (key === 'statusBarHidden' && typeof value === 'boolean') return { key, value };
  if (key === 't3Handoff' && isHandoffMode(value)) return { key, value };
  if (key === 'mergedHidden' && typeof value === 'boolean') return { key, value };
  if (key === 'ribbonStyle' && isRibbonStyle(value)) return { key, value };
  if (key === 'ribbonAlign' && isRibbonAlign(value)) return { key, value };
  if (key === 'ribbonEdge' && isRibbonEdge(value)) return { key, value };
  return null;
}

/**
 * A view-state report, validated: a plain object with exactly `needsMe`, `sidebarShown`, and
 * `inspectorOpen`, each a boolean. Null for anything else (malformed, a missing or extra key, the wrong type).
 */
export function viewStateParams(params: unknown): ViewState | null {
  if (!isRecord(params)) return null;
  const keys = Object.keys(params);
  if (keys.length !== 3 || !keys.includes('needsMe') || !keys.includes('sidebarShown') || !keys.includes('inspectorOpen')) return null;
  const { needsMe, sidebarShown, inspectorOpen } = params;
  if (typeof needsMe !== 'boolean' || typeof sidebarShown !== 'boolean' || typeof inspectorOpen !== 'boolean') return null;
  return { needsMe, sidebarShown, inspectorOpen };
}

/** The call came from the Settings window: Tiny's api meta names its id. Anything else is refused. */
export const fromSettingsWindow = (meta: unknown): boolean => isRecord(meta) && meta.window === SETTINGS_WINDOW_ID;
