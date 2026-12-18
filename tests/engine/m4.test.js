'use strict';
// M4 Zones & the Map tests (T44-T50): zone grid + seeded infestation, scouting and infestation
// changes, leader-only Map placement, beacon contest (waves, destroy, hold until dawn), POI interiors
// loot-once, save round trips and migration, scripted replay.

const fs = require('fs');
const path = require('path');
const { test, assert } = require('../lib');
const { ROOT, loadEngine } = require('../../tools/load-engine');

const BAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'balance.json'), 'utf8'));
const ZN = BAL.zones;
const BD = BAL.buildings;
const BC = BAL.beacon;
const HZ = BAL.session.hz;
const ZSIZE = BAL.world.chunkSize * BAL.world.gen.zoneSizeChunks;

function fresh() { return loadEngine().A; }
function noSpawns(A) { A.dataApi.balance().combat.maxHosts = 0; }

function mkHost(A, seed, n) {
  const h = A.host.createHost(seed);
  const ids = [];
  for (let i = 0; i < (n || 1); i++) ids.push(h.addPlayer({ name: 'P' + (i + 1) }).playerId);
  const seqs = {};
  const send = (id, type, payload) => h.submit({ playerId: id, seq: (seqs[id] = (seqs[id] || 0) + 1), type, payload });
  return { h, ids, send };
}

function player(h, id) { return h.peekState().players.slots.find((p) => p && p.id === id); }
function run(h, n) { for (let i = 0; i < n; i++) h.step(); }
function ofType(ev, type) { return ev.filter((e) => e.type === type); }
function rejected(ev, cmdType) { return ofType(ev, 'cmd_rejected').filter((e) => e.cmdType === cmdType).map((e) => e.reason); }

function collect(h) {
  const ev = [];
  h.on('*', (e, type) => { if (type !== 'tick') ev.push(e); });
  return ev;
}

function place(A, h, id, x, z, yaw) {
  const p = player(h, id);
  p.x = x;
  p.z = z;
  p.y = A.world.chunks.heightAtWorld(h.peekState().worldSeed, x, z);
  p.vy = 0;
  p.yaw = yaw || 0;
  p.pitch = 0;
  p.grounded = true;
  p.vaulting = null;
  return p;
}

// First valid placement scanning a square spiral around (x0, z0).
function findSpot(A, st, kind, x0, z0) {
  for (let r = 0; r < 40; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const c = A.world.build.check(st, kind, x0 + dx * 2, z0 + dz * 2);
        if (c.ok) return c;
      }
    }
  }
  throw new Error('no valid ' + kind + ' spot near ' + x0 + ',' + z0);
}

// Leader in Map mode plants a beacon in zone -1,0 (revealed for the test). Returns the building.
function plantBeacon(A, h, id, send, x0, z0) {
  const st = h.peekState();
  A.world.zones.ensure(st, -1, 0).revealed = true;
  send(id, 'setMode', { mode: 'map' });
  h.step();
  const spot = findSpot(A, st, 'beacon', x0, z0);
  send(id, 'mapPlace', { kind: 'beacon', x: spot.x, z: spot.z });
  h.step();
  const b = st.world.buildings.find((x) => x.kind === 'beacon' && x.zone === '-1,0');
  assert.ok(b, 'beacon placed');
  return b;
}

function setNight(st, ticksToDawn) {
  // Absolute clock tick = startTick + tick; next dawn is at dayTicks + dawnTick.
  const c = st.clock;
  const k = Math.floor((c.startTick + c.tick) / c.dayTicks);
  c.tick = (k + 1) * c.dayTicks + c.dawnTick - c.startTick - ticksToDawn;
  c.phase = 'night';
}

