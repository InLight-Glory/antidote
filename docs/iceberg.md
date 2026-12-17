# ANTIDOTE - Iceberg (architecture L1-L4)

Project: **antidote2**. Status: **S1 / M1 BUILT** (2026-12-17; S0 / M0 built the same day). Previous antidote2 FPS build: `archive/fps_v1_2026-12-17/` (Three.js FPS/RTS sandbox, `index.php`).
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
permissions, commandset), **world** (chunks, collision, weather). Later stages add ai, combat, zones, base, survivors, rpg.

## L3 - Module map and data flow

```
data/                     balance.json items.json perks.json  (+ GENERATED *.json.js, _hash.json.js)
src/manifest.json         load order (groups: data, engine, net, connector, view, boot)
src/engine/core/          rng events ids data clock commands host
src/engine/session/       players permissions commandset
src/engine/world/         chunks collision weather
src/net/                  LocalTransport
src/connector/            dataConnector sessionConnector input worldConnector hudConnector app
src/view/render/          cameraRig weatherFx renderer
src/view/ui/              hud title harness.css
tools/                    load-engine sync-data make-golden-rng
tests/                    lib run engine/m0.test.js engine/m1.test.js golden/rng.json
index.html                thin shell: data mirrors, then manifest scripts
archive/fps_v1_2026-12-17 previous build, byte-identical
```

Frame flow (browser): `app.frame` -> `input.flush()` (one `input` with summed look deltas) -> `session.update(dt)` -> `LocalTransport.update` -> `host.step(dt)`
(fixed 60 Hz ticks) -> snapshot (JSON copy) -> `worldConnector.sync` (regenerates chunk specs from seed +
`chunkState`) -> `hudConnector.build` (view-model) -> `hud.update` + `renderer.render` (CameraRig places the
camera from the snapshot; weatherFx draws rain).

Input flow: key event -> `connector/input` -> `session.send(playerId, type, payload)` (adds `seq`) ->
`transport.sendCommand` -> `host.submit` (validated now, applied next tick, re-checked) -> events ->
`hudConnector.formatEvent` -> toast.

### Connector table

| Connector | Reads | Writes / calls | View partner |
|-----------|-------|----------------|--------------|
| dataConnector | `ANTIDOTE.data`, `_hash` | logs `[Connector:data]` on missing mirrors | title (error text) |
| sessionConnector | transport snapshots | `host` + `LocalTransport` creation, joins, `sendCommand` with per-player `seq` | - |
| input | key events, pointer-locked mouse deltas (targets from app) | `input` (one per frame via `flush`, carries look deltas), `setView`, `setMode`, `passLeadership`, `interact`, `markPoi` commands; Tab active player | hud toasts |
| worldConnector | `state.world.loaded`, `chunkState`, `worldSeed` | `generateChunk` + `applyChunkState`, `collision.solidsForSpec`, renderer add/remove | renderer |
| hudConnector | snapshot state | view-model (+ view, grounded, vaulting, weather), toast text | hud, renderer |
| app | everything above | boot, frame loop, pointer lock on viewport click in Field, `ANTIDOTE.app` debug handle | all |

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

## L4 - M1 as-built

Goal: the Field view becomes a first-person walking sim on the M0 world. M0 already drew trees, rocks,
nests, loot and POI boxes from `ChunkSpec`; M1 upgrades the camera, movement feel, collisions and weather.
`world.gen.version` stays 1 (no change to `generateChunk` draw order). Built as planned, plus the jump/vault
tap latch and the over-the-shoulder third-person offset found in the browser smoke.

### Engine state additions

```
player += { y, vy, pitch, view: first|third, grounded, jumpHeld,
            vaulting: null | {t, duration, startX, startZ, startY, endX, endZ, endY, peakY} }
player.intent += { jump, vault, jumpTap, vaultTap, lookDx, lookDy }
                 // jump/vault = held; *Tap and look deltas accumulate between ticks, consumed each tick
state.weather = { cycle, raining, intensity, fogNear, fogFar }
state.world.solids = [solid]                          // extra static solids (tests now, walls in M5)
solid = { id, shape: cyl|box, x, z, r | hx,hz,rot, y0, y1 }   // derived for props, never stored per chunk
```

