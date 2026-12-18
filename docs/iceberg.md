# ANTIDOTE - Iceberg (architecture L1-L4)

Project: **antidote2**. Status: **S9 / M9 BUILT** (2026-12-18). Previous antidote2 FPS build: `archive/fps_v1_2026-12-17/` (Three.js FPS/RTS sandbox, `index.php`).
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
| Data | Balance numbers, items, perks, recipes (`data/*.json`), mirrored to `*.json.js` for `file://` | - |
| Engine | All rules and JSON state: RNG, clock, commands, players/leader/permissions, world chunks, host | `globalThis.ANTIDOTE` only |
| Net | Transport between connectors and the host. `LocalTransport` now, `NetTransport` (WebSocket) in M10 | engine via host API |
| Connector | Input -> commands, snapshot -> view-models, chunk regeneration from the seed, boot | engine read helpers, transport, DOM event targets handed in |
| View | Rendering, HUD, title screen | DOM, THREE |

Engine subsystems: **core** (rng, events, ids, data, clock, commands, host), **session** (players,
permissions, commandset), **world** (chunks, collision, weather), **combat** (noise, senses, weapons, hosts,
swarm, restore; M2), **base** (outpost, inventory, craft, appeal, survivors, raid; M3/M5); M4 adds zones,
beacon, build and poi to **world**; M5 adds defense fortifications. Later stages add RTS orders, rpg.

## L3 - Module map and data flow

```
data/                     balance.json items.json perks.json recipes.json  (+ GENERATED *.json.js, _hash.json.js)
src/manifest.json         load order (groups: data, engine, net, connector, view, boot)
src/engine/core/          rng events ids data clock commands host
src/engine/session/       players permissions commandset
src/engine/world/         chunks collision weather zones beacon build poi (zones..poi load after base/)
src/engine/combat/        combat noise senses weapons hosts swarm restore
src/engine/base/          outpost inventory craft appeal survivors base
src/net/                  LocalTransport
src/connector/            dataConnector sessionConnector input worldConnector hudConnector mapConnector defenseConnector saveConnector app
src/view/render/          cameraRig weatherFx actors mapLayer renderer
src/view/ui/              hud panels title harness.css
tools/                    load-engine sync-data make-golden-rng
tests/                    lib run engine/m0.test.js ... engine/m4.test.js golden/rng.json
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
| sessionConnector | transport snapshots | `host` + `LocalTransport` creation (new or `fromState`), joins / re-attach, `sendCommand` with per-player `seq`, `saveState` | - |
| saveConnector | `localStorage` (`antidote2.m3.save`) | encode/decode save payloads around `host.getState()` | title (Continue), panels (Esc menu) |
| input | key events, pointer-locked mouse deltas and buttons (targets from app) | `input` (one per frame via `flush`, carries look deltas and `aim`), `setView`, `setMode`, `passLeadership`, `interact`, `markPoi`, `fire`, `reload`, `setWeapon`, `useGadget`, `setGadget`, `administer` commands; Tab active player; I inventory, Esc menu (to app) | hud toasts |
| worldConnector | `state.world.loaded`, `chunkState`, `worldSeed`, `state.combat` | `generateChunk` + `applyChunkState`, `collision.solidsForSpec`, renderer add/remove, `syncCombat(combatView)` | renderer (actors) |
| hudConnector | snapshot state | view-model (+ view, grounded, vaulting, weather, `combat`, `base`, `zones`), toast text | hud, panels, renderer |
| mapConnector | snapshot state, viewport mouse, Map keys (via input `mapKey`) | `mapPlace`, `mapCancel`, `markPoi` at the cursor; `vm.map` (camera, ghost from `build.check`, hover, palette) | hud (palette), renderer (mapLayer, camera) |
| defenseConnector | snapshot state, viewport mouse, Defense keys (via input `defenseKey`) | `defPlace`, `defCancel`; `vm.defense` (camera, ghost from `defense.check`, hover, palette, raid) | hud (fortify palette), renderer (mapLayer, iso camera) |
| app | everything above | boot (`?load=1` continues the save), frame loop, pointer lock on viewport click in Field (not while a panel is open), panel actions -> `invMove` / `craft` / save / load, `ANTIDOTE.app` debug handle | all |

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

## L4 - M2 as-built

Goal: the compassion combat loop on the M1 walking sim. Find a host (compass) -> tranq-subdue -> hold E to
administer (loud) -> stabilize while swarm waves attack -> restored + greet. Escort/recruit/appeal stays M3:
a restored host follows its rescuer at `restoredFollowDist` and leaves the sim beyond `restoredLeaveDist`.
Built as planned with these deviations: one subsystem folder `src/engine/combat/` (no `ai/`); `bruteDarts`
lives in `combat.hosts.brute.stunNeeded`; darts and purge shots are hitscan (projectiles are short-lived
tracers for the view); the Haven heals and restocks the starter kit; wild hosts also hit lightly in melee.
`world.gen.version` stays 1 and no RNG stream was added (STREAMS golden unchanged).

Compassion rule: weapons that can kill (purge, baton damage) only hit the **swarm**; hosts only take darts
(stun) and baton shoves (stagger, no hp). A tranq ray ignores swarm bodies; a purge ray ignores host bodies.

### Engine state additions (plain JSON)

```
state.combat = {
  hosts: [host], swarm: [unit],
  projectiles: [{kind: dart|purge, hit, x0,y0,z0, x1,y1,z1, untilTick}],   // tracers only
  gadgets: [{id, kind: flare, x,y,z, untilTick}],
  noise: [{x, z, r, kind, by, untilTick}],              // max 32, life noise.lifeSec
  heatByZone: {"zx,zz": 0-100},                         // per zone (zoneSize), cools once per second
  waves: [{hostId, wave, atTick, done}],
  spentNests: {nestId: "restored"|"lost"},              // a nest's host never respawns once resolved
  stats: {restored, lost, swarmKilled, overwhelmed}
}
host = { id: ho_N, kind: drifter|howler|brute, nestId, chunk, homeX, homeZ, x,y,z, yaw, hp, maxHp,
         fsm: idle|patrol|investigate|chase|stunned|administering|stabilizing|restored|lost,
         stunDarts, stunNeeded, alertTimer, targetPlayerId, phaseTimer, tx, tz, memory, hitCd,
         staggerTimer, lastDartTick, screamCd, rescuerId }
unit = { id: sw_N, kind: skitter|guard, x,y,z, yaw, hp, maxHp,
         fsm: idle|investigate|chase|attack|distracted|dead, targetId, tx, tz, memory, attackCd,
         idleTimer, waveHostId }
player += { hp, maxHp, weapon: tranq|baton|purge, mag: {tranq, purge}, ammo: {tranq_dart, purge_canister},
            items: {flare, stim, antidote_vial}, gadget: flare|stim, reloadTimer, aim, fireCd, fireReq,
            administerHeld, administering: null|{hostId, t}, overwhelmed, graceTimer, noiseCd,
            lastNoiseTick, lastNoiseR, hurtTick }