// ---------------------------------------------------------------------------
test('T44 zone grid: keys, home zone restored, other zones infested with seeded infestation', () => {
  const A = fresh();
  noSpawns(A);
  const Z = A.world.zones;
  assert.eq(Z.keyAt(0, 0), '0,0');
  assert.eq(Z.keyAt(-0.01, 0), '-1,0');
  assert.eq(Z.keyAt(ZSIZE - 0.01, ZSIZE - 0.01), '0,0');
  assert.eq(Z.keyAt(ZSIZE, -1), '1,-1');
  for (const [x, z] of [[0, 0], [-50, 12], [300, -400], [143.9, 144], [-1000, 77]]) {
    assert.eq(Z.keyAt(x, z), A.combat.noise.zoneKey(x, z), 'same key as combat heat at ' + x + ',' + z);
  }
  const seed = A.rng.seedFromText('zones');
  for (const [cx, cz] of [[0, 0], [2, 2], [3, 0], [-1, -1], [-4, 5], [7, -3]]) {
    const zc = Z.zoneOfChunk(cx, cz);
    const spec = A.world.chunks.generateChunk(seed, cx, cz, {});
    assert.eq(spec.zone.id, 'z:' + zc.zx + ':' + zc.zz, 'chunk ' + cx + ',' + cz + ' zone id');
    assert.eq(Z.seedZone(seed, zc.zx, zc.zz).tier, spec.zone.tier, 'tier matches the chunk zone tier');
  }

  const { h } = mkHost(A, 'zones', 1);
  const st = h.peekState();
  const home = st.zones.byKey[st.zones.homeKey];
  assert.eq(st.zones.homeKey, '0,0');
  assert.deepEq([home.state, home.infestation, home.revealed, home.tier, home.beacon], ['restored', 0, true, 0, null]);
  run(h, HZ + 1);
  const keys = Object.keys(st.zones.byKey);
  assert.ok(keys.length >= 4, 'zones for every loaded chunk (' + keys.length + ')');
  for (const k of st.world.loaded) {
    const p = A.ids.parseChunkKey(k);
    const zc = Z.zoneOfChunk(p.cx, p.cz);
    assert.ok(st.zones.byKey[Z.keyOf(zc.zx, zc.zz)], 'zone exists for loaded chunk ' + k);
  }
  for (const k of keys) {
    if (k === '0,0') continue;
    const z = st.zones.byKey[k];
    assert.eq(z.state, 'infested', k + ' infested');
    const lo = ZN.startInfestation + ZN.perTier * z.tier;
    assert.ok(z.infestation >= lo && z.infestation <= Math.min(100, lo + ZN.rollMax), k + ' infestation ' + z.infestation + ' in range');
    assert.ok(z.tier >= 1 && z.tier <= 3, 'tier 1-3');
  }
  const B = fresh();
  const z1 = Z.seedZone(seed, -1, 0);
  assert.deepEq(B.world.zones.seedZone(seed, -1, 0), z1, 'deterministic across engines');
  let differs = false;
  for (let i = 0; i < 8; i++) if (Z.seedZone(seed, i, 3).infestation !== Z.seedZone(seed, i, -3).infestation) differs = true;
  assert.ok(differs, 'infestation varies across zones');
  assert.eq(BAL.world.gen.version, 1, 'world.gen.version unchanged');
  assert.deepEq(A.rng.STREAMS, ['TERRAIN', 'NEST', 'LOOT', 'POI', 'ZONE', 'INTERIOR', 'WEATHER', 'HIVE']);
});

