# Interval timer: optional cloud storage with per-profile keys

## Context
Interval-timer presets (`IntervalTimerConfig`) used to live only in `localStorage`, so they did not follow the user
between devices. The goal is optional backend storage that is **no-cost**, **secured**, **login-free day to day**,
and **independent of the frontend host**.

Design decisions:
- AWS: a regular Lambda with a **Function URL** + DynamoDB. No Cognito (multi-user identity is not needed), no
  CloudFront Functions (no network or body access) and no Lambda@Edge (not in the free tier, tied to CloudFront).
- Identity = **secret keys** mapped to **profiles**. A key is pasted once per device and remembered in `localStorage`.
  Only key *hashes* are stored server side. Keys are created, listed and revoked by a **local admin script**, never
  via the public API. A profile may have several keys (one per device) so one device can be revoked alone.
- **Anonymous mode stays the default** and behaves as before; cloud mode is opt-in per device, and is hidden entirely
  when no API URL is configured.

Operating instructions, API reference and limits: [`backend/README.md`](../backend/README.md).

## Backend (`backend/`, AWS SAM)

- `template.yaml`: Node.js Lambda (arm64, 128 MB, 5 s timeout, reserved concurrency 2 to cap flood cost) with a
  Function URL (`AuthType: NONE`, CORS from the `AllowedOrigins` parameter; CORS is a convenience, the key is the
  security boundary). One DynamoDB table in **provisioned** mode (5 read / 5 write units by default), which the
  always-free tier covers, unlike on-demand. IAM limited to the item operations used. 7-day log retention. A monthly
  cost budget that emails on any actual cost.
