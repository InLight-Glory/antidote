# Visual and shot checks

Playtest notes from the S9 harness. This file records what the current build actually draws, what looks wrong, and the checks to run after any shot or model change.

The cyan line, the two-letter inventory labels, and the yellow capsule are current harness behaviour. They are placeholders from the walking-sim / restore stages, not finished art.

## What the screenshots show

### Cyan line from the middle of the view

That line is the **tranq dart tracer**. It is a hitscan debug-style shot marker, not a physical dart leaving the gun.

- `weapons.fireGun` casts from the player's eye (`eyeOf`: player position + eye height).
- `weapons.tracer` stores the segment from that eye, dropped 0.15 m, to the impact point.
- `actors.drawTracers` draws the segment as a cyan line (`dart`) or a green line (`purge`).
- The line stays up for `tracerSec` (0.25 s) and is also drawn on the Map as a short stroke.
- The first-person gun is a separate camera-attached mesh on the lower right. The tracer does not start at that muzzle, so in first person the line reads as coming out of the player's centre / screen centre.

Hit detection follows the eye ray. The line is only the picture of that ray. If the line and the hit disagree, the picture is wrong; if a shot hits through a tree, the ray is wrong.

Purge shots use the same origin. The baton does not draw a tracer; it swings in a frontal arc.

### Inventory labels such as WB, SC, WO

Those are **two-letter abbreviations**, not icons.

`panels.abbr` builds them from the item name:

- two or more words: first letter of the first two words (`Work Boots` → `WB`, `Tranq Dart` → `TD`)
- one word: first two letters (`Scrap` → `SC`, `Wood` → `WO`, `Metal` → `ME`)

The full name is only on the cell tooltip. The kit list on the left uses full names. This was a quick grid label for the M3 inventory harness.

Known collisions to watch: `Charm of Hope` → `CO`, which is also `Components`.

### Yellow capsule, gold cone, yellow box

Yes. Those are **placeholder primitives**, the same family as the early capsule harness.

| What you see | What it is | Where |
|---|---|---|
| Yellow capsule with a dark nose | Local player avatar. Colour is the seat colour (`#f2c94c` for P1) | `renderer.avatar` |
| Gold cone above the capsule | Leader crown | `renderer.avatar` |
| Yellow box on the ground | Loot crate | `renderer.addChunk` loot mesh |
| Cone / cylinder trees, faceted rocks | Procedural low-poly world props | `renderer.tree` / `renderer.rock` |

Hosts, swarm, and the three guns are also procedural low-poly meshes. The player body is the one that still looks like a building-example capsule. In first person the local avatar is hidden; the third screenshot is third person, so the capsule is visible.

## Fixes to make

Do these in the view unless a check below shows the hit ray itself is wrong. Engine shot rules stay hitscan from the eye unless a later design says otherwise.

1. **Tracer origin.** Draw the tracer from the viewmodel muzzle (or from a point just in front of the camera, offset toward the gun) to the same impact point the ray already computed. Keep the engine impact point. First person and third person both need a start that matches the weapon, not the capsule centre.
2. **Tracer read.** Keep dart cyan and purge green. The line already lasts 0.25 s. Make it thinner, or replace it with a small dart / canister mesh, once the start point is the muzzle. A full-length line from the eye is what made the shot look broken.
3. **Turret shot.** Defense turrets already fire (`turret_shot`) and have no visible shot. Draw a short dart or purge line from the turret to the target.
4. **Flare throw.** The flare appears at the landing point along yaw, shortened by walls. Pitch is ignored. Show the throw, and decide whether look pitch should change the landing point.
5. **Lure.** `Lure` exists as an item and as a legal gadget id, and `useGadget` accepts only flare and stim. The keyboard cycle is flare and stim. Either make lure usable or keep it out of every gadget control.
6. **Inventory icons.** Replace `abbr()` cell text with a small icon or a short item glyph per `item.id`. Keep quantity. Keep the full name on hover. Resolve the `CO` collision.
7. **Player model.** Replace the capsule + spheres with a low-poly person that matches host scale: head, torso, legs, facing nose, seat colour. Keep the leader crown or replace it with a clearer leader mark. Hide the local body in first person, same as now.
8. **Loot crate.** Replace the plain yellow box with a readable crate (lid, bands) so it is not confused with the player colour.
9. **Held weapon in third person.** Other seats and the local third-person view should show the current weapon in hand. Right now the gun exists only as the first-person viewmodel.

## Shot checks

