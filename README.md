# antidote

**Project: antidote2.** Status: FPR overhaul, stage S9 / milestone M9 **BUILT** (S0-S8 / M0-M8 before it).
ANTIDOTE is being rebuilt in this folder as a First-Person Restorer (FPR). The
current playable entry (`index.html`) is the first-person restore loop on the new
pure, deterministic, multiplayer-ready engine. The previous antidote2 FPS
sandbox (`index.php` and its root files) is archived byte-identical in
[`archive/fps_v1_2026-12-17/`](archive/fps_v1_2026-12-17/). The old root files
are still in place but nothing new depends on them.

Docs: [`docs/STAGES.md`](docs/STAGES.md) (S0-S10 roadmap) · [`docs/iceberg.md`](docs/iceberg.md) (architecture L1-L4) ·
[`docs/STANDARDS.md`](docs/STANDARDS.md) (rules) · [`docs/ANTIDOTE_OVERHAUL_SUMMARY.md`](docs/ANTIDOTE_OVERHAUL_SUMMARY.md) (design) ·
[`docs/VISUAL_CHECKS.md`](docs/VISUAL_CHECKS.md) (shot and model checks).
Legacy guides for the archived sandbox: [`aiPlan.md`](aiPlan.md), [`aiPlanLoop.md`](aiPlanLoop.md).

## FPR M0 - what is built

- Pure engines in classic `<script>` IIFEs on `globalThis.ANTIDOTE` (`src/engine/`): seeded RNG with
  per-chunk streams, a day/night clock, a command queue (8 per tick per player, sorted by slot then seq),
  4 player slots with a leader, permissions, the safe-zone rule, chunk generation as data with
  persistent `chunkState`, multi-player streaming, and a fixed 60 Hz session host.
- `src/net/LocalTransport.js` uses the same interface the LAN `NetTransport` will use (M10).
- Data in `data/*.json`, mirrored to `data/*.json.js` so the game runs from `file://` without a server.
- 17 Node tests (T01-T17) that run the engines in a `vm` sandbox where `Math.random` and `Date` throw.

## FPR M1 - what is built

- First-person controller with pointer-lock mouse look, plus a third-person over-the-shoulder view (V)
  through a CameraRig that pulls in when trees or buildings are in the way.
- Capsule collisions against trees, rocks, nests and POI buildings; 0.4 m step-up; Space vaults obstacles
  up to 1.2 m (or jumps when there is nothing to vault); gravity and terrain grounding.
- Deterministic weather per seed: rain cycles every 180 s with fog closing in; rain streaks around the camera.
- Low-poly procedural pines, oaks, rocks and per-kind POI buildings (shack, depot, watchtower).
- 7 more tests (T18-T24): collision, step-up, vault/jump, view toggle, look clamps, weather, grounding.

## FPR M2 - what is built (the Restore loop)

- Infected hosts spawn near uncured nests in loaded chunks (up to 12): Drifters (1 dart), Howlers (scream,
  raise heat) and Brutes (2 darts). They patrol, investigate noise and chase players they see.
- Weapons: tranq pistol (hosts only, stuns), baton (hurts the swarm, only shoves hosts), purge launcher
  (swarm only). RMB aims (zoom, longer range, slower walk); R reloads; flares distract the swarm; stims heal.
- Restore: stand by a subdued host and hold E for 2.5 s (loud), then protect the patient for 9 s while two
  swarm waves attack. Success restores the host (it greets you and follows); if the swarm gets through, the
  patient is lost.
- Noise and senses: sprinting, firing and administering are heard (rain masks it); hosts see in a cone.
- 100 health; the swarm, hosts and hard landings hurt. At 0 you are overwhelmed: back to the Haven with half
  health, and any patient in your care is lost. The Haven heals and restocks your kit.
- HUD: compass pip to the nearest infected host, health, weapon/ammo, HOLD E prompt, stabilize progress and
  patient vitals, noise ring. Low-poly hosts (cyan when subdued) and insectoid swarm.
