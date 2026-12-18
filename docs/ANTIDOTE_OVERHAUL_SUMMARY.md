# ANTIDOTE - FPR Overhaul Summary

**Project: antidote2** (`InLight-Glory/antidote`). This is the overhaul for *this* folder. Parts A–F are the design; Part G is what antidote2 built in S0/M0; Part H is the scaffold recipe if needed again.

```text
ANTIDOTE — FPR OVERHAUL: FULL SUMMARY (antidote2)
==================================================================
Written: 2026-12-17      Project: antidote2 (InLight-Glory/antidote)
Full docs: SPEC_FPR_OVERHAUL.md (design), iceberg.md (architecture L1-L4),
           STANDARDS.md (rules), dev_ideas.md DI-012.
In THIS repo: docs/iceberg.md, docs/STANDARDS.md, docs/STAGES.md. SPEC_FPR_OVERHAUL.md
           and dev_ideas.md are not yet written here.

HOW TO USE THIS FILE
  Part A-F describe WHAT the overhaul is for antidote2. Part G describes WHAT
  IS BUILT (M0) in this folder; M1 as-built is in docs/iceberg.md L4. Part H is the scaffold recipe if needed again.
  Tags: [DECIDED] = owner said so.  [PROPOSED] = my recommendation, changeable.
        [BUILT] = exists in code and tested.  [PLANNED] = spec only.


=====================================================================
PART A. WHAT CHANGED AT THE TOP LEVEL
=====================================================================
FROM: antidote2's Three.js r128 FPS/RTS/TD sandbox (index.php, PointerLock,
      curing mechanic, base building, wood/stone economy). Archived
      byte-identical at archive/fps_v1_2026-12-17/.  [DECIDED]
TO:   ANTIDOTE (antidote2) as a FIRST-PERSON RESTORER (FPR) — walk a broken
      low-poly world, CURE the infected instead of killing them, and use the
      people you save to take back zone after zone.  [DECIDED]

Visual/feel reference: DeadPoly (Steam 1621070) — low-poly arcade survival
looter-shooter with base building, crafting, scavenging, leveling, questing.
RTS-view reference: Heart of Muriet (Steam 1368160) — for ORDER STYLE,
pause-and-order, happiness/morale UI feel only (its camera is not described
on its store page; nothing about it is claimed beyond that).
Note: only the store pages were read; mechanics beyond them are unverified.

GENRE STACK  [DECIDED] — an FPR core with four sub-games, all interlocking:
  1. FPR            first-person play: sneak, aim, tranquilize, cure, fight
                    the swarm, scavenge.
  2. Zone capture   strategic goal: restore zones one by one.
  3. Tower defense  fortify outposts, survive night raids, run base economy.
                    / base mgmt
  4. RTS (light)    command the survivors you saved: send troops, assign
                    resource gatherers, garrison, escort, assist cures.
  5. RPG            character creation, 4 skill trees, gear, quests.

DESIGN PILLARS (carried over from the project's vision doc):  [DECIDED]
  1. Compassion rule: infected HOSTS are never killed (patients). Only the
     SWARM (the parasite's soldiers) can be killed. Every weapon respects it.
  2. Saved people CHOOSE to stay (appeal system) and become part of the base.
  3. You have a vested interest in the base; losing it hurts.
  4. The swarm is a real threat; raids happen whether or not you watch.
  5. The map is seeded: same seed = same world; changes are remembered.
  6. Systems overlap and reward planning ahead. A feature that connects to no
     other system doesn't ship (interlock matrix in spec 4.10 is the checklist).
Tone: no gore, no human death imagery; swarm are insectoid soldier-ants.
      Teen/E10+-style.  [PROPOSED]


=====================================================================
PART B. THE THREE VIEWS / CAMERA MODES  [DECIDED by owner]
=====================================================================
  MODE     CAMERA                      USED FOR                          KEY
  Field    FIRST PERSON, with a        everything else: explore, sneak,   V toggles
           THIRD-PERSON toggle         restore hosts, combat, scavenge,   1st <-> 3rd
                                       interiors, talk, craft, inventory
  Map      TOP-DOWN (true overhead)    the RTS/strategy map: zone state,  M
                                       PLACING BUILDINGS (outposts,
                                       beacons, modules, stockpiles,
                                       supply lines), SENDING TROOPS,
                                       sending resource-gathering NPCs,
                                       stances/patrols. EVERY player can
                                       open their own Map to pan, zoom and
                                       mark points of interest in their
                                       player color. Commands = leader only.
  Defense  ISOMETRIC (ortho Defense    tower-defense: place/upgrade towers,  B
           camera; antidote2 FPS       turrets, walls, gates, traps around
           build had none yet — M0     an outpost; watch/steer a raid.
           harness has a temp one)     LEADER ONLY.

Rules:
  - One world, one simulation. The cameras are views of the same scene;
    switching never reloads anything. A build queued from Map and one from
    Defense are the same engine command.
  - Division of placement: BUILDINGS (anything that claims land/function) are
    placed on the MAP. DEFENSIVE PIECES (turrets, towers, walls, gates, traps,
    lamps) are placed in the ISOMETRIC DEFENSE view (grid precision, sight lines).
  - Defense view needs you at/near an outpost; Map works from anywhere.
  - Hardcore mode disables tactical pause.
  - Third person: over-the-shoulder (shoulder swap X), ~2.2 m back with
    collision pull-in; same controls and hit detection; NO detection bonus in
    either view (no stealth exploit). Interiors auto-pull to first person.

SAFE-ZONE RULE (player is responsible for their location)  [DECIDED]
  - While in MAP or DEFENSE view the avatar STAYS IN THE WORLD.
  - INSIDE the base boundary (safe zone) = INVINCIBLE (cannot be damaged,
    grabbed or targeted). Shown by a shield ring + "SAFE ZONE" tag.
  - OUTSIDE the safe zone = VULNERABLE: game keeps running, avatar stands
    exposed (auto-crouch, no sprint), red "EXPOSED" banner + distance to safety.
  - Safe zone = boundary ring of a restored/established outpost (radius grows
    with tier). Under-construction or breached outposts do NOT protect you.
  - Invulnerability applies only in Map/Defense view; in field view the safe
    zone gives no immunity (still heals, wards hosts via thrive aura).
  - [BUILT in M0 as: Haven boundary radius 18 m at the origin; green ring =
    safe, red ring = exposed; enforced by the engine, not the UI.]


=====================================================================
PART C. MULTIPLAYER: COUCH CO-OP + LAN CO-OP  [DECIDED scope]
=====================================================================
PLAYERS / LEADER
  - Up to 4 players total (couch + LAN combined). One world, one base, one save.
  - ONE LEADER = the one who controls the base and defense. Default P1;
    leadership can be passed from the leader's menu; passes automatically to
    the next slot if the leader leaves/disconnects.
  PERMISSIONS
    Field play (move, restore, fight, scavenge, craft)     everyone
    Own Map view: pan, zoom, mark POIs in player color     everyone
    Map COMMANDS (build, send troops/gatherers, stances)   LEADER only
      (others send pings / build requests the leader sees)
    DEFENSE view (towers, turrets, walls, gates, traps)    LEADER only
      (others may man a turret in first person, repair walls, haul)
    Spend shared stockpile / confirm build queue           LEADER only
    Session settings (difficulty, SCREEN LAYOUT, pass      LEADER only
      leadership, kick, save/quit)
    Own inventory/loadout/skills/XP/character              everyone (per player)
  Enforced by the ENGINE (server-side in LAN), never just hidden in the UI.
  Stretch: leader can grant "Deputy" (Defense access to one outpost).

COUCH CO-OP (local split-screen)  — layouts set by the LEADER in their menu
    1 player  FULL            single pane
    2 players H2 (top/bottom) or V2 (left/right)
    3 players TOP1_BOTTOM2    1 large pane on top, 2 on the bottom
    4 players TOP1_BOTTOM3    1 large pane on top, 3 on the bottom
    3-4       QUAD            2x2 equal panes (3 players: 4th tile = live mini map)
  - Top pane = leader's by default (Map/Defense get the biggest area); leader
    can reassign panes and set the top pane share 50-70%.
  - LEADER FOCUS (default on): leader opening Map/Defense takes the top slot,
    returns afterward; others stay in Field view.
  - Each pane has its own camera rig, HUD, crosshair; one shared "rail"
    (clock, raid countdown, alerts). One WebGL canvas, one scene, one sim;
    panes use setViewport/setScissor.
  - Input: P1 keyboard+mouse or gamepad; P2-P4 GAMEPADS (Gamepad API, up to 4),
    "press a button to join" screen. No second keyboard/mouse.
    Pad map: sticks move/look, RT/LT fire/aim, A jump-vault, B crouch,
    X reload, Y interact (hold = administer antidote), R-stick click = 1st/3rd,
    Back/Start inventory/pause, leader: hold Back+Y Map, Back+X Defense.
    Light aim assist on pad only.
  - Shared: world, zones, outposts, stash, survivors, quests, clock, raid plan.
    Per player: character, inventory grid, loadout, XP, skills, followers.
  - Rules: friendly fire OFF (compassion); two players restoring together get
    an assist bonus; downed 30 s then revive with hold-E; all downed = "Overwhelmed";
    difficulty scales x(1 + 0.35*(players-1)); chunk streaming loads the UNION
    of each player's radius (radius drops to 1 with >=3 separate clusters).

  PAUSE / FULLSCREEN-DEFENSE RULES (owner's exact logic)  [DECIDED]
    - COUCH-ONLY session AND EVERY player inside a safe zone  -> the leader
      MAY fullscreen the Defense view. All other players are PAUSED/SUSPENDED:
      input ignored, avatar frozen and INVULNERABLE in the safe zone, panes hidden.
      World keeps running unless leader also uses tactical pause (Space) [D16 default].
      Ends automatically on leader exit, anyone's safe-zone status change, or
      wall_breached; 3 s invulnerability grace on return.
    - If ANY player is OUTSIDE a safe zone -> no fullscreen/pause; other
      players keep playing live and can HELP FIGHT OFF THE WAVES.
    - LAN or mixed session (any remote player) -> NO pause, NO freeze, EVER,
      even if everyone is standing in a safe zone.
    - [BUILT in M0: permissions.canPause / allInSafeZone / canFullscreenDefense
      with tests; the actual fullscreen UI arrives in M9.]

LAN CO-OP (host computer = server)  [DECIDED scope; Node approved]
  - Host double-clicks HOST_LAN.bat -> zero-dependency Node server on a chosen
    port (default 7777); prints join addresses http://<LAN-IP>:7777; optional PIN;
    serves the game files itself so joiners need only a browser.
  - Join: title -> Join LAN -> enter IP:port (+PIN), or open the URL directly.
  - AUTHORITATIVE server runs the SAME engine files headlessly in Node (engines
    are pure). Clients = Connector + View + prediction of own movement.
  - WebSocket on the same port (built-in http + crypto, minimal RFC 6455).
    Handshake carries protocol version + DATA HASH; mismatch -> clear message.
  - Snapshots ~20 Hz, remote interpolation ~100 ms, hits resolved server-side
    with <=150 ms rewind. Terrain is regenerated client-side from the seed;
    only dynamic data and chunkState deltas cross the wire.
  - Every client message is a validated command (leader-only, costs, ranges,
    rate limits). Reconnect token, lobby, drop-in/out, saves written by server.
  - Each client machine may bring 1-4 local players within the 4 total cap.
  - Security: optional PIN, name sanitizing, message size + rate limits, no
    UPnP/relay. Solo and couch stay double-click file:// with NO Node needed.
  - Node approval is scoped: zero npm dependencies, server/ folder only.
    Any npm package or other runtime needs fresh owner approval.


=====================================================================
PART D. THE SUB-GAMES (design summary)
=====================================================================
D1. FPR CORE
  Controls [PROPOSED]: FOV 75 (60-100), eye 1.65 m, pointer lock.
    WASD move, Shift sprint (noisy), C/Ctrl crouch (quiet), Space jump/vault,
    mouse look, LMB fire/strike, RMB aim, R reload, E interact (HOLD E =
    administer antidote), Q/F gadgets, 1-5 slots, Tab inventory/journal,
    M Map, B Defense, V 1st/3rd, N mute, Esc pause.
  Movement: capsule collider vs trees/rocks/walls with sliding; step-up 0.4 m;
    vault <=1.2 m obstacles (0.4 s, noisy if sprinting); stamina; small fall damage >3 m.
  THE RESTORE SEQUENCE (signature loop): Find host (compass) -> Subdue (tranq
    dart; head = faster; heavy hosts need 2) -> Administer (hold E ~2.5 s;
    LOUD, signals the swarm, waves converge) -> Stabilize (~9 s, shield the
    patient, vitals ring) -> Greet (patient wakes, one line of dialogue) ->
    Escort/recruit (slow follow to outpost; appeal decides if they stay).
  Tools (all respect compassion): Tranq pistol (->carbine->rifle, hosts only),
    Purge launcher (swarm only, AOE variant), Baton (kills swarmlings, shoves
    hosts WITHOUT harm), Antidote injector, Gadget wheel: Flare (repel),
    Lure (pulls exactly 1 infected), Distractor (draws the horde until its HP
    is gone), Stim (heal). Attachments at workbench.
  Stealth: every action emits a noise event {pos, radius, loudness}; detection
    = sight cone (scaled by light/crouch/bush) + hearing; night: you see less,
    swarm sees more; bushes halve detection; HUD noise ring + "spotted" pip.
  Inventory: grid backpack 6x4, quick slots, stash at outposts, no weight.
  Needs (hunger/thirst): optional, off in Casual.
  Failure: 0 HP = "Overwhelmed" -> wake at last outpost with penalty; nearby
    unsecured patients are lost. No permadeath unless Hardcore.

D2. INFECTED & SWARM
  Hosts (non-lethal, shove/stun): Drifter, Howler (screams, raises heat),
    Brute (2 darts), Nested Host (zone capture requirement).
  Swarm (killable): Skitter, Guard, Spitter [stretch], Broodmother (boss).
  AI: FSM (idle/patrol/investigate/chase/attack/stunned/distracted/lured/flee),
    flow fields on 2 m nav grid, LOD ticks, raids resolve while player away.
  HEAT per zone 0-100: noise raises, time lowers; high heat spawns hordes.

D3. WORLD
  World -> Zones (~3x3 chunks, ~144 m) -> Chunks (48 m) -> props/buildings.
  Seeded end to end. POIs: enterable buildings from modular room kits, loot
  containers with tiered tables. Weather: rain masks noise but lowers sight,
  fog shortens sight both ways, storm lightning reveals you. Day length 12 min.

D4. ZONE CAPTURE
  Zone: Infestation 0-100, Hive (+ boss from tier 2), Beacon site, 3-6 POIs, tier.
  States: Infested -> Contested -> Restored (hive beaten + beacon held through
  one night raid) -> Thriving (>=5/10/15 survivors). Zones REGRESS if their
  outpost falls. Loop: Scout -> reduce Infestation -> Anchor (build Beacon)
  -> Hive -> Hold through the first night.

D5. BASE MANAGEMENT & TOWER DEFENSE
  Outposts network (one per restored zone, one is HQ). Perimeter (fence, wall,
  gate, barricade), towers/turrets (dart turret survivor-manned, purge turret,
  flare tower, lure speaker, searchlight), traps (no lethal-to-host: nets,
  flare mines, repel plates), modules (Infirmary, Workshop, Watchtower, Farm,
  Well, Radio, Barracks, Stash), comfort (lamps, benches).
  Raids: swarm picks the weakest/noisiest side, attacks wall segments (HP) and
  manned turrets; forecast at dawn via Watchtower; resolve with or without you.
  Phases: Prepare (day) -> Dusk alert -> Defend (night) -> Dawn report.
  Economy: Scrap, Wood, Metal, Components, Food, Water, Ammo.

D6. SURVIVORS & RTS (Map view is the command view)
  Survivors: name, trait, role skills, morale, loyalty, perk (lose them = lose
  perk). They CHOOSE to stay (appeal formula). Roles: Guard, Medic, Builder,
  Hauler, Scout, Farmer, Radio-Op.
  Orders: Move, Man post, Patrol, Hold, Follow me, Escort, Gather/Haul,
  Assist-cure, Scavenge, Retreat. Stances: Hold, Defend post, Aggressive,
  Skittish + one-click Auto-defend / Auto-work.
  Heart-of-Muriet-style UX: pause-and-order (Space, only under safe-zone rule),
  happiness panel, scouting before expanding, world reacts (fire, flooding,
  breach cascades), alert rail, speed controls, voxel-leaning outposts.
  Zoom levels: world -> zone -> outpost (1 m placement grid).

D7. RPG
  Character creation with Origins (Field Medic, Ranger, Engineer,
  Quartermaster). XP weighted to compassion (cures big, swarm kills small).
  Level cap 30; 4 trees: Restorer, Warden, Quartermaster, Commander.
  Quests: zone contracts, survivor stories, 7-10 beat main thread (text+audio).
  Gear slots: backpack, vest, headlamp, boots, gloves, charm.

D8. LOOK
  Flat-shaded chunky low-poly, 2-4 tone palettes, fog, warm "restored" islands
  vs cold infested land. Three.js r160 bundled/offline; perspective camera for
  field, ortho iso camera for Defense, overhead for Map; remove the old 1/3-res
  upscale. Instancing for trees/rocks; vertex colors, no texture files.
  One scene, four camera rigs (first, third, topdown, iso) behind one
  CameraRig interface. Spatial Web Audio.
  Perf budget: 60 fps on integrated GPU @1080p, <=250 draw calls, <=300k tris.


=====================================================================
PART E. ARCHITECTURE RULES  [BUILT in M0]
=====================================================================
VEC layering: View -> Connector -> Engine -> Data. Views never touch engines;
engines never touch the DOM.
  - Engine files = classic <script> files (NOT ES modules, because file://
    blocks modules), each an IIFE registering into globalThis.ANTIDOTE.
    Load order = src/manifest.json; index.html tags must match (test T15).
  - Engines are PURE: no THREE, document, window, localStorage, performance,
    setTimeout, requestAnimationFrame, Date.now, Math.random. Randomness only
    from seeded streams. Enforced by a static scan AND a Node `vm` sandbox
    where Math.random throws.
  - State is plain JSON only (no Map/Set/functions).
  - Fixed 60 Hz step. Commands {playerId, seq, type, payload}, sorted by
    (slot, seq), 8 cmds/tick/player cap. Every command declares leaderOnly.
  - Transport interface: LocalTransport now, NetTransport (WebSocket) in M10.
  - World as DATA: chunk generation outputs ChunkSpec (not meshes). Per-chunk
    independent RNG streams (TERRAIN, NEST, LOOT, POI, ZONE, INTERIOR, WEATHER).
  - Persistence: chunkState {taken, cured} so unloading never undoes progress.
  - Data: data/*.json source of truth; data/*.json.js GENERATED mirrors for
    file://; data/_hash.json.js SHA-256 (LAN handshake).
  - Docs rules (STANDARDS): Iceberg docs L1-L5, dev_ideas.md, issue_tracker.md,
    dev_checker.md, archive versioning, failure-only logging
    [Engine:x]/[Connector:x]/[View:x].


=====================================================================
PART F. ROADMAP (each milestone ends playable)
=====================================================================
  M0  [BUILT]   Snapshot & scaffolding: archive antidote2 FPS sandbox; new
                layout; seed/chunk/clock engines; multi-player-ready
                foundations; test runner.
  M1  [BUILT]   FP walking sim: first-person controller + third-person toggle
                (V) + CameraRig; collisions, vault, fog, rain, procedural
                low-poly trees/rocks/buildings.  (as-built: docs/iceberg.md
                "L4 - M1 as-built"; tests T18-T24)
  M2  [BUILT]   The Restore loop: hosts + senses AI, tranq/reload/aim, hold-E
                cure, swarm waves, baton, gadgets, stabilize, HUD + compass.
                (as-built: docs/iceberg.md "L4 - M2 as-built"; tests T25-T34)
  M3  [BUILT]   Outpost & escort: HQ, appeal, perks, stash + grid inventory,
                crafting, saves.  (as-built: docs/iceberg.md "L4 - M3
                as-built"; tests T35-T43)
  M4  [BUILT]   Zones & the Map: zone grid, infestation/heat, beacon capture,
                live top-down Map view with building placement, POI buildings.
                (as-built: docs/iceberg.md "L4 - M4 as-built"; tests T44-T50)
  M5  [BUILT]   Base build + tower defense: isometric Defense view, walls/
                turrets/traps, raid pathing, forecast, economy.
                (as-built: docs/iceberg.md "L4 - M5 as-built"; tests T51-T57)
  M6  [BUILT]   Survivors RTS: roles, Map-view orders, tactical pause rules,
                squad wheel, morale, alerts, persistent deaths.
                (as-built: docs/iceberg.md "L4 - M6 as-built"; tests T58-T64)
  M7  [PLANNED] RPG layer: creation, XP, 4 skill trees, gear, quests.
  M8  [PLANNED] Hive bosses, balance, polish, tutorial, Hardcore, release cand.
  M9  [PLANNED] Couch co-op: leader/permissions UI, gamepads, per-pane
                cameras/HUDs, layouts, Leader Focus, fullscreen Defense.
  M10 [PLANNED] LAN co-op: HOST_LAN.bat, headless Node server, WebSocket,
                handshake, prediction/interpolation, lobby, reconnect.

OPEN DECISIONS (defaults in use)
  D12 player cap = 4 TOTAL across couch+LAN.
  D13 gamepads required for P2-P4 (no second keyboard).
  D16 fullscreen Defense freezes only OTHER players; Space adds full world pause.
  D3 day length 12 min; D4 keep points/challenges, skins become cosmetics;
  D7 needs off in Casual/on in Standard; D8 target = integrated GPU 1080p 60fps;
  D9 Heart of Muriet UI details could be tightened with a screenshot.
  RESOLVED by owner: D1 (1st person + 3rd toggle), D2 (co-op yes), D5 (keys:
  M map, B defense, V view, N mute, Tab inventory), D10 (safe-zone rule),
  D11 (Node approved, zero-dep, server/ only), D14/D15.


=====================================================================
PART G. WHAT M0 ACTUALLY BUILT IN THIS REPO  (17/17 tests pass: node tests/run.js)
=====================================================================
Files (relative to project root):
  data/        balance.json items.json perks.json (+ GENERATED *.json.js
               mirrors and _hash.json.js via tools/sync-data.js)
  src/manifest.json  (groups: data, engine, net, connector, view, boot)
  src/engine/core/     rng events ids data clock commands host
  src/engine/session/  players permissions commandset
  src/engine/world/    chunks
  src/net/LocalTransport.js
  src/connector/       dataConnector sessionConnector input worldConnector
                       hudConnector app
  src/view/            render/renderer.js, ui/hud.js, ui/title.js, ui/harness.css
                       (throw-away capsules harness; Three r128 CDN or canvas-2D fallback)
  tools/       load-engine.js  sync-data.js (+ --check, --root)  make-golden-rng.js
  tests/       lib.js run.js engine/m0.test.js golden/rng.json
  docs/        STANDARDS.md iceberg.md STAGES.md ANTIDOTE_OVERHAUL_SUMMARY.md
  index.html   new thin shell (no PHP); old root files (index.php, main.js, ...)
               left in place, untouched, until the harness is accepted.
  archive/     fps_v1_2026-12-17/ (complete old FPS sandbox, byte-identical;
               it had no automated tests to re-run)

M0 behaviours enforced by the engine:
  - 4 player slots with unique colors/glyphs; leader = first slot; leadership pass
    (leaderOnly) + automatic succession; topology derived (solo|couch|lan|mixed)
    from each player's clientId.
  - setMode('defense') REJECTED for non-leaders (not_leader); 'map' allowed for
    all; losing leadership while in Defense forces Field.
  - Map/Defense view invulnerable only inside Haven (18 m); exposed outside
    (auto-crouch, no sprint, distance to safety).
  - Pause/fullscreen preconditions: couch/solo + all local players in the Haven;
    never with LAN/mixed.
  - Chunk streaming around all players (union, hysteresis, cluster shrink) WITH a
    hard cap of 80 active chunks (closes a known M0 streaming gap).
  - Day/night clock with dawn/dusk events (720 s day, integer ticks).
  - Commands sorted by (slot, seq), 8/tick/player, pending queue bounded at 64.

Tests T01-T17: RNG golden vectors, chunk determinism + stream independence, home
chunk clear, persistence (unload/reload + save/load), difficulty/nest cap,
streaming plan (+ real 266 m walk), clock events, command rejections/rate
limit/ordering, players/topology/pause rule, permissions + safe-zone rule,
transport parity, 10,000-tick replay determinism, engine purity (vm sandbox +
static scan), data/mirror/hash, manifest==index.html order, JSON-clean state,
seed-text rule.

Browser smoke (Chrome, over http AND file://) verified: zero console errors or
warnings, 4 colored capsules, non-leader Defense refused, ~270 m walk with at
most 60 chunks loaded, SAFE/EXPOSED banner, Map exposed auto-crouch, leadership
pass, mixed topology => no pause, canvas fallback.
NOT verified: gamepads (not wired until M9).

Notes for antidote2 Part G:
  - Golden RNG vectors are a fresh baseline: the pre-FPR FPS build had no
    hashSeed/mulberry32 (Level1.js used Date.now + an LCG).
  - No pre-FPR iceberg to archive; old root files not yet retired (see Part H step 8).
  - Extra harness commands: interact (F, take loot / cure nest placeholder) and
    markPoi (P).

Harness controls: WASD move, Shift sprint, C crouch, Q/E turn, Tab = control
next local player, L = pass leadership, M = Map, B = Defense (leader only),
F interact, P mark POI.  URL flags: ?autostart=1  ?canvas=1

=====================================================================
PART H. SCAFFOLD RECIPE (antidote2 / re-apply)
=====================================================================
 1. ARCHIVE first: copy the current antidote2 build to archive/<name>_v1_<date>/
    (game file, data, README, issue tracker, vendor/, tests/, launchers). Run its
    own tests inside the archive. Move its iceberg.md to archive/iceberg_v1_<date>.md.
 2. DOCS BEFORE CODE (STANDARDS gate): copy SPEC_FPR_OVERHAUL.md, adapt Part 3
    (carry-over map) to the attempt's actual code; write iceberg.md L1-L3 for the
    target structure, then L4 for the milestone you are about to build.
    Add DI-012 to dev_ideas.md (Under Review until the owner approves).
 3. SCAFFOLD: data/, src/{engine,net,connector,view}/, tools/, tests/.
 4. COPY + ADAPT the engine: src/, data/, tools/, tests/ from this project.
    [ADAPT] Re-run tools/make-golden-rng.js against THAT attempt's archived
    hashSeed/mulberry32/chunkRng so the golden vectors match its own RNG.
    [ADAPT] If it changed world generation, diff its generateChunk draw order
    against src/engine/world/chunks.js; port its order (and bump
    balance.world.gen.version) or accept new worlds per seed.
    [ADAPT] Extra abilities/items go into data/items.json; run
    node tools/sync-data.js; add engine behavior only for NEW behavior strings.
 5. TESTS FIRST: node tests/run.js must be ALL PASS before any UI work;
    node tools/sync-data.js --check must say mirrors up to date.
 6. VIEW LAST: connectors, harness view, thin index.html with script tags in
    manifest order.
 7. BROWSER SMOKE over http (python -m http.server 8777): zero console errors,
    4 capsules, defense refused for non-leader, walk ~200 m, SAFE/EXPOSED banner.
    Also try double-clicking index.html (file://) — M0 did not verify this.
 8. RETIRE old root files only after cmp proves archive copies identical.
 9. UPDATE DOCS: iceberg.md (status, tree, connector table, new L4), dev_ideas.md,
    dev_checker.md (data/*.json + sync-data row, tests/ + src/** row,
    index.html manifest row, archive row), issue_tracker.md (new prefix FPR-,
    old PR- kept as history), README.md (status banner, controls, test commands),
    PLAY.bat title, memory note.
10. NEXT: write L4 for the next milestone BEFORE coding it (STANDARDS 3.9).
```
