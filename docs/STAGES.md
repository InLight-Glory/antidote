# ANTIDOTE (antidote2) - FPR Stages

Stage `Sn` is milestone `Mn` of the FPR overhaul for **antidote2**
(see `docs/ANTIDOTE_OVERHAUL_SUMMARY.md` Part F).
Each stage ends playable and with `node tests/run.js` ALL PASS.

| Stage | Milestone | Scope | Status |
|-------|-----------|-------|--------|
| S0 | M0 | Snapshot & scaffolding: archive FPS sandbox; data/engine/net/connector/view layout; seed, chunk, clock engines; 4-slot session, leader, permissions, safe-zone rule; LocalTransport; test runner T01-T17; throw-away harness | **BUILT** |
| S1 | M1 | FP walking sim: first-person controller + third-person toggle (V), CameraRig; collisions, vault, fog, rain; procedural low-poly trees/rocks/buildings; tests T18-T24 | **BUILT** |
| S2 | M2 | The Restore loop: hosts + senses AI, tranq/reload/aim, hold-E cure, swarm waves, baton, gadgets, stabilize, HUD + compass; tests T25-T34 | **BUILT** |
| S3 | M3 | Outpost & escort: HQ, appeal, perks, stash + grid inventory, crafting, saves; tests T35-T43 | **BUILT** |
| S4 | M4 | Zones & the Map: zone grid, infestation/heat, beacon capture, live top-down Map with building placement, POI buildings; tests T44-T50 | **BUILT** |
| S5 | M5 | Base build + tower defense: isometric Defense view, walls/turrets/traps, raid pathing, forecast, economy; tests T51-T57 | **BUILT** |
| S6 | M6 | Survivors RTS: roles, Map-view orders, tactical pause rules, squad wheel, morale, alerts; tests T58-T64 | **BUILT** |
| S7 | M7 | RPG layer: creation, XP, 4 skill trees, gear, quests | **BUILT** |
| S8 | M8 | Hive bosses, Hardcore, tip tutorial, charm/headlamp crafts, Map/HUD hive cues; tests T72-T78 | **BUILT** |
| S9 | M9 | Couch co-op: leader/permissions UI, gamepads, per-pane cameras/HUDs, layouts, Leader Focus, fullscreen Defense | PLANNED |
| S10 | M10 | LAN co-op: HOST_LAN.bat, headless Node server, WebSocket NetTransport, handshake (data hash), prediction/interpolation, lobby, reconnect | PLANNED |

## Gate for closing a stage

1. `node tools/sync-data.js --check` OK.
2. `node tests/run.js` ALL PASS (new tests for the stage's behaviour included).
3. Browser smoke over http: zero console errors, the stage's features exercised.
4. `docs/iceberg.md` L4 updated to as-built; this table updated.
5. Next stage's L4 written before its code starts.
