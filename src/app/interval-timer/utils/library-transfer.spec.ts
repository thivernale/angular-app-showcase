import { describe, expect, it } from 'vitest';
import {
  IntervalTimerConfig,
  IntervalTimerFolder,
  IntervalTimerLibrary,
} from '../types/interval-timer-config.interface';
import { buildExport, mergeLibrary, parseExport } from './library-transfer';

const w = (o: Partial<IntervalTimerConfig> = {}): IntervalTimerConfig => ({
  id: 'a',
  folderId: 'f1',
  name: 'A',
  rounds: 8,
  work: 20,
  rest: 10,
  playSound: true,
  ...o,
});
const legs: IntervalTimerFolder = { id: 'f1', name: 'Legs' };
const now = new Date('2026-12-29T10:00:00Z');
const fileFields = { name: 'A', rounds: 8, work: 20, rest: 10, playSound: true };

function exported(presets: IntervalTimerConfig[], folder = 'Legs', label = folder) {
  const result = buildExport(folder, presets, label, now);
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.file;
}

function parsed(text: string): IntervalTimerLibrary {
  const result = parseExport(text);
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.library;
}

function merged(target: IntervalTimerLibrary, source: IntervalTimerLibrary, maxPresets = Infinity) {
  const result = mergeLibrary(target, source, maxPresets);
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.merge;
}

describe('buildExport', () => {
  it('writes the format without ids', () => {
    expect(JSON.parse(exported([w()]).content)).toEqual({
      format: 'interval-timer-workouts',
      version: 1,
      exportedAt: '2026-12-29T10:00:00.000Z',
      folder: 'Legs',
      presets: [fileFields],
    });
  });

  it('names the file after the label and date', () => {
    expect(exported([w()]).name).toBe('interval-timer-Legs-2026-12-29.json');
  });

  it('replaces characters not allowed in file names', () => {
    expect(exported([w()], 'Legs', 'Legs/Core: "A"').name).toBe(
      'interval-timer-Legs-Core- -A--2026-12-29.json',
    );
    expect(exported([w()], 'Legs', 'a\\b*c?d<e>f|g\nh').name).toBe(
      'interval-timer-a-b-c-d-e-f-g-h-2026-12-29.json',
    );
  });

  it('refuses a workout with invalid settings, naming it', () => {
    expect(buildExport('Legs', [w({ rounds: null as unknown as number })], 'Legs', now)).toEqual({
      ok: false,
      error: '"A" has invalid settings. Correct and save it, then export again.',
    });
  });
});

describe('parseExport', () => {
  const file = (o: Record<string, unknown> = {}) =>
    JSON.stringify({
      format: 'interval-timer-workouts',
      version: 1,
      folder: 'Legs',
      presets: [fileFields],
      ...o,
    });

  it('reads back an exported folder', () => {
    const preset = w({ description: 'mat', intro: 5, exercises: 'Squats', videoUrl: 'https://youtu.be/x' });
    const { folders, presets } = parsed(exported([preset]).content);

    expect(folders).toEqual([{ id: expect.any(String), name: 'Legs' }]);
    expect(presets).toEqual([{ ...preset, id: expect.any(String), folderId: folders[0].id }]);
  });

  it('reads the default folder by name, ignoring case', () => {
    const { folders, presets } = parsed(file({ folder: 'my WORKOUTS' }));
    expect(folders).toEqual([]);
    expect(presets[0].folderId).toBe('default');
  });

  it('drops unknown fields', () => {
    expect(parsed(file({ presets: [{ ...fileFields, extra: 1 }] })).presets[0]).not.toHaveProperty('extra');
  });

  const NOT_EXPORT = 'This is not an interval timer export file.';
  const EMPTY = 'The file contains no workouts.';
  const BAD_FOLDER = 'The file has an invalid folder name.';

  it.each([
    ['broken JSON', '{', NOT_EXPORT],
    ['null', 'null', NOT_EXPORT],
    ['an array', '[]', NOT_EXPORT],
    ['another format', file({ format: 'x' }), NOT_EXPORT],
    ['a missing version', file({ version: undefined }), NOT_EXPORT],
    ['a newer version', file({ version: 2 }), 'This file was made by a newer version of the app.'],
    ['no workouts', file({ presets: [] }), EMPTY],
    ['missing workouts', file({ presets: undefined }), EMPTY],
    ['a long folder name', file({ folder: 'f'.repeat(41) }), BAD_FOLDER],
    ['a blank folder name', file({ folder: ' ' }), BAD_FOLDER],
    ['a missing folder name', file({ folder: undefined }), BAD_FOLDER],
  ])('rejects %s', (_, text, error) => {
    expect(parseExport(text)).toEqual({ ok: false, error });
  });

  it.each([
    ['a blank name', { name: ' ' }],
    ['a long name', { name: 'n'.repeat(101) }],
    ['a negative number', { rounds: -1 }],
    ['a large number', { rounds: 100_001 }],
    ['a number as text', { work: '20' }],
    ['a sound setting that is not a boolean', { playSound: 1 }],
    ['a null intro', { intro: null }],
    ['long exercises', { exercises: 'e'.repeat(10_001) }],
    ['a description that is not text', { description: 5 }],
  ])('rejects the whole file for a workout with %s', (_, fields) => {
    expect(parseExport(file({ presets: [fileFields, { ...fileFields, ...fields }] }))).toEqual({
      ok: false,
      error: 'Workout 2 in the file is not valid.',
    });
  });
});