- 10 more tests (T25-T34) for spawns, weapons, administer/stabilize, noise, overwhelmed, compass, determinism.

## FPR M3 - what is built (Outpost & escort)

- The Haven is now the **HQ** with three modules: Stash, Workshop and Infirmary (heals 3x faster), each
  labelled in the world. Walk up to a module to see its prompt.
- **Escort**: a restored host follows you. Bring it inside the HQ ring and stay nearby for 4 s while it
  decides (gold ring + appeal bar). Most stay and become **survivors** with a name, a role and a **perk**
  for the whole team: Field Medic (faster administer), Light Step (quieter sprint), Scavenger (+1 loot).
  A patient that was badly hurt, or a howler, may refuse and walk away. If you are overwhelmed on the way,
  the survivor waits where it stood until someone comes back for it. Survivors go to a post around the HQ
  and add resources to the stockpile over time.
- **Inventory** (I): 6x4 backpack grid; at the Stash an 8x6 stash grid. Click a stack and then a slot to
  move, merge or swap; Shift+click sends a stack to the other side. Loot (F on a crate) goes into the
  backpack; reloads and gadgets refill from it.
- **Crafting** at the Workshop (I to open the panel): tranq pack (6 darts), flare, stim, purge canisters,
  from scrap / wood / metal / components / food in the backpack, stash or stockpile.
- **Save / load**: Esc opens the menu (Resume / Save / Load / Quit to title); the title screen has
  **Continue**. One save slot in the browser's localStorage (`antidote2.m3.save`).
- 9 more tests (T35-T43) for the HQ, escort/appeal, inventory, crafting, save round trip and M2 migration,
  perks and determinism.

## FPR M4 - what is built (Zones & the Map)

- The world is split into **zones** of 3x3 chunks (144 m). Each zone has a seeded tier and **infestation**
  (0-100 %) and a state: **infested**, **contested**, **restored** or **thriving**. The Haven zone starts
  restored (it turns thriving once 5 survivors live at the HQ). Walking into a zone scouts it; on the Map,
  pointing at an unscouted zone next to a scouted one and pressing P scouts it too.
- Restoring hosts (-12), curing nests (-8) and killing swarm (-1) lower the infestation of the zone they
  happen in. **Heat** comes from noise; a hot zone with no beacon slowly gets worse.
- **Map view** (M) is a live top-down map: zones are tinted (purple infested, amber contested, gold
  restored, green thriving) and labelled with name, tier and infestation; unscouted zones are dark. Drag
  with the right mouse button to pan, wheel to zoom, H to recentre.
- The **leader** places buildings from the Map: **1** Beacon (3 scrap + 2 wood), **2** Stockpile (2 wood),
  **3** Outpost marker (1 scrap). A ghost shows where it goes (cyan valid, red invalid with the reason);
  click to place, X removes the building under the cursor. Other players see the Map but are refused.
  Cost comes from the HQ stockpile first, then the stash.
- **Beacon contest**: a beacon makes its zone **contested**. Swarm waves come for it every 40 s (bigger at
  night and in hot zones); with a player within 60 m they attack the beacon (300 HP), otherwise the beacon
  just takes the damage. Lose the beacon and the zone goes back to infested (at least 40 %). Hold it until
  **dawn** with infestation at or below 50 % and the zone is **restored**; a later dawn at or below 10 %
  makes it **thriving**. The HUD card shows the current zone, its infestation bar, beacon HP and next wave.
- **POI buildings** (shack, watchtower, depot): stand at one and press F to search it once; 1-3 items go
  into the backpack. Searched POIs stay searched (also after a save). At a Stockpile, F deposits the
  backpack's raw resources into the HQ stockpile.