```

`combat.core.migrate` adds `state.combat` and kits to pre-M2 states (`host.createHost({fromState})`).

### Modules (`src/engine/combat/`, manifest order after `world/weather.js`)

| File | API | Notes |
|------|-----|-------|
| combat.js | `A.combat.core`: `createState`, `equip`, `migrate`, `step`, `compassTarget`, helpers (`roll`, `moveUnit`, `seek`, `flee`, `keepOutOfHaven`, `lodFor`, `damagePlayer`, `targetable`, `nearestPlayer`) | tick glue; `roll(key)` = `mulberry32(hashSeed(key))()`, so spawns/kinds are keyed by seed + nest + tick, no stored RNG state |
| noise.js | `emit`, `decay`, `heatAt`, `addHeat`, `hearMul`, `loudestHeard`, `zoneKey` | rain: `hearMul = 1 - rainHearMul * intensity` |
| senses.js | `sightRange`, `canSee`, `canHear`, `seenPlayer` | proximity (always seen) / range / cone; crouch, night and rain scale sight; no line-of-sight through props |
| weapons.js | `fire`, `startReload`, `setWeapon`, `useGadget`, `setGadget`, `stepPlayers`, `trace`, `traceAim`, `weaponRange`, `flareNear` | rays from the eye vs vertical-cylinder bodies; head = top `1 - headFrac` of the body; aim = full range, hip = `hipRange` |
| hosts.js | `spawnAt`, `step` (spawn pass + think/act), `tranqHit`, `shove`, `stun`, `isWild`, `KINDS` | FSM per host, LOD (near think every 6 ticks, far every 30, far move every 4, staggered by id) |
| swarm.js | `spawnAt`, `spawnWave`, `damage`, `step` | chase seen players or the wave's patient; flares distract; leash + idle despawn |
| restore.js | `step`, `administerTarget`, `setHeld`, `loseHost`, `overwhelm` | administer hold, stabilize timer, wave schedule, restore/greet, overwhelmed |

Other engine changes: `players.add` equips the starter kit; `stepMovement` disables sprint while aiming and
scales speed by `aimSpeedMul`; `input` accepts `aim`; `host.tick` runs `combat.core.step` after weather.

### Tick order (`combat.core.step`, after `weather.step`, before streaming)

`noise.decay` -> expire tracers/gadgets -> `weapons.stepPlayers` (hard-landing damage from this tick's movement
events, grace/cooldown/reload timers, sprint noise every `sprintEverySec`, Haven heal + restock, queued
`fire`) -> `restore.step` (patients first: stabilize countdown -> restored; then each player's administer
hold; then due waves) -> `hosts.step` (spawn pass every `spawnEveryTicks`, FSMs) -> `swarm.step` ->
players with `hp <= 0` are overwhelmed.

### Spawn

Every 30 ticks: despawn wild/stunned hosts whose chunk unloaded; restored hosts far from everyone leave
(`host_departed`); then, while under `maxHosts` (12), spawn one host per uncured, unspent nest in loaded
chunks (nearest to players first) that has none, skipping home chunks, within `hostSpawnOffset` of the nest
and at least `spawnMinPlayerDist` from every player. Kind by `kindWeights` (drifter .6, howler .25, brute .15;
tier-2 nests double the brute weight).

### Host FSM

`idle`/`patrol` around home -> sees a player (cone + range, or within `proximity`) -> `chase` (+ `memory`
`loseSightSec`); hears noise -> `investigate` the spot for `investigateSec`. Howlers scream once per
`screamCooldownSec` on first sight (noise `howlerScream` 50 m + zone heat). Chasing hosts hit for `hitDmg`
every `hitCd`. Darts: `stunDarts += 1` (head x `tranqHeadMul`); at `stunNeeded` -> `stunned` for `hostStunSec`
(darts fade after `dartFadeSec`). Baton: `host_shoved` (pushed `shoveDist`, stagger `staggerSec`, no hp).
Flares make wild hosts flee. Wild hosts and the swarm never enter the Haven.

### Restore loop

1. Hold E within `administerRange` (2.5 m) of a stunned host with an antidote vial: `administering`
   (`administer_start`, noise 45 m + heat, re-emitted every `administerEverySec`). Releasing E (`released`), leaving
   `cancelRange` (`out_of_range`), or leaving Field / going down (`interrupted`) cancels
   (`administer_cancel {reason}`), host back to `stunned`.
2. After `administerSec` (2.5 s): vial consumed, `stabilizing` for `stabilizeSec` (9 s), patient hp full,
   `swarmWaves` (2) scheduled at `waveAtSec` [1, 4.5] s, each `swarmPerWave` (4) + heat bonus, spawned on a
   ring `waveRadius` [16, 22] m around the patient; a guard leads every wave from wave index 1.
3. The swarm chases the rescuer or the patient (`patient_hurt`); patient hp 0 -> `lost` (`host_lost`).
4. Timer done -> `restored`, nest marked spent, `host_restored` + `greet {line}` (from `restore.greetLines`).
5. Player hp <= 0 -> `overwhelmed`: in-progress patients they rescued (or within `lostRadius` of where they
   fell) are lost, respawn at the player's Haven spawn with half hp and `overwhelmedGraceSec` (3 s) of immunity.

### Weapons, gadgets, noise

| | Tranq (1) | Baton (2) | Purge (3) |
|---|---|---|---|
| Hits | hosts only (stun darts) | swarm damage 16, wild hosts shove | swarm only, 40 + splash 20 in 2.5 m |
| Range | 40 aimed / 25 hip | 2.2 m, 80 deg arc | 28 aimed / 18 hip |
| Mag / reload | 4 / 1.6 s | - | 3 / 2.2 s |
| Noise | 9 m | 6 m | 20 m |

Empty mag + reserve -> auto reload; nothing left -> `no_ammo`. Gadgets: flare (thrown `throwDist` ahead,
`flareSec` 12 s, swarm in `flareRadius` 10 m is `distracted`, wild hosts flee) and stim (+40 hp). Lure is
reserved (`not_available`). Noise: sprint 12 m, landing 10 m, administer 45 m; units hear when
`dist <= r * hear * hearMul`; heat raises wave size (`heatPerExtraSwarm`).

### Commands (none leaderOnly)

`fire {}`, `reload {}`, `setWeapon {weapon}`, `useGadget {gadget?}`, `setGadget {gadget}`,
`administer {hold: bool}`, plus `input.aim`. All need Field mode (`wrong_mode` otherwise). New events:
`shot, swing, reload_start, reload_done, no_ammo, weapon_changed, gadget_used, resupplied, player_hurt,
host_spawned, host_alerted, host_hit, host_stunned, host_shoved, host_woke, howler_scream, administer_start,
administer_cancel, no_antidote, stabilize_start, swarm_wave, swarm_hit, swarm_killed, patient_hurt,
host_restored, greet, host_lost, host_departed, overwhelmed`.

### Balance (`data/balance.json`, mirrors synced)

New sections `combat` (player hp, heal/restock, hard landing 10 hp per metre over 3 m, aim speed, spawn cap and
cadence, per-kind host and swarm stats, weapons, starter kit, gadgets, senses, LOD), `restore` (administer,
stabilize, waves, lost/restored behaviour, greet lines) and `noise` (radii, heat).

### Connector / view

- `input.js`: LMB `fire` (only while the pointer is locked, so the capturing click does not shoot; any click
  in the canvas fallback), RMB held = `aim`, R reload, 1-3 weapons, Q use gadget, G cycle flare/stim, hold E
  `administer {hold}` (key up / blur / Tab releases). Turning moved from Q/E to the arrow keys.
- `hudConnector`: `vm.combat` (hp, weapon/mag/reserve/reload, gadget + counts, compass target, aim trace,
  HOLD E prompt, administer and stabilize progress + patient vitals, noise and hurt flashes, overwhelmed,
  stats) and combat toasts.
- `worldConnector.combatView` -> `renderer.syncCombat`: plain draw records for hosts, swarm, flares, tracers.
- `view/render/actors.js` (new): low-poly hosts (drifter/howler/brute colours and scale, purple growths;
  stunned/administering/stabilizing cyan and slumped; restored warm colours without growths; lost grey
  fading), ground ring for administer (cyan) and stabilize (colour by vitals, pulses when low), insectoid
  skitters/guards (leg animation, hit flash, death puff), flares with glow + repel ring (no PointLight: an
  extra light halved software-GL frame rate), dart/purge tracers, first-person weapon viewmodel with recoil,
  baton swing and aim pose. CameraRig zooms FOV x0.72 while aiming. Canvas fallback draws dots and arcs.
- HUD: health bar, weapon/ammo panel, compass strip (+-90 deg, N/E/S/W, host pip coloured by state, label with
  kind/distance/state), HOLD E prompt with progress, STABILIZING panel with vitals, reticle colours (host,
  patient, swarm, out of range), noise ring, hurt vignette, OVERWHELMED overlay, restored/lost counts.

### Tests (`tests/engine/m2.test.js`)

T25 spawns near uncured nests, cap, determinism, none at home, cured/spent nests skipped, unload despawn -
T26 drifter 1 dart, brute 2, headshot multiplier, purge passes hosts and hits the skitter behind, darts pass
the swarm - T27 baton damages a skitter, shoves a host without hp loss - T28 administer 2.5 s -> stabilizing;
release / out of range cancel; no antidote - T29 waves at 1 s and 4.5 s with a guard, restored + greet +
spent nest + follow; a patient can be lost - T30 sprint/fire/administer noise -> investigate; rain masks
hearing; sight cone - T31 hard-landing damage, overwhelmed respawn with half hp, patient lost, grace - T32
compass nearest unrestored host - T33 combat commands not leaderOnly, validated, 4000-tick replay
deterministic and JSON-clean - T34 reload, empty mag, aim speed/range, stim, flare repel, Map refusal, Haven
restock. All 34 tests (T01-T34) pass.

### Known M2 gaps

- Sight ignores props (no line of sight through trees/buildings); units steer straight (no flow field) and
  do not collide with players or each other.
- Darts are hitscan; lure, gadget wheel, inventory UI, Spitter/Broodmother, escort/appeal are later stages.
- A restored host only follows its rescuer; it is not yet a survivor/recruit (M3).
- Waves are hard against a lone player (swarm keeps attacking after the restore until it loses interest or
  is killed); balance numbers are first-pass.
- Haven restocking is free and unlimited (placeholder for M4 economy); it also toasts after every shot fired
  inside the Haven.
- Old `index.php` root files are not retired yet.

## L4 - M3 as-built

Goal: turn restored hosts into survivors at an HQ outpost. Escort them home, run an **appeal** so they
choose to stay, gain a **perk**, use a **6x4 grid backpack** + **outpost stash**, **craft** basic ammo and
gadgets at the Workshop, and **save/load** the JSON session (the connector persists; the engine stays pure).
One HQ, always established at the Haven when a session starts. Zone capture, the multi-outpost network and
TD walls stay M4-M5.

Built as planned with these deviations:
- Escort/appeal state lives in `state.base.escorts` (one record per patient); the host **body** stays in
  `state.combat.hosts` with fsm `restored` until it joins or leaves, so the M2 follow/collision code and
  T29 keep working. On joining, the body is removed and a `survivor` record is added.
- The appeal formula gained two penalties (patient hurt while stabilizing, escort interrupted), because the
  planned formula never drops below 0.55 and so could never fail.
- No `appealChoice` command: the appeal resolves automatically when progress reaches 1. No quick slots:
  the M2 belt (`p.mag`, `p.ammo`, `p.items`) stays the live loadout and the backpack feeds it on demand.
- Load from the Esc menu reloads the page with `?load=1` (a fresh host is built from the save at boot).

### Engine state additions (plain JSON)

```
state.base = {
  hq: { x, z, radius, tier: 1, modules: { stash: true, workshop: true, infirmary: true } },  // = Haven
  stash: grid (8 x 6),                     // starts with balance.base.startStash
  stockpile: { scrap, wood, metal, components, food, water },   // survivor yields
  escorts: [escort],
  survivors: [survivor],
  stats: { joined, left }
}
grid   = { w, h, grid: [cell|null x w*h] }      cell = { itemId, qty }
escort = { hostId, kind, rescuerId, fsm: stabilizing|escorting|waiting|appealing|leaving,
           minVitals, stimAssist, interrupted, appealProgress, t, score }
