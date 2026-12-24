import {
  DEFAULT_FOLDER_ID,
  DEFAULT_FOLDER_NAME,
  IntervalTimerConfig,
  IntervalTimerFolder,
  IntervalTimerLibrary,
  MAX_FOLDERS,
  MAX_NUMBER,
  PRESET_LIMITS,
} from '../types/interval-timer-config.interface';
import { newId, uniqueName } from './library';

const FORMAT = 'interval-timer-workouts';
const VERSION = 1;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export interface Failure {
  ok: false;
  error: string;
}

export interface ExportFile {
  name: string;
  content: string;
}

export interface Merge {
  /** The target library plus everything added. */
  library: IntervalTimerLibrary;
  newFolders: IntervalTimerFolder[];
  added: IntervalTimerConfig[];
  /** Number of source presets the target already had. */
  skipped: number;
  /** Target folder id by source folder id, for every folder that has presets. */
  folderIds: ReadonlyMap<string, string>;
}

type PresetFields = Omit<IntervalTimerConfig, 'id' | 'folderId'>;

/** Builds a file with presets of one folder; `label` (the workout or folder name) goes into the file name. */
export function buildExport(
  folderName: string,
  presets: readonly IntervalTimerConfig[],
  label: string,
  now: Date,
): { ok: true; file: ExportFile } | Failure {
  const valid: PresetFields[] = [];
  for (const preset of presets) {
    const fields = validPreset(preset);
    if (!fields) {
      return failure(`"${preset.name}" has invalid settings. Correct and save it, then export again.`);
    }
    valid.push(fields);
  }
  const exportedAt = now.toISOString();
  const content = { format: FORMAT, version: VERSION, exportedAt, folder: folderName, presets: valid };
  return {
    ok: true,
    file: {
      name: `interval-timer-${label.replace(/[\\/:*?"<>|\p{Cc}]/gu, '-')}-${exportedAt.slice(0, 10)}.json`,
      content: JSON.stringify(content, null, 2),
    },
  };
}

/** Reads an exported file into a library with at most one folder; ids are new. */
export function parseExport(text: string): { ok: true; library: IntervalTimerLibrary } | Failure {
  const notAnExport = failure('This is not an interval timer export file.');
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return notAnExport;
  }
  if (!isObject(data) || data['format'] !== FORMAT) {
    return notAnExport;
  }
  const version = data['version'];
  if (version !== VERSION) {
    return typeof version === 'number' && version > VERSION
      ? failure('This file was made by a newer version of the app.')
      : notAnExport;
  }

  const folderName = validText(data['folder'], PRESET_LIMITS.folderName);
  if (folderName === null) {
    return failure('The file has an invalid folder name.');
  }
  const raw = data['presets'];
  if (!Array.isArray(raw) || raw.length === 0) {
    return failure('The file contains no workouts.');
  }
  const isDefault = sameText(folderName, DEFAULT_FOLDER_NAME);
  const folder = { id: isDefault ? DEFAULT_FOLDER_ID : newId(), name: folderName };
  const presets: IntervalTimerConfig[] = [];
  for (const [index, entry] of raw.entries()) {
    const fields = validPreset(entry);
    if (!fields) {
      return failure(`Workout ${index + 1} in the file is not valid.`);
    }
    presets.push({ id: newId(), folderId: folder.id, ...fields });
  }
  return { ok: true, library: { folders: isDefault ? [] : [folder], presets } };
}

/**
 * Adds the source's presets to the target with new ids. Folders are matched by name or created; presets the target
 * folder already has are skipped, other name clashes get a " (n)" suffix. Fails as a whole when a limit is exceeded.
 */
