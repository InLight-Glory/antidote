# ANTIDOTE - Iceberg (architecture L1-L4)

Project: **antidote2**. Status: **S0 / M0 BUILT** (2026-12-17). Previous antidote2 FPS build: `archive/fps_v1_2026-12-17/` (Three.js FPS/RTS sandbox, `index.php`).
Rules: `docs/STANDARDS.md`. Stages: `docs/STAGES.md`. Design summary: `docs/ANTIDOTE_OVERHAUL_SUMMARY.md`.

---

## L1 - Vision

ANTIDOTE is a **First-Person Restorer**: walk a broken low-poly world, cure the infected instead of
killing them, and use the people you save to take back zone after zone. Four sub-games interlock on one
seeded world and one simulation: FPR field play, zone capture, tower defense / base management, and a light
RTS, wrapped in an RPG layer. Up to 4 players (couch + LAN) share one world with one leader.

## L2 - Subsystems and layers

```
View  ->  Connector  ->  [Transport]  ->  Engine (session host)  ->  Data
```

| Layer | Responsibility | May use |
|-------|----------------|---------|
| Data | Balance numbers, items, perks (`data/*.json`), mirrored to `*.json.js` for `file://` | - |
| Engine | All rules and JSON state: RNG, clock, commands, players/leader/permissions, world chunks, host | `globalThis.ANTIDOTE` only |
| Net | Transport between connectors and the host. `LocalTransport` now, `NetTransport` (WebSocket) in M10 | engine via host API |
| Connector | Input -> commands, snapshot -> view-models, chunk regeneration from the seed, boot | engine read helpers, transport, DOM event targets handed in |
| View | Rendering, HUD, title screen | DOM, THREE |

Engine subsystems: **core** (rng, events, ids, data, clock, commands, host), **session** (players,
permissions, commandset), **world** (chunks). Later stages add ai, combat, zones, base, survivors, rpg.

## L3 - Module map and data flow

```
data/                     balance.json items.json perks.json  (+ GENERATED *.json.js, _hash.json.js)
src/manifest.json         load order (groups: data, engine, net, connector, view, boot)
src/engine/core/          rng events ids data clock commands host
src/engine/session/       players permissions commandset
src/engine/world/         chunks
src/net/                  LocalTransport
src/connector/            dataConnector sessionConnector input worldConnector hudConnector app
src/view/render/          renderer   (throw-away M0 harness)
src/view/ui/              hud title harness.css
tools/                    load-engine sync-data make-golden-rng
tests/                    lib run engine/m0.test.js golden/rng.json
index.html                thin shell: data mirrors, then manifest scripts
archive/fps_v1_2026-12-17 previous build, byte-identical
```

Frame flow (browser): `app.frame` -> `session.update(dt)` -> `LocalTransport.update` -> `host.step(dt)`
(fixed 60 Hz ticks) -> snapshot (JSON copy) -> `worldConnector.sync` (regenerates chunk specs from seed +
`chunkState`) -> `hudConnector.build` (view-model) -> `hud.update` + `renderer.render`.

Input flow: key event -> `connector/input` -> `session.send(playerId, type, payload)` (adds `seq`) ->
`transport.sendCommand` -> `host.submit` (validated now, applied next tick, re-checked) -> events ->
`hudConnector.formatEvent` -> toast.

### Connector table

| Connector | Reads | Writes / calls | View partner |
|-----------|-------|----------------|--------------|
| dataConnector | `ANTIDOTE.data`, `_hash` | logs `[Connector:data]` on missing mirrors | title (error text) |
| sessionConnector | transport snapshots | `host` + `LocalTransport` creation, joins, `sendCommand` with per-player `seq` | - |
| input | key events (target from app) | `input`, `setMode`, `passLeadership`, `interact`, `markPoi` commands; Tab active player | hud toasts |
| worldConnector | `state.world.loaded`, `chunkState`, `worldSeed` | `generateChunk` + `applyChunkState`, renderer add/remove | renderer |
| hudConnector | snapshot state | view-model, toast text | hud, renderer |
| app | everything above | boot, frame loop, `ANTIDOTE.app` debug handle | all |

## L4 - M0 as-built

### Engine state (plain JSON, `host.getState()`)

```
{ v, seedText, worldSeed, genVersion, tick, hz, difficulty,
  clock:   { tick, hz, dayLengthSec, dayTicks, startTick, dawnTick, duskTick, day, phase },
  players: { slots: [player|null x4], leaderSlot, hostClientId },
  cmd:     { pending: [cmd], lastSeq: { playerId: seq } },
  world:   { haven: {x, z, radius}, loaded: [chunkKey], chunkState: { key: {taken: [id], cured: [id]} },
             stream: { radius, clusters, sig } },
  marks:   { playerId: [{x, z}] },
  ids:     { prefix: counter } }
player = { id, slot, name, color, glyph, clientId, x, z, yaw, mode: field|map|defense,
           stance: stand|crouch, sprinting, intent: {mx, mz, turn, sprint, crouch}, safe, invulnerable }
```

### Modules