- Data model (single table):

  | Item | PK | SK | Attributes |
  |---|---|---|---|
  | key | `KEY#<sha256(key) hex>` | `KEY` | `profile`, `label`, `createdAt` |
  | preset | `PROFILE#<profile>` | `PRESET#<id>` | `preset` (map, includes `folderId`), `updatedAt` |
  | folder | `PROFILE#<profile>` | `FOLDER#<id>` | `name`, `updatedAt` |
  | counter | `PROFILE#<profile>` | `META` | `presetCount`, `folderCount` |

  Presets were first keyed by name; folders and generated ids are described in
  [`interval-timer-folders.md`](interval-timer-folders.md).

  **Why one table with prefixed keys.** This is the standard DynamoDB pattern (often called *single-table design*),
  not a workaround.

  In SQL terms, the table is like `items(pk, sk, …)` with the primary key `(pk, sk)`: rows are stored grouped by
  `pk` and sorted by `sk`. The app reads it in two ways, both through that key:
  - `GetItem` = `SELECT … WHERE pk = ? AND sk = ?`, a primary-key lookup (checking the key on every request).
  - `Query` = `SELECT … WHERE pk = ?`, a range read within one `pk` (loading a profile's folders and presets).

  Both stay fast as the table grows, because they only touch the items they return. Anything not going through the
  key (other filters, joins) needs a `Scan` of the whole table; the app never does that, only the admin script.

  Because there are no joins, everything one request needs is kept under the same `pk`, so loading a profile is one
  read. The prefixes take the place of separate tables: the `SK` prefix (`PRESET#`, `FOLDER#`, `META`) says what kind of item a
  row is, and the `PK` prefix (`KEY#`, `PROFILE#`) keeps key items and profile items from colliding. Separate tables
  would not be faster, would each need part of the free tier's capacity, and would take several requests to load a
  profile.

- `src/handler.ts`: bearer key → hash → key item → profile (never taken from the request). Routes `GET /me`,
  `GET /library`, `PUT /presets` (body carries the id), `DELETE /presets?id=`, `PUT /folders` (create),
  `PATCH /folders` (rename), `DELETE /folders?id=` (see [`interval-timer-folders.md`](interval-timer-folders.md)). Throttling maps to `503`, other failures to `500`
  without internals.
- `src/validate.ts`: field types and bounds, unknown fields stripped. Text limits are shared with the frontend
  (`PRESET_LIMITS`).
- `src/dynamo-store.ts`: new presets are written in a transaction with a counter increment, so the per-profile cap is
  enforced without reading the whole profile; deletes decrement it the same way (a folder delete removes its
  presets in batches of up to 99 with one counter update each).
- `scripts/keys.ts`: `create`, `list`, `revoke`. `scripts/cleanup-legacy.ts`: removes preset items from the
  name-keyed version and recounts `presetCount`.

## Frontend (`src/app/interval-timer/`)

- `environment*.ts`: `intervalTimerApiUrl` (empty disables the feature), read through the `INTERVAL_TIMER_API_URL`
  injection token.
- `services/cloud-connection.service.ts`: holds the key and profile, and makes the API calls.
- `services/interval-timer-config.service.ts`: `configs`, `save`, `load`, `remove` and the folder operations (see
  [`interval-timer-folders.md`](interval-timer-folders.md)), plus `connect`, `disconnect`, `sync`,
  `importLocalPresets`, `cloudStatus`, `busy` and `localPresetCount`, and `exportPreset`, `exportOpenFolder` and
  `importFile` (see [the import/export design](superpowers/specs/2026-12-24-interval-timer-import-export-design.md)).
  - Anonymous presets and folders stay under `interval-timer-configs` and `interval-timer-folders`; a profile's
    device copy lives under `interval-timer-cloud-v2:<profile>` and `interval-timer-cloud-v2-folders:<profile>`, so
    the two never mix. (The keys of the version without folders, `interval-timer-cloud:<profile>` and
    `interval-timer-cloud-pending:<profile>`, are removed when found.)
  - Changes apply on the device immediately and are queued under `interval-timer-cloud-v2-pending:<profile>`, then
    sent in order. Network failures keep them queued (status `offline`) and they are replayed on the next sync, on the
    browser's `online` event, and on start-up. Changes the API rejects (`400`/`404`/`409`/`413`) are dropped with a
    message instead of being retried forever.
  - A `401` (revoked key) switches the device back to anonymous mode; unsent changes stay queued for a reconnect.
  - Copying anonymous presets into a profile keeps their folders (matched by name, or created) and gives them new
    ids; a name clash within the target folder is renamed to `"<name> (2)"`, `"<name> (3)"`, … Presets the target
    folder already has are skipped. Nothing is copied when the profile would exceed its preset or folder limit, or
    while syncing, or before the profile was loaded once on this device (`interval-timer-cloud-v2-loaded:<profile>`).
    Importing a file follows the same rules.
  - When browser storage is full, a change is refused with a message rather than shown but not saved.
- `cloud-sync.component.ts`: "Local only" with a key field and Connect, or "Cloud: <profile> (<key label>)" with
  status, Sync, Disconnect and "Copy N local presets". No browser dialogs. The key label comes from `GET /me` and is
  kept on the device (`interval-timer-cloud-label`); a device connected before that fetches it on its next sync.
- `workout-transfer.component.ts`: "Export folder" and "Import…". The export of a single workout is next to "Copy Link".
- Input fields carry `maxlength` matching the API limits.

## Possible follow-ups
- Routing the API through CloudFront with an edge key check, if the frontend stays there.

## Verification
1. `cd backend && npm test && npm run typecheck`; `sam validate --lint`.
2. Root: `npm run lint`, `npm run test:ci`, `npm run build`.
3. Deploy a stack, `npm run keys -- create me laptop`; `curl` the Function URL without a key → `401`, with the key →
   `200`.
4. `npm start` with `intervalTimerApiUrl` set: anonymous presets work as before; connect with the key; copy local
   presets; connect a second browser with a second key for the same profile → same presets; save while offline
   (DevTools) then go online → synced; `keys revoke` → the app falls back to anonymous mode with a message.