test('T45 scouting reveals zones; restoring hosts, curing nests and killing swarm lower infestation', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids, send } = mkHost(A, 'zones', 1);
  const id = ids[0];
  const st = h.peekState();
  const ev = collect(h);
  run(h, 2);
  assert.ok(!st.zones.byKey['-1,0'] || !st.zones.byKey['-1,0'].revealed, 'west zone not scouted yet');
  place(A, h, id, -30, 5, 0);
  h.step();
  const west = st.zones.byKey['-1,0'];
  assert.ok(west.revealed, 'entering reveals');
  const rev = ofType(ev, 'zone_revealed');
  assert.eq(rev.length, 1);
  assert.eq(rev[0].key, '-1,0');
  assert.eq(rev[0].playerId, id);
  // Map ping: a zone bordering a scouted one is revealed, a far one is not.
  send(id, 'markPoi', { x: -30, z: ZSIZE + 20 });
  send(id, 'markPoi', { x: -30, z: 4 * ZSIZE });
  h.step();
  assert.ok(st.zones.byKey['-1,1'].revealed, 'adjacent ping scouts');
  assert.ok(!st.zones.byKey['-1,4'].revealed, 'far ping does not');

  // Curing a nest in the zone.
  let nest = null, nestKey = null;
  for (const k of st.world.loaded) {
    const v = h.getChunk(k);
    for (const n of v.nests) if (!nest && A.world.zones.keyAt(n.x, n.z) === '-1,0') { nest = n; nestKey = k; }
  }
  assert.ok(nest, 'a nest in zone -1,0');
  const inf0 = west.infestation;
  place(A, h, id, nest.x + 2, nest.z, 0);
  send(id, 'interact', {});
  h.step();
  assert.ok(ofType(ev, 'nest_cured').some((e) => e.id === nest.id && e.chunk === nestKey), 'nest cured');
  assert.eq(west.infestation, inf0 - ZN.cureNest, 'nest -' + ZN.cureNest);
  assert.eq(west.nestsCleared, 1);
  assert.ok(ofType(ev, 'zone_infestation').some((e) => e.key === '-1,0' && e.cause === 'nest_cured'));

  // Restoring a host in the zone (swarm cleared so the patient survives).
  const hst = A.combat.hosts.spawnAt(st, 'drifter', -40, 10, {});
  A.combat.hosts.stun(st, hst, null, false, []);
  place(A, h, id, -40, 11.5, 0);
  send(id, 'administer', { hold: true });
  for (let i = 0; i < 400 && hst.fsm !== 'stabilizing'; i++) h.step();
  send(id, 'administer', { hold: false });
  for (let i = 0; i < Math.round(BAL.restore.stabilizeSec * HZ) + 5 && hst.fsm !== 'restored'; i++) { st.combat.swarm = []; h.step(); }
  assert.eq(hst.fsm, 'restored');
  assert.eq(west.infestation, inf0 - ZN.cureNest - ZN.cureHost, 'host -' + ZN.cureHost);
  assert.eq(west.hostsRestored, 1);

  // Killing a skitter with the purge launcher.
  const p = place(A, h, id, -40, 30, 0);
  const sk = A.combat.swarm.spawnAt(st, 'skitter', -40, 24, {});
  p.pitch = Math.atan2(sk.y + 0.35 - (p.y + BAL.movement.eyeHeight), 6);
  p.weapon = 'purge';
  p.aim = true;
  const before = west.infestation;
  send(id, 'input', { aim: true });
  send(id, 'fire', {});
  run(h, 2);
  assert.ok(ofType(ev, 'swarm_killed').some((e) => e.unitId === sk.id), 'skitter killed');
  assert.eq(west.infestation, before - ZN.swarmKill, 'swarm kill -' + ZN.swarmKill);
  assert.eq(west.swarmKilled, 1);

  // Clamped at 0; the home zone never changes.
  west.infestation = 0.5;
  A.world.zones.adjustInfestation(west, -ZN.cureHost);
  assert.eq(west.infestation, 0);
  const home = st.zones.byKey['0,0'];
  const nh = A.combat.hosts.spawnAt(st, 'drifter', 30, 30, {});
  A.combat.hosts.stun(st, nh, null, false, []);
  place(A, h, id, 30, 31.5, 0);
  send(id, 'administer', { hold: true });
  for (let i = 0; i < 400 && nh.fsm !== 'stabilizing'; i++) h.step();
  send(id, 'administer', { hold: false });
  for (let i = 0; i < Math.round(BAL.restore.stabilizeSec * HZ) + 5 && nh.fsm !== 'restored'; i++) { st.combat.swarm = []; h.step(); }
  assert.eq(home.infestation, 0, 'home zone stays clean');
});

