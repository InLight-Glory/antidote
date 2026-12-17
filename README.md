# antidote

**Project: antidote2.** Status: FPR overhaul, stage S3 / milestone M3 **BUILT** (S0-S2 / M0-M2 before it).
ANTIDOTE is being rebuilt in this folder as a First-Person Restorer (FPR). The
current playable entry (`index.html`) is the first-person restore loop on the new
pure, deterministic, multiplayer-ready engine. The previous antidote2 FPS
sandbox (`index.php` and its root files) is archived byte-identical in
[`archive/fps_v1_2026-12-17/`](archive/fps_v1_2026-12-17/). The old root files
are still in place but nothing new depends on them.

Docs: [`docs/STAGES.md`](docs/STAGES.md) (S0-S10 roadmap) · [`docs/iceberg.md`](docs/iceberg.md) (architecture L1-L4) ·
[`docs/STANDARDS.md`](docs/STANDARDS.md) (rules) · [`docs/ANTIDOTE_OVERHAUL_SUMMARY.md`](docs/ANTIDOTE_OVERHAUL_SUMMARY.md) (design).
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

## Run tests (Node 18+, no npm install)

```bash
node tools/sync-data.js            # regenerate data/*.json.js mirrors + data/_hash.json.js
node tools/sync-data.js --check    # fails if mirrors are stale
node tools/make-golden-rng.js      # only when intentionally changing the RNG
node tests/run.js                  # T01-T43, must be ALL PASS
node tests/run.js T12              # run tests whose name contains "T12"
```

## Play the harness

```bash
python3 -m http.server 8777
# open http://localhost:8777/   (or double-click index.html: file:// also works)
```

Title screen: seed text, 1-4 local (couch) players, 0-3 simulated LAN players, difficulty; **New game** or
**Continue** (loads the save).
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
| M | Map view (everyone) |
| B | Defense view (leader only; others are refused) |
| F | interact: take loot into the backpack / cure nest (M0 placeholder) |
| I | inventory: backpack, stash (at the Stash), crafting (at the Workshop) |
| Esc | menu: resume / save / load / quit (closes the inventory first) |
| P | mark a point of interest |

Safe zone: the Haven ring (radius 18 m at the origin). In Map or Defense view you are invulnerable only
inside it; outside you are EXPOSED (auto-crouch, no sprint). Field view never grants immunity.
