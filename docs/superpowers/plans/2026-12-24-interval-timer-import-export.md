# Interval Timer Import/Export Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Export a workout or a folder of workouts to a file and import it into any storage, without changing what is
already there.

**Architecture:** Pure functions build, parse and merge libraries. `IntervalTimerConfigService` applies a merge as one
all-or-nothing write and queues the changes; "Copy local presets" uses the same path. The UI only picks and downloads
files.

**Tech Stack:** Angular 22 (standalone, signals), TypeScript, Vitest through `ng test`. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-24-interval-timer-import-export-design.md`

## Global Constraints

- Frontend only. No changes under `backend/`.
- Import only adds; it never changes or deletes existing workouts or folders.
- Limits: 200 presets (cloud profiles only), 50 folders without the default one, files up to 10 MB (10 × 1024 × 1024).
- Text limits come from `PRESET_LIMITS`; numbers are finite and 0 to 100,000, as in `backend/src/validate.ts`.
- No browser dialogs; messages go through `AlertService`.
- Strict TypeScript; use `override` and bracket access for index signatures.
- Commit messages: plain sentences, ending with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Stage files
  by path. Do not push. The commit hook runs lint and `test:ci`.
- One spec file: `npm test -- --no-watch --include <spec>`.

## Review Focus

1. **A saved workout with invalid settings** (e.g. an emptied number field): export refuses and names it, instead of
   producing a file that cannot be imported (Task 1, 2).
2. **Choosing the same file twice in a row:** the second choice is handled too, so the file input is reset (Task 3).
3. **A sync starts while the file picker is open:** the service refuses with a message, not only the button (Task 2).
4. **A 100-character name shortened to fit " (2)":** importing again still recognises it (Task 1).
5. **A folder or workout name with characters not allowed in file names**, e.g. `Legs/Core` (Task 1).

---

### Task 1: File format and merge

**Files:**
- Create: `src/app/interval-timer/utils/library-transfer.ts`, `src/app/interval-timer/utils/library-transfer.spec.ts`
- Modify: `src/app/interval-timer/types/interval-timer-config.interface.ts`

**Interfaces:**
- Consumes: `newId`, `uniqueName` from `utils/library.ts`.
- Produces, in the types file: `MAX_PRESETS = 200`, `MAX_NUMBER = 100_000`.
- Produces, in `library-transfer.ts`:

```ts
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export type Failure = { ok: false; error: string };
export interface ExportFile { name: string; content: string }

export function buildExport(
  folderName: string, presets: readonly IntervalTimerConfig[], label: string, now: Date,
): { ok: true; file: ExportFile } | Failure;

export function parseExport(text: string): { ok: true; library: IntervalTimerLibrary } | Failure;

export interface Merge {
  library: IntervalTimerLibrary;        // target plus everything added
  newFolders: IntervalTimerFolder[];
  added: IntervalTimerConfig[];
  skipped: number;
  folderIds: ReadonlyMap<string, string>; // source folder id -> target folder id
}
export function mergeLibrary(
  target: IntervalTimerLibrary, source: IntervalTimerLibrary, maxPresets: number,
): { ok: true; merge: Merge } | Failure;
```

Exact error texts:

| Case | Text |
|---|---|
| Not JSON, or another `format` | `This is not an interval timer export file.` |
| `version` other than 1 | `This file was made by a newer version of the app.` when greater than 1, else the text above |
| No workouts | `The file contains no workouts.` |
| Invalid folder name | `The file has an invalid folder name.` |
| Invalid workout in a file | `Workout <position, from 1> in the file is not valid.` |
| Invalid workout on export | `"<name>" has invalid settings. Correct and save it, then export again.` |
| Too many presets | `This would exceed the limit of 200 workouts per profile.` (number from `maxPresets`) |
| Too many folders | `This would exceed the limit of 50 folders.` |

- [ ] **Step 1: Write the failing tests**

Fixture: `const w = (o: Partial<IntervalTimerConfig> = {}): IntervalTimerConfig => ({ id: 'a', folderId: 'f1', name: 'A', rounds: 8, work: 20, rest: 10, playSound: true, ...o })`;
`legs = { id: 'f1', name: 'Legs' }`; `now = new Date('2026-12-29T10:00:00Z')`.

`buildExport`:
- *writes the format*: `JSON.parse(content)` equals `{ format: 'interval-timer-workouts', version: 1, exportedAt: '2026-12-29T10:00:00.000Z', folder: 'Legs', presets: [<w() without id and folderId>] }`.
- *names the file*: label `Legs` → `interval-timer-Legs-2026-12-29.json`; label `Legs/Core: "A"` → `interval-timer-Legs-Core- -A--2026-12-29.json` (each of `\ / : * ? " < > |` and control characters becomes `-`).
- *refuses invalid settings*: `rounds: null as unknown as number` → the export error naming `"A"`.