survivor = { id: sv_N, hostId, name, kindWas, trait, role, morale, loyalty, perkId,
             x, y, z, yaw, fsm: idle|working, postX, postZ, joinedTick, yieldTimer }
player += { inv: grid (6 x 4), nearStash, nearWorkshop }
state.meta = { saveVersion: 1 }
```

`host.createInitialState` calls `base.core.createState`. `host.createHost({fromState})` runs
`combat.core.migrate` then `base.core.migrate`: an M2 state (no `base`, no `meta`, no backpacks) gets an HQ
with its starting stash, empty escorts/survivors and empty backpacks; an M3 state is taken as is.

### Modules (`src/engine/base/`, manifest order after `combat/restore.js`)

| File | API | Notes |
|------|-----|-------|
| outpost.js | `A.base.outpost`: `createHq`, `inHq`, `modulePos`, `near(state, p, module)`, `healMul`, `refreshPlayer` | module offsets from `balance.base.modules` (stash -6,-7; workshop 6,-7; infirmary 0,9), range `moduleRange` 3 m |
| inventory.js | `A.base.inventory`: `createGrid`, `count`, `totals`, `spaceFor`, `add`, `remove`, `move`, `validate`, `available`, `ensureBelt`, `invMove`, `validateMove` | `add` merges into stacks (`items.json` `stack`) then fills empty cells and returns the leftover; `move` = move / merge / split (`qty`) / swap, `indexTo -1` = auto |
| craft.js | `A.base.craft`: `ids`, `have`, `missing`, `craft(state, p, id)` | ingredients from backpack, then stash, then stockpile; output into the backpack, overflow to the stash; all-or-nothing |
| appeal.js | `A.base.appeal.score(state, escort)` -> `{score, stay, parts}` | formula below |
| survivors.js | `A.base.survivors`: `onEvents`, `moveRestored`, `stepEscorts`, `stepSurvivors`, `activePerks`, `perkMul`, `perkBonus`, `pickPerk` | escort FSM, survivors, perks |
| base.js | `A.base.core`: `createState`, `equipPlayer`, `migrate`, `rollLoot`, `onInteract`, `step`, `SAVE_VERSION` | tick glue, loot -> backpack, M2 migration |

New data: `data/recipes.json` (+ mirror), `balance.base` section, `perks.json` `byKind`. `dataApi.recipes()`
and `dataApi.recipe(id)` added.

Other engine changes: `players.add` also equips the backpack; `combat.hosts` hands restored hosts to
`survivors.moveRestored` and no longer sends restored hosts inside the HQ away (`host_departed`); reload,
fire and gadgets pull from the backpack onto the belt (`inventory.ensureBelt`); the Haven heal is x3 at the
infirmary; `restore.administerSec(state)` and sprint noise read perk multipliers; `interact` on a loot crate
puts the rolled items into the backpack.

### Tick order

`host.tick`: commands -> movement -> weather -> `combat.core.step` -> **`base.core.step(state, dt,
events so far)`** -> streaming. `base.core.step`: refresh `nearStash`/`nearWorkshop` -> `survivors.onEvents`
(this tick's combat events) -> `stepEscorts` -> `stepSurvivors`.

### Escort -> appeal -> survivor

1. `stabilize_start` creates the escort record (`stabilizing`); it tracks the patient's lowest vitals and
   whether a stim was used by the rescuer or within `stimAssistDist` (12 m).
2. `host_restored` -> `escorting` (`escort_start`): the host follows its rescuer (M2 follow).
3. Rescuer overwhelmed outside the HQ -> `waiting` (`escort_waiting`, `interrupted = true`); any player
   within `waitResumeDist` (8 m) picks it up again (`escort_resumed`, becomes the rescuer).
4. Host inside the HQ radius (= Haven, 18 m) -> `appealing` (`appeal_start`): walks to the HQ centre
   (stops at 6 m); progress += dt / `appeal.sec` (4 s) only while a living player inside the HQ is within
   `playerDist` (16 m).
5. Progress 1 -> score. Stay: `survivor_joined {name, role, perkId, score}`, host body removed, survivor
   walks to its post (ring of radius 11 around the HQ, golden-angle spacing) and then `working`: +1 of its
   role's resource to the stockpile every `yieldSec` (120 s, `survivor_yield`). Roles: drifter scavenger
   (scrap), howler forager (food), brute hauler (metal). Fail: `appeal_failed {score}`, `leaving` (walks
   away from the HQ), removed after `leaveSec` (6 s, `survivor_left`).
6. `host_lost` drops the record.

### Appeal formula (deterministic, `balance.base.appeal`)

```
score = 0.55                                   base
      + 0.15                                   rescued (every appealing host was restored by a player)
      + 0.10 if combat.stats.restored >= 2     healed
      + 0.10 if stimAssist                     stim
      + kindMod (drifter 0, howler -0.15, brute -0.05)
      - 0.30 x (1 - minVitals)                 hurt while stabilizing
      - 0.10 if interrupted                    rescuer overwhelmed during the escort
      + roll(worldSeed|hostId|appeal) x 0.10   noise in [0, 0.1)
