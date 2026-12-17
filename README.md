# antidote

**Project: antidote2.** Status: FPR overhaul, stage S1 / milestone M1 **BUILT** (S0 / M0 before it).
ANTIDOTE is being rebuilt in this folder as a First-Person Restorer (FPR). The
current playable entry (`index.html`) is a first-person walking sim on the new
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

## Run tests (Node 18+, no npm install)

```bash
node tools/sync-data.js            # regenerate data/*.json.js mirrors + data/_hash.json.js
node tools/sync-data.js --check    # fails if mirrors are stale
node tools/make-golden-rng.js      # only when intentionally changing the RNG
node tests/run.js                  # T01-T24, must be ALL PASS
node tests/run.js T12              # run tests whose name contains "T12"
```

## Play the harness

```bash
python3 -m http.server 8777
# open http://localhost:8777/   (or double-click index.html: file:// also works)
```

Title screen: seed text, 1-4 local (couch) players, 0-3 simulated LAN players, difficulty.
URL flags: `?autostart=1` skips the title, `?seed=<text>` sets the seed (`antidote` starts in rain, `wet`
starts dry), `?canvas=1` forces the canvas-2D fallback (used automatically when the Three.js CDN is unreachable).

Click the 3D view in Field to capture the mouse (pointer lock); Esc releases it.

| Key | Action |
|-----|--------|
| WASD | move |
| Mouse | look (after clicking the view) |
| Space | jump; vault when a low obstacle (<= 1.2 m) is just ahead |
| V | toggle first / third person (Field only) |
| Shift | sprint |
| C | crouch (toggle) |
| Q / E | turn left / right |
| Tab | control the next local player |
| L | pass leadership |
| M | Map view (everyone) |
| B | Defense view (leader only; others are refused) |
| F | interact: take loot / cure nest (M0 placeholder) |
| P | mark a point of interest |

Safe zone: the Haven ring (radius 18 m at the origin). In Map or Defense view you are invulnerable only
inside it; outside you are EXPOSED (auto-crouch, no sprint). Field view never grants immunity.