Balance: new `movement` (walk/sprint/crouch speeds, eye heights, capsule 0.35 x 1.8 m, `stepUp` 0.4,
`vaultMax` 1.2, `vaultDuration` 0.4 s, `vaultReach` 1, `vaultLandMax` 3, `gravity` 20, `jumpSpeed` 7,
`fallDamageAbove` 3, pitch clamp +-1.2, `lookSensitivity` 0.0025 rad/px, third person 2.2 m back, pivot
1.75 m, shoulder 0.6 m), `weather` (`rainChance` 0.25, fog 40/140 clear, 25/90 rain, 180 s cycle, 8 s fade)
and `collision` (prop radii/heights, POI footprints per kind).

### Modules

| File | API | Notes |
|------|-----|-------|
| world/chunks.js | `+ heightAtWorld(worldSeed, x, z)` | lattice heights (bounded memo), triangulated exactly like the renderer's terrain mesh |
| world/collision.js (new) | `capsule`, `solidsForSpec`, `solidsNear`, `penetration`, `supportHeight`, `supportAt`, `moveCapsule`, `resolveCapsuleMove`, `findVaultTarget`, `raycast` | trees/rocks/nests = vertical cylinders, POIs = oriented boxes; per-spec memo + small 3x3 near-list cache; XZ circle vs shape, vertical span decides block vs step-up |
| world/weather.js (new) | `createState`, `rainingForCycle`, `cycleOf`, `step` | WEATHER stream keyed by `(worldSeed, cycle, 0)`; cycle = `floor(clock.tick / (cycleSec * hz))`; cycle 0 starts at full intensity; intensity eases over `fadeSec`, fog lerps clear -> rain |
| session/players.js | `stepMovement` rewritten (returns events), `emptyIntent` | look -> yaw/pitch, jump/vault edge-triggered with tap latch, gravity, ground snap, collision slide |
| session/commandset.js | `input` (+ lookDx/lookDy within +-4000, jump, vault), `setView` (not leaderOnly) | `setView` only in Field (`wrong_mode` otherwise), emits `view_changed` |
| core/host.js | initial `weather`; tick adds movement and weather events | |

Tick order is M0's with `weather.step` after `clock.stepTicks` (before streaming). New events:
`view_changed, weather_changed {raining, cycle}, vault, hard_landing {playerId, height}`.

### Movement (Field only, per tick)

1. Look: `yaw -= lookDx * lookSensitivity` (mouse right turns right), `pitch -= lookDy * sens` clamped
   to `[pitchMin, pitchMax]`; Q/E turn kept. Look deltas zeroed after use.
2. Vault in progress: tween x/z linearly, y on an arc through `peakY`; ignore other input; land at end.
3. Jump/vault on the rising edge of `(jump|jumpTap) | (vault|vaultTap)` while grounded. `jumpHeld` tracks
   only the held flags, so a press and release that arrive in the same tick (fast tap, low frame rate) still
   trigger once, and holding Space never repeats. Vault if `findVaultTarget` finds an obstacle within
   `vaultReach` whose top is in `(feet + stepUp, feet + vaultMax]` with a free landing within `vaultLandMax`,
   else jump (`vy = jumpSpeed`; `vault` alone never jumps).
4. Horizontal: `moveCapsule` (sub-steps <= r/2, up to 4 push-out passes). A solid blocks only when its top is
   above `feet + stepUp`; lower solids are support (step-up). Round colliders deflect glancing hits (slide).
5. Vertical: support = max(terrain, tops of overlapping low solids). Grounded and support within `stepUp`
   -> snap; otherwise gravity; landing faster than a `fallDamageAbove` drop emits `hard_landing`
   (no health until M2).
6. Map/Defense: no horizontal move or look; an active vault finishes instantly; gravity still settles the avatar.