test('T46 mapPlace: leader only, Map mode only, validity rules, cost, snapping, cancel', () => {
  const A = fresh();
  noSpawns(A);
  const cs = A.session.commandset;
  assert.eq(cs.get('mapPlace').leaderOnly, true, 'mapPlace leaderOnly');
  assert.eq(cs.get('mapCancel').leaderOnly, true, 'mapCancel leaderOnly');
  const { h, ids, send } = mkHost(A, 'zones', 2);
  const [lead, other] = ids;
  const st = h.peekState();
  const ev = collect(h);
  run(h, 2);
  A.world.zones.ensure(st, -1, 0).revealed = true;
  const spot = findSpot(A, st, 'beacon', -60, 20);

  assert.eq(send(other, 'mapPlace', { kind: 'beacon', x: spot.x, z: spot.z }).reason, 'not_leader', 'non-leader refused at submit');
  assert.eq(send(lead, 'mapPlace', { kind: 'tower', x: 0, z: 0 }).reason, 'bad_payload');
  assert.eq(send(lead, 'mapPlace', { kind: 'beacon', x: 1e9, z: 0 }).reason, 'bad_payload');
  const nRej = rejected(ev, 'mapPlace').length;
  send(lead, 'mapPlace', { kind: 'beacon', x: spot.x, z: spot.z });
  h.step();
  assert.deepEq(rejected(ev, 'mapPlace').slice(nRej), ['wrong_mode'], 'Field refuses: placement is a Map action');
  send(lead, 'setMode', { mode: 'map' });
  send(other, 'setMode', { mode: 'map' });
  h.step();
  assert.eq(send(other, 'mapPlace', { kind: 'beacon', x: spot.x, z: spot.z }).reason, 'not_leader', 'non-leader refused in Map too');

  const C = (kind, x, z) => A.world.build.check(st, kind, x, z).reason;
  assert.eq(C('beacon', -30, -400), 'not_revealed');
  assert.eq(C('beacon', 60, 60), 'home_zone');
  assert.eq(C('outpost_marker', -5, 5), 'in_haven');
  let tree = null;
  for (const k of st.world.loaded) for (const t of A.world.chunks.getSpec(st, k).trees) if (!tree && A.world.zones.keyAt(t.x, t.z) === '-1,0' && Math.hypot(t.x, t.z) > 30) tree = t;
  assert.eq(C('beacon', tree.x, tree.z), 'blocked', 'not on a tree');
  assert.eq(C('stockpile', BAL.base.modules.infirmary.x, BAL.base.modules.infirmary.z), 'blocked', 'not on an HQ module');

  const stash0 = A.base.inventory.count(st.base.stash, 'scrap');
  const wood0 = A.base.inventory.count(st.base.stash, 'wood');
  st.base.stockpile.scrap = 1;
  send(lead, 'mapPlace', { kind: 'beacon', x: spot.x + 0.4, z: spot.z - 0.3 });
  h.step();
  const placed = ofType(ev, 'building_placed');
  assert.eq(placed.length, 1, 'placed');
  const b = st.world.buildings[0];
  assert.deepEq([b.kind, b.x, b.z, b.zone, b.by, b.hp, b.maxHp], ['beacon', spot.x, spot.z, '-1,0', lead, BD.kinds.beacon.hp, BD.kinds.beacon.hp], 'snapped to the 1 m grid');
  assert.eq(st.base.stockpile.scrap, 0, 'stockpile paid first');
  assert.eq(A.base.inventory.count(st.base.stash, 'scrap'), stash0 - (BD.kinds.beacon.cost.scrap - 1), 'rest from the stash');
  assert.eq(A.base.inventory.count(st.base.stash, 'wood'), wood0 - BD.kinds.beacon.cost.wood);
  const zone = st.zones.byKey['-1,0'];
  assert.eq(zone.state, 'contested');
  assert.eq(zone.beacon.id, b.id);
  assert.ok(ofType(ev, 'zone_changed').some((e) => e.key === '-1,0' && e.from === 'infested' && e.to === 'contested'));
  assert.eq(ofType(ev, 'contest_start').length, 1);
  st.base.stockpile.wood = 4;
  st.base.stockpile.scrap = 1;
  const spot2 = findSpot(A, st, 'stockpile', -90, 60);
  assert.eq(A.world.build.check(st, 'beacon', spot2.x, spot2.z).reason, 'zone_has_beacon', 'one beacon per zone');
  assert.eq(C('stockpile', b.x + 0.5, b.z), 'blocked', 'no overlap with buildings');

  const sp = findSpot(A, st, 'stockpile', 10, 2);
  send(lead, 'mapPlace', { kind: 'stockpile', x: sp.x, z: sp.z });
  const mk = findSpot(A, st, 'outpost_marker', -70, 70);
  send(lead, 'mapPlace', { kind: 'outpost_marker', x: mk.x, z: mk.z });
  h.step();
  assert.deepEq(st.world.buildings.map((x) => x.kind), ['beacon', 'stockpile', 'outpost_marker']);
  assert.ok(!('hp' in st.world.buildings[1]), 'only beacons have hp');

  // Nothing left to pay with.
  for (const it of Object.keys(st.base.stockpile)) st.base.stockpile[it] = 0;
  A.base.inventory.remove(st.base.stash, 'scrap', 999);
  const chk = A.world.build.check(st, 'outpost_marker', mk.x + 6, mk.z + 6);
  assert.ok(chk.reason === 'cant_afford' && chk.short.scrap === 1, 'cant_afford with shortfall');

  send(lead, 'mapCancel', { id: st.world.buildings[1].id });
  send(lead, 'mapCancel', { id: 'bd_99' });
  assert.eq(send(other, 'mapCancel', { id: b.id }).reason, 'not_leader');
  h.step();
  assert.deepEq(st.world.buildings.map((x) => x.kind), ['beacon', 'outpost_marker'], 'stockpile removed');
  assert.ok(rejected(ev, 'mapCancel').includes('no_building'));

  // Pass leadership: the new leader can place, the old one cannot. A placement queued in the same
  // tick as the hand-over is re-checked at apply time and refused.
  st.base.stockpile.wood = 5;
  const sp2 = findSpot(A, st, 'stockpile', 14, -4);
  const nb = st.world.buildings.length;
  send(lead, 'passLeadership', {});
  assert.ok(send(lead, 'mapPlace', { kind: 'stockpile', x: sp2.x, z: sp2.z }).ok, 'queued while still leader');
  h.step();
  assert.eq(rejected(ev, 'mapPlace').pop(), 'not_leader', 'refused at apply time');
  assert.eq(st.world.buildings.length, nb);
  assert.eq(send(lead, 'mapPlace', { kind: 'stockpile', x: sp2.x, z: sp2.z }).reason, 'not_leader');
  send(other, 'mapPlace', { kind: 'stockpile', x: sp2.x, z: sp2.z });
  h.step();
  assert.eq(st.world.buildings.filter((x) => x.kind === 'stockpile').length, 1, 'new leader placed');
  assert.eq(st.world.buildings.find((x) => x.kind === 'stockpile').by, other);

  // Withdrawing the beacon hands the zone back.
  send(other, 'mapCancel', { id: b.id });
  h.step();
  assert.eq(zone.state, 'infested');
  assert.eq(zone.beacon, null);
});