each part rounded to 1e-6; stay = score >= 0.5
```

### Perks (team-wide while the survivor lives at the HQ)

On joining, a survivor gets a perk from `perks.byKind[kind]` (hashed start index, preferring a perk the HQ
does not have yet). Wired effects: **Field Medic** `cure_time_mult` 0.85 (administer 2.5 s -> 2.125 s),
**Light Step** `noise_mult` 0.85 (sprint noise radius), **Scavenger** `loot_roll_bonus` +1 (first loot item).
`steady_hands` and `night_owl` exist in data but are not assigned yet.

### Crafting (`data/recipes.json`, module `workshop`)

| Recipe | In | Out |
|--------|----|-----|
| craft_tranq_pack | 2 scrap + 1 components | 6 tranq_dart |
| craft_flare | 1 scrap + 1 wood | 1 flare |
| craft_stim | 1 food + 1 components | 1 stim |
| craft_purge | 2 metal + 1 components | 2 purge_canister |

Starting stash: scrap 6, wood 3, metal 4, components 4, food 2. Loot crates roll `lootRolls` (2) rows of
their loot table into the backpack (what does not fit is reported as `lost`). The free M2 Haven restock is
kept.

### Commands (none leaderOnly, Field mode)

- `invMove {from: inv|stash, indexFrom, to: inv|stash, indexTo?, qty?}` -> `inv_moved`; anything touching the
  stash needs `nearStash` (`not_near_stash`); `bad_slot`, `empty_slot`, `stack_full`, `bad_payload`.
- `craft {recipeId}` -> `crafted {recipeId, itemId, qty, toStash}`; `unknown_recipe`, `not_near_workshop`,
  `missing_ingredients`, `no_space`.

New events: `escort_start, escort_waiting, escort_resumed, appeal_start, survivor_joined, appeal_failed,
survivor_left, survivor_yield, inv_moved, crafted`; `loot_taken` gains `{items, lost}`.

### Save / load (connector only)

- `src/connector/saveConnector.js`: `A.connector.save.create(storage)` -> `{has, info, save(state, meta),
  load, clear}`. Payload `{format: 'antidote2.save', saveVersion: 1, savedAt, seedText, tick, day, survivors, state}` in localStorage key
  **`antidote2.m3.save`**; `decode` rejects corrupt / foreign / newer-version / stateless payloads. The engine
  never sees storage; `savedAt` comes from the app (`Date` is connector-side).
- `sessionConnector` `{fromState}` builds the host from a saved state and re-attaches the local player(s)
  with their command `seq` continued from `state.cmd.lastSeq`; `saveState()` returns `host.getState()`.

### Connector / view

- `input.js`: **I** toggles the inventory panel (Tab still cycles local players), **Esc** opens the menu
  (or closes the inventory first).
- `hudConnector`: `vm.base` (HQ, near modules, backpack/stash grids, belt, stockpile, recipes with
  have/ok, escorts with appeal progress, survivors, perks, stats) + M3 toasts. `worldConnector` draws
  survivors as restored hosts and passes appeal progress.
- `view/ui/panels.js` (new): inventory panel (belt list, 6x4 backpack, 8x6 stash when at the stash,
  stockpile, workshop recipes with Craft buttons when at the workshop). Click a stack then a slot to move /
  merge / swap; Shift+click sends a stack to the other container. Esc menu: Resume / Save / Load / Quit to
  title (pauses when the session may pause).
- `hud.js`: escort / appeal cards with a progress bar, module prompt (WORKSHOP / STASH / INFIRMARY), survivor
  count and active perks. `title.js`: **New game** + **Continue** (shows the save's tick/time, disabled
  without a save). Renderer: HQ props (stash crates, workshop bench, infirmary tent, flag) with labels and a
  gold appeal ring under appealing hosts; canvas fallback draws module squares and the appeal arc.

### Tests (`tests/engine/m3.test.js`)

T35 HQ at the Haven, modules, `inHq`, starting stash, 6x4 backpack, infirmary heal x3 - T36 restored host
escorts, appeals, stays: survivor + perk + post + stockpile yield - T37 appeal deterministic with parts; a
badly hurt howler refuses and leaves; no player nearby = no progress - T38 stacks merge, move/split/swap,
validate, stash transfer only at the stash - T39 craft at the workshop only, consumes ingredients (pack
first, then stash/stockpile), refuses when missing or out of space; reload pulls darts from the pack - T40
getState/fromState round trip state is identical, keeps backpacks, stash, survivors, combat and continues tick-identical; M2 states migrate - T41
state JSON-clean, saveConnector round trip on a fake storage, identical ticks after a load - T42 Field Medic
(128 ticks), Light Step sprint noise x0.85, Scavenger +1 loot; overwhelmed rescuer leaves the escort waiting
until a player returns - T43 loot goes into the backpack; `invMove`/`craft` not leaderOnly; 3000-tick scripted
replay deterministic. **43/43 tests pass** (T01-T43).

### Known M3 gaps

- No quick slots and no gadget wheel; the belt is the M2 kit and the backpack refills it.
- `steady_hands` and `night_owl` perks are data only. Morale/loyalty/trait are recorded, not used.
- Survivors only walk to a post and yield resources; no orders, no needs, no defence (M4-M6).
- HQ modules are not solid and are not placed by the player; one HQ only.
- Haven restock is still free (placeholder until the M4 economy); crafting is an alternative, not required.
- Esc-menu Load reloads the page; pause only applies when `canPause` (solo / couch).
- Old `index.php` root files are not retired yet.

## L4 - M4 as-built

Goal: a strategic layer on the seeded world. Zones track **infestation** and **heat**; the leader places
a **Beacon** from the live **Map** view; curing hosts / nests and holding the beacon moves a zone
Infested -> Contested -> Restored (-> Thriving). POI buildings can be searched once for loot. Full
night-raid tower defense stays **M5**: M4 uses a simplified **hold-until-dawn** contest (swarm waves +
heat, no walls or turrets).

Built as planned with these deviations:
- Building position / hp live in `state.world.buildings` (one registry for all kinds); the zone keeps the
  contest record in `zone.beacon` (`id`, timers, wave / dawn counters), not a copy of the building.
- No `poiIds` / `nestCount` / `hostCulled` in the zone record: POIs and nests are derived from the chunk
  specs; the zone counts `hostsRestored`, `nestsCleared`, `swarmKilled` instead.
- An **unattended** beacon (no living player within 60 m) does not get a swarm spawned at it (the swarm
  only simulates near players): the wave's damage is applied directly (`unattendedDmgPerUnit` x size).
- Map-ping scouting needs a revealed neighbour (Chebyshev 1); P on the Map pings at the cursor.
- A restored beacon is locked (`mapCancel` -> `locked`); withdrawing a contested beacon reverts the zone.
- Stockpile "dump" = **F** at a stockpile (raw resources from the backpack into `base.stockpile`).
- `world.gen.version` stays 1 (no `generateChunk` draw change); `meta.saveVersion` stays 1 (the migration
  adds the zone grid and building registry to M3 saves).
- The home zone has no beacon; it turns `thriving` while the HQ has >= 5 survivors (`reason: survivors`).

### Engine state additions (plain JSON)

```
state.zones = { homeKey: "0,0", byKey: { "zx,zz": zone } }
zone = { key, zx, zz, tier, state: infested|contested|restored|thriving,
         infestation: 0-100 (3 decimals), heat: 0-100 (= round(combat.heatByZone[key]), synced 1/s),
         revealed, beacon: null | contest, hostsRestored, nestsCleared, swarmKilled, changedTick }