### Weather

Deterministic per cycle (180 s): `raining = WEATHER(worldSeed, cycle).next() < rainChance`. Event
`weather_changed {raining, cycle}`. Fog near/far eased from `fogNear/fogFar` to `rainFogNear/rainFogFar`.
Seed "antidote" starts in rain; seed "wet" starts dry.

### View

- `view/render/cameraRig.js`: Field first person at eye height (crouch lower), yaw+pitch (YXZ); Field third
  person over the right shoulder (`thirdPersonShoulder`, itself limited by a sideways raycast), orbiting
  `thirdPersonBack` behind a pivot at `thirdPersonHeight`, pulled in by `collision.raycast` (min 0.6 m, snaps
  in, eases out, never below ground + 0.3); Map top-down and Defense elevated as in M0. The camera is nudged
  1 mm off the 12 m lattice: a terrain vertex exactly on the camera plane (clip w = 0) rasterises as black
  garbage on SwiftShader.
- `view/render/weatherFx.js`: 1600 rain streaks (line segments) in a 40 m box around the camera; draw range
  and opacity follow weather intensity.
- Renderer: fog from `state.weather` in Field, sky and light dim in rain; chunks beyond fog far are hidden;
  own avatar hidden in first person; avatars at `player.y`; low-poly props (2-tier pines, faceted oaks,
  rotated rocks, per-kind POI buildings that fill their colliders, nests, loot). Canvas fallback gets a rain tint.
- Pointer lock on viewport click in Field (released outside Field); mouse deltas summed per frame into one
  `input` command.
- HUD: crosshair in first person, tags (mode, 1ST/3RD PERSON, VAULT/AIR, RAIN), "click to look" hint,
  toasts for weather, view and hard landings.

### Commands / keys

V toggles first/third (`setView`), mouse look (pointer lock, click the view), Space jump or vault (vault when
a low obstacle is ahead). URL flag `?seed=<text>` pre-fills the title seed.

### Tests (`tests/engine/m1.test.js`)

T18 collision blocks walking into a tree - T19 step-up <= 0.4 m, blocked above - T20 vault start and
finish beyond the obstacle, held Space does not repeat, tall wall turns Space into a jump, a same-tick tap
still jumps once - T21 setView first/third, refused outside Field - T22 look intent within pitch clamps -
T23 weather deterministic for seed/tick - T24 heightAtWorld == lattice, player grounds on terrain.
All 24 tests (T01-T24) pass; T12's 10,000-tick replay covers the new state.

### Known M1 gaps

- No stamina; `hard_landing` is an event only (health arrives in M2).
- Round trunks deflect glancing hits instead of stopping the player; nests are solid; the watchtower collider
  is its full footprint box; crouch lowers the eye but not the capsule height.
- Look is applied by the host tick, so the camera trails the mouse by up to one tick plus snapshot latency.
- `host.createHost({fromState})` expects M1-shaped state; M0 snapshots (no `weather`, `world.solids`, `player.y`)
  are not migrated. There is no save UI yet, so nothing persisted is affected.
- Old `index.php` root files are not retired yet.

## L4 - M2 planned (Restore loop)

Goal: signature compassion combat loop on the M1 walking sim. Find a host (compass) →
tranq-subdue → hold-E administer (loud) → stabilize while swarm waves attack → greet.
Escort/recruit/appeal is stubbed for M3 (host becomes `restored` and idles near player).

Compassion rule: weapons that can kill only hit **swarm**; hosts take tranq/shove only.

### State additions (plain JSON)