test('T47 beacon contest: waves hit the beacon, destroy reverts, hold until dawn restores, thriving', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids, send } = mkHost(A, 'zones', 1);
  const id = ids[0];
  const st = h.peekState();
  const ev = collect(h);
  run(h, 2);
  const b = plantBeacon(A, h, id, send, -60, 20);
  const zone = st.zones.byKey['-1,0'];
  // Attended: the player stands by the beacon (Field) and the wave spawns.
  send(id, 'setMode', { mode: 'field' });
  place(A, h, id, b.x + 3, b.z, 0);
  const first = zone.beacon.nextWaveTick;
  assert.eq(first - zone.beacon.plantedTick, Math.round(BC.firstWaveSec * HZ));
  while (st.tick < first) h.step();
  const w0 = ofType(ev, 'beacon_wave')[0];
  assert.ok(w0 && w0.attended && w0.count >= BC.swarmPerWave, 'first wave spawned at the beacon');
  assert.eq(w0.tick, first);
  const wave = st.combat.swarm.filter((u) => u.waveHostId === b.id);
  assert.eq(wave.length, w0.count);
  for (const u of wave) {
    const d = Math.hypot(u.x - b.x, u.z - b.z);
    assert.ok(d >= BC.waveRadius[0] - 0.5 && d <= BC.waveRadius[1] + 0.5, 'on the ring (' + d.toFixed(1) + ')');
    assert.eq(u.targetId, b.id, 'converging on the beacon');
  }
  // The player hides in the Haven-side corner (out of sight) so the wave goes for the beacon.
  place(A, h, id, b.x + 40, b.z + 40, 0);
  player(h, id).invulnerable = true;
  for (let i = 0; i < 20 * HZ && !ofType(ev, 'beacon_hit').length; i++) h.step();
  const hit = ofType(ev, 'beacon_hit')[0];
  assert.ok(hit && hit.by && hit.by.startsWith('sw_'), 'a skitter hits the beacon');
  assert.ok(b.hp < b.maxHp);
  assert.eq(zone.beacon.nextWaveTick, first + Math.round(BC.waveEverySec * HZ));
  st.combat.swarm = [];

  // Unattended: the wave's damage is applied directly; bigger at night.
  place(A, h, id, 3, 0, 0);
  const hp0 = b.hp;
  zone.beacon.nextWaveTick = st.tick + 1;
  h.step();
  const w1 = ofType(ev, 'beacon_wave').pop();
  const heatExtra = Math.floor(A.combat.noise.heatAt(st, b.x, b.z) / BC.heatPerExtraSwarm);
  assert.ok(!w1.attended && w1.dmg === w1.count * BC.unattendedDmgPerUnit, 'unattended damage');
  assert.eq(b.hp, hp0 - w1.dmg);
  assert.eq(st.combat.swarm.length, 0, 'nothing spawned');
  setNight(st, 300 * HZ);
  zone.beacon.nextWaveTick = st.tick + 1;
  h.step();
  const w2 = ofType(ev, 'beacon_wave').pop();
  assert.ok(w2.night && w2.count >= BC.swarmPerWave + BC.nightExtra + heatExtra, 'night waves are bigger');

  // Destroyed: building removed, zone back to infested with the infestation floor.
  zone.infestation = 5;
  b.hp = 1;
  zone.beacon.nextWaveTick = st.tick + 1;
  h.step();
  assert.ok(ofType(ev, 'beacon_destroyed').some((e) => e.buildingId === b.id), 'destroyed');
  assert.eq(zone.state, 'infested');
  assert.eq(zone.beacon, null);
  assert.eq(zone.infestation, ZN.revertFloor, 'infestation floor');
  assert.ok(!st.world.buildings.some((x) => x.id === b.id), 'building gone');
  assert.ok(ofType(ev, 'zone_changed').some((e) => e.key === '-1,0' && e.to === 'infested' && e.reason === 'beacon_destroyed'));

  // Hold until dawn. Infestation too high at the first dawn -> still contested.
  // M8: tier>=minTier zones need hiveCleared; clear so this test stays about beacons (T75 covers the gate).
  if (zone.hive) zone.hive.cleared = true;
  st.base.stockpile.scrap = 10;
  st.base.stockpile.wood = 10;
  const b2 = plantBeacon(A, h, id, send, -60, 40);
  assert.eq(zone.state, 'contested');
  zone.beacon.nextWaveTick = st.tick + 1e7;
  // Planted moments before dawn: the dawn does not count (minHoldSec).
  setNight(st, 3);
  run(h, 4);
  assert.eq(st.clock.phase, 'day');
  assert.eq(zone.beacon.dawns, 0, 'too fresh to count');
  zone.beacon.plantedTick -= Math.round(BC.minHoldSec * HZ);
  zone.infestation = ZN.restoreAt + 5;
  setNight(st, 3);
  run(h, 4);
  assert.eq(zone.state, 'contested', 'infestation too high');
  assert.eq(zone.beacon.dawns, 1);
  assert.ok(ofType(ev, 'contest_hold').some((e) => e.key === '-1,0'));
  zone.infestation = ZN.restoreAt - 1;
  setNight(st, 3);
  run(h, 4);
  assert.eq(zone.state, 'restored', 'held until dawn -> restored');
  assert.ok(ofType(ev, 'zone_restored').some((e) => e.key === '-1,0' && e.buildingId === b2.id));
  assert.ok(st.world.buildings.some((x) => x.id === b2.id), 'the beacon stays as a landmark');
  assert.eq(A.world.build.check(st, 'beacon', -60, 70).reason, 'zone_has_beacon');
  send(id, 'setMode', { mode: 'map' });
  send(id, 'mapCancel', { id: b2.id });
  h.step();
  assert.ok(rejected(ev, 'mapCancel').includes('locked'), 'a restored beacon cannot be withdrawn');
  // Restored zones clean up over time; a later dawn with low infestation -> thriving.
  const infR = zone.infestation;
  run(h, HZ);
  assert.ok(zone.infestation < infR, 'restored zone decays');
  zone.infestation = ZN.thrivingAt;
  st.tick += Math.round(BC.minHoldSec * HZ);
  setNight(st, 2);
  run(h, 3);
  assert.eq(zone.state, 'thriving');
  // Home zone: thriving with enough survivors.
  const home = st.zones.byKey['0,0'];
  for (let i = 0; i < ZN.thrivingSurvivors; i++) {
    st.base.survivors.push({ id: 'sv_t' + i, hostId: null, name: 'T', kindWas: 'drifter', trait: 'steady', role: 'scavenger', morale: 1, loyalty: 0.5, perkId: null, x: 0, y: 0, z: 0, yaw: 0, fsm: 'working', postX: 0, postZ: 0, joinedTick: 0, yieldTimer: 0 });
  }
  run(h, HZ);
  assert.eq(home.state, 'thriving', 'home thrives with ' + ZN.thrivingSurvivors + ' survivors');
});