`parseExport`:
- *round trip*: parsing `buildExport('Legs', [w({ description: 'mat', intro: 5 })], …)` gives one folder named `Legs` and one preset with the same fields, whose `folderId` is that folder's id.
- *default folder*: file folder `my WORKOUTS` → `folders: []`, preset `folderId: 'default'`.
- *drops unknown fields*: a preset with `extra: 1` parses without `extra`.
- *rejects* (`it.each`, with the texts above): `'{'`, `'null'`, `'[]'`, another `format`, `version: 2`, `presets: []`, `presets` missing, folder of 41 characters, blank folder, and as second workout: `name: ' '`, 101-character name, `rounds: -1`, `rounds: 100001`, `work: '20'`, `playSound: 1`, `intro: null`, exercises of 10,001 characters, `description: 5` → `Workout 2 in the file is not valid.`

`mergeLibrary`:
- *creates a missing folder*: into an empty library → one new folder `Legs` with a new id, one added preset in it, preset id not `a`; `folderIds.get('f1')` is the new folder's id.
- *matches a folder by name ignoring case*: target `{ id: 't', name: 'LEGS' }` → `newFolders` empty, `added[0].folderId` is `t`.
- *puts presets of unknown folders into the default folder*.
- *does not create empty folders*: a source folder without presets is not in `newFolders`.
- *skips the same workout*: target has it with `description: ''`, `intro: 0`, source has neither → `added` empty, `skipped` 1.
- *does not skip the same workout in another folder*.
- *renames a clash, and skips it next time*: target `A` with `rounds: 4`; merging gives `A (2)`; merging the same source into the result gives `added: []`, `skipped: 1`.
- *recognises a shortened name*: the same with a 100-character name.
- *keeps two equal workouts of one source*: source `A` and `A (2)` with equal settings into an empty library → both added.
- *limits*: 199 presets + 2 → error; 199 + 1 → ok; 200 presets and a source that is fully skipped → ok; `Infinity` never refuses; 50 folders + a new one → error; 50 folders + a matching one → ok.
- *leaves its inputs unchanged*: `structuredClone` of the target equals the target afterwards.

- [ ] **Step 2: Run them; expect failure** because `./library-transfer` does not exist.

Run: `npm test -- --no-watch --include src/app/interval-timer/utils/library-transfer.spec.ts`

- [ ] **Step 3: Implement**

One private `validPreset(raw: unknown)` returns the known fields (name trimmed) or `null`; both `buildExport` and
`parseExport` use it. Compare against the target's presets as they were before the merge, but check names against the
growing list. A name counts as an earlier import when:

```ts
/** Whether `existing` is `name`, or what uniqueName made of it on an earlier import. */
function isNameOrCopy(existing: string, name: string): boolean {
  const suffix = / \(\d+\)$/.exec(existing)?.[0];
  const renamed = suffix && name.slice(0, PRESET_LIMITS.name - suffix.length).trimEnd() + suffix;
  return [name, renamed].some(n => n?.toLowerCase() === existing.toLowerCase());
}
```