```
state.combat = {
  hosts: [host],
  swarm: [unit],
  projectiles: [proj],
  gadgets: [gadget],
  noise: [{x,z,r,loud,untilTick}],
  heatByZone: { "zx,zz": 0-100 },
  waves: [{hostId, wave, nextAt, done}]
}
host = { id, kind: drifter|howler|brute, x,z,y, yaw, hp, maxHp,
         fsm: idle|patrol|investigate|chase|stunned|administering|stabilizing|restored|lost,
         stunDarts, stunNeeded, alertTimer, targetPlayerId|null, phaseTimer }
swarm unit = { id, kind: skitter|guard, x,z,y, yaw, hp, maxHp,
               fsm: idle|investigate|chase|attack|distracted|lured|dead,
               targetId|null, attackCd }
player += { hp, maxHp, weapon: tranq|baton|purge, ammo: {tranq_dart, purge_canister},
            gadget: flare|lure|stim|null, reloadTimer, aim: bool, fireCd,
            administering: null|{hostId, t}, overwhelmed: bool }
```

### Modules (new under `src/engine/combat/` or `src/engine/ai/`)

| File | Role |
|------|------|
| noise.js | emitNoise(state, evt); decay; query loudness at pos |
| senses.js | canSee / canHear (cone + radius; crouch/rain/night modifiers) |
| hosts.js | spawn from nearby uncured nests; FSM step; tranqHit; startAdminister; stabilize |
| swarm.js | spawn waves on administer; FSM; takeDamage (purge/baton only) |
| weapons.js | fire ray/projectile; reload; baton melee; compassion gates |
| restore.js | orchestrate administer hold, stabilize timer, wave schedule, greet |
| combat.js | tick glue called from host.tick |

### Commands

- `input` += `aim`, `fire`, `useGadget`, `weaponSlot` (or separate cmds)
- `fire` (not leaderOnly): LMB — tranq if weapon tranq (hosts only), purge if purge (swarm only), baton if baton
- `reload` (R): reloadTimer from balance
- `setWeapon` (1-3): tranq / baton / purge
- `useGadget` (Q): flare/lure/stim from inventory stub (start with starter kit)
- `interact` while aiming at stunned host OR hold-E: start/continue administer (2.5 s); cancel if move away / release
- Keep F for loot/nest; E preferred for cure (connector: hold KeyE)

### Balance (data/balance.json)

`restore.administerSec` 2.5, `stabilizeSec` 9, `tranqHeadMul` 1.5, `bruteDarts` 2,
`swarmWaves` 2, `swarmPerWave` 4, `playerMaxHp` 100, `swarmContactDmg`, ranges, noise radii.
Starter kit on join: tranq pistol + 12 darts, baton, 2 flares, 1 stim, 2 antidote (implicit for administer).

### Spawn

When a chunk with uncured nests loads and hosts for that nest id are missing, spawn 1 host
near the nest (kind from NEST/LOOT roll). Howlers raise heat on scream. Cap active hosts
(e.g. 12) for perf.

### Tick order addendum

After movement + weather: `noise.decay` → `combat.step` (hosts, swarm, projectiles, restore phases)
→ apply player damage / overwhelmed → streaming.

Overwhelmed (hp<=0): emit event, teleport to Haven origin, hp=half, lose nearby unsecured
(administering/stabilizing) hosts as `lost`.

### View / HUD

- Compass pip toward nearest non-restored host (and optional swarm threat pip)
- Reticle states: empty / host / swarm / administer progress / stabilize vitals ring
- Noise ring pulse when emitting
- Host/swarm meshes (simple capsules/low-poly); stunned cyan; stabilizing pulse
- Weapon name + ammo in HUD; "HOLD E" prompt when in range of stunned host

### Tests (T25+)

- T25 host spawns near uncured nest; none in home/haven
- T26 tranq stuns drifter in 1 dart; brute needs 2; purge does not damage hosts
- T27 baton damages skitter, shoves host without hp loss
- T28 administer hold 2.5s → stabilizing; cancel if player leaves range
- T29 stabilize completes → restored; swarm waves spawn during stabilize
- T30 noise from sprint/fire/administer raises investigate; rain reduces hearing
- T31 player hp to 0 → overwhelmed respawn at haven; in-progress host lost
- T32 compass target is nearest unrestored host
- T12 replay still deterministic with combat state

Escort follow + appeal = M3 (restored hosts idle / face player only in M2).