export function mergeLibrary(
  target: IntervalTimerLibrary,
  source: IntervalTimerLibrary,
  maxPresets: number,
): { ok: true; merge: Merge } | Failure {
  const newFolders: IntervalTimerFolder[] = [];
  const added: IntervalTimerConfig[] = [];
  const folderIds = new Map<string, string>([[DEFAULT_FOLDER_ID, DEFAULT_FOLDER_ID]]);

  const targetFolderId = (sourceId: string): string => {
    const known = folderIds.get(sourceId);
    if (known !== undefined) {
      return known;
    }
    const name = source.folders.find((f) => f.id === sourceId)?.name;
    let id = DEFAULT_FOLDER_ID;
    if (name !== undefined) {
      const match = [...target.folders, ...newFolders].find((f) => sameText(f.name, name));
      id = match?.id ?? newId();
      if (!match) {
        newFolders.push({ id, name });
      }
    }
    folderIds.set(sourceId, id);
    return id;
  };

  for (const preset of source.presets) {
    const folderId = targetFolderId(preset.folderId);
    const inFolder = (p: IntervalTimerConfig) => p.folderId === folderId;
    const exists = target.presets.some(
      (p) => inFolder(p) && isNameOrCopy(p.name, preset.name) && sameContent(p, preset),
    );
    if (!exists) {
      const taken = [...target.presets, ...added].filter(inFolder).map((p) => p.name);
      added.push({ ...preset, id: newId(), folderId, name: uniqueName(preset.name, taken) });
    }
  }

  const library = {
    folders: [...target.folders, ...newFolders],
    presets: [...target.presets, ...added],
  };
  if (newFolders.length > 0 && library.folders.length > MAX_FOLDERS) {
    return failure(`This would exceed the limit of ${MAX_FOLDERS} folders.`);
  }
  if (added.length > 0 && library.presets.length > maxPresets) {
    return failure(`This would exceed the limit of ${maxPresets} workouts per profile.`);
  }
  const skipped = source.presets.length - added.length;
  return { ok: true, merge: { library, newFolders, added, skipped, folderIds } };
}

function failure(error: string): Failure {
  return { ok: false, error };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sameText(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/** The trimmed text, or null when it is not text, blank or too long. */
function validText(value: unknown, maxLength: number): string | null {
  const text = typeof value === 'string' ? value.trim() : '';
  return text.length > 0 && text.length <= maxLength ? text : null;
}

/** The preset's known fields, or null when one breaks the rules of the cloud storage API (backend/src/validate.ts). */
function validPreset(raw: unknown): PresetFields | null {
  if (!isObject(raw)) {
    return null;
  }
  const name = validText(raw['name'], PRESET_LIMITS.name);
  const { rounds, work, rest, playSound, intro } = raw;
  if (name === null || !isValidNumber(rounds) || !isValidNumber(work) || !isValidNumber(rest)) {
    return null;
  }
  if (typeof playSound !== 'boolean') {
    return null;
  }
  const fields: PresetFields = { name, rounds, work, rest, playSound };
  if (intro !== undefined) {
    if (!isValidNumber(intro)) {
      return null;
    }
    fields.intro = intro;
  }
  for (const key of ['exercises', 'videoUrl', 'description'] as const) {
    const text = raw[key];
    if (text === undefined) {
      continue;
    }
    if (typeof text !== 'string' || text.length > PRESET_LIMITS[key]) {
      return null;
    }
    fields[key] = text;
  }
  return fields;
}

function isValidNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= MAX_NUMBER;
}

/** Equal settings and texts, whatever the name; a missing optional field equals an empty one. */
function sameContent(a: IntervalTimerConfig, b: IntervalTimerConfig): boolean {
  return (
    a.rounds === b.rounds &&
    a.work === b.work &&
    a.rest === b.rest &&
    a.playSound === b.playSound &&
    (a.intro ?? 0) === (b.intro ?? 0) &&
    (a.exercises ?? '') === (b.exercises ?? '') &&
    (a.videoUrl ?? '') === (b.videoUrl ?? '') &&
    (a.description ?? '') === (b.description ?? '')
  );
}

/** Whether `existing` is `name`, or what uniqueName made of it on an earlier import. */
function isNameOrCopy(existing: string, name: string): boolean {
  if (sameText(existing, name)) {
    return true;
  }
  const suffix = / \(\d+\)$/.exec(existing)?.[0];
  return (
    suffix !== undefined &&
    sameText(existing, name.slice(0, PRESET_LIMITS.name - suffix.length).trimEnd() + suffix)
  );
}
