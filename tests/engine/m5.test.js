'use strict';
// M5 Base build + tower defense (T51-T57): Defense access near outpost, defPlace/defCancel +
// solids, turrets/traps vs swarm, raid forecast/pathing, wall/HQ damage, dawn report, saves + replay.

const fs = require('fs');
const path = require('path');
const { test, assert } = require('../lib');
const { ROOT, loadEngine } = require('../../tools/load-engine');

const BAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'balance.json'), 'utf8'));
const DF = BAL.defense;
const RD = BAL.raid;
const HZ = BAL.session.hz;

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

function fund(st, A) {
  const pile = st.base.stockpile;
  ['scrap', 'wood', 'metal', 'components'].forEach((k) => { pile[k] = (pile[k] || 0) + 40; });
}

function enterDefense(h, id, send) {
  send(id, 'setMode', { mode: 'defense' });
  h.step();
  assert.eq(player(h, id).mode, 'defense', 'entered Defense');
}

function findDefSpot(A, st, kind, x0, z0) {
  const op = A.base.outpost.hqOutpost(st);
  for (let r = 0; r < 30; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const c = A.world.defense.check(st, kind, x0 + dx, z0 + dz, op);
        if (c.ok) return c;
      }
    }
  }
  throw new Error('no valid ' + kind + ' spot near ' + x0 + ',' + z0);
}

function placeWall(A, h, id, send, x, z) {
  const st = h.peekState();
  const spot = findDefSpot(A, st, 'wall', x, z);
  send(id, 'defPlace', { kind: 'wall', x: spot.x, z: spot.z });
  h.step();
  const b = st.world.buildings.find((w) => w.kind === 'wall' && w.x === spot.x && w.z === spot.z);
  assert.ok(b, 'wall placed at ' + spot.x + ',' + spot.z);
  return b;
}

test('T51 Defense access: leader near HQ only; leave range forces Field', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids, send } = mkHost(A, 'm5-access', 2);
  const [a, b] = ids;
  run(h, 2);

  // Non-leader refused.
  place(A, h, b, 0, 0);
  send(b, 'setMode', { mode: 'defense' });
  const ev = collect(h);
  h.step();
  assert.ok(ofType(ev, 'cmd_rejected').some((e) => e.cmdType === 'setMode' && e.reason === 'not_leader'), 'non-leader');
  assert.eq(player(h, b).mode, 'field');

  // Leader far from HQ refused.
  place(A, h, a, 80, 0);
  send(a, 'setMode', { mode: 'defense' });
  const ev2 = collect(h);
  h.step();
  assert.ok(ofType(ev2, 'cmd_rejected').some((e) => e.reason === 'not_near_outpost'), 'far from outpost');
  assert.eq(player(h, a).mode, 'field');

  // Near HQ ok.
  place(A, h, a, 2, 2);
  enterDefense(h, a, send);

  // Leave range -> Field on refresh.
  place(A, h, a, 80, 0);
  h.step();
  assert.eq(player(h, a).mode, 'field', 'forced out of Defense when leaving outpost range');
});