Run these in Field, first person and third person, standing still and while turning. A pass means the visible shot, the reticle, and the hit agree.

### Tranq pistol

- [ ] Line or dart leaves the gun, not the middle of the capsule or the crosshair alone.
- [ ] Shot follows look direction, including pitch up and down.
- [ ] A drifter or howler stuns on one dart. A brute stuns on two body darts. A miss still shows the tracer ending in air or on a solid.
- [ ] Tree, rock, nest, and POI wall stop the shot. The tracer ends on that surface.
- [ ] A head hit adds more stun progress than a body hit (`tranqHeadMul`). The shot picture can stay the same; the restore result should differ.
- [ ] Empty magazine does not draw a shot; it reloads or reports no ammo.
- [ ] Aim (RMB) uses the same origin and direction as hip fire.
- [ ] Crouch lowers the origin with the eye, and the tracer still leaves the gun.

### Purge launcher

- [ ] Green shot leaves the launcher muzzle.
- [ ] Direct hit damages swarm only. Hosts are not damaged.
- [ ] Splash damages nearby swarm around the impact point.
- [ ] Tracer end matches the impact used for splash.

### Baton

- [ ] No dart tracer.
- [ ] Swing hits only the nearest valid target in the frontal arc and range.
- [ ] Hosts are shoved, not cured or killed. Swarm takes baton damage.
- [ ] Third-person swing reads as a swing, not a shot line.

### Gadgets and other shots

- [ ] Flare appears along facing, shortened by walls, and does not draw a gun tracer. Record whether pitch should change the landing point.
- [ ] Stim and antidote do not draw a gun tracer.
- [ ] Lure either places a lure or stays out of the gadget controls. Using it must not fail with no message. Today `Q` on lure returns `not_available`.
- [ ] Defense turret shots start at the turret and end on the swarm unit. Today the engine fires and the view draws no turret shot.
- [ ] Broodmother and swarm melee do not draw a player gun tracer.
- [ ] Couch: P2's shot is drawn from P2, not from P1's camera.

### Other seats and cameras

- [ ] First person: local body hidden, gun visible, tracer readable.
- [ ] Third person: local body visible, shot still starts at the weapon.
- [ ] Split-screen: each pane draws that pane's shots.
- [ ] Map shows the tracer as a short stroke for the same 0.25 s, then clears it. Defense does not leave a stuck tracer.

## Model checks

Walk the Haven and one infested zone in third person. Every listed thing should be identifiable without reading a debug label.

### People and creatures

- [ ] Local player is a person, not a capsule, and faces look direction.
- [ ] Other local seats use their seat colour and stay distinguishable at a glance.
- [ ] Leader mark is visible and does not look like a loot pickup.
- [ ] Drifter, Howler, and Brute share one body today and differ by colour and scale. Brute is larger. After a model pass they should be distinguishable by silhouette as well.
- [ ] Stunned host reads cyan; restored host reads warm; lost host reads grey.
- [ ] Skitter, guard, and Broodmother are distinct. Broodmother is clearly the boss.
- [ ] First-person gun matches the selected weapon: tranq, baton, purge.

### World props

- [ ] Pine and oak read as trees; rocks read as rocks; both match their collision size closely enough to trust cover.
- [ ] Loot crate is a crate, not a player-coloured cube.
- [ ] Nest reads as a nest; cured nest changes look.
- [ ] Shack, depot, and watchtower match their footprints and have a door state for looted / unlooted.
- [ ] HQ modules (stash, workshop, infirmary) are labelled and sit on their interaction spots.
- [ ] Beacon, stockpile, and outpost marker are distinct in Field and on the Map.
- [ ] Defense pieces (wall, gate, turrets, flare tower, repel plate, mine) match what was placed.
- [ ] Hive site is findable in the world, not only as Map text.

### UI that stands in for models

- [ ] Inventory cells show an icon or unique glyph, plus quantity.
- [ ] Hover still shows the full item name.
- [ ] Two different items never share a cell label.
- [ ] Kit list, recipes, and character gear use the same names as the cells.

## How to re-check after a fix

1. Start from `.start/start-server.bat` on the FPR branch.
2. New game, one player, third person: confirm the player mesh and loot crate.
3. First person: fire tranq at sky, at a tree, and at a host. Repeat with purge on swarm.
4. Open inventory and confirm every starting item and one crafted item.
5. Repeat the shot checks in third person and with a second local seat if couch layout is on.
6. `node tests/run.js` stays green. Shot rules are already covered by the combat tests; this list is the picture of those rules.