test('T48 POI interiors loot once into the backpack; persists in chunkState and saves; stockpile deposit', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids, send } = mkHost(A, 'zones', 1);
  const id = ids[0];
  const st = h.peekState();
  const ev = collect(h);
  run(h, 2);
  let poi = null, key = null;
  for (const k of st.world.loaded) { const v = h.getChunk(k); if (!poi && v.pois.length) { poi = v.pois[0]; key = k; } }
  assert.ok(poi, 'a POI nearby');
  assert.eq(poi.looted, false);
  const dims = BAL.collision.poi[poi.kind];
  const L = dims.d / 2 + 1;
  const far = place(A, h, id, poi.x + Math.sin(poi.rot) * (L + 4), poi.z + Math.cos(poi.rot) * (L + 4), 0);
  send(id, 'interact', {});
  h.step();
  assert.deepEq(rejected(ev, 'interact'), ['nothing_here'], 'out of reach');
  place(A, h, id, poi.x + Math.sin(poi.rot) * L, poi.z + Math.cos(poi.rot) * L, 0);
  send(id, 'interact', {});
  h.step();
  const got = ofType(ev, 'poi_looted');
  assert.eq(got.length, 1, 'looted');
  assert.deepEq([got[0].id, got[0].chunk, got[0].kind], [poi.id, key, poi.kind]);
  const expect = A.world.poi.rollInterior(st, key, poi);
  assert.deepEq(got[0].items, expect, 'contents are a pure function of seed + POI');
  const rolls = BAL.poi.rolls[poi.kind];
  assert.ok(expect.length >= 1 && expect.length <= rolls[1], 'rolls in range');
  for (const it of expect) assert.eq(A.base.inventory.count(far.inv, it.itemId), it.qty, it.itemId + ' in the backpack');
  assert.deepEq(st.world.chunkState[key].poiLooted, [poi.id]);
  assert.eq(h.getChunk(key).pois[0].looted, true, 'chunk view marks it looted');
  const pack = JSON.stringify(far.inv);
  send(id, 'interact', {});
  h.step();
  assert.ok(rejected(ev, 'interact').includes('already_looted'), 'only once');
  assert.eq(JSON.stringify(far.inv), pack, 'nothing more');
  assert.deepEq(fresh().world.poi.rollInterior(st, key, poi), expect, 'same contents in another engine');

  // Survives unloading and a save/load.
  place(A, h, id, 2000, 2000, 0);
  run(h, 2);
  assert.ok(!st.world.loaded.includes(key), 'chunk unloaded');
  assert.ok(A.world.poi.isLooted(st, key, poi.id), 'still looted after unload');
  const B = fresh();
  B.dataApi.balance().combat.maxHosts = 0;
  const h2 = B.host.createHost(null, { fromState: h.getState() });
  assert.ok(B.world.poi.isLooted(h2.peekState(), key, poi.id), 'still looted after load');
  assert.eq(h2.getChunk(key).pois[0].looted, true);

  // Stockpile building: F deposits backpack resources into the HQ stockpile (not ammo).
  place(A, h, id, 3, 0, 0);
  send(id, 'setMode', { mode: 'map' });
  h.step();
  const sp = findSpot(A, st, 'stockpile', 10, 2);
  send(id, 'mapPlace', { kind: 'stockpile', x: sp.x, z: sp.z });
  send(id, 'setMode', { mode: 'field' });
  h.step();
  const p = place(A, h, id, sp.x + 2, sp.z, 0);
  for (let i = 0; i < p.inv.grid.length; i++) p.inv.grid[i] = null;
  A.base.inventory.add(p.inv, 'wood', 4);
  A.base.inventory.add(p.inv, 'scrap', 3);
  A.base.inventory.add(p.inv, 'tranq_dart', 5);
  const pile0 = Object.assign({}, st.base.stockpile);
  send(id, 'interact', {});
  h.step();
  const dep = ofType(ev, 'stockpile_deposit');
  assert.eq(dep.length, 1, 'deposited');
  assert.deepEq(dep[0].items, [{ itemId: 'scrap', qty: 3 }, { itemId: 'wood', qty: 4 }]);
  assert.eq(st.base.stockpile.wood, pile0.wood + 4);
  assert.eq(st.base.stockpile.scrap, pile0.scrap + 3);
  assert.eq(A.base.inventory.count(p.inv, 'tranq_dart'), 5, 'ammo stays in the pack');
  assert.eq(A.base.inventory.count(p.inv, 'wood'), 0);
  send(id, 'interact', {});
  h.step();
  assert.ok(rejected(ev, 'interact').includes('nothing_to_deposit'));
});

