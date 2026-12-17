# ANTIDOTE - Iceberg (architecture L1-L4)

Project: **antidote2**. Status: **S2 / M2 BUILT**; **S3 / M3 in progress** (2026-12-17). Previous antidote2 FPS build: `archive/fps_v1_2026-12-17/` (Three.js FPS/RTS sandbox, `index.php`).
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
permissions, commandset), **world** (chunks, collision, weather), **combat** (noise, senses, weapons, hosts,
swarm, restore; M2). Later stages add zones, base, survivors, rpg.

## L3 - Module map and data flow

```
data/                     balance.json items.json perks.json  (+ GENERATED *.json.js, _hash.json.js)
src/manifest.json         load order (groups: data, engine, net, connector, view, boot)
src/engine/core/          rng events ids data clock commands host
src/engine/session/       players permissions commandset
src/engine/world/         chunks collision weather
src/engine/combat/        combat noise senses weapons hosts swarm restore
src/net/                  LocalTransport
src/connector/            dataConnector sessionConnector input worldConnector hudConnector app
src/view/render/          cameraRig weatherFx actors renderer
src/view/ui/              hud title harness.css
tools/                    load-engine sync-data make-golden-rng
tests/                    lib run engine/m0.test.js engine/m1.test.js engine/m2.test.js golden/rng.json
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
| input | key events, pointer-locked mouse deltas and buttons (targets from app) | `input` (one per frame via `flush`, carries look deltas and `aim`), `setView`, `setMode`, `passLeadership`, `interact`, `markPoi`, `fire`, `reload`, `setWeapon`, `useGadget`, `setGadget`, `administer` commands; Tab active player | hud toasts |
| worldConnector | `state.world.loaded`, `chunkState`, `worldSeed`, `state.combat` | `generateChunk` + `applyChunkState`, `collision.solidsForSpec`, renderer add/remove, `syncCombat(combatView)` | renderer (actors) |
| hudConnector | snapshot state | view-model (+ view, grounded, vaulting, weather, `combat`), toast text | hud, renderer |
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

## L4 - M3 planned (Outpost & escort)

Goal: turn restored hosts into survivors at an HQ outpost. Escort them home, run an
**appeal** so they choose to stay, unlock a **perk**, use a **6x4 grid backpack** +
**outpost stash**, **craft** basic ammo/gadgets at the Workshop, and **save/load**
the JSON session (connector persists; engine stays pure).

Zone capture / multi-outpost network / TD walls stay M4–M5. M3 has **one HQ** at the
Haven (always established when a session starts).

### State additions

```
state.base = {
  hq: { x:0, z:0, radius, tier:1, modules: {stash:true, workshop:true, infirmary:true} },
  stash: { grid: [cell|null x W*H], w:8, h:6 },   // larger than backpack
  survivors: [survivor],
  stockpile: { scrap, wood, metal, components, food, water }  // quick resource counts
}
survivor = { id, name, kindWas, trait, role, morale, loyalty, perkId|null,
             x,z,y, yaw, fsm: escorting|appealing|idle|working,
             escortPlayerId|null, appealProgress, joinedTick }
player += {
  inv: { w:6, h:4, grid: [cell|null x 24], quick: [itemId|null x 5] },
  nearStash: bool, nearWorkshop: bool
}
cell = { itemId, qty } | null
state.meta = { saveVersion: 1 }  // for fromState migration notes
```

Host `restored` transitions: on restore, host becomes escorting survivor-candidate
(still in combat.hosts OR moved to base.pendingEscorts). Arriving within HQ radius
starts `appealing`. Appeal succeeds → `base.survivors` + perk; fails → leaves map.

### Modules (new)

| File | Role |
|------|------|
| `src/engine/base/outpost.js` | HQ create, inRadius, module flags, heal/resupply hooks |
| `src/engine/base/inventory.js` | grid pack/unpack, stack merge, transfer player↔stash, validate |
| `src/engine/base/craft.js` | recipes from data; craft if workshop + ingredients |
| `src/engine/base/appeal.js` | appeal formula (compassion stats, howler/brute mods, morale) |
| `src/engine/base/survivors.js` | escort follow to HQ, idle at base, perk list apply |
| `src/engine/base/base.js` | tick glue; export API on ANTIDOTE.base |
| `data/recipes.json` (+ mirror) | craft recipes |
| `data/perks.json` | already exists — wire real perk effects lightly |

### Commands (not leaderOnly unless noted)

- `invMove` {from, to, indexFrom, indexTo} — backpack slots / quick / stash when in range
- `craft` {recipeId} — requires nearWorkshop + ingredients
- `appealChoice` optional UI confirm — or auto-resolve when progress hits 1
- `openPanel` is view-only; engine only cares about transfers/craft
- Save/load: **connector** calls `host.getState()` / `createHost({fromState})`; View writes
  `localStorage` key `antidote2.m3.save` (never in engine)

### Appeal formula (deterministic)

```
score = 0.55
  + 0.15 if player restored this host (always)
  + 0.10 if hostsHealedThisSession >= 2
  + 0.10 if stim used during stabilize (track flag)
  - 0.15 if howler / -0.05 brute difficulty
  + perk noise from host id hash in [0, 0.1)
stay = score >= 0.5
```

Duration ~4 s standing in HQ radius with player nearby; progress ticks up.

### Crafting (minimal recipes)

- `craft_tranq_pack`: 2 scrap + 1 components → 6 tranq_dart
- `craft_flare`: 1 scrap + 1 wood → 1 flare
- `craft_stim`: 1 food + 1 components → 1 stim
- `craft_purge`: 2 metal + 1 components → 2 purge_canister

### Escort

Restored hosts follow rescuer (already M2) until `inHqRadius`; then appealing.
If player dies / overwhelmed mid-escort: candidate waits at last pos (or lost if far).

### Perks (light)

On join, assign perk from `data/perks.json` by kind; apply simple modifiers already
readable by combat (e.g. +ammo capacity, quieter sprint, faster administer — pick 3).

### Overwhelmed update

Wake at HQ (Haven) as now; stash/inventory persist; escort candidates outside HQ may be lost.

### View / HUD

- Tab (or I): toggle inventory grid; when in HQ stash pane split
- Craft panel when near workshop (list recipes + Craft button / key)
- Survivor count + last perk toast on successful appeal
- Save/Load buttons on title screen + Esc pause menu (solo/couch only if easy)
- HQ marker ring already Haven — label "HQ"

### Tests (T35+)

- T35 HQ exists at origin; inRadius true inside / false outside
- T36 restored host escorts then appeals; stay adds survivor + perk
- T37 appeal fail removes candidate (deterministic seed cases)
- T38 inventory stack/merge; transfer to stash only in range
- T39 craft consumes ingredients and grants output; fails if missing
- T40 getState/fromState round-trip preserves inv, stash, survivors, combat
- T41 connector-save shape: JSON.stringify state deep-equal after parse
- Keep T01–T34 green; T12 still deterministic

### Explicitly out of M3

Multi-zone beacons, TD placement, Map build queue, full RTS orders, RPG trees, lure gadget polish.
