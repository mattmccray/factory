import { describe, expect, test } from 'bun:test';
import { compareVersions, isReleaseVersion, parseUpgrading, upgradingNotes } from './upgrading';

const FILE = [
  '<!-- factory 0.9.0 · managed file -->',
  '# Overlay notes',
  '',
  'Preamble.',
  '',
  '## Unreleased',
  '',
  '## v0.9.0 (2026-12-01)',
  '',
  '- Nine changed: check nine.',
  '',
  '## v0.8.0 (2026-11-20)',
  '',
  '- Eight changed: check eight.',
  '- And more.',
  '',
  '## Something else',
  '',
  '- not a note',
  '',
  '## v0.7.0 (2026-11-14)',
  '',
  '- Seven changed.',
  '',
].join('\n');

describe('compareVersions and isReleaseVersion', () => {
  test('compares numerically, part by part', () => {
    expect(compareVersions('0.8.0', '0.7.9')).toBeGreaterThan(0);
    expect(compareVersions('0.10.0', '0.9.0')).toBeGreaterThan(0);
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
    expect(compareVersions('0.7.0', '0.7.1')).toBeLessThan(0);
    expect(() => compareVersions('v1.0.0', '1.0.0')).toThrow('not a release version');
  });
  test('a release version is X.Y.Z with no v', () => {
    for (const v of ['0.8.0', '10.20.30']) expect(isReleaseVersion(v)).toBe(true);
    for (const v of ['v0.8.0', '0.8', '', '0.8.0-rc1', ' 0.8.0']) expect(isReleaseVersion(v)).toBe(false);
  });
});

describe('parseUpgrading', () => {
  test('reads the Unreleased and versioned sections in file order, skipping the preamble and other headings', () => {
    const sections = parseUpgrading(FILE);
    expect(sections.map((s) => [s.version, s.empty])).toEqual([
      [null, true],
      ['0.9.0', false],
      ['0.8.0', false],
      ['0.7.0', false],
    ]);
    expect(sections[2]?.text).toBe('## v0.8.0 (2026-11-20)\n\n- Eight changed: check eight.\n- And more.');
  });
  test('a file with no sections has none', () => {
    expect(parseUpgrading('# Overlay notes\n\nNothing yet.\n')).toEqual([]);
  });
});

describe('upgradingNotes', () => {
  const sections = parseUpgrading(FILE);
  const versions = (since: string | null, upTo?: string | null): Array<string | null> => upgradingNotes(sections, since, upTo).map((s) => s.version);
  test('the non-empty sections newer than since and no newer than upTo', () => {
    expect(versions('0.7.0', '0.9.0')).toEqual(['0.9.0', '0.8.0']);
    expect(versions('0.8.0', '0.8.0')).toEqual([]);
    expect(versions('0.7.0', '0.8.0')).toEqual(['0.8.0']);
    expect(versions('0.9.0')).toEqual([]);
  });
  test('no since: every non-empty section', () => {
    expect(versions(null)).toEqual(['0.9.0', '0.8.0', '0.7.0']);
  });
  test('Unreleased, when it has items, is newer than every released version', () => {
    const withItems = parseUpgrading(FILE.replace('## Unreleased\n', '## Unreleased\n\n- Pending: check it.\n'));
    expect(upgradingNotes(withItems, '0.9.0', '0.9.0').map((s) => s.version)).toEqual([null]);
    expect(upgradingNotes(withItems, '0.9.0').map((s) => s.text)).toEqual(['## Unreleased\n\n- Pending: check it.']);
  });
});

describe('docs/upgrading.md (job 099, AC7)', () => {
  // The epic's entries are written under `## Unreleased`; a release later stamps that heading with
  // its version, so the section is found by its content, not its position.
  test('carries the gate-under-load epic\'s five entries in one section, Unreleased until a release stamps it', async () => {
    const text = await Bun.file(new URL('../../../docs/upgrading.md', import.meta.url)).text();
    expect(text.startsWith('# ')).toBe(true);
    const sections = parseUpgrading(text);
    const epic = sections.find((s) => s.text.includes('home-grown test queue'));
    expect(epic).toBeDefined();
    const all = epic?.text ?? '';
    expect(all.split('\n').filter((l) => l.startsWith('- '))).toHaveLength(5);
    for (const phrase of ['no longer run the full gate', 'home-grown test queue', '`~/.andon/gate.json`', '`factory/TESTING.md`', 'red gate at the approver']) {
      expect({ phrase, found: all.includes(phrase) }).toEqual({ phrase, found: true });
    }
    // Unreleased today (this job's commit); `## vX.Y.Z (YYYY-MM-DD)` once released, never another heading.
    expect(all.split('\n')[0]).toMatch(/^## (Unreleased|v\d+\.\d+\.\d+ \(\d{4}-\d{2}-\d{2}\))$/);
  });

  test('a ## Unreleased section heads the file (a release leaves a fresh one on top)', async () => {
    const text = await Bun.file(new URL('../../../docs/upgrading.md', import.meta.url)).text();
    const sections = parseUpgrading(text);
    const unreleased = sections.find((s) => s.version === null);
    expect(unreleased).toBeDefined();
    expect(sections[0]).toBe(unreleased);
  });
});