test('T49 zones + buildings survive getState/fromState; M3 saves migrate; Map replay deterministic', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids, send } = mkHost(A, 'zones', 2);
  const id = ids[0];
  const st = h.peekState();
  run(h, 2);
  const b = plantBeacon(A, h, id, send, -60, 20);
  st.base.stockpile.wood = 5;
  const sp = findSpot(A, st, 'stockpile', 10, 2);
  send(id, 'mapPlace', { kind: 'stockpile', x: sp.x, z: sp.z });
  run(h, 300);
  const saved = h.getState();
  assert.ok(saved.zones.byKey['-1,0'].state === 'contested' && saved.world.buildings.length === 2, 'contest in the save');
  const B = fresh();
  B.dataApi.balance().combat.maxHosts = 0;
  const h2 = B.host.createHost(null, { fromState: saved });
  assert.deepEq(h2.getState(), saved, 'identical after load');
  run(h, 900);
  run(h2, 900);
  assert.eq(h2.hash(), h.hash(), 'contest continues identically');
  assert.ok(ofType(h.drainEvents(), 'beacon_wave').length >= 1, 'waves kept coming');

  // An M3-shaped save: no zones, no building registry.
  const m3 = h.getState();
  delete m3.zones;
  delete m3.world.buildings;
  const C = fresh();
  C.dataApi.balance().combat.maxHosts = 0;
  const hm = C.host.createHost(null, { fromState: m3 });
  const ms = hm.peekState();
  assert.ok(ms.zones && ms.zones.byKey['0,0'].state === 'restored', 'zones established on load');
  assert.deepEq(ms.world.buildings, []);
  run(hm, HZ + 1);
  assert.ok(Object.keys(ms.zones.byKey).length >= 4, 'zones filled in from the loaded chunks');
  assert.deepEq(JSON.parse(JSON.stringify(ms)), ms, 'migrated state JSON-clean');

  // Heat synced from combat noise once per second; hot zones without a beacon get worse.
  const z = ms.zones.byKey['-1,0'] || C.world.zones.ensure(ms, -1, 0);
  C.combat.noise.addHeat(ms, -40, 10, 80);
  const inf0 = z.infestation;
  while (ms.tick % HZ !== HZ - 1) hm.step();
  hm.step();
  assert.eq(z.heat, Math.round(ms.combat.heatByZone['-1,0']), 'heat synced');
  run(hm, 10 * HZ);
  assert.ok(z.infestation > inf0, 'hot zone without a beacon: infestation rises (' + inf0 + ' -> ' + z.infestation + ')');

  // Scripted Map + Field play: same script => same state, JSON-clean.
  function script(E) {
    E.dataApi.balance().combat.maxHosts = 4;
    const hh = E.host.createHost('m4-replay');
    const pids = [hh.addPlayer({ name: 'a' }).playerId, hh.addPlayer({ name: 'b' }).playerId];
    hh.peekState().base.stockpile.scrap = 30;
    hh.peekState().base.stockpile.wood = 30;
    const rng = E.rng.createRng(E.rng.hashSeed('m4-script'));
    let s = 0;
    for (let t = 0; t < 3000; t++) {
      for (const pid of pids) {
        if (!rng.chance(0.05)) continue;
        const r = rng.next();
        const p = hh.peekState().players.slots.find((x) => x && x.id === pid);
        let cmd;
        if (r < 0.35) cmd = { type: 'input', payload: { mx: rng.int(-1, 1), mz: rng.int(-1, 1), sprint: rng.chance(0.3) } };
        else if (r < 0.5) cmd = { type: 'setMode', payload: { mode: rng.pick(['field', 'map']) } };
        else if (r < 0.7) cmd = { type: 'mapPlace', payload: { kind: rng.pick(['beacon', 'stockpile', 'outpost_marker']), x: p.x + rng.float(-40, 40), z: p.z + rng.float(-40, 40) } };
        else if (r < 0.75) cmd = { type: 'mapCancel', payload: { id: 'bd_' + rng.int(1, 4) } };
        else if (r < 0.85) cmd = { type: 'markPoi', payload: { x: p.x + rng.float(-200, 200), z: p.z + rng.float(-200, 200) } };
        else if (r < 0.95) cmd = { type: 'interact', payload: {} };
        else cmd = { type: 'passLeadership', payload: {} };
        hh.submit({ playerId: pid, seq: ++s, type: cmd.type, payload: cmd.payload });
      }
      hh.step();
    }
    return hh;
  }
  const r1 = script(fresh());
  const r2 = script(fresh());
  assert.eq(r1.hash(), r2.hash(), 'same script => same state');
  const fin = r1.getState();
  assert.deepEq(JSON.parse(JSON.stringify(fin)), fin, 'JSON-clean');
  assert.ok(Object.values(fin.zones.byKey).some((x) => x.revealed && x.key !== '0,0'), 'script scouted a zone');
});