describe('mergeLibrary', () => {
  const empty: IntervalTimerLibrary = { folders: [], presets: [] };
  const source: IntervalTimerLibrary = { folders: [legs], presets: [w()] };

  it('creates a missing folder and gives everything new ids', () => {
    const { library, newFolders, added, folderIds } = merged(empty, source);

    expect(newFolders).toEqual([{ id: expect.any(String), name: 'Legs' }]);
    expect(newFolders[0].id).not.toBe('f1');
    expect(added).toEqual([w({ id: expect.any(String) as unknown as string, folderId: newFolders[0].id })]);
    expect(added[0].id).not.toBe('a');
    expect(folderIds.get('f1')).toBe(newFolders[0].id);
    expect(library).toEqual({ folders: newFolders, presets: added });
  });

  it('matches a folder by name, ignoring case', () => {
    const { newFolders, added } = merged({ folders: [{ id: 't', name: 'LEGS' }], presets: [] }, source);
    expect(newFolders).toEqual([]);
    expect(added[0].folderId).toBe('t');
  });

  it('puts workouts of an unknown folder into the default folder', () => {
    const { newFolders, added } = merged(empty, { folders: [], presets: [w()] });
    expect(newFolders).toEqual([]);
    expect(added[0].folderId).toBe('default');
  });

  it('does not create empty folders', () => {
    const withEmpty = { ...source, folders: [legs, { id: 'f2', name: 'Empty' }] };
    expect(merged(empty, withEmpty).newFolders.map((f) => f.name)).toEqual(['Legs']);
  });

  it('skips a workout the folder already has, treating empty and missing fields as equal', () => {
    const target = {
      folders: [{ id: 't', name: 'Legs' }],
      presets: [w({ id: 'x', folderId: 't', description: '', exercises: '', videoUrl: '', intro: 0 })],
    };
    const { added, skipped, library, folderIds } = merged(target, source);
    expect(added).toEqual([]);
    expect(skipped).toBe(1);
    expect(library).toEqual(target);
    expect(folderIds.get('f1')).toBe('t');
  });

  it('adds a workout that only another folder has', () => {
    expect(merged({ folders: [], presets: [w({ folderId: 'default' })] }, source).added).toHaveLength(1);
  });

  it.each(['A', 'n'.repeat(100)])('renames a clash once, however often it is imported (%s)', (name) => {
    const target = { folders: [legs], presets: [w({ id: 'x', name, rounds: 4 })] };
    const clash = { folders: [legs], presets: [w({ name })] };

    const first = merged(target, clash);
    expect(first.added.map((p) => p.name)).toEqual([`${name.slice(0, 96)} (2)`]);

    const second = merged(first.library, clash);
    expect(second.added).toEqual([]);
    expect(second.skipped).toBe(1);
  });

  it('keeps two equal workouts of the source', () => {
    const twins = { folders: [legs], presets: [w(), w({ id: 'b', name: 'A (2)' })] };
    expect(merged(empty, twins).added.map((p) => p.name)).toEqual(['A', 'A (2)']);
  });

  describe('limits', () => {
    const presets = (n: number) =>
      Array.from({ length: n }, (_, i) => w({ id: `p${i}`, folderId: 'default', name: `P${i}` }));
    const folders = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `x${i}`, name: `F${i}` }));
    const PRESETS = 'This would exceed the limit of 200 workouts per profile.';

    it('refuses too many presets as a whole', () => {
      const two = { folders: [legs], presets: [w(), w({ id: 'b', name: 'B' })] };
      expect(mergeLibrary({ folders: [], presets: presets(199) }, two, 200)).toEqual({ ok: false, error: PRESETS });
      expect(merged({ folders: [], presets: presets(199) }, source, 200).added).toHaveLength(1);
      expect(merged({ folders: [], presets: presets(200) }, source).added).toHaveLength(1);
    });

    it('accepts a source that adds nothing to a full library', () => {
      const full = { folders: [], presets: presets(200) };
      expect(merged(full, { folders: [], presets: presets(1) }, 200).skipped).toBe(1);
    });

    it('refuses one folder too many, but not a matching folder', () => {
      expect(mergeLibrary({ folders: folders(50), presets: [] }, source, 200)).toEqual({
        ok: false,
        error: 'This would exceed the limit of 50 folders.',
      });
      expect(merged({ folders: [...folders(49), legs], presets: [] }, source).added).toHaveLength(1);
    });
  });

  it('leaves its inputs unchanged', () => {
    const target = { folders: [], presets: [w({ folderId: 'default' })] };
    const before = structuredClone(target);
    merged(target, source);
    expect(target).toEqual(before);
  });
});