contest = { id (building id), plantedTick, nextWaveTick, waves, dawns, lastHitTick, restoredTick }
state.world.buildings = [ { id: "bd_N", kind: beacon|stockpile|outpost_marker, x, z, y, zone, by, tick,
                            hp?, maxHp? (beacon only) } ]
state.world.chunkState[key].poiLooted = [poiId]       // created on first search
swarm unit += { waveHostId: buildingId } for beacon waves (target = the beacon id)
```

Zone = `world.gen.zoneSizeChunks` (3) x `chunkSize` (48) = 144 m; key `floor(x/144),floor(z/144)`,
identical to `combat.noise.zoneKey`. The Haven sits on the corner of four zones; zone `0,0` is home
(tier 0, infestation 0, restored, revealed). Other zones: tier = first ZONE-stream draw (same as
`generateChunk`), infestation = `40 + 10 x tier + roll x 15` with the second ZONE draw. Zones are
created lazily: home at start, then any zone a player enters, a chunk loads in, a ping targets or an
event happens in.

### Modules (`src/engine/world/`, manifest order after `base/base.js`, before `core/host.js`)

| File | API | Notes |
|------|-----|-------|
| zones.js | `A.world.zones`: `keyOf`, `parseKey`, `keyAt`, `coordsAt`, `zoneOfChunk`, `bounds`, `seedZone`, `createState`, `migrate`, `get`, `ensure`, `ensureAt`, `zoneAt`, `setState`, `reveal`, `scoutMark`, `adjustInfestation`, `step` | zone grid, reveal, infestation from events, 1 s drift, home thriving |
| beacon.js | `A.world.beacon`: `isLive`, `plant`, `damage`, `destroy`, `attended`, `onDawn`, `step` | contest waves, beacon hp, destroy -> revert, dawn -> restored / thriving |
| build.js | `A.world.build`: `KINDS`, `def`, `byId`, `costOf`, `available`, `shortfall`, `check`, `place`, `cancel`, `nearestOfKind`, `deposit` | pure validity check shared by the engine and the Map ghost; payment; registry |
| poi.js | `A.world.poi`: `isLooted`, `markLooted`, `rollInterior`, `nearest`, `interact` | loot-once search, INTERIOR chunk stream |

Other engine changes: `swarm.spawnBeaconWave` + beacon targets in think/act (units re-target the beacon
after losing a player; reach = attack range + beacon radius; damage via `beacon.damage`);
`chunks.applyChunkState` marks searched POIs (`looted`); `createWorldState` adds `buildings: []`;
`host.createInitialState` builds `state.zones`; `fromState` runs `zones.migrate`.

### Tick order

`host.tick`: commands -> movement -> weather -> `combat.core.step` -> `base.core.step` ->
**`world.zones.step(state, dt, events so far)`** -> streaming. `zones.step`: reveal each player's zone ->
`onEvents` (`host_restored` at the host, `nest_cured` at the nest, `swarm_killed` at `e.x/e.z`; home zone
exempt) -> `beacon.step` (`dawn` event -> `onDawn`; contested zones: building gone / hp 0 -> destroy,
`tick >= nextWaveTick` -> wave) -> once per second `stepSecond` (zones for loaded chunks, heat sync,
drift, home thriving).

### Capture loop (balance `zones`, `beacon`)

1. **Scout**: entering a zone reveals it (`zone_revealed`); `markPoi` at an unrevealed zone next to a
   revealed one reveals it too.
2. **Reduce infestation**: host restored -12, nest cured -8, swarm killed -1 (`zone_infestation`).
   Drift per second: contested -0.02, restored/thriving -0.05, infested +0.02 while heat >= 50.
3. **Anchor**: the leader in Map mode sends `mapPlace {kind: 'beacon'}`; zone -> `contested`
   (`contest_start`), +20 heat, first wave after 6 s.
4. **Contest**: every 40 s a wave of `3 + 3 at night + floor(heat / 34)`; +5 heat per wave. Attended:
   units spawn on an 18-24 m ring (guard first at night) and attack the beacon (`beacon_wave`,
   `beacon_hit`, `beacon_low` below 30 %). Unattended: 6 damage per unit. Beacon 300 hp.
5. **Hold**: at a **dawn** at least 60 s after planting, with the beacon alive: infestation <= 50 ->
   `restored` (`zone_restored`), else `contest_hold` (try again next dawn). A later dawn (>= 60 s after
   restoring) with infestation <= 10 -> `thriving`.
6. Beacon hp 0 (or withdrawn while contested) -> building removed, zone `infested`, infestation
   raised to at least 40 (`beacon_destroyed`, `zone_changed reason beacon_destroyed / beacon_withdrawn`).

### Map building placement (balance `buildings`)

| Kind | Cost | Radius | Role |
|------|------|--------|------|
| beacon | 3 scrap + 2 wood | 0.8 | functional: starts the contest (hp 300) |
| stockpile | 2 wood | 1.2 | light: F within 3 m deposits backpack resources into `base.stockpile` |
| outpost_marker | 1 scrap | 0.5 | visual claim only (M5 grows outposts) |

`build.check(state, kind, x, z)` snaps to the 1 m grid and returns the first failing reason:
`bad_kind`, `out_of_bounds`, `not_revealed`, `in_haven` (beacon / marker within Haven radius + 4 m),
`home_zone`, `zone_has_beacon`, `zone_restored` (beacon only), `too_many` (32), `blocked` (trees, rocks,
nests, POIs, HQ modules, other buildings), `cant_afford` (+ `short`). Cost is paid from the HQ stockpile
first, then the stash. There is no water in the terrain yet, so no water check.

### Commands and events

- `mapPlace {kind, x, z}` **leaderOnly**, Map mode (`wrong_mode`) -> `building_placed`; beacon also
  `zone_changed` + `contest_start`. Rejections are the `check` reasons.
- `mapCancel {id}` **leaderOnly**, Map mode -> `building_removed`; `no_building`, `locked`.
- `markPoi` (unchanged, not leaderOnly) also scouts. `interact` order: loot crate / nest (M0) -> POI
  search (`poi_looted {chunk, id, kind, items, lost}`, `already_looted`) -> stockpile deposit
  (`stockpile_deposit`, `nothing_to_deposit`).
- New events: `zone_revealed, zone_changed, zone_infestation, zone_restored, contest_start, contest_hold,
  beacon_wave, beacon_hit, beacon_low, beacon_destroyed, building_placed, building_removed, poi_looted,
  stockpile_deposit`.

### POI search (balance `poi`)

Within 2 m of a POI box (shack / watchtower / depot), F rolls `rolls[kind]` items (shack 1-2,
watchtower 1-3, depot 2-3) from the rare table with `rareChance[kind]` else the common table, on the
chunk's INTERIOR stream (pure: same seed + POI = same items). Scavenger perk adds 1 to the first item.
Items go into the backpack (overflow reported as `lost`); the POI id is added to
`chunkState.poiLooted`, which survives unloading and saves. The renderer shows a searched POI with an
open (dark) door. No interior rooms yet.

### Connector / view

- `connector/mapConnector.js` (new): view-side Map state (tool, cursor, RMB-drag pan, wheel zoom 60-450 m,
  H recentre) and `vm.map {leader, tool, camera, ghost, hover, palette}`; the ghost uses `build.check` on
  the snapshot (the engine re-checks on apply). Keys in Map mode: 1-3 tool (non-leader: toast, no tool),
  0 / Esc clear, LMB place (`mapPlace`), X / Delete remove the hovered building (`mapCancel`), P ping at
  the cursor (`markPoi`). `input.js` asks `mapKey(code)` first; `app.js` builds `vm.map` each frame and
  LMB only fires in Field.
- `hudConnector`: `vm.zones {list, current, buildings, prompt, restoreAt, thrivingAt, counts}`, zone names
  (home = Haven), refusal texts for the new reasons, M4 toasts.
- `view/render/mapLayer.js` (new): zone tiles (tint by state, dark when unscouted, borders, name / tier /
  infestation labels sized to the zoom) in Map view; beacon (pole, legs, spinning lamp, light beam in
  Field, hp ring), stockpile crates, marker flag (x3 and labelled in Map); placement ghost (cyan / red).
  `cameraRig.update(p, dt, mapCam)` places the Map camera from `vm.map.camera`; `renderer.screenToWorld`
  (ray to the terrain) feeds the cursor. The canvas fallback draws zone tints / labels, buildings, the
  ghost and has its own `screenToWorld`.
- `hud.js`: zone card (name, tier, state tag, infestation bar with the restore mark, beacon hp / next wave /
  hold-until-dawn hint), Map build palette (costs, affordability, ghost status and reason, hover info,
  "leader only" for others), POI / stockpile prompt.

### Tests (`tests/engine/m4.test.js`)

T44 zone keys = noise zone keys, home restored / revealed, seeded infestation and tier match the chunk,
gen version 1 - T45 reveal on enter, Map-ping scouting needs a revealed neighbour, nest cure / host restore /
swarm kill lower infestation (clamped), home unaffected - T46 `mapPlace` / `mapCancel` leaderOnly at submit
and at apply (after a leadership pass), `wrong_mode`, every validity reason, snapping and payment,
stockpile / marker, `cant_afford` shortfall, withdraw reverts - T47 attended waves spawn on the ring and hit
the beacon, unattended damage, bigger night waves, destroy -> infested >= 40, min hold, `contest_hold`,
restored, locked, decay, thriving, home thriving with 5 survivors - T48 POI out of reach, loot once, pure
contents, `already_looted`, persists through unload and save, stockpile deposit - T49 getState/fromState
identical with zones + buildings and the hash continues; M3-shaped saves migrate; heat sync and hot rise;
scripted Map replay deterministic and JSON-clean - T50 wave units keep / re-take the beacon as target and
stop after it is destroyed. **50/50 tests pass** (T01-T50).

### Known M4 gaps

- No night-raid TD: no walls, turrets or traps; the contest is waves + beacon hp only (M5).
- Unattended contests are abstract damage; no simulated swarm far from players.
- Stockpile and outpost marker are light: no storage cap, no outpost growth, no survivor work at them.
- No interior room kits: a POI search is a prompt + toast + loot; the door just turns dark.
- Zone heat only comes from noise / beacon events; no weather or time-of-day effect. Thriving gives no
  bonus yet.
- Map is a perspective top-down camera over the streamed chunks only (no fog-of-war texture, no minimap);
  zones beyond the loaded area show as tiles only once created.
- Haven restock is still free; resources for beacons come from the stash / stockpile.
- Old `index.php` root files are not retired yet.

## L4 - M5 as-built

Goal: the leader fortifies the HQ from the isometric **Defense** view and survives **night raids**.
Defensive pieces share `state.world.buildings` with Map buildings. A dawn **forecast** names tonight's
raid side and strength; dusk starts the raid; dawn ends it with a report.

Built as planned with these deviations:
- Gates use the same blocking solid as walls (no open/close, no player-pass).
- Turret ammo is free (cooldown-limited); no stockpile ammo drain.
- HQ always forecasts (no Watchtower module gate). M5 raids always target the HQ outpost.
- Raid side wedge is the cardinal of each wall relative to the HQ (not a strict 90° sector filter beyond
  `sideOf`).
- `buildings.maxBuildings` raised to 96; defense pieces also capped by `defense.maxPieces` (64).
- Camera is elevated perspective iso (not true ortho), with pan/zoom from `vm.defense.camera`.

### State / modules

- `state.base.hq.hp` / `maxHp` (`balance.defense.hqHp` = 500).
- `state.raid` = `{ forecast, active, lastReport, stats }` from `base/raid.js`.
- `world/defense.js`: check/place/cancel, solids sync (`def:<id>` boxes), turret/trap step.
- `base/outpost.js`: `list` / `nearest` / `nearOutpost` / `canAccessDefense` (HQ + restored/thriving
  `outpost_marker`).
- Defense access: leader + within `accessRange` (28 m). Leaving range while in Defense forces Field.
- Tick order: clock events -> ... zones -> `raid.step(clockEv)` -> `defense.step` -> streaming.
- Raid swarm may cross the Haven ring; other swarm still cannot.

### Defense kinds

| Kind | Cost (stockpile then stash) | Role |
|------|------------------------------|------|
| wall | 2 wood + 1 scrap | perimeter, hp 120, solid |
| gate | 1 wood + 2 scrap | weaker wall, hp 80, solid |
| dart_turret | 3 scrap + 1 wood | auto dmg vs swarm |
| purge_turret | 4 scrap + 1 metal | heavier auto dmg |
| flare_tower | 2 scrap + 2 wood | periodic flare pulse |
| repel_plate | 2 scrap | contact flare shove |
| flare_mine | 1 scrap + 1 wood | one-shot flare, removed |

### Commands / events

- `defPlace` / `defCancel` **leaderOnly**, Defense mode. Reasons: `wrong_mode`, `not_near_outpost`,
  `too_far`, `blocked`, `cant_afford`, `too_many`, `bad_kind`, …
- Events: `defense_placed`, `defense_removed`, `raid_forecast`, `raid_start`, `raid_wave`, `wall_hit`,
  `wall_breached`, `hq_hit`, `hq_breached`, `raid_end`, `turret_shot`, `trap_trigger`.

### Raid loop

1. Dawn (or tick 1 day): forecast for HQ — weakest side (least wall hp) + strength 1-3.
2. Dusk: start raid; attended (player within 50 m) spawns swarm on that side (`waveHostId=raid:hq`);
   unattended applies `unattendedDmgPerSec` to walls then core.
3. Units seek walls on the raid side, then HQ core; walls/core take swarm attack damage.
4. Dawn: despawn raid swarm, `raid_end` report, next forecast. HQ breach clamps hp to 1 after the event.

### Connector / view

- `defenseConnector.js`: tools 1-7, LMB place, X remove, RMB pan, wheel zoom, H recentre; `vm.defense`.
- CameraRig Defense uses `defCam`; mapLayer draws walls/turrets/traps + Defense ghost; HUD Defense
  palette + HQ core / forecast / active raid card.
- `input.js` routes `defenseKey` before Map keys.

### Tests (`tests/engine/m5.test.js`)

T51 access + leave-range Field — T52 place/cancel/costs/solids/Map refuse — T53 turrets vs swarm only,
mine trigger — T54 weak-side forecast + raid targets walls — T55 breach + unattended — T56 dawn report,
save migrate — T57 scripted replay deterministic. **57/57 tests pass** (T01-T57).

### Known M5 gaps

- No survivor manning / orders (M6). No true ortho camera. No gate open/close. No multi-outpost raids.
- No zone regression on HQ breach. Beacon contests still ignore walls.
- Repair = remove + rebuild. Fullscreen Defense stays M9.

## L4 - M6 as-built

Goal: survivors are a **commandable squad** from the Map. The leader issues orders, sets roles /
stances, and can **tactically pause** (safe-zone rule) so the clock freezes while orders still apply.
Morale reacts to raids and losses; persistent deaths remove perks. An alert rail surfaces key events.

Built as planned with these deviations:
- Squad "wheel" is a numbered order palette (1-8) in Map order mode (`O`), not a radial widget.
- Aggressive stance does not attack; it only skips skittish flee. Assist-cure seeks patients but does
  not administer (player still holds E).
- Radio / medic / builder role yields differ; no role skill trees (M7).
- Space pauses from **Map** (or resumes while paused); Field Space remains jump.
- Survivor melee vulnerability is outside the Haven ring only.

### Modules / state

- `base/orders.js`: roles, stances, `survivorOrder` / `setSurvivorRole` / `setStance`, unit AI, morale,
  alerts, deaths. Replaces the old post-only `stepSurvivors` loop (called from `host.tick` after raid).
- `survivor += { stance, order, hp, maxHp, leaveTimer, gatherTimer, skittishTimer, patrolOut }`
- `state.meta.tacticalPause`; `state.alerts[]` (capped).
- Default roles: drifter→scout, howler→farmer, brute→hauler. Yield from `orders.roleYield`.

### Commands / events

- `setTacticalPause { on }` — requires `canPause` (`pause_denied`).
- `survivorOrder { ids, order, x?, z? }` leaderOnly, Map **or** tactical pause.
- `setSurvivorRole` / `setStance` (incl. `auto_defend` / `auto_work` presets).
- Events: `survivor_order`, `survivor_role`, `survivor_stance`, `survivor_died`, `survivor_left_morale`,
  `survivor_hurt`, `tactical_pause`; alerts mirrored for raid/wall/death.

### Connector / view

- Map `O` toggles order mode; select survivors, 1-8 pick order, click ground to issue; F follow, R retreat.
- Space (Map / while paused) toggles tactical pause. Alert rail + PAUSED banner. Survivors drawn on Map.

### Tests (`tests/engine/m6.test.js`)

T58 roles — T59 orders + Map gate — T60 patrol/gather/assist — T61 skittish + death — T62 pause —
T63 morale/alerts/migrate — T64 replay. **64/64 tests pass** (T01-T64).

### Known M6 gaps

- No radial squad wheel art. No sim speed controls. Aggressive survivors do not fight.
- Assist-cure is presence only. No fire/flood cascades. Zone regression on deaths stays later.

## L4 - M7 as-built

Goal: each player gets a **character** — Origin at creation, compassion-weighted **XP** / levels,
four **skill trees**, **gear** slots, and a short **quest** thread (main beats + one contract).

Built as planned with these deviations:
- Added a neutral **survivor** origin (empty bonuses) as the default when `addPlayer` omits origin /
  on save migrate, so pre-M7 tests keep hearing/sprint ranges. Title still defaults the pick to
  Ranger.
- Pack bonus grows the backpack by full rows (`ceil`), not a ragged cell count.
- Quest XP on main-beat completion stacks with the triggering event's XP in the same `rpg.step`.
- Gear craft recipes (vest / boots / pack frame) plus rare-loot vest/gloves; charm/headlamp remain
  data-defined for tests / later drops.
- Character panel **K** unlocks skills and equips/unequips gear; no separate creation portraits.

### Modules / state

- `data/rpg.json` + mirror; `src/engine/rpg/rpg.js`; wired in `host.tick` after orders.
- `player.rpg = { origin, level, xp, xpToNext, points, skills, gear }`
- `state.quests = { main: {beat,id,status,progress,need}, active[], done[] }`
- Commands: `unlockSkill`, `equipGear`, `unequipGear`. Origin only at `addPlayer({ origin })`.

### Effects

`A.rpg.bonuses(state, playerId)` feeds administer / reload / range / baton / sprint noise /
Haven heal / craft cost / wall HP / pack size / loot / appeal / escort resume / commander rally.

### Connector / view

- Title Origin select. HUD XP bar + quest tracker. Panel **K**: trees, gear, quests.
- Toasts: level_up, skill_unlocked, quest_ready / quest_done, gear_equipped.

### Tests (`tests/engine/m7.test.js`)

T65 origin + bonuses — T66 XP / level / points — T67 unlockSkill prereqs — T68 gear —
T69 quests — T70 administer/reload bonuses — T71 migrate + replay. **71/71 tests pass** (T01-T71).

### Known M7 gaps

- No portraits / voiced main thread. No respec. No gear durability or set bonuses.
- Charm / headlamp crafts + Hardcore / hive boss loop shipped in M8.

## L4 - M8 as-built (Hive bosses, Hardcore, tutorial, polish)

Goal met: **Hive / Broodmother** on tier ≥ `hive.minTier`, **Hardcore**, tip **tutorial**,
charm/headlamp crafts, Map/HUD hive cues. Deferred: spitter roster, prestige boards, voiced tutorial, full art/audio.

### Engines / data

- `src/engine/world/hive.js` — seeded `zone.hive`, `challenge`, phases + adds, `requiresClear`, `step`.
- `src/engine/session/tutorial.js` — tip rail from `data/tutorial.json`; skip; Hardcore starts skipped.
- RNG stream `HIVE` (golden regenerated). `balance.hive` + `combat.swarm.broodmother`.
- Recipes `craft_charm` / `craft_headlamp`; RPG `boss_killed` XP; Hardcore `xpMul` via meta.
- Beacon dawn: tier ≥ minTier and !`hive.cleared` → stay contested (`contest_hold` with `hive: true`).
- Hardcore: `permissions.canPause` false; overwhelm → `player_dead` (no Haven respawn).

### Commands / events

`challengeHive`, `skipTutorial`, `tutorialHint`. Events: `hive_awakened`, `boss_phase`,
`boss_killed` / `hive_cleared`, `player_dead`, `tutorial_step`, `tutorial_done`.

### Connector / view

Title Hardcore checkbox; HUD tip rail + boss bar + hive prompt; Map zone line + canvas fallback
show hive; actors scale Broodmother; interact (F) challenges when in range.

### Tests (`tests/engine/m8.test.js`)

T72–T78. **78/78 tests pass** (T01–T78). Browser smoke: title Hardcore, tip + skip, Map hive text,
dormant hive prompt, Hardcore HUD tag; zero script console errors.

### Known M8 gaps

- Prestige / hardcore leaderboards. Multi-boss roster / spitter. Zone regression on outpost fall.
- Voiced tutorial. Full art/audio pass.

## L4 - M9 as-built (Couch co-op)

Goal met: layouts, Leader Focus, fullscreen Defense (suspend + 3 s grace), pure padmap +
gamepad connector, mid-session join/leave, multi-viewport scissor + pane chrome. Deferred:
rebind UI, QUAD mini-map tile, pad aim-assist, per-pane Map pan, LAN (M10).

### Engines / data

- `src/engine/session/couch.js` — layout/panes, Leader Focus, fullscreen suspend/grace, paneRects.
- `src/engine/session/padmap.js` — pure Gamepad → intent/actions (no DOM).
- `balance.couch` layouts + graceSec; auto-bump layout when seat count exceeds pane count.

### Commands / events

`setLayout`, `setLeaderFocus`, `setTopShare`, `assignPane`, `setFullscreenDefense`.
Events: `layout_changed`, `leader_focus*`, `pane_assigned`, `fullscreen_defense`,
`player_suspended`, `grace_started`.

### Connector / view

Esc menu layout picker + Leader Focus + Fullscreen Defense; gamepad poll (A claims seat);
HUD pane chrome / SUSPENDED tags; Three.js scissor multi-viewport when layout ≠ FULL.

### Tests (`tests/engine/m9.test.js`)

T79–T85. **85/85 tests pass** (T01–T85).

### Known M9 gaps

- Per-pane Map/Defense pan for non-active seats. Pad rebind / aim assist. QUAD mini-map tile.
- Full LAN co-op is M10.

## L4 - M10 plan (LAN co-op)

Goal: HOST_LAN.bat, headless Node server, WebSocket NetTransport, handshake (data hash),
prediction/interpolation, lobby, reconnect. Gate after M9 couch RC is accepted.

### Scope (ship) vs stretch (defer)

| Ship in M10 | Defer |
|-------------|-------|
| Zero-dep Node host serving files + WS | UPnP / relay |
| NetTransport parity with LocalTransport | Cross-play / matchmaking |
| Data-hash handshake; lobby join/leave | Dedicated server farms |
| Client prediction of own movement; remote interp | Full rewind rollback |

### Tests T86+

Transport parity — handshake reject — lobby join — prediction determinism — reconnect —
migrate/replay. Gate: sync-data, ALL PASS, two-browser smoke.
