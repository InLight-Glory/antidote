'use strict';
// M2 Restore loop tests (T25-T34): host spawns, compassion gates (tranq/purge/baton), administer,
// stabilize + swarm waves, noise/senses, overwhelmed, compass, combat replay, weapon upkeep.

const fs = require('fs');
const path = require('path');
const { test, assert } = require('../lib');
const { ROOT, loadEngine } = require('../../tools/load-engine');

const BAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'balance.json'), 'utf8'));
const CB = BAL.combat;
const RS = BAL.restore;
const NZ = BAL.noise;
const HZ = BAL.session.hz;

function fresh() { return loadEngine().A; }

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

function collect(h) {
  const ev = [];
  h.on('*', (e, type) => { if (type !== 'tick') ev.push(e); });
  return ev;
}

// Test-only: no natural host spawns, so a test sees only the hosts it places.
function noSpawns(A) { A.dataApi.balance().combat.maxHosts = 0; }

// A point outside the Haven with no solid within `radius` m.
function clearSpot(A, h, radius) {
  const st = h.peekState();
  const C = A.world.collision;
  for (let r = 40; r < 100; r += 4) {
    for (let a = 0; a < 32; a++) {
      const x = Math.round(Math.cos(a / 32 * Math.PI * 2) * r * 100) / 100;
      const z = Math.round(Math.sin(a / 32 * Math.PI * 2) * r * 100) / 100;
      const ok = C.solidsNear(st, x, z).every((s) => Math.hypot(s.x - x, s.z - z) > radius + (s.shape === 'cyl' ? s.r : Math.hypot(s.hx, s.hz)));
      if (ok) return { x, z };
    }
  }
  throw new Error('no clear spot');
}

// Test-only placement: feet on the terrain, standing still, looking level.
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

function hostAt(A, h, kind, x, z, opts) { return A.combat.hosts.spawnAt(h.peekState(), kind, x, z, opts); }
function swarmAt(A, h, kind, x, z) { return A.combat.swarm.spawnAt(h.peekState(), kind, x, z); }

// Points the player's view at `frac` of the unit's height (0 feet, 1 top).
function aimAt(A, h, id, u, frac, height) {
  const p = player(h, id);
  const eye = A.combat.weapons.eyeOf(p);
  const dx = u.x - p.x, dz = u.z - p.z;
  p.yaw = Math.atan2(-dx, -dz);
  p.pitch = Math.atan2(u.y + frac * height - eye.y, Math.hypot(dx, dz));
}

function hostH(kind) { return CB.hosts[kind].height; }

function ofType(ev, type) { return ev.filter((e) => e.type === type); }

// Stuns, then administers `hst` to completion from 1.5 m away (player keeps holding E).
function administerToStabilize(A, h, id, send, hst) {
  A.combat.hosts.stun(h.peekState(), hst, null, false, []);
  place(A, h, id, hst.x, hst.z + 1.5, 0);
  send(id, 'administer', { hold: true });
  run(h, 1 + Math.round(RS.administerSec * HZ));
  send(id, 'administer', { hold: false });
  h.step();
}

// ---------------------------------------------------------------------------
test('T25 hosts spawn near uncured nests in loaded chunks, none at home', () => {
  const A = fresh();
  const K = A.world.chunks;
  const { h, ids } = mkHost(A, 'hosts', 1);
  const st = h.peekState();
  const ev = collect(h);
  run(h, CB.spawnEveryTicks);
  const hosts = st.combat.hosts;
  assert.ok(hosts.length > 0, 'hosts spawned around the start area');
  assert.le(hosts.length, CB.maxHosts, 'cap');
  assert.eq(ofType(ev, 'host_spawned').length, hosts.length, 'one host_spawned per host');
  const nestIds = new Set();
  for (const ho of hosts) {
    assert.ok(st.world.loaded.includes(ho.chunk), ho.id + ' chunk loaded');
    const pc = A.ids.parseChunkKey(ho.chunk);
    assert.ok(!K.isHomeChunk(pc.cx, pc.cz), 'never in a home chunk');
    const nest = K.getSpec(st, ho.chunk).nests.find((n) => n.id === ho.nestId);
    assert.ok(nest, ho.id + ' belongs to a nest of its chunk');
    assert.ok(Math.abs(Math.hypot(ho.homeX - nest.x, ho.homeZ - nest.z) - CB.hostSpawnOffset) < 1e-9, 'spawned next to the nest');
    assert.ok(Math.hypot(ho.x, ho.z) > BAL.world.havenRadius, 'outside the Haven');
    assert.ok(A.combat.hosts.KINDS.includes(ho.kind));
    assert.ok(!nestIds.has(ho.nestId), 'one host per nest');
    nestIds.add(ho.nestId);
  }

  // Deterministic: another sandbox spawns the same hosts.
  const B = fresh();
  const b = mkHost(B, 'hosts', 1);
  run(b.h, CB.spawnEveryTicks);
  assert.deepEq(b.h.peekState().combat.hosts, JSON.parse(JSON.stringify(hosts)), 'same seed => same hosts');

  // Nearest nests first under a tight cap; cured and spent nests never spawn.
  const C2 = fresh();
  C2.dataApi.balance().combat.maxHosts = 2;
  const c = mkHost(C2, 'hosts', 1);
  const cst = c.h.peekState();
  const first = hosts.slice().sort((x, y) => Math.hypot(x.homeX, x.homeZ) - Math.hypot(y.homeX, y.homeZ));
  C2.world.chunks.markCured(cst, first[0].chunk, first[0].nestId);
  cst.combat.spentNests[first[1].nestId] = 'restored';
  run(c.h, CB.spawnEveryTicks);
  const got = cst.combat.hosts.map((x) => x.nestId);
  assert.eq(got.length, 2, 'cap of 2 respected');
  assert.ok(!got.includes(first[0].nestId), 'cured nest spawns no host');
  assert.ok(!got.includes(first[1].nestId), 'spent nest spawns no host');
  assert.deepEq(got.slice().sort(), first.slice(2, 4).map((x) => x.nestId).sort(), 'the next nearest nests fill the cap');

  // Walking away unloads the chunks and despawns their wild hosts.
  place(A, h, ids[0], 2000, 2000, 0);
  run(h, CB.spawnEveryTicks + 1);
  for (const ho of st.combat.hosts) assert.ok(st.world.loaded.includes(ho.chunk), 'no host left in an unloaded chunk');
  assert.ok(!st.combat.hosts.some((x) => nestIds.has(x.nestId)), 'old hosts despawned');
});

