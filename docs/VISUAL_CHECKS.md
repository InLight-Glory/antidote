# Visual and shot checks

Playtest notes for the FPR harness. Use this list after any shot or model change.

## What shipped

- Hitscan still starts at the eye. The drawn shot is a short cyan dart beam or green purge beam that starts at the weapon and ends on the same impact point.
- Defense turrets record the same kind of beam, from the turret to the swarm unit.
- Inventory cells show an icon per item id. Quantity stays in the corner. The full name stays on hover. `Components` and `Charm of Hope` no longer share a label.
- Players and hosts are sculpted cartoon figures with painted faces, swept hair, shaped clothing, and a walk cycle. Players wear a jacket in their seat colour and a backpack, and hold the selected weapon. The gold leader mark shows when more than one player is in the session. A first-person pane hides that pane's own body, including couch seats.
- Each host kind has its own look. Drifters wear hi-vis work gear and have a dazed face. Howlers wear armour and have glowing eyes, a wide toothy mouth, swept hair, and growths along the jaw. Brutes are larger, bald, and broad. Restored hosts switch to a calm face and warm skin. Hosts hunch, tilt their heads, and reach with bent elbows; drifters limp. Stunned hosts kneel with a cyan rim glow, a ground ring, and circling motes.
- The tranq pistol, purge launcher, and baton share one model between first and third person. In first person the shot beam leaves the drawn muzzle.
- Trees have branched trunks and leafy canopies. Nests are growths with tendrils and glowing pods. Loot is a banded crate with a lit latch.
- Shacks, depots, and watchtowers have framed windows, trim, and shingled or flat roofs. The Haven camp has a crate stash, a covered workshop, and a medical tent.
- Chunks draw roads that follow the terrain, with crosswalks, sidewalks, utility poles and wires, lamps, cars, vans, houses, and, farther out, brick shop blocks. Windows can be boarded or broken, and curbs carry trash, rubble, and litter. Trees that stand in a street sit in a concrete planter. Swarm units have segmented shells and jointed legs.
- The Haven has a blue sky with clouds. Leaving it fades in a dusty red haze with low fog banks and distant smoke. Grass sways near the camera. Real-time shadows are on by default on hardware GPUs; add `?shadows=0` or `?shadows=1` to the URL to override.
- In Field the controls collapse to one line and the top-right panel shows only the clock and tallies. `H` shows the full controls and session details. Alerts, quests, and escort cards stack below that panel.

## Still open

1. **Flare throw.** The flare appears at the landing point along yaw, shortened by walls. Pitch is ignored. Show the throw, and decide whether look pitch should change the landing point.
2. **Lure.** `Lure` exists as an item and as a legal gadget id, and `useGadget` accepts only flare and stim. The keyboard cycle is flare and stim. Either make lure usable or keep it out of every gadget control.
3. **Turret picture in Defense.** The engine records the turret beam. Confirm it is readable in the Defense camera, including a miss that still damages by range.
4. **Decorative props have no collision.** Roadside buildings, cars, poles, and extra decorative trees can be walked through, and engine trees can stand in the road.
5. **Head hit zone.** Cartoon heads start lower than the engine's head zone (top 20% of host height), so a shot to the lower face counts as a body hit.
6. **Animation.** Elbows and knees bend, but limbs are rigid segments and faces do not animate.

## Shot checks

Run these in Field, first person and third person, standing still and while turning. A pass means the visible shot, the reticle, and the hit agree.

### Tranq pistol

- [ ] The cyan beam leaves the gun, not the middle of the view.
- [ ] Shot follows look direction, including pitch up and down.
- [ ] A drifter or howler stuns on one dart. A brute stuns on two body darts. A miss still shows the tracer ending in air or on a solid.
- [ ] Tree, rock, nest, and POI wall stop the shot. The tracer ends on that surface.
- [ ] A head hit adds more stun progress than a body hit (`tranqHeadMul`). The shot picture can stay the same; the restore result should differ.
- [ ] Empty magazine does not draw a shot; it reloads or reports no ammo.
- [ ] Aim (RMB) uses the same origin and direction as hip fire.
- [ ] Crouch lowers the origin with the eye, and the tracer still leaves the gun.

### Purge launcher

- [ ] The green beam leaves the launcher muzzle.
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
- [ ] Defense turret shots start at the turret and end on the swarm unit.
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

- [ ] Local player is a cartoon person with hair, a face, seat-coloured clothes, and a held weapon, and faces look direction.
- [ ] Other local seats use their seat colour and stay distinguishable at a glance.
- [ ] With two or more players the leader mark is visible and does not look like a loot pickup.
- [ ] Drifter, Howler, and Brute are distinguishable. Drifter wears hi-vis gear. Howler has armour and a crest. Brute is larger, broader, and bald.
- [ ] Infected faces show pale or glowing eyes and blotches; howlers and brutes show teeth. Restored faces look calm.
- [ ] Stunned host reads cyan; restored host reads warm; lost host reads grey.
- [ ] Skitter, guard, and Broodmother are distinct. Broodmother is clearly the boss.
- [ ] First-person gun matches the selected weapon: tranq, baton, purge.

### World props

- [ ] Pine and oak read as trees; rocks read as rocks; both match their collision size closely enough to trust cover.
- [ ] Loot crate is a brown crate with a lid, not a yellow cube.
- [ ] Nest reads as a nest; cured nest changes look.
- [ ] Shack, depot, and watchtower match their footprints and have a door state for looted / unlooted.
- [ ] HQ modules (stash, workshop, infirmary) are labelled and sit on their interaction spots.
- [ ] Beacon, stockpile, and outpost marker are distinct in Field and on the Map.
- [ ] Defense pieces (wall, gate, turrets, flare tower, repel plate, mine) match what was placed.
- [ ] Hive site is findable in the world, not only as Map text.

### UI that stands in for models

- [ ] Inventory cells show an icon, plus quantity.
- [ ] Hover still shows the full item name.
- [ ] Two different items never share a cell icon.
- [ ] Kit list, recipes, and character gear use the same names as the cells.

## How to re-check after a fix

1. Start from `.start/start-server.bat` on the FPR branch.
2. New game, one player, third person: confirm the player mesh and loot crate.
3. First person: fire tranq at sky, at a tree, and at a host. Repeat with purge on swarm.
4. Open inventory and confirm every starting item and one crafted item.
5. Repeat the shot checks in third person and with a second local seat if couch layout is on.
6. `node tests/run.js` stays green. Shot rules are already covered by the combat tests; this list is the picture of those rules.
