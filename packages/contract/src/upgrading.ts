// The overlay notes, `factory/UPGRADING.md` (docs/contract/v1.md "Managed files", "Overlay
// notes"), and the release versions they are compared by. Pure and dependency-free: parsing and
// comparison only, no I/O. `upgrade` prints the sections between two installs, and `doctor` counts
// the sections newer than `config.json`'s `overlayReviewed`.

/** A release version as `managed.json`'s `version` and `overlayReviewed` carry it: `X.Y.Z`, no `v`. */
export const RELEASE_VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

/** True when `v` is a release version `X.Y.Z`. */
export function isReleaseVersion(v: string): boolean {
  return RELEASE_VERSION.test(v);
}

/** Compares two release versions numerically: negative when `a` is older, 0 when equal, positive when newer. */
export function compareVersions(a: string, b: string): number {
  const pa = RELEASE_VERSION.exec(a);
  const pb = RELEASE_VERSION.exec(b);
  if (pa === null) throw new Error(`not a release version (X.Y.Z): ${JSON.stringify(a)}`);
  if (pb === null) throw new Error(`not a release version (X.Y.Z): ${JSON.stringify(b)}`);
  for (const i of [1, 2, 3]) {
    const d = Number(pa[i]) - Number(pb[i]);
    if (d !== 0) return d;
  }
  return 0;
}

/** One `## ` section of `UPGRADING.md`. */
export interface UpgradingSection {
  /** The release it belongs to (`X.Y.Z`), or null for `## Unreleased`. */
  version: string | null;
  /** The section's text: its heading line and body, trailing blank lines dropped. */
  text: string;
  /** Whether the body holds anything but whitespace. */
  empty: boolean;
}

const UNRELEASED = /^## Unreleased[ \t]*$/;
const RELEASED = /^## v(\d+\.\d+\.\d+) \(\d{4}-\d{2}-\d{2}\)[ \t]*$/;

/**
 * The sections of an `UPGRADING.md`, in file order (newest first). A section starts at a
 * `## Unreleased` or `## vX.Y.Z (YYYY-MM-DD)` heading and runs to the next `## ` heading. The
 * stamp, title, and preamble before the first section, and any `## ` section with another heading,
 * are not overlay notes and are skipped (a tolerant reader).
 */
export function parseUpgrading(text: string): UpgradingSection[] {
  const out: UpgradingSection[] = [];
  let current: { version: string | null; lines: string[] } | null = null;
  const close = (): void => {
    if (current === null) return;
    const lines = [...current.lines];
    while (lines.length > 1 && (lines[lines.length - 1] ?? '').trim() === '') lines.pop();
    out.push({ version: current.version, text: lines.join('\n'), empty: lines.slice(1).every((l) => l.trim() === '') });
    current = null;
  };
  for (const line of text.split('\n')) {
    if (line.startsWith('## ')) {
      close();
      if (UNRELEASED.test(line)) current = { version: null, lines: [line] };
      else {
        const m = RELEASED.exec(line);
        if (m?.[1] !== undefined) current = { version: m[1], lines: [line] };
      }
      continue;
    }
    current?.lines.push(line);
  }
  close();
  return out;
}

/**
 * Whether a section is newer than `since` (a release version; null means nothing reviewed, so
 * every section is). `## Unreleased` is newer than every released version.
 */
export function isNewerThan(section: UpgradingSection, since: string | null): boolean {
  if (since === null || section.version === null) return true;
  return compareVersions(section.version, since) > 0;
}

/**
 * The non-empty sections newer than `since` (null: all of them) and no newer than `upTo` (null: no
 * bound), in file order. `## Unreleased` is newer than every released version, so it passes the
 * lower bound always; it passes the upper bound too, since it can sit only in the file of the
 * install being compared (one from an unreleased source tree), never beyond it.
 */
export function upgradingNotes(sections: readonly UpgradingSection[], since: string | null, upTo: string | null = null): UpgradingSection[] {
  return sections.filter((s) => !s.empty && isNewerThan(s, since) && (upTo === null || s.version === null || compareVersions(s.version, upTo) <= 0));
}