test('T26 tranq stuns a drifter in 1 dart, a brute needs 2; purge never touches hosts', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids, send } = mkHost(A, 'tranq', 1);
  const id = ids[0];
  const st = h.peekState();
  const ev = collect(h);
  const s = clearSpot(A, h, 14);
  const p = place(A, h, id, s.x, s.z, 0);
  assert.eq(p.weapon, 'tranq', 'starter weapon');
  assert.eq(p.mag.tranq, CB.weapons.tranq.mag);

  const dr = hostAt(A, h, 'drifter', s.x, s.z - 8);
  aimAt(A, h, id, dr, 0.5, hostH('drifter'));
  send(id, 'fire', {});
  h.step();
  assert.eq(dr.fsm, 'stunned', 'drifter stunned by one body dart');
  assert.eq(p.mag.tranq, CB.weapons.tranq.mag - 1, 'one dart used');
  assert.ok(ofType(ev, 'host_stunned').some((e) => e.hostId === dr.id && e.playerId === id));
  assert.eq(dr.hp, dr.maxHp, 'darts do no damage');
  const dartLine = st.combat.projectiles[st.combat.projectiles.length - 1];
  assert.ok(dartLine && dartLine.kind === 'dart' && dartLine.by === id, 'tranq tracer records the shooter');
  assert.ok(Math.abs(dartLine.x1 - dr.x) < 1.2 && Math.abs(dartLine.z1 - dr.z) < 1.2, 'tranq tracer ends on the host');

  const br = hostAt(A, h, 'brute', s.x + 5, s.z - 9);
  run(h, Math.ceil(CB.weapons.tranq.cooldown * HZ));
  aimAt(A, h, id, br, 0.5, hostH('brute'));
  send(id, 'fire', {});
  h.step();
  assert.ok(br.fsm !== 'stunned' && br.stunDarts === 1, 'brute shrugs off the first dart');
  assert.eq(br.fsm, 'chase', 'and comes for the shooter');
  assert.ok(ofType(ev, 'host_hit').some((e) => e.hostId === br.id && e.darts === 1 && e.needed === 2));
  run(h, Math.ceil(CB.weapons.tranq.cooldown * HZ));
  aimAt(A, h, id, br, 0.5, hostH('brute'));
  send(id, 'fire', {});
  h.step();
  assert.eq(br.fsm, 'stunned', 'second dart stuns the brute');

  // Head zone counts tranqHeadMul darts.
  const b2 = hostAt(A, h, 'brute', s.x - 6, s.z - 7);
  run(h, Math.ceil(CB.weapons.tranq.cooldown * HZ));
  aimAt(A, h, id, b2, 0.95, hostH('brute'));
  send(id, 'fire', {});
  h.step();
  assert.eq(b2.stunDarts, RS.tranqHeadMul, 'headshot counts ' + RS.tranqHeadMul);
  assert.ok(ofType(ev, 'shot').some((e) => e.targetId === b2.id && e.head), 'shot reports the head hit');

  // Purge: hosts are invisible to it; a skitter behind the host takes the hit.
  send(id, 'setWeapon', { weapon: 'purge' });
  run(h, Math.ceil(CB.weapons.tranq.cooldown * HZ));
  const sk = swarmAt(A, h, 'skitter', s.x + 3, s.z + 10);
  const d2 = hostAt(A, h, 'drifter', s.x + 1.8, s.z + 6);
  aimAt(A, h, id, sk, 0.5, CB.swarm.skitter.height);
  const thru = A.combat.weapons.trace(st, A.combat.weapons.eyeOf(p), A.combat.weapons.aimDir(p), 40, [{ u: d2, kind: 'host' }]);
  assert.eq(thru.unit && thru.unit.id, d2.id, 'the host stands in the line of fire');
  const purgeMag = p.mag.purge;
  send(id, 'fire', {});
  h.step();
  assert.eq(p.mag.purge, purgeMag - 1, 'purge fired');
  assert.eq(d2.hp, d2.maxHp, 'purge does not damage hosts');
  assert.eq(d2.stunDarts, 0);
  assert.ok(d2.fsm !== 'stunned');
  const purgeShot = ofType(ev, 'shot').filter((e) => e.weapon === 'purge').pop();
  assert.ok(purgeShot.targetId !== d2.id, 'purge ray passes through the host');

  // Darts pass through the swarm. (Four darts so far emptied the magazine.)
  assert.eq(p.mag.tranq, 0);
  send(id, 'setWeapon', { weapon: 'tranq' });
  run(h, Math.ceil(CB.weapons.purge.cooldown * HZ));
  p.mag.tranq = CB.weapons.tranq.mag;
  const d3 = hostAt(A, h, 'drifter', s.x - 9, s.z + 1);
  aimAt(A, h, id, d3, 0.5, hostH('drifter'));
  // Test-only: a skitter perched on the line of fire halfway to the host.
  const o = A.combat.weapons.eyeOf(p), dir = A.combat.weapons.aimDir(p);
  const sk2 = swarmAt(A, h, 'skitter', o.x + dir.x * 5, o.z + dir.z * 5);
  sk2.y = o.y + dir.y * 5 - CB.swarm.skitter.height / 2;
  const block = A.combat.weapons.trace(st, o, dir, 40, [{ u: sk2, kind: 'swarm' }, { u: d3, kind: 'host' }]);
  assert.eq(block.unit && block.unit.id, sk2.id, 'the skitter is first on the line');
  const skHp = sk2.hp;
  send(id, 'fire', {});
  h.step();
  assert.eq(d3.fsm, 'stunned', 'dart flew past the skitter to the host');
  assert.eq(sk2.hp, skHp, 'tranq does nothing to the swarm');
  assert.ok(ofType(ev, 'swarm_killed').some((e) => e.unitId === sk.id), 'the purge shot behind the host killed the skitter');
  assert.ok(!st.combat.swarm.includes(sk));
});