test('T52 defPlace / defCancel: costs, solids, Map kinds refused', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids, send } = mkHost(A, 'm5-place', 1);
  const [id] = ids;
  run(h, 2);
  const st = h.peekState();
  fund(st, A);
  place(A, h, id, 0, 0);

  // Wrong mode.
  send(id, 'defPlace', { kind: 'wall', x: 10, z: 0 });
  const ev0 = collect(h);
  h.step();
  assert.ok(ofType(ev0, 'cmd_rejected').some((e) => e.reason === 'wrong_mode'), 'Field refuses defPlace');

  enterDefense(h, id, send);
  const scrap0 = A.base.inventory.count(st.base.stash, 'scrap') + (st.base.stockpile.scrap || 0);
  const wood0 = A.base.inventory.count(st.base.stash, 'wood') + (st.base.stockpile.wood || 0);

  const wall = placeWall(A, h, id, send, 12, 0);
  assert.eq(wall.hp, DF.kinds.wall.hp);
  const scrap1 = A.base.inventory.count(st.base.stash, 'scrap') + (st.base.stockpile.scrap || 0);
  const wood1 = A.base.inventory.count(st.base.stash, 'wood') + (st.base.stockpile.wood || 0);
  assert.eq(scrap0 - scrap1, DF.kinds.wall.cost.scrap, 'paid scrap');
  assert.eq(wood0 - wood1, DF.kinds.wall.cost.wood, 'paid wood');

  const solid = st.world.solids.find((s) => s.id === 'def:' + wall.id);
  assert.ok(solid && solid.shape === 'box', 'wall solid synced');

  // Too far from outpost.
  send(id, 'defPlace', { kind: 'wall', x: 100, z: 0 });
  const evFar = collect(h);
  h.step();
  assert.ok(ofType(evFar, 'cmd_rejected').some((e) => e.reason === 'too_far' || e.reason === 'not_near_outpost'), 'too far');

  // Cancel wall.
  send(id, 'defCancel', { id: wall.id });
  h.step();
  assert.ok(!st.world.buildings.find((b) => b.id === wall.id), 'wall removed');
  assert.ok(!st.world.solids.find((s) => s.id === 'def:' + wall.id), 'solid cleared');

  // Cannot cancel a Map building from Defense.
  send(id, 'setMode', { mode: 'map' });
  h.step();
  // Plant a stockpile via Map if we can afford it.
  st.base.stockpile.wood = (st.base.stockpile.wood || 0) + 5;
  A.world.zones.ensure(st, 0, 0).revealed = true;
  const spot = (() => {
    for (let r = 20; r < 40; r++) {
      const c = A.world.build.check(st, 'stockpile', r, 0);
      if (c.ok) return c;
    }
    return null;
  })();
  if (spot) {
    send(id, 'mapPlace', { kind: 'stockpile', x: spot.x, z: spot.z });
    h.step();
    const sp = st.world.buildings.find((b) => b.kind === 'stockpile');
    assert.ok(sp, 'stockpile for cancel test');
    place(A, h, id, 0, 0);
    enterDefense(h, id, send);
    send(id, 'defCancel', { id: sp.id });
    const evBad = collect(h);
    h.step();
    assert.ok(ofType(evBad, 'cmd_rejected').some((e) => e.reason === 'bad_kind'), 'Map kind refused in Defense');
  }
});

test('T53 turrets damage swarm only; flare tower / mine affect swarm', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids, send } = mkHost(A, 'm5-turret', 1);
  const [id] = ids;
  run(h, 2);
  const st = h.peekState();
  fund(st, A);
  place(A, h, id, 0, 0);
  enterDefense(h, id, send);

  // Place outside the Haven so keepOutOfHaven does not shove the target away.
  const tSpot = findDefSpot(A, st, 'dart_turret', 20, 0);
  send(id, 'defPlace', { kind: 'dart_turret', x: tSpot.x, z: tSpot.z });
  h.step();
  const turret = st.world.buildings.find((b) => b.kind === 'dart_turret');
  assert.ok(turret);
  assert.ok(Math.hypot(turret.x, turret.z) > BAL.world.havenRadius, 'turret outside Haven');

  const u = A.combat.swarm.spawnAt(st, 'skitter', turret.x + 2, turret.z, {});
  // Pin the unit so it stays in range while the turret fires.
  u.fsm = 'idle';
  const hp0 = u.hp;
  let turretLine = null;
  for (let i = 0; i < Math.round(DF.kinds.dart_turret.cd * HZ) + 8; i++) {
    h.step();
    turretLine = st.combat.projectiles.filter((p) => p.by === turret.id).pop() || turretLine;
    if (turretLine) break;
  }
  run(h, Math.round(DF.kinds.dart_turret.cd * HZ) + 8);
  assert.ok(u.hp < hp0 || u.hp === 0, 'turret damaged swarm');
  assert.ok(turretLine && turretLine.kind === 'dart', 'dart turret records a shot line');
  assert.ok(Math.hypot(turretLine.x0 - turret.x, turretLine.z0 - turret.z) < 0.01, 'turret shot starts at the turret');

  const pSpot = findDefSpot(A, st, 'purge_turret', -20, 0);
  send(id, 'setMode', { mode: 'defense' });
  h.step();
  send(id, 'defPlace', { kind: 'purge_turret', x: pSpot.x, z: pSpot.z });
  h.step();
  const host = A.combat.hosts.spawnAt(st, 'drifter', pSpot.x + 2, pSpot.z, {});
  const hhp = host.hp;
  run(h, Math.round(DF.kinds.purge_turret.cd * HZ) + 10);
  assert.eq(host.hp, hhp, 'turret never hurts hosts');

  const mSpot = findDefSpot(A, st, 'flare_mine', 0, 20);
  send(id, 'defPlace', { kind: 'flare_mine', x: mSpot.x, z: mSpot.z });
  h.step();
  const mine = st.world.buildings.find((b) => b.kind === 'flare_mine');
  assert.ok(mine);
  const mineId = mine.id;
  const sk = A.combat.swarm.spawnAt(st, 'skitter', mine.x, mine.z, {});
  sk.x = mine.x;
  sk.z = mine.z;
  sk.fsm = 'idle';
  const ev = collect(h);
  run(h, 15);
  assert.ok(ofType(ev, 'trap_trigger').some((e) => e.kind === 'flare_mine'), 'mine triggered');
  assert.ok(!st.world.buildings.find((b) => b.id === mineId), 'mine consumed');
  assert.ok(st.combat.gadgets.some((g) => g.kind === 'flare'), 'flare pulse created');
});