- Saves keep zones, buildings and searched POIs (M3 saves load and gain the zone grid).
- 7 more tests (T44-T50) for zone keys and seeding, reveal/infestation, leader-only placement, the beacon
  contest (waves, destroy, hold to dawn, thriving), POI loot-once and persistence, save/load and a
  deterministic Map replay.

## FPR M5 - what is built (Base build + tower defense)

- **Defense view** (B): leader only, and only while standing near the HQ (or a restored-zone outpost
  marker). Elevated iso camera with RMB pan, wheel zoom, H recentre. Leaving the outpost range forces
  Field.
- The leader places **walls, gates, dart/purge turrets, flare towers, repel plates and flare mines**
  (keys 1-7). Costs come from the stockpile then the stash. Walls/gates become collision solids; X
  removes a defense piece under the cursor (no refund).
- **Turrets** auto-fire the swarm only (never hosts). Flare towers pulse flares; mines and plates shove
  swarm away on contact.
- **Night raids**: at dawn a forecast names tonight's side (weakest wall arc) and strength; at dusk the
  swarm attacks that side (or deals abstract damage if nobody is nearby). Walls and the **HQ core**
  (500 HP) take damage; a dawn report follows. Raid swarm may cross the Haven ring.
- HUD shows HQ core HP, tonight's forecast / active raid, and the fortify palette.
- 7 more tests (T51-T57). Full suite was T01-T57 before M6.

## FPR M6 - what is built (Survivors RTS)

- Survivors have **roles** (guard, medic, builder, hauler, scout, farmer, radio) and **stances**.
- From the **Map**, press **O** for order mode: select survivors, pick an order (1-8: move, hold,
  patrol, follow, man post, gather, retreat, assist-cure), click the ground to issue it.
- **Space** on the Map (everyone safe in the Haven) toggles **tactical pause** — the world clock
  freezes but orders still apply. Space again resumes. Field Space stays jump.
- **Morale** rises/falls with raids, breaches and deaths; very low morale can make a survivor leave.
  Swarm can kill survivors outside the Haven (perk lost). An **alert rail** shows recent events.
- 7 more tests (T58-T64). Full suite was T01-T64 before M7.

## FPR M7 - what is built (RPG layer)

- **Origin** at the title screen (Survivor / Field Medic / Ranger / Engineer / Quartermaster) sets
  permanent bonuses. Unspecified joins default to Survivor (neutral) so older tests stay stable.
- **XP** from restores, nest cures, swarm kills, joins, zone restores, raid survival and quests;
  level-ups grant skill points (cap 30).
- Four **skill trees** (Restorer, Warden, Quartermaster, Commander) with 3 nodes each; unlock with
  points (prereqs enforced).
- **Gear** slots (vest, headlamp, boots, gloves, charm, backpack): craft or loot into the pack, then
  equip from the character panel. Bonuses stack with origin and skills.
- Short **quest** thread: three main beats + a Nest Sweep contract; HUD tracker + toasts.
- Panel **K**: level / XP / trees / gear / quests. HUD shows an XP bar and active quests.
- 7 more tests (T65-T71). Full suite was T01-T71 before M8.

## FPR M8 - what is built (Hive bosses, Hardcore, tutorial)

- **Hive** sites on tier ≥ 2 zones (seeded `HIVE` RNG stream). Lower infestation, then **F** near the
  hive to challenge the **Broodmother** (phases + add spawns). Kill it to clear the hive; tier ≥ 2
  zones cannot restore at dawn until `hiveCleared`.
- **Hardcore** title checkbox: no tactical pause; overwhelm is permanent death (no Haven respawn).
- Short **tutorial** tip rail (skippable with **X**); Hardcore starts with tips skipped.
- Crafts: **Charm of Hope** and **Headlamp**. Boss kill grants XP. Map labels show hive status;
  HUD has a boss bar and a dormant/ready hive prompt.
- 7 more tests (T72-T78). Full suite was T01-T78 before M9.

## FPR M9 - what is built (Couch co-op)