test('T27 baton damages a skitter and shoves a host without hp loss', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids, send } = mkHost(A, 'baton', 1);
  const id = ids[0];
  const st = h.peekState();
  const ev = collect(h);
  const s = clearSpot(A, h, 10);
  const p = place(A, h, id, s.x, s.z, 0);
  send(id, 'setWeapon', { weapon: 'baton' });
  h.step();
  assert.eq(p.weapon, 'baton');

  const sk = swarmAt(A, h, 'skitter', s.x, s.z - 1.5);
  const face = (u) => { p.yaw = Math.atan2(-(u.x - p.x), -(u.z - p.z)); };
  face(sk);
  send(id, 'fire', {});
  h.step();
  assert.eq(sk.hp, CB.swarm.skitter.hp - CB.weapons.baton.dmg, 'first swing hurts the skitter');
  run(h, Math.ceil(CB.weapons.baton.cooldown * HZ));
  face(sk);
  send(id, 'fire', {});
  h.step();
  assert.ok(ofType(ev, 'swarm_killed').some((e) => e.unitId === sk.id && e.playerId === id), 'second swing kills it');
  assert.ok(!st.combat.swarm.some((u) => u.id === sk.id), 'dead unit removed');
  assert.eq(st.combat.stats.swarmKilled, 1);

  run(h, Math.ceil(CB.weapons.baton.cooldown * HZ));
  const dr = hostAt(A, h, 'drifter', p.x, p.z - 1.5);
  face(dr);
  const before = Math.hypot(dr.x - p.x, dr.z - p.z);
  send(id, 'fire', {});
  h.step();
  const after = Math.hypot(dr.x - p.x, dr.z - p.z);
  assert.ok(ofType(ev, 'host_shoved').some((e) => e.hostId === dr.id), 'host_shoved');
  assert.ok(after > before + CB.shoveDist * 0.9, 'pushed away (' + before.toFixed(2) + ' -> ' + after.toFixed(2) + ')');
  assert.eq(dr.hp, dr.maxHp, 'no hp loss');
  assert.ok(dr.staggerTimer > 0, 'staggered');
  assert.eq(dr.stunDarts, 0);

  // Baton never reaches a host that is already being cared for.
  A.combat.hosts.stun(st, dr, null, false, []);
  run(h, Math.ceil(CB.weapons.baton.cooldown * HZ));
  place(A, h, id, dr.x, dr.z + 1.5, 0);
  const pos = [dr.x, dr.z];
  send(id, 'fire', {});
  h.step();
  assert.deepEq([dr.x, dr.z], pos, 'stunned host is not shoved');
});