- [ ] **Step 4: Run them; expect all to pass.**
- [ ] **Step 5: Commit** the three files: `Add file format and merge for interval timer workouts`.

### Task 2: Import and export in the service

**Files:**
- Modify: `src/app/interval-timer/services/interval-timer-config.service.ts`
- Test: `interval-timer-config.service.spec.ts` (local), `interval-timer-config.service.cloud.spec.ts` (cloud), same folder

**Interfaces:**
- Consumes: everything Task 1 produces.
- Produces on `IntervalTimerConfigService`:

```ts
/** Connecting or syncing: the list may be incomplete, so nothing can be merged into it. */
readonly busy: Signal<boolean>;
exportPreset(id: string): ExportFile | undefined;
exportOpenFolder(): ExportFile | undefined;
/** True when the file was imported or held nothing new. */
importFile(file: Pick<File, 'size' | 'text'>): Promise<boolean>;
```

Messages (`danger` unless noted):

| Case | Text |
|---|---|
| Busy (import and copy) | `Wait until syncing has finished, then try again.` |
| Too large | `The file is larger than 10 MB.` |
| `text()` rejects | `The file could not be read.` |
| Imported (`success`) | `Imported 2 workouts into "Legs".` / `Imported 1 workout into "Legs", skipped 1 already there.` |
| Nothing new (`info`) | `Nothing new to import: "Legs" already has these workouts.` |
| Copied (`success`) | existing text, plus `, skipped <n> already there` before the full stop when n > 0 |
| Nothing new to copy (`info`) | `Nothing new to copy: profile "me" already has these presets.` |

- [ ] **Step 1: Write the failing tests**

Helper: `const fileOf = (text: string, size = text.length) => ({ size, text: () => Promise.resolve(text) })`.

Local:
- *exports a workout and the open folder*: the parsed `presets` names are the one workout, or the open folder's workouts by name; file names use the workout or folder name; `undefined` for an unknown id and for an empty folder.
- *refuses to export invalid settings*: `undefined`, and one `danger` alert.
- *imports into a new folder and opens it*: resolves `true`, the folder exists, `openFolderId()` is its id, both storage keys are written, and the success text matches.
- *imports the same file twice*: the second call resolves `true`, `configs()` is unchanged, `info` alert.
- *refuses a bad file*: too large (`text` not called), unreadable, and `'{'` → `false`, one `danger` alert, library unchanged.
- *has no preset limit*: 200 stored presets + 1 imports.
- *changes nothing when storage is full*: make `Storage.prototype.setItem` throw for `interval-timer-configs` only → `false`, one alert, and both storage keys and the signals are as before.

Cloud:
- *sends the new folder before its workouts*: requests are `PUT /folders`, then one `PUT /presets` per workout.
- *queues an offline import*: after a failed sync (`offline`), importing resolves `true` without waiting for the network result, and the pending key holds `putFolder`, `put`.
- *refuses while syncing*: with a stored connection and `GET /library` unanswered, `busy()` is `true`; `importFile` → `false`, `importLocalPresets` queues nothing; both show the busy text.
- *refuses above 200 presets*: for `importFile` and `importLocalPresets`: nothing is queued, `localPresetCount()` is unchanged.
- *changes nothing when the queue does not fit*: `setItem` throws for `cloudPendingKey('me')` → library, stored presets and folders as before.
- *copy skips workouts already in the profile*: remote `tabata`, local `tabata` and `emom` → only `emom` is sent, `localPresetCount()` is 0, text `Copied 1 preset to profile "me", skipped 1 already there.`

Two existing copy tests use equal workouts to force a clash, which is now skipped. Give the remote workout `rounds: 4`
in *copies anonymous presets into the profile with new ids, renaming clashes* and *copies anonymous folders into the
profile, matching existing folders by name*; keep their assertions.

