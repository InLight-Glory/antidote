# ANTIDOTE - Engineering Standards (FPR overhaul)

Short and binding. If a change breaks one of these, the change is wrong, not the rule.

## 1. Layering (VEC)

`View -> Connector -> Engine -> Data`

- **Engine** (`src/engine/**`) owns all rules and state. It never touches the DOM.
- **Connector** (`src/connector/**`) is glue: it turns input into commands, snapshots into view-models,
  and regenerates chunk data from the seed. It talks to the engine through a transport.
- **View** (`src/view/**`) draws and reads keys/clicks. Views never call engine mutators.
- **Data** (`data/*.json`) is the single source of truth for numbers, items and perks.

## 2. Engine purity

Engine and net files are classic `<script>` IIFEs that register on `globalThis.ANTIDOTE`
(no ES modules, so `file://` works). They must NOT use:
`THREE`, `document`, `window`, `localStorage`, `performance`, `setTimeout`, `setInterval`,
`requestAnimationFrame`, `Date`, `Math.random`, `fetch`, `require`, `import/export`.

- Randomness comes only from seeded streams (`ANTIDOTE.rng`, per-chunk streams
  `TERRAIN, NEST, LOOT, POI, ZONE, INTERIOR, WEATHER`).
- Enforced twice by test T13: a static scan, and a Node `vm` sandbox where `Math.random` and `Date` throw.
- **State is plain JSON**: no Map/Set/functions/undefined/NaN. `JSON.parse(JSON.stringify(state))` must
  deep-equal the live state (T16).
- Every gameplay change is a command `{playerId, seq, type, payload}`; every command type declares
  `leaderOnly` (T08). Permissions are enforced in the engine, never only hidden in the UI.
- Fixed 60 Hz step. Same seed text + same command log = same state (T12, T17).

## 3. Determinism and data

- Changing `hashSeed`, `mulberry32`, `chunkRng` or the draw order in `generateChunk` breaks every saved
  world: bump `balance.world.gen.version` and regenerate goldens with `node tools/make-golden-rng.js`
  only when that is intended.
- Edit `data/*.json`, then run `node tools/sync-data.js`. Never edit `data/*.json.js` by hand.
  `node tools/sync-data.js --check` must pass before commit (T14).
- `src/manifest.json` is the load order. `index.html` script tags must match it exactly (T15).

## 4. Tests first

- `node tests/run.js` must be ALL PASS before any UI work and before every commit.
- New engine behaviour ships with a test in `tests/engine/`. Bugs get a regression test.
- UI changes get a browser smoke over http (`python3 -m http.server 8777`): zero console errors.

## 5. Iceberg docs

`docs/iceberg.md` describes the system in levels; deeper levels change more often.

| Level | Content | Changes when |
|-------|---------|--------------|
| L1 | One-paragraph vision | the game changes |
| L2 | Subsystems and layers | architecture changes |
| L3 | Folder/module map, data flow, connector table | files are added/moved |
| L4 | Per-milestone as-built detail (APIs, state, events, commands, tests) | each milestone |
| L5 | The code and tests themselves | every commit |

Write the L4 for a milestone **before** coding it; update it to as-built when the milestone closes.

## 6. Logging

Failure-only. No success chatter in the console. Every message carries a tag:
`[Engine:x]`, `[Connector:x]`, `[View:x]`, `[Tool:x]` where `x` is the file/subsystem.
Engine code prefers throwing tagged errors or returning `{ok:false, reason}` over logging.

## 7. Archive

Before replacing a build, copy it to `archive/<name>_v<N>_<date>/` and verify it is byte-identical
(`cmp`). Never edit an archive. Retire old root files only after that check.