test('T28 hold E administers in 2.5 s -> stabilizing; release or leaving range cancels', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids, send } = mkHost(A, 'administer', 1);
  const id = ids[0];
  const st = h.peekState();
  const ev = collect(h);
  const s = clearSpot(A, h, 10);
  const p = place(A, h, id, s.x, s.z, 0);
  const dr = hostAt(A, h, 'drifter', s.x, s.z - 1.5);
  A.combat.hosts.stun(st, dr, null, false, []);
  assert.eq(A.combat.restore.administerTarget(st, p).id, dr.id, 'stunned host in range');

  send(id, 'administer', { hold: true });
  h.step();
  assert.eq(dr.fsm, 'administering');
  assert.eq(p.administering.hostId, dr.id);
  assert.ok(ofType(ev, 'administer_start').some((e) => e.hostId === dr.id));
  const loud = st.combat.noise.find((n) => n.kind === 'administer');
  assert.ok(loud && loud.loud && loud.r === NZ.administer, 'administering is LOUD');
  assert.ok(A.combat.noise.heatAt(st, dr.x, dr.z) > 0, 'administering raises zone heat');

  const ticks = Math.round(RS.administerSec * HZ);
  run(h, ticks - 1);
  assert.eq(dr.fsm, 'administering', 'not done before ' + RS.administerSec + ' s');
  h.step();
  assert.eq(dr.fsm, 'stabilizing', 'done after ' + RS.administerSec + ' s');
  assert.eq(p.items.antidote_vial, CB.starterKit.antidote_vial - 1, 'one antidote used');
  assert.eq(p.administering, null);
  assert.ok(ofType(ev, 'stabilize_start').some((e) => e.hostId === dr.id && e.playerId === id));

  // Leaving range cancels; the host stays stunned.
  const d2 = hostAt(A, h, 'drifter', s.x + 6, s.z + 3);
  A.combat.hosts.stun(st, d2, null, false, []);
  send(id, 'administer', { hold: false });
  place(A, h, id, d2.x, d2.z + 1.5, 0);
  h.step();
  send(id, 'administer', { hold: true });
  run(h, 30);
  assert.eq(d2.fsm, 'administering');
  place(A, h, id, d2.x, d2.z + 5, 0);
  h.step();
  assert.eq(d2.fsm, 'stunned', 'back to stunned');
  assert.eq(p.administering, null);
  assert.ok(ofType(ev, 'administer_cancel').some((e) => e.hostId === d2.id && e.reason === 'out_of_range'));

  // Still holding E and walking back in range restarts from zero; releasing cancels.
  place(A, h, id, d2.x, d2.z + 1.5, 0);
  h.step();
  assert.eq(d2.fsm, 'administering');
  assert.eq(p.administering.t, 0, 'progress restarts');
  run(h, 20);
  send(id, 'administer', { hold: false });
  h.step();
  assert.eq(d2.fsm, 'stunned');
  assert.ok(ofType(ev, 'administer_cancel').some((e) => e.hostId === d2.id && e.reason === 'released'));

  // No antidote, no administer.
  p.items.antidote_vial = 0;
  send(id, 'administer', { hold: true });
  h.step();
  assert.eq(d2.fsm, 'stunned');
  assert.ok(ofType(ev, 'no_antidote').some((e) => e.playerId === id));
  assert.eq(p.administerHeld, false, 'hold dropped after no_antidote');
  assert.eq(send(id, 'administer', {}).reason, 'bad_payload');
});

test('T29 stabilize completes -> restored + greet; swarm waves spawn; a patient can be lost', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids, send } = mkHost(A, 'stabilize', 1);
  const id = ids[0];
  const st = h.peekState();
  const ev = collect(h);
  const s = clearSpot(A, h, 12);
  const p = place(A, h, id, s.x, s.z, 0);
  const dr = hostAt(A, h, 'drifter', s.x, s.z - 1.5, { nestId: 'n:test:0' });

  // A flare shields the patient: the swarm is repelled instead of reaching it.
  send(id, 'useGadget', { gadget: 'flare' });
  h.step();
  assert.eq(st.combat.gadgets.length, 1, 'flare placed');
  assert.eq(p.items.flare, CB.starterKit.flare - 1);
  administerToStabilize(A, h, id, send, dr);
  assert.eq(dr.fsm, 'stabilizing');
  const t0 = ofType(ev, 'stabilize_start')[0].tick;
  assert.eq(st.combat.waves.length, RS.swarmWaves, 'waves scheduled');

  let waves = [];
  let maxSwarm = 0;
  for (let i = 0; i < Math.round(RS.stabilizeSec * HZ) + 2 && dr.fsm === 'stabilizing'; i++) {
    h.step();
    maxSwarm = Math.max(maxSwarm, st.combat.swarm.length);
    waves = ofType(ev, 'swarm_wave');
  }
  assert.eq(waves.length, RS.swarmWaves, 'two waves');
  assert.eq(waves[0].tick - t0, Math.round(RS.waveAtSec[0] * HZ), 'wave 0 timing');
  assert.eq(waves[1].tick - t0, Math.round(RS.waveAtSec[1] * HZ), 'wave 1 timing');
  assert.ok(waves.every((w) => w.count >= RS.swarmPerWave), 'swarmPerWave units per wave');
  assert.ge(maxSwarm, RS.swarmPerWave * 2, 'both waves on the field');
  assert.ok(st.combat.swarm.some((u) => u.kind === 'guard'), 'a guard from wave ' + RS.guardsFromWave);
  assert.eq(dr.fsm, 'restored', 'restored after stabilizeSec');
  const done = ofType(ev, 'host_restored')[0];
  assert.eq(done.tick - t0, Math.round(RS.stabilizeSec * HZ), 'stabilize length');
  const greet = ofType(ev, 'greet')[0];
  assert.ok(greet && greet.hostId === dr.id && RS.greetLines.includes(greet.line), 'greet line');
  assert.eq(st.combat.spentNests['n:test:0'], 'restored', 'nest will not respawn this host');
  assert.eq(st.combat.stats.restored, 1);
  assert.eq(st.combat.waves.length, 0);
  assert.ok(A.combat.weapons.flareNear(st, s.x, s.z), 'flare still burning');

  // Restored hosts stay near the player.
  place(A, h, id, dr.x + 15, dr.z, 0);
  run(h, 240);
  assert.le(Math.hypot(dr.x - p.x, dr.z - p.z), RS.restoredFollowDist + 0.01, 'follows the rescuer');

  // Without protection the swarm wears the patient down and it is lost.
  st.combat.swarm = [];
  st.combat.gadgets = [];
  const d2 = hostAt(A, h, 'drifter', s.x + 8, s.z + 8);
  administerToStabilize(A, h, id, send, d2);
  assert.eq(d2.fsm, 'stabilizing');
  place(A, h, id, s.x - 40, s.z, 0);
  d2.hp = 6;
  const sk = swarmAt(A, h, 'skitter', d2.x + 1, d2.z);
  sk.waveHostId = d2.id;
  sk.fsm = 'chase';
  sk.targetId = d2.id;
  run(h, 3 * HZ);
  assert.ok(ofType(ev, 'patient_hurt').some((e) => e.hostId === d2.id), 'swarm hurts the patient');
  assert.ok(ofType(ev, 'host_lost').some((e) => e.hostId === d2.id && e.reason === 'swarm'), 'patient lost');
  assert.eq(st.combat.stats.lost, 1);
  run(h, Math.ceil(RS.lostLingerSec * HZ));
  assert.ok(!st.combat.hosts.some((x) => x.id === d2.id), 'lost host removed after lostLingerSec');
});