test('T50 swarm defends the contest: wave units keep the beacon targeted, re-target after losing a player', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids, send } = mkHost(A, 'zones', 1);
  const id = ids[0];
  const st = h.peekState();
  run(h, 2);
  const b = plantBeacon(A, h, id, send, -60, 20);
  const zone = st.zones.byKey['-1,0'];
  send(id, 'setMode', { mode: 'field' });
  place(A, h, id, b.x + 30, b.z + 30, 0);
  zone.beacon.nextWaveTick = st.tick + 1;
  h.step();
  const wave = st.combat.swarm.filter((u) => u.waveHostId === b.id);
  assert.ok(wave.length >= BC.swarmPerWave, 'wave spawned (attended within ' + BC.attendDist + ' m)');
  // A unit distracted by a player falls back to the beacon once the player is gone.
  const u = wave[0];
  u.fsm = 'chase';
  u.targetId = id;
  u.memory = 0;
  player(h, id).invulnerable = true;
  run(h, 40);
  assert.eq(u.targetId, b.id, 'back on the beacon');
  // Once the beacon falls, wave units stop attacking it.
  b.hp = 0;
  h.step();
  assert.eq(zone.state, 'infested');
  run(h, 40);
  assert.ok(st.combat.swarm.every((x) => x.targetId !== b.id), 'no unit targets a destroyed beacon');
});