- [ ] **Step 2: Run both spec files; expect the new tests to fail** because the methods do not exist.
- [ ] **Step 3: Implement**

  - `private writeAll(entries: [key: string, value: string][]): boolean`: remember the previous values, write in order,
    and on failure remove all the keys, put the previous values back and show the existing storage-full message once.
    Move that message into one place shared with `writeStorage`.
  - `private applyMerge(merge: Merge, extra: [string, string][] = []): boolean`: one `writeAll` with folders, presets,
    in cloud mode the pending queue extended by `putFolder` then `put` operations, and `extra`; then set the library.
  - `importFile`: check busy again after `text()` resolves. Start `pushPending` without awaiting it.
  - `importLocalPresets`: merge the presets not yet copied, pass the copied-ids entry as `extra`, and count skipped
    workouts as copied. Still await `pushPending`. Remove the folder mapping it replaces.
  - Preset limit: `MAX_PRESETS` with a profile, otherwise `Infinity`.

- [ ] **Step 4: Run both spec files; expect all to pass.**
- [ ] **Step 5: Commit** the three files: `Import and export interval timer workouts in the config service`.

### Task 3: Buttons and docs

**Files:**
- Create: `src/app/interval-timer/workout-transfer.component.ts`, `src/app/interval-timer/workout-transfer.component.spec.ts`,
  `src/app/interval-timer/utils/download.ts`
- Modify: `src/app/interval-timer/interval-timer.component.ts` (and its spec), `src/app/interval-timer/cloud-sync.component.ts` (and its spec)
- Modify: `docs/interval-timer-cloud-storage.md`, `docs/interval-timer-folders.md`

**Interfaces:**
- Consumes: `busy`, `exportPreset`, `exportOpenFolder`, `importFile`, `openFolderConfigs`; `ExportFile`.
- Produces: `downloadFile(file: ExportFile): void` (JSON `Blob`, temporary `<a download>`, URL revoked in a
  `setTimeout`); `WorkoutTransferComponent`, selector `app-workout-transfer`, no inputs.

- [ ] **Step 1: Write the failing tests**

`WorkoutTransferComponent`, with a fake service as in `cloud-sync.component.spec.ts` and `URL.createObjectURL` stubbed:
- `#export-folder` is disabled when `openFolderConfigs()` is empty; otherwise a click downloads the returned file under
  its name, and downloads nothing when the service returns `undefined`.
- `#import-workouts` is disabled while `busy()`; a click opens the hidden `#import-file` input
  (`type="file"`, `accept=".json,application/json"`).
- A `change` event passes the chosen file to `importFile` and resets the input's `value` to `''`, so choosing the same
  file again works; a `change` without a file does nothing.

`IntervalTimerComponent`:
- `#export-config` is disabled without a selection; with one, a click calls `exportPreset` with the selected id.
- Add `#export-config` and `#export-folder` to `configurationSelectors`; both are also absent while `folderMode` is not
  `read`.
- Importing while a workout from another folder is loaded opens the new folder and unloads the workout.

`CloudSyncComponent`: add `busy = signal(false)` to the fake; `#cloud-import` is disabled while `busy()`.

- [ ] **Step 2: Run the three spec files; expect the new tests to fail.**
- [ ] **Step 3: Implement**

`Export` (`#export-config`) goes right after `#copy-config-link`. `<app-workout-transfer />` goes at the end of the
`folderMode() === 'read'` block, below the saved workouts. Labels: `Export`, `Export folder`, `Import…`; style
`btn btn-sm btn-outline-secondary`.

- [ ] **Step 4: Update the docs**

In `interval-timer-cloud-storage.md`: list the new service methods and component, and describe the changed copy rules
(skips workouts already there, refuses to exceed the limits). In `interval-timer-folders.md`: link the spec from the
import/export non-goal and correct the copy paragraph.

- [ ] **Step 5: Run the three spec files, then `npm run lint` and `npm run build` in parallel; expect all to pass.**
- [ ] **Step 6: Check in a browser** on port 4300, so other local data is not touched: export a workout and a folder
  named `Legs/Core`; delete the folder; import both files; import one again (nothing new); import a text file (refused).
- [ ] **Step 7: Commit** the files: `Add export and import buttons to the interval timer`.