test('T30 noise from sprint/fire/administer makes hosts investigate; rain masks it', () => {
  const A = fresh();
  noSpawns(A);
  const S = A.combat.senses;
  const { h, ids, send } = mkHost(A, 'noise', 1);
  const id = ids[0];
  const st = h.peekState();
  const s = clearSpot(A, h, 8);
  const dry = () => { st.weather.raining = false; st.weather.intensity = 0; };
  const wet = () => { st.weather.raining = true; st.weather.intensity = 1; };
  dry();

  const unit = { x: 0, z: 0, yaw: 0 };
  const sprintNoise = { x: 10, z: 0, r: NZ.sprint };
  assert.ok(S.canHear(st, unit, 1, sprintNoise), 'dry: sprint heard at 10 m');
  wet();
  assert.ok(!S.canHear(st, unit, 1, sprintNoise), 'rain: sprint not heard at 10 m');
  assert.ok(S.canHear(st, unit, 1, { x: 5, z: 0, r: NZ.sprint }), 'rain: still heard at 5 m');
  dry();
  const viewer = { x: 0, z: 0, yaw: 0 };
  assert.ok(S.canSee(st, viewer, 20, false, { x: 0, z: -10, stance: 'stand' }), 'sees ahead');
  assert.ok(!S.canSee(st, viewer, 20, false, { x: 0, z: 10, stance: 'stand' }), 'blind behind');
  assert.ok(S.canSee(st, viewer, 20, false, { x: 0, z: 2, stance: 'stand' }), 'notices anyone within proximity');
  assert.ok(!S.canSee(st, viewer, 20, false, { x: 0, z: -15, stance: 'crouch' }), 'crouch shortens sight');

  // A host that heard turns toward the noise and may then see the player: either counts.
  const reacted = (ho) => ho.fsm === 'investigate' || ho.fsm === 'chase';
  // Host 10 m behind the player, facing away (yaw pi faces +Z).
  function listener(dz) {
    const ho = hostAt(A, h, 'drifter', s.x, s.z + dz, { yaw: Math.PI });
    ho.phaseTimer = 999;
    return ho;
  }
  place(A, h, id, s.x, s.z, 0);
  const a = listener(10);
  send(id, 'input', { mz: 1, sprint: true });
  h.step();
  assert.ok(st.combat.noise.some((n) => n.kind === 'sprint' && n.by === id), 'sprint start emits noise');
  assert.eq(player(h, id).lastNoiseTick, st.tick, 'HUD noise flash source');
  send(id, 'input', {});
  for (let i = 0; i <= CB.lod.thinkTicks && a.fsm === 'idle'; i++) h.step();
  assert.eq(a.fsm, 'investigate', 'host investigates the sprint on its next think');
  assert.ok(Math.hypot(a.tx - s.x, a.tz - s.z) < 1, 'toward where the noise was');

  // Rain: the same sprint 10 m away goes unheard; 5 m away still carries.
  st.combat.hosts = [];
  st.combat.noise = [];
  wet();
  place(A, h, id, s.x, s.z, 0);
  const far = listener(10);
  const near = listener(5);
  send(id, 'input', { mz: 1, sprint: true });
  h.step();
  send(id, 'input', {});
  run(h, CB.lod.thinkTicks + 1);
  assert.ok(far.fsm === 'idle', 'rain masks the sprint at 10 m (fsm ' + far.fsm + ')');
  assert.ok(reacted(near), 'heard at 5 m in rain (fsm ' + near.fsm + ')');

  // Firing (aimed at the sky so nothing is hit) is heard at 8 m in the dry.
  st.combat.hosts = [];
  st.combat.noise = [];
  dry();
  const p = place(A, h, id, s.x, s.z, 0);
  const b = listener(8);
  p.pitch = 1.1;
  send(id, 'fire', {});
  h.step();
  assert.ok(st.combat.noise.some((n) => n.kind === 'tranq'), 'shot noise');
  run(h, CB.lod.thinkTicks + 1);
  assert.ok(reacted(b), 'shot heard (fsm ' + b.fsm + ')');

  // Administering is heard 30 m away.
  st.combat.hosts = [];
  st.combat.noise = [];
  const pt = hostAt(A, h, 'drifter', s.x, s.z - 1.5);
  A.combat.hosts.stun(st, pt, null, false, []);
  const c = hostAt(A, h, 'drifter', s.x, s.z + 30, { yaw: Math.PI });
  c.phaseTimer = 999;
  place(A, h, id, s.x, s.z, 0);
  send(id, 'administer', { hold: true });
  run(h, CB.lod.thinkTicks + 1);
  assert.ok(reacted(c), 'administer heard at 30 m (fsm ' + c.fsm + ')');
  assert.ok(NZ.administer > NZ.sprint && NZ.administer >= NZ.loudAt, 'administer is the loudest player action');
});