| File | API (on `ANTIDOTE`) | Notes |
|------|---------------------|-------|
| core/rng.js | `rng.hashSeed, mulberry32, createRng, chunkRng, streamSeed, seedFromText, normalizeSeedText, STREAMS` | FNV-1a + murmur finalizer; seed text trimmed, whitespace-collapsed, lower-cased |
| core/events.js | `events.createEventBus()` -> `on/emit/clear`, `'*'` wildcard | listeners never in state |
| core/ids.js | `ids.chunkKey, parseChunkKey, compareChunkKeys, nextId, entityId` | key order = (cz, cx) |
| core/data.js | `dataApi.balance/items/perks/bal(path, fallback)/item/lootTable/perk/hash` | throws `[Engine:data]` on missing keys |
| core/clock.js | `clock.create, stepTicks, timeOfDay, timeSec` | integer ticks; 720 s day; start 0.30, dawn 0.25, dusk 0.75 |
| core/commands.js | `commands.createState, submit, drain` | reasons: bad_shape, unknown_type, no_player, stale_seq, not_leader, bad_payload/bad_mode, queue_full, rate_limited |
| core/host.js | `host.createHost(seedText, {difficulty, hostClientId, fromState})` | `addPlayer, removePlayer, submit, applyCommands, tick, step(dt?), status, getState, peekState, getChunk, hash, on, drainEvents` |
| session/players.js | `session.players.*` | 4 slots, colors/glyphs from balance, leader = first slot, pass + succession, topology solo/couch/lan/mixed, movement |
| session/permissions.js | `session.permissions.*` | `setMode` (defense = leader only), `safety`, `allInSafeZone`, `canPause`, `canFullscreenDefense`, `refreshAll` |
| session/commandset.js | `session.commandset.get/types/register` | `input`, `setMode`, `passLeadership`*, `setDifficulty`*, `markPoi`, `interact`, `leave` (* leaderOnly) |
| world/chunks.js | `world.chunks.*` | `generateChunk`, `nestCap`, `isHomeChunk`, `getSpec` (bounded memo), `chunkView`, `applyChunkState`, `markTaken/markCured`, `interact`, `planStreaming`, `stepStreaming` |
| net/LocalTransport.js | `net.createLocalTransport(host, {clientId, drive})` | `join, leave, sendCommand, update, onSnapshot, onEvent, latest, close` |

### Tick order (`host.tick`)

1. `tick++`
2. `commands.drain`: sort by (slot, seq); >8 per player -> `rate_limited`; leaderOnly re-checked; apply.
3. `players.stepMovement` (Field only; Map/Defense leave the avatar standing).
4. `permissions.refreshAll` -> `safe_enter/safe_exit`; exposed Map/Defense avatars auto-crouch, no sprint.
5. `clock.stepTicks(1)` -> `dawn/dusk`.
6. `chunks.stepStreaming` -> `chunks` {load, unload} when any player changed chunk.

Events: `player_joined, player_left, leader_changed, mode_changed, mode_forced, cmd_rejected,
safe_enter, safe_exit, dawn, dusk, chunks, loot_taken, nest_cured, difficulty_changed` (+ `tick` on the bus).

### World generation (`balance.world.gen.version = 1`)

- `CHUNK_SIZE` 48 m. Heights on a global 12 m lattice (5x5 per chunk, shared edges), flat inside the Haven.
- TERRAIN stream: trees (6-16) then rocks (2-5); draws consumed even when a prop is cleared from the Haven.
- NEST stream: one count roll + 8 fixed candidates, so the nest list is a stable prefix across difficulties.
  `nestCap = min(8, floor((3 + level) * (1 + 0.35 * (players - 1))))`, levels casual 0 / standard 1 / hard 2;
  count ramps with Chebyshev distance from home. Home chunks (within Haven radius + 12 m) have no nests/POIs.
- LOOT (0-2 crates, common/rare tables), POI (15 % chance), ZONE (3x3-chunk zones, tier 0 at home).
- Haven: radius 18 m at the origin; props cleared within 20 m.

### Streaming

Union of each player's square (radius 2, unload at 3 for hysteresis). Players within 4 chunks of each other
form a cluster; with >= 3 clusters radius drops to 1 (unload 2). Hard cap `maxActiveChunks` 80: hysteresis
chunks are trimmed farthest-first, desired chunks always stay. `chunkState` is never touched by unloading.

### Safe-zone and pause rules

- Invulnerable only when mode is Map or Defense AND inside the Haven. Field never grants immunity.
- Outside the Haven in Map/Defense: exposed, auto-crouch, no sprint; HUD shows distance to safety.
- `canPause` = topology solo|couch AND every local player inside the Haven. LAN or mixed: never.
- `canFullscreenDefense` = leader AND `canPause`. (Fullscreen UI itself is M9.)
- Losing leadership while in Defense forces the old leader back to Field.

### Tests (`node tests/run.js`)

T01 RNG golden vectors - T02 chunk determinism + stream independence - T03 home chunk clear -
T04 persistence (unload/reload, save/load) - T05 difficulty/nest cap - T06 streaming plan + 266 m walk -
T07 clock dawn/dusk - T08 command rejections/rate limit/ordering - T09 players/topology/pause rule -
T10 permissions + safe-zone rule - T11 transport parity - T12 10,000-tick replay - T13 purity -
T14 data/mirror/hash - T15 manifest == index.html - T16 JSON-clean state - T17 seed-text rule.

### Harness controls

WASD move, Shift sprint, C crouch (toggle), Q/E turn, Tab next local player, L pass leadership,
M Map, B Defense (leader only), F interact (take loot / cure nest placeholder), P mark POI.
URL flags: `?autostart=1`, `?canvas=1` (force the canvas-2D fallback).

### Known M0 gaps

- Three.js r128 comes from a CDN; offline the harness uses the canvas-2D fallback (bundled r160 planned).
- Defense does not yet require being near an outpost; only the leader check is enforced.
- Nest counts depend on player count, so a chunk regenerated after someone joins can gain/lose tail nests
  (ids are prefix-stable, so `chunkState` stays valid).
- No gamepads, split-screen, fullscreen Defense UI, 3 s invulnerability grace (M9).