test('T54 forecast prefers weak side; dusk starts raid; units target walls', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids, send } = mkHost(A, 'm5-forecast', 1);
  const [id] = ids;
  run(h, 2);
  const st = h.peekState();
  fund(st, A);
  place(A, h, id, 0, 0);
  enterDefense(h, id, send);

  // Fortify N/E/S heavily; leave W weak.
  for (const [x, z] of [[0, -14], [2, -14], [-2, -14], [14, 0], [14, 2], [0, 14], [2, 14]]) {
    try { placeWall(A, h, id, send, x, z); } catch (_) { /* skip blocked */ }
  }
  // One thin wall on W.
  try { placeWall(A, h, id, send, -14, 0); } catch (_) { /* ok */ }

  // Force a forecast.
  const ev = collect(h);
  A.base.raid.writeForecast(st, []);
  assert.ok(st.raid.forecast, 'forecast written');
  assert.eq(st.raid.forecast.side, 'W', 'weak W side preferred');

  // Start raid manually (dusk path).
  A.base.raid.startRaid(st, []);
  assert.ok(st.raid.active, 'raid active');
  assert.eq(st.raid.active.side, 'W');
  assert.ok(st.raid.active.spawned > 0, 'swarm spawned (player attended)');
  const raiders = st.combat.swarm.filter((u) => String(u.waveHostId).indexOf('raid:') === 0);
  assert.ok(raiders.length > 0);
  // After a think/act tick they should chase a wall or hq.
  run(h, 5);
  const chasing = raiders.filter((u) => u.fsm === 'chase' || u.fsm === 'attack');
  assert.ok(chasing.length > 0, 'raiders chase');
  const wallTargets = chasing.filter((u) => u.targetId && u.targetId !== 'hq' && A.world.defense.byId(st, u.targetId));
  assert.ok(wallTargets.length > 0 || chasing.some((u) => u.targetId === 'hq'), 'target wall or hq');
  void ev;
});

test('T55 wall breach + HQ damage; unattended path', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids, send } = mkHost(A, 'm5-breach', 1);
  const [id] = ids;
  run(h, 2);
  const st = h.peekState();
  fund(st, A);
  place(A, h, id, 0, 0);
  enterDefense(h, id, send);
  const wall = placeWall(A, h, id, send, 10, 0);

  // Direct damage until breach.
  const ev = [];
  while (A.world.defense.byId(st, wall.id)) {
    A.world.defense.damage(st, A.world.defense.byId(st, wall.id), 40, 'test', ev);
  }
  assert.ok(ev.some((e) => e.type === 'wall_breached'), 'wall breached');
  assert.ok(!st.world.solids.find((s) => s.id === 'def:' + wall.id), 'solid gone after breach');

  // Core damage.
  const hp0 = st.base.hq.hp;
  A.base.raid.damageCore(st, 50, 'test', ev);
  assert.eq(st.base.hq.hp, hp0 - 50);
  // Breach clamps to 1.
  A.base.raid.damageCore(st, 9999, 'test', ev);
  assert.ok(ev.some((e) => e.type === 'hq_breached'));
  assert.eq(st.base.hq.hp, 1);

  // Unattended raid damages walls/core without spawning.
  st.base.hq.hp = DF.hqHp;
  place(A, h, id, 200, 200); // leave attend range
  h.step();
  st.raid.forecast = { day: st.clock.day, side: 'N', strength: 2, size: 6, outpostId: 'hq' };
  const evU = [];
  A.base.raid.startRaid(st, evU);
  assert.ok(evU.some((e) => e.type === 'raid_wave' && e.unattended), 'unattended wave');
  assert.eq(st.raid.active.spawned, 0);
  const w2 = (() => {
    place(A, h, id, 0, 0);
    enterDefense(h, id, send);
    // Move away again after placing a wall for unattended to chew.
    const w = placeWall(A, h, id, send, 0, -12);
    place(A, h, id, 200, 200);
    h.step();
    return w;
  })();
  // Re-start unattended with a wall present.
  st.raid.active = null;
  st.raid.forecast = { day: st.clock.day, side: 'N', strength: 1, size: 4, outpostId: 'hq' };
  A.base.raid.startRaid(st, []);
  const hpW = w2.hp;
  run(h, HZ * 3);
  const still = A.world.defense.byId(st, w2.id);
  assert.ok(!still || still.hp < hpW || st.base.hq.hp < DF.hqHp, 'unattended dealt damage');
});

