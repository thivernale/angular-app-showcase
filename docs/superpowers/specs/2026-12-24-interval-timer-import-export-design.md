# Interval timer: import and export of workouts

## Why

Workouts cannot be moved from one cloud profile to another: "Copy local presets" only covers workouts saved in the
browser without a profile, and "Copy Link" only works where the workout already exists.

## Goals

- Move a single workout or a folder of workouts between any two storages (cloud profiles or browser-only).
- Importing never changes or deletes existing workouts, and importing the same file twice adds nothing new.

Not goals: exporting a whole profile at once, picking several workouts, restoring an earlier state, backend changes.

## Approaches

1. **Export/import a file (chosen).** Needs no key sharing, and the file can be kept as a copy. Costs a few more
   clicks, and the file has to be validated.
2. Copy directly to another profile. Fewer steps, but needs both keys and two connections at once; no backup.
3. Copy a profile into browser-only storage, then use the existing copy action. Least code, but mixes the profile's
   workouts with local ones and only works within one browser.

## Controls

An "Export" button for the selected workout, next to "Copy Link", and a row below the saved workouts. Both are shown
only when the saved workouts are (not while a folder is being chosen, renamed or deleted):

    [Saved configs… v]  [Load]  [Delete]  [Copy Link]  [Export]  ...
    [Export folder]  [Import…]

- Works the same with or without a cloud profile, on the storage currently shown.
- "Export" saves the selected workout as last saved, without unsaved edits; it is disabled when none is selected.
- "Export folder" saves the open folder; it is disabled when the folder is empty.
- Import is disabled while connecting or syncing, when the list may be incomplete. The same applies to "Copy local
  presets". Offline import is allowed; changes are queued as usual.

## File

JSON, named `interval-timer-<workout or folder name>-<date>.json`, the same format for both exports:

    { "format": "interval-timer-workouts", "version": 1, "exportedAt": "...", "folder": "Legs", "presets": [...] }

Presets have the same fields as in storage, without `id` and `folderId`. No key or profile name is included.

## Import rules

- The folder is matched by name (including the default folder), ignoring case, or created. It opens after the import.
- Imported workouts, and a created folder, always get new ids.
- A workout is skipped when the target folder already had the same one before the import: equal settings and texts
  (a missing optional field equals an empty one, or 0 for the intro), and the same name or that name with a " (n)"
  suffix from an earlier import.
- Any other name clash gets a " (n)" suffix.
- A message reports how many workouts were imported and how many were skipped.

All or nothing. One message explains the reason, and nothing changes, when:

- the file is larger than 10 MB, is not JSON, or has another format or a newer version;
- it has no workouts, or any workout or the folder name breaks the limits the storage API enforces (unknown fields are
  dropped);
- the result would exceed 50 folders or, in a cloud profile, 200 workouts;
- the browser's storage is full, including for the queue of changes to send.

Another device can still fill the profile at the same moment; the API then rejects the excess, as it does today.

## Shared with "Copy local presets"

Copying uses the same merge, so it gains the skip rule and limit checks. Two behaviours change: it refuses to exceed
the folder limit instead of using the default folder, and skipped workouts count as copied.

## Code

- `utils/library-transfer.ts`: pure functions to build and parse the file and to merge a library into another.
- `IntervalTimerConfigService`: export and import methods; `importLocalPresets` uses the merge.
- A small standalone component for the row of buttons, using signals.
- `MAX_PRESETS` (200) added next to `MAX_FOLDERS`, matching the API.

## Testing

Unit tests for parsing, merging (including a repeated import after a name clash) and limits; service tests for local
and cloud storage, the queue order, and full browser storage; component tests for the buttons. Manual check in a
browser: export from one storage, import into another, import again.