- **Layouts** FULL / H2 / V2 / TOP1_BOTTOM* / QUAD (leader Esc menu). Auto-bumps when seats join.
- **Leader Focus**: leader Map/Defense takes the top pane; restores on return to Field.
- **Fullscreen Defense** (couch/solo, everyone safe): freezes other locals (suspended + invuln);
  3 s grace on exit; ends on unsafe / wall breach / leader exit. LAN never.
- **Gamepads**: pure padmap + connector poll; press **A** to claim a free seat (P2+). P1 stays KB+M.
- Multi-viewport Three.js scissor + HUD pane chrome. Mid-session `joinLocal` / `leaveLocal`.
- 7 more tests (T79-T85). Full suite is T01-T85.

## Run tests (Node 18+, no npm install)

```bash
node tools/sync-data.js            # regenerate data/*.json.js mirrors + data/_hash.json.js
node tools/sync-data.js --check    # fails if mirrors are stale
node tools/make-golden-rng.js      # only when intentionally changing the RNG
node tests/run.js                  # T01-T85, must be ALL PASS
node tests/run.js T12              # run tests whose name contains "T12"
```

## Play the harness

Windows: double-click [`.start/start-server.bat`](.start/start-server.bat). It serves the repo (port 8777, or the next free local port if Windows has reserved 8777) and opens the browser. Close that window to stop the server.

```bash
python3 -m http.server 8777
# open http://localhost:8777/   (or double-click index.html: file:// also works)
```

Title screen: seed text, **Origin**, **Hardcore**, 1-4 local (couch) players, 0-3 simulated LAN players,
difficulty; **New game** or **Continue** (loads the save).
URL flags: `?autostart=1` skips the title, `?seed=<text>` sets the seed (`antidote` starts in rain, `wet`
starts dry), `?load=1` continues the save, `?canvas=1` forces the canvas-2D fallback (used automatically when the Three.js CDN is unreachable).

Click the 3D view in Field to capture the mouse (pointer lock); Esc releases it (a second Esc opens the menu).

| Key | Action |
|-----|--------|
| WASD | move |
| Mouse | look (after clicking the view) |
| Space | jump; vault when a low obstacle (<= 1.2 m) is just ahead |
| V | toggle first / third person (Field only) |
| Shift | sprint |
| C | crouch (toggle) |
| Left / Right arrows | turn |
| LMB | fire the current weapon (when the mouse is captured) |
| RMB (hold) | aim: zoom, full range, slower walk |
| 1 / 2 / 3 | tranq pistol / baton / purge launcher |
| R | reload |
| Q | use gadget (flare or stim) |
| G | switch gadget |
| E (hold) | administer the antidote to a subdued host in reach |
| Tab | control the next local player |
| L | pass leadership |
| M | Map view (everyone): RMB drag pan, wheel zoom, H recentre, P scouts the zone under the cursor |
| O (Map) | toggle order mode (select survivors, 1-8 orders, click ground) |
| Space (Map, safe) | tactical pause / resume |
| 1 / 2 / 3 (Map build, leader) | pick Beacon / Stockpile / Outpost marker; click to place; 0 or Esc clears; X removes |
| B | Defense view (leader near HQ / restored outpost only) |
| 1-7 (Defense, leader) | Wall / Gate / Dart turret / Purge turret / Flare tower / Repel plate / Flare mine; click to place; X removes |
| F | interact: loot / cure nest / POI search / stockpile deposit / challenge hive (when ready) |
| X | skip tutorial tip rail |
| I | inventory: backpack, stash (at the Stash), crafting (at the Workshop) |
| K | character: skill trees, gear, quests |
| Esc | menu: resume / save / load / quit (closes inventory / character first) |
| P | mark a point of interest |

Safe zone: the Haven ring (radius 18 m at the origin). In Map or Defense view you are invulnerable only
inside it; outside you are EXPOSED (auto-crouch, no sprint). Field view never grants immunity.
