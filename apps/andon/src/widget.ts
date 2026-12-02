// Mini mode's backend methods, runtime-neutral: their names, the window check each makes first, and
// the checks on what the pages send. The mini page names a project id and a job id (a pill's click:
// `openJob`), nothing (a double-click on the glass or its expand button: `showAndon`), or its own
// width and its content's natural height (`fitWidget`, after a render or a resize that changed them,
// and after a drag), and nothing else; the main
// window's page names nothing (its shrink button: `enterMini`). backend.ts answers the first three
// only for the mini window and `enterMini` only for the main window; it leaves mini mode and asks the
// main window's page to select the job (the `openjob` event, a request the page checks), sizes the
// mini window, remembers where it sits, and enters mini mode.
// The id checks are reimplemented here, on purpose: contract code must not run in the Mac app
// (boundary.test.ts).
import { MINI_WINDOW_ID, WIDGET_MAX_HEIGHT, WIDGET_MAX_WIDTH, WIDGET_MIN_HEIGHT, WIDGET_MIN_WIDTH } from './appmenu';
import { JOB_ID_PATTERN } from './jobmenu';
import { isRecord } from './state';

/** The mini page's three backend methods (tinyjs.json's `api` gate names each). */
export const OPEN_JOB_METHOD = 'openJob';
export const SHOW_ANDON_METHOD = 'showAndon';
export const FIT_WIDGET_METHOD = 'fitWidget';
/** The main window's shrink button: enter mini mode (no params). */
export const ENTER_MINI_METHOD = 'enterMini';

/** The call came from the mini window: Tiny's api meta names its id. Anything else is refused. */
export const fromMiniWindow = (meta: unknown): boolean => isRecord(meta) && meta.window === MINI_WINDOW_ID;

/** A project id as the service lists it: 12 hex digits (the hash of its root), and, for a project on
 *  another machine, `@` and that machine's name (lowercase letters, digits, and inner hyphens). */
export const PROJECT_ID_PATTERN = /^[0-9a-f]{12}(?:@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)?$/;
export const isProjectId = (v: unknown): v is string => typeof v === 'string' && PROJECT_ID_PATTERN.test(v);

/** A pill's click: the job's project id and its id. */
export interface OpenJobRequest {
  project: string;
  job: string;
}

/** The page's open-job request: exactly a well-formed project id and a job id of the factory form.
 *  Null for anything else, including a request that carries any other field. */
export function openJobRequest(params: unknown): OpenJobRequest | null {
  if (!isRecord(params)) return null;
  const keys = Object.keys(params).sort();
  if (keys.length !== 2 || keys[0] !== 'job' || keys[1] !== 'project') return null;
  const { project, job } = params;
  if (!isProjectId(project) || typeof job !== 'string' || !JOB_ID_PATTERN.test(job)) return null;
  return { project, job };
}

/** The payload of the open-job event to the main window's page: the job's route ref (`{ project, id }`), nothing else. */
export const openJobPayload = (req: OpenJobRequest): { project: string; id: string } => ({ project: req.project, id: req.job });

/** What the page asks the mini window's size to be: its own width and its content's natural height. */
export interface FitRequest {
  width: number;
  height: number;
}

const whole = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;

/** The page's fit request: exactly a whole-point `width` within 240–640 and a whole-point `height`
 *  within the mini view's height bounds. Null for anything else (a missing, extra, fractional, or
 *  out-of-range field). */
export function fitRequest(params: unknown): FitRequest | null {
  if (!isRecord(params)) return null;
  const keys = Object.keys(params).sort();
  if (keys.length !== 2 || keys[0] !== 'height' || keys[1] !== 'width') return null;
  const { width, height } = params;
  if (!whole(width, WIDGET_MIN_WIDTH, WIDGET_MAX_WIDTH) || !whole(height, WIDGET_MIN_HEIGHT, WIDGET_MAX_HEIGHT)) return null;
  return { width, height };
}