test('T31 hp 0 -> overwhelmed: respawn at the Haven with half hp, in-progress patient lost', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids, send } = mkHost(A, 'overwhelm', 1);
  const id = ids[0];
  const st = h.peekState();
  const ev = collect(h);
  const s = clearSpot(A, h, 10);
  const p = place(A, h, id, s.x, s.z, 0);
  assert.eq(p.hp, CB.playerMaxHp, 'starts at maxHp');
  assert.eq(p.maxHp, 100);

  // Hard landing hurts.
  const g = A.world.chunks.heightAtWorld(st.worldSeed, p.x, p.z);
  p.y = g + 6;
  p.grounded = false;
  run(h, 60);
  const land = ofType(ev, 'hard_landing')[0];
  assert.ok(land, 'hard landing');
  const want = CB.playerMaxHp - Math.round((land.height - BAL.movement.fallDamageAbove) * CB.hardLandingDmgPerM);
  assert.eq(p.hp, want, 'fall damage applied (' + p.hp + ')');

  const dr = hostAt(A, h, 'drifter', s.x, s.z - 1.5);
  administerToStabilize(A, h, id, send, dr);
  assert.eq(dr.fsm, 'stabilizing');
  p.hp = 3;
  const sk = swarmAt(A, h, 'skitter', p.x + 1, p.z);
  sk.fsm = 'chase';
  sk.targetId = id;
  sk.memory = 5;
  run(h, 2 * HZ);
  const ow = ofType(ev, 'overwhelmed')[0];
  assert.ok(ow && ow.playerId === id, 'overwhelmed');
  const spawn = A.session.players.spawnPosition(p.slot);
  assert.ok(Math.hypot(p.x - spawn.x, p.z - spawn.z) < 1e-9, 'back at the Haven spawn');
  assert.ok(A.session.permissions.inSafeZone(st, p));
  assert.eq(ofType(ev, 'host_lost').filter((e) => e.hostId === dr.id && e.reason === 'overwhelmed').length, 1, 'patient lost');
  assert.eq(dr.fsm, 'lost');
  assert.eq(st.combat.stats.overwhelmed, 1);

  // Half hp at the moment of respawn (Haven healing starts the tick after).
  const owTick = ow.tick;
  const hpAt = ofType(ev, 'player_hurt').filter((e) => e.playerId === id).pop();
  assert.ok(hpAt.tick === owTick && hpAt.hp <= 0, 'killing blow that tick');
  const healed = (st.tick - owTick) * CB.havenHealPerSec / HZ;
  assert.ok(Math.abs(p.hp - (CB.playerMaxHp / 2 + healed)) < 1e-6, 'half hp + Haven healing since (' + p.hp + ')');

  // Grace: no damage for overwhelmedGraceSec, then the flag clears.
  const before = p.hp;
  assert.eq(A.combat.core.damagePlayer(st, p, 10, 'test', []), false, 'grace blocks damage');
  assert.eq(p.hp, before);
  assert.ok(p.overwhelmed);
  run(h, CB.overwhelmedGraceSec * HZ);
  assert.eq(p.overwhelmed, false, 'grace over');
  assert.ok(st.combat.swarm.every((u) => Math.hypot(u.x, u.z) > BAL.world.havenRadius), 'swarm never enters the Haven');
});