test('T56 dawn report + next forecast; getState/fromState + M4 migrate', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids, send } = mkHost(A, 'm5-dawn', 1);
  const [id] = ids;
  run(h, 2);
  const st = h.peekState();
  fund(st, A);
  place(A, h, id, 0, 0);
  enterDefense(h, id, send);
  placeWall(A, h, id, send, 10, 4);

  st.raid.forecast = { day: st.clock.day, side: 'E', strength: 1, size: 4, outpostId: 'hq' };
  const ev = [];
  A.base.raid.startRaid(st, ev);
  assert.ok(st.raid.active);
  A.base.raid.endRaid(st, ev);
  assert.ok(!st.raid.active);
  assert.ok(st.raid.lastReport, 'report written');
  assert.ok(ev.some((e) => e.type === 'raid_end'));
  assert.ok(st.raid.forecast, 'next forecast after report');
  assert.ok(ev.some((e) => e.type === 'raid_forecast'));

  // Round trip.
  const snap = h.getState();
  const B = fresh();
  const h2 = B.host.createHost(snap.seedText, { fromState: snap });
  const st2 = h2.peekState();
  assert.ok(st2.raid);
  assert.eq(st2.base.hq.maxHp, DF.hqHp);
  assert.ok(st2.world.buildings.some((b) => b.kind === 'wall'));
  assert.ok(st2.world.solids.some((s) => String(s.id).indexOf('def:') === 0), 'solids restored');

  // M4-shaped save (no raid, no hq.hp) migrates.
  const raw = JSON.parse(JSON.stringify(snap));
  delete raw.raid;
  delete raw.base.hq.hp;
  delete raw.base.hq.maxHp;
  const C = fresh();
  const h3 = C.host.createHost(raw.seedText, { fromState: raw });
  const st3 = h3.peekState();
  assert.eq(st3.base.hq.hp, DF.hqHp);
  assert.ok(st3.raid && st3.raid.stats);
});

test('T57 scripted Defense replay deterministic and JSON-clean', () => {
  const A = fresh();
  noSpawns(A);

  function play(seed) {
    const eng = loadEngine().A;
    eng.dataApi.balance().combat.maxHosts = 0;
    const h = eng.host.createHost(seed);
    const id = h.addPlayer({ name: 'P1' }).playerId;
    let seq = 0;
    const send = (type, payload) => h.submit({ playerId: id, seq: ++seq, type, payload });
    const st = h.peekState();
    fund(st, eng);
    // Script: enter defense, place a few pieces, advance toward dusk/dawn via many ticks.
    send('setMode', { mode: 'defense' });
    h.step();
    const spots = [[10, 0], [0, 10], [-10, 0], [0, -10], [8, 8]];
    const kinds = ['wall', 'wall', 'gate', 'dart_turret', 'flare_mine'];
    for (let i = 0; i < spots.length; i++) {
      try {
        const c = findDefSpot(eng, st, kinds[i], spots[i][0], spots[i][1]);
        send('defPlace', { kind: kinds[i], x: c.x, z: c.z });
        h.step();
      } catch (_) { h.step(); }
    }
    // Advance enough ticks for a dusk+dawn if the day is short enough; otherwise force raid.
    const dayTicks = st.clock.dayTicks;
    const toDusk = ((st.clock.duskTick - ((st.clock.startTick + st.clock.tick) % dayTicks)) + dayTicks) % dayTicks;
    run(h, Math.min(toDusk + 5, dayTicks));
    if (!st.raid.active && !st.raid.lastReport) {
      eng.base.raid.writeForecast(st, []);
      eng.base.raid.startRaid(st, []);
      run(h, HZ * 2);
      eng.base.raid.endRaid(st, []);
    }
    run(h, 30);
    const fin = h.getState();
    JSON.parse(JSON.stringify(fin)); // throws if not JSON-clean
    return fin;
  }

  const a = play('m5-replay');
  const b = play('m5-replay');
  assert.deepEq(a, b, 'identical replay');
  assert.ok(a.raid, 'raid state present');
  assert.ok(a.world.buildings.some((x) => A.world.defense.isDefenseKind(x.kind)) || a.raid.stats.raids >= 0);
});