test('T32 compass points at the nearest unrestored host', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids } = mkHost(A, 'compass', 1);
  const id = ids[0];
  const st = h.peekState();
  const K = A.combat.core;
  assert.eq(K.compassTarget(st, id), null, 'no hosts, no target');
  const s = clearSpot(A, h, 2);
  place(A, h, id, s.x, s.z, 0);
  const near = hostAt(A, h, 'drifter', s.x, s.z - 10);
  const mid = hostAt(A, h, 'brute', s.x, s.z + 20);
  const right = hostAt(A, h, 'howler', s.x + 30, s.z);
  near.fsm = 'restored';
  let c = K.compassTarget(st, id);
  assert.eq(c.hostId, mid.id, 'restored hosts are skipped');
  assert.ok(Math.abs(c.dist - 20) < 1e-9);
  assert.ok(Math.abs(Math.abs(c.relYaw) - Math.PI) < 1e-9, 'behind the player');
  mid.fsm = 'lost';
  c = K.compassTarget(st, id);
  assert.eq(c.hostId, right.id, 'lost hosts are skipped');
  assert.ok(Math.abs(c.relYaw + Math.PI / 2) < 1e-9, 'to the right => relYaw -pi/2');
  mid.fsm = 'stunned';
  assert.eq(K.compassTarget(st, id).hostId, mid.id, 'stunned hosts still need restoring');

  // Natural spawns: the target is the argmin over unrestored hosts.
  const B = fresh();
  const b = mkHost(B, 'compass', 1);
  run(b.h, CB.spawnEveryTicks);
  const bs = b.h.peekState();
  const bp = player(b.h, b.ids[0]);
  const best = bs.combat.hosts.slice().sort((x, y) => Math.hypot(x.x - bp.x, x.z - bp.z) - Math.hypot(y.x - bp.x, y.z - bp.z))[0];
  assert.eq(B.combat.core.compassTarget(bs, b.ids[0]).hostId, best.id);
});

test('T33 combat commands: not leaderOnly, validated, replay-deterministic', () => {
  const A = fresh();
  const cs = A.session.commandset;
  for (const t of ['fire', 'reload', 'setWeapon', 'useGadget', 'setGadget', 'administer']) {
    assert.ok(cs.get(t), t + ' registered');
    assert.eq(cs.get(t).leaderOnly, false, t + ' is not leaderOnly');
  }
  const { h, ids, send } = mkHost(A, 'cmds-m2', 2);
  const p2 = ids[1];
  assert.ok(send(p2, 'fire', {}).ok, 'non-leader may fire');
  assert.ok(send(p2, 'administer', { hold: true }).ok, 'non-leader may administer');
  assert.eq(send(p2, 'setWeapon', { weapon: 'rifle' }).reason, 'bad_payload');
  assert.eq(send(p2, 'useGadget', { gadget: 'nuke' }).reason, 'bad_payload');
  assert.eq(send(p2, 'input', { aim: 1 }).reason, 'bad_payload');
  run(h, 1);

  const TICKS = 4000;
  const rng = A.rng.createRng(A.rng.hashSeed('combat-script'));
  const log = [];
  const weapons = ['tranq', 'baton', 'purge'];
  for (let t = 0; t < TICKS; t++) {
    for (let slot = 0; slot < 2; slot++) {
      if (!rng.chance(0.08)) continue;
      const roll = rng.next();
      let cmd;
      if (roll < 0.35) cmd = { type: 'input', payload: { mx: rng.int(-1, 1), mz: rng.chance(0.75) ? 1 : 0, sprint: rng.chance(0.4), aim: rng.chance(0.3), lookDx: rng.int(-200, 200), lookDy: rng.int(-40, 40) } };
      else if (roll < 0.6) cmd = { type: 'fire', payload: {} };
      else if (roll < 0.7) cmd = { type: 'setWeapon', payload: { weapon: rng.pick(weapons) } };
      else if (roll < 0.76) cmd = { type: 'reload', payload: {} };
      else if (roll < 0.82) cmd = { type: 'useGadget', payload: { gadget: rng.pick(['flare', 'stim']) } };
      else if (roll < 0.95) cmd = { type: 'administer', payload: { hold: rng.chance(0.7) } };
      else cmd = { type: 'setMode', payload: { mode: rng.pick(['field', 'field', 'map']) } };
      log.push({ t, slot, cmd });
    }
  }
  function drive(B) {
    const d = mkHost(B, 'combat-replay', 2);
    const ev = collect(d.h);
    const cps = [];
    let i = 0;
    for (let t = 0; t < TICKS; t++) {
      while (i < log.length && log[i].t === t) { const l = log[i++]; d.send(d.ids[l.slot], l.cmd.type, l.cmd.payload); }
      d.h.step();
      if ((t + 1) % 500 === 0) cps.push(d.h.hash());
    }
    return { state: d.h.getState(), cps, ev };
  }
  const r1 = drive(fresh());
  const r2 = drive(fresh());
  assert.deepEq(r1.cps, r2.cps, 'checkpoints match');
  assert.deepEq(r1.state, r2.state, 'final state identical');
  assert.ok(ofType(r1.ev, 'host_spawned').length > 0, 'hosts spawned during the script');
  assert.ok(ofType(r1.ev, 'shot').length + ofType(r1.ev, 'swing').length > 20, 'weapons used');
  assert.ok(ofType(r1.ev, 'gadget_used').length > 0, 'gadgets used');
  const live = r1.state;
  assert.deepEq(JSON.parse(JSON.stringify(live)), live, 'combat state is JSON-clean');
  const walk = (v, p) => {
    if (typeof v === 'number') assert.ok(Number.isFinite(v), p + ' finite');
    else if (v && typeof v === 'object') for (const k of Object.keys(v)) { assert.ok(v[k] !== undefined, p + '.' + k); walk(v[k], p + '.' + k); }
  };
  walk(live.combat, '$.combat');
  walk(live.players, '$.players');
});

test('T34 weapon upkeep: reload, empty, aim, stim, flare, Map refusal, Haven resupply', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids, send } = mkHost(A, 'upkeep', 1);
  const id = ids[0];
  const st = h.peekState();
  const ev = collect(h);
  const W = CB.weapons.tranq;
  const s = clearSpot(A, h, 10);
  const p = place(A, h, id, s.x, s.z, 0);
  p.pitch = 1.1;

  assert.eq(send(id, 'reload', {}).ok, true, 'reload accepted at submit');
  h.step();
  assert.ok(ofType(ev, 'cmd_rejected').some((e) => e.cmdType === 'reload' && e.reason === 'full'), 'full mag refuses reload');
  for (let i = 0; i < W.mag; i++) {
    send(id, 'fire', {});
    run(h, Math.ceil(W.cooldown * HZ));
  }
  assert.eq(p.mag.tranq, 0, 'mag empty');
  send(id, 'fire', {});
  h.step();
  assert.ok(p.reloadTimer > 0 && ofType(ev, 'reload_start').length === 1, 'dry trigger starts a reload');
  run(h, Math.round(W.reloadSec * HZ));
  assert.eq(p.mag.tranq, W.mag, 'reloaded');
  assert.eq(p.ammo.tranq_dart, CB.starterKit.tranq_dart - W.mag, 'reserve drawn');

  // Switching weapon cancels a reload.
  send(id, 'fire', {});
  run(h, Math.ceil(W.cooldown * HZ));
  send(id, 'reload', {});
  h.step();
  assert.ok(p.reloadTimer > 0);
  send(id, 'setWeapon', { weapon: 'baton' });
  h.step();
  assert.eq(p.reloadTimer, 0, 'reload cancelled');
  assert.ok(ofType(ev, 'weapon_changed').some((e) => e.weapon === 'baton'));
  send(id, 'setWeapon', { weapon: 'tranq' });
  h.step();

  p.mag.tranq = 0;
  p.ammo.tranq_dart = 0;
  send(id, 'fire', {});
  h.step();
  assert.ok(ofType(ev, 'no_ammo').some((e) => e.playerId === id), 'no ammo at all');

  // Aim: longer range, slower walk.
  assert.eq(A.combat.weapons.weaponRange(p), W.hipRange);
  send(id, 'input', { aim: true });
  h.step();
  assert.ok(p.aim);
  assert.eq(A.combat.weapons.weaponRange(p), W.range);
  place(A, h, id, s.x, s.z, 0);
  send(id, 'input', { aim: true, mz: 1, sprint: true });
  run(h, 30);
  const aimed = Math.hypot(p.x - s.x, p.z - s.z);
  assert.eq(p.sprinting, false, 'no sprint while aiming');
  place(A, h, id, s.x, s.z, 0);
  send(id, 'input', { mz: 1 });
  run(h, 30);
  const walked = Math.hypot(p.x - s.x, p.z - s.z);
  assert.ok(Math.abs(aimed / walked - CB.aimSpeedMul) < 0.05, 'aim walk speed x' + CB.aimSpeedMul + ' (' + (aimed / walked).toFixed(3) + ')');
  send(id, 'input', {});
  place(A, h, id, s.x, s.z, 0);

  // Stim heals once.
  p.hp = 40;
  send(id, 'useGadget', { gadget: 'stim' });
  h.step();
  assert.eq(p.hp, 40 + CB.gadgets.stimHeal);
  assert.eq(p.items.stim, 0);
  send(id, 'useGadget', { gadget: 'stim' });
  h.step();
  assert.ok(ofType(ev, 'cmd_rejected').some((e) => e.cmdType === 'useGadget' && e.reason === 'no_gadget'));

  // Flare repels a skitter.
  send(id, 'setGadget', { gadget: 'flare' });
  send(id, 'useGadget', {});
  h.step();
  const fl = st.combat.gadgets[0];
  assert.ok(fl && fl.kind === 'flare');
  const sk = swarmAt(A, h, 'skitter', fl.x + 3, fl.z);
  const d0 = Math.hypot(sk.x - fl.x, sk.z - fl.z);
  run(h, 30);
  assert.eq(sk.fsm, 'distracted');
  assert.ok(Math.hypot(sk.x - fl.x, sk.z - fl.z) > d0 + 1, 'skitter backs away from the flare');
  run(h, CB.gadgets.flareSec * HZ);
  assert.eq(st.combat.gadgets.length, 0, 'flare burns out');

  // Map view: no shooting.
  send(id, 'setMode', { mode: 'map' });
  h.step();
  send(id, 'fire', {});
  h.step();
  assert.ok(ofType(ev, 'cmd_rejected').some((e) => e.cmdType === 'fire' && e.reason === 'wrong_mode'));
  send(id, 'setMode', { mode: 'field' });
  h.step();

  // The Haven heals and restocks.
  place(A, h, id, 2, 2, 0);
  p.hp = 50;
  run(h, 2);
  assert.ok(ofType(ev, 'resupplied').some((e) => e.playerId === id), 'resupplied');
  assert.eq(p.ammo.tranq_dart, CB.starterKit.tranq_dart);
  assert.eq(p.items.stim, CB.starterKit.stim);
  assert.eq(p.mag.tranq, W.mag);
  assert.ok(p.hp > 50, 'Haven heals');
});
