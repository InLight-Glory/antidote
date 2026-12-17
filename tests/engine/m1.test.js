'use strict';
// M1 FP walking sim tests (T18-T24): collisions, step-up, vault, view toggle, look, weather, terrain.

const fs = require('fs');
const path = require('path');
const { test, assert } = require('../lib');
const { ROOT, loadEngine } = require('../../tools/load-engine');

const BAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'balance.json'), 'utf8'));
const MV = BAL.movement;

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

// Test-only placement: feet on the terrain, standing still.
function place(A, h, id, x, z, yaw) {
  const p = player(h, id);
  p.x = x;
  p.z = z;
  p.y = A.world.chunks.heightAtWorld(h.peekState().worldSeed, x, z);
  p.vy = 0;
  p.yaw = yaw || 0;
  p.grounded = true;
  p.vaulting = null;
}

function addSolid(h, s) { h.peekState().world.solids.push(s); }

const CAP = MV.capsuleRadius;

// ---------------------------------------------------------------------------
test('T18 collision blocks walking into a tree', () => {
  const A = fresh();
  const C = A.world.collision;
  const { h, ids, send } = mkHost(A, 'collide', 1);
  const st = h.peekState();
  const id = ids[0];

  // A tree with nothing else solid within 8 m, so the test only sees that trunk.
  let tree = null;
  for (const key of st.world.loaded) {
    const spec = A.world.chunks.getSpec(st, key);
    for (const t of spec.trees) {
      const near = C.solidsNear(st, t.x, t.z).filter((s) => Math.hypot(s.x - t.x, s.z - t.z) < 8);
      if (near.length === 1 && near[0].id === t.id) { tree = { t, solid: near[0] }; break; }
    }
    if (tree) break;
  }
  assert.ok(tree, 'found an isolated tree');
  const { t, solid } = tree;
  assert.eq(solid.shape, 'cyl');
  assert.ok(Math.abs(solid.r - BAL.collision.treeRadius * t.s) < 1e-9, 'trunk radius = treeRadius * s');
  const minDist = solid.r + CAP;

  // Head-on: yaw 0 faces -Z, start 4 m south of the trunk and walk 3 s.
  place(A, h, id, t.x, t.z + 4, 0);
  send(id, 'input', { mz: 1 });
  let closest = Infinity;
  for (let i = 0; i < 180; i++) {
    h.step();
    const p = player(h, id);
    closest = Math.min(closest, Math.hypot(p.x - t.x, p.z - t.z));
  }
  const p = player(h, id);
  assert.ok(closest >= minDist - 1e-6, 'never inside the trunk (' + closest.toFixed(3) + ' >= ' + minDist.toFixed(3) + ')');
  assert.ok(p.z > t.z, 'stopped south of the tree, z=' + p.z.toFixed(2));
  assert.ok(Math.abs(p.z - (t.z + minDist)) < 0.02, 'resting against the trunk');
  assert.ok(Math.abs(p.x - t.x) < 1e-6, 'head-on hit does not slide sideways');

  // Off-centre: the capsule slides around the trunk and keeps going north.
  place(A, h, id, t.x + 0.3, t.z + 4, 0);
  closest = Infinity;
  for (let i = 0; i < 180; i++) {
    h.step();
    const q = player(h, id);
    closest = Math.min(closest, Math.hypot(q.x - t.x, q.z - t.z));
  }
  assert.ok(closest >= minDist - 1e-6, 'slide never penetrates');
  assert.ok(player(h, id).z < t.z - 3, 'slid past the tree');

  // Engine-level helper agrees.
  const r = C.moveCapsule([solid], { x: t.x, y: 0, z: t.z + 1 }, 0, -2, { r: CAP, h: MV.capsuleHeight, stepUp: MV.stepUp });
  assert.ok(r.blocked && Math.abs(r.z - (t.z + minDist)) < 1e-6, 'moveCapsule stops at r + capsule');
});

test('T19 step-up climbs <= 0.4 m ledges and blocks higher ones', () => {
  const A = fresh();
  const { h, ids, send } = mkHost(A, 'ledges', 1);
  const id = ids[0];
  addSolid(h, { id: 's:low', shape: 'box', x: 0, z: -4, hx: 3, hz: 1, rot: 0, y0: 0, y1: 0.3 });
  addSolid(h, { id: 's:high', shape: 'box', x: 8, z: -4, hx: 3, hz: 1, rot: 0, y0: 0, y1: 0.6 });

  place(A, h, id, 0, 0, 0);
  send(id, 'input', { mz: 1 });
  let maxY = 0;
  let onTopZ = null;
  for (let i = 0; i < 120; i++) {
    h.step();
    const p = player(h, id);
    if (p.y > maxY) maxY = p.y;
    if (onTopZ === null && Math.abs(p.y - 0.3) < 1e-9 && p.grounded) onTopZ = p.z;
  }
  assert.ok(Math.abs(maxY - 0.3) < 1e-9, 'stood on the 0.3 m ledge (max y ' + maxY + ')');
  assert.ok(onTopZ !== null && onTopZ <= -4 + 1 + CAP + 0.2, 'stepped up at the ledge edge');
  const after = player(h, id);
  assert.ok(after.z < -6, 'walked over and off the ledge, z=' + after.z.toFixed(2));
  assert.ok(after.grounded && after.y === 0, 'back on flat Haven ground');

  place(A, h, id, 8, 0, 0);
  for (let i = 0; i < 90; i++) h.step();
  const blocked = player(h, id);
  assert.ok(Math.abs(blocked.z - (-4 + 1 + CAP)) < 0.02, '0.6 m ledge blocks, z=' + blocked.z.toFixed(3));
  assert.eq(blocked.y, 0, 'still on the ground');

  // Pure helper: support height counts only solids the capsule overlaps and can step onto.
  const C = A.world.collision;
  const solids = h.peekState().world.solids;
  const opts = { r: CAP, h: MV.capsuleHeight, stepUp: MV.stepUp };
  assert.eq(C.supportHeight(solids, () => 0, 0, -4, 0, opts), 0.3);
  assert.eq(C.supportHeight(solids, () => 0, 8, -4, 0, opts), 0, '0.6 m ledge is not a step');
  assert.eq(C.supportHeight(solids, () => 0, 0, 2, 0, opts), 0, 'away from ledges');
});

test('T20 vault starts and completes beyond a vaultable obstacle', () => {
  const A = fresh();
  const C = A.world.collision;
  const { h, ids, send } = mkHost(A, 'vault', 1);
  const id = ids[0];
  const ev = collect(h);
  addSolid(h, { id: 's:fence', shape: 'box', x: 0, z: -3, hx: 2, hz: 0.3, rot: 0, y0: 0, y1: 1.0 });
  addSolid(h, { id: 's:wall', shape: 'box', x: 10, z: -3, hx: 2, hz: 0.3, rot: 0, y0: 0, y1: 2.0 });

  place(A, h, id, 0, 0, 0);
  send(id, 'input', { mz: 1 });
  run(h, 60);
  let p = player(h, id);
  assert.ok(Math.abs(p.z - (-3 + 0.3 + CAP)) < 0.02, 'blocked by the fence first');
  const target = C.findVaultTarget(h.peekState(), p);
  assert.ok(target, 'fence is vaultable');
  assert.ok(target.endZ < -3 - 0.3 - CAP, 'landing spot beyond the fence');

  send(id, 'input', { mz: 1, jump: true });
  h.step();
  p = player(h, id);
  assert.ok(p.vaulting, 'vault started');
  assert.ok(ev.some((e) => e.type === 'vault' && e.playerId === id), 'vault event');
  const ticks = Math.round(MV.vaultDuration * 60);
  let peak = 0;
  for (let i = 0; i < ticks + 2; i++) {
    h.step();
    peak = Math.max(peak, player(h, id).y);
  }
  p = player(h, id);
  assert.eq(p.vaulting, null, 'vault finished after vaultDuration');
  assert.ok(peak > 1.0, 'arc clears the fence top (peak ' + peak.toFixed(2) + ')');
  assert.ok(p.z < -3 - 0.3 - CAP + 1e-6, 'ended beyond the fence, z=' + p.z.toFixed(2));
  assert.ok(p.grounded && p.y === 0, 'landed on the ground');
  for (const s of h.peekState().world.solids) {
    const pen = C.penetration(s, p.x, p.z, CAP);
    assert.ok(!pen || pen.depth <= 1e-9, 'not inside ' + s.id);
  }

  // Holding Space does not re-trigger; a wall too tall to vault turns Space into a jump.
  run(h, 30);
  assert.ok(player(h, id).grounded && !player(h, id).vaulting, 'held jump does not repeat');
  send(id, 'input', { mz: 1 });
  place(A, h, id, 10, 0, 0);
  run(h, 60);
  assert.eq(C.findVaultTarget(h.peekState(), player(h, id)), null, '2 m wall is not vaultable');
  send(id, 'input', { mz: 1, jump: true });
  h.step();
  p = player(h, id);
  assert.ok(!p.vaulting && p.vy > 0 && !p.grounded, 'jumped instead');
  run(h, 90);
  assert.ok(player(h, id).grounded && player(h, id).z > -3, 'jump cannot clear a 2 m wall');

  // vault alone never jumps.
  send(id, 'input', {});
  place(A, h, id, 0, 6, 0);
  h.step();
  send(id, 'input', { vault: true });
  h.step();
  p = player(h, id);
  assert.ok(p.grounded && !p.vaulting && p.vy === 0, 'vault with nothing ahead does nothing');

  // A press and release that both land before one tick still jumps, exactly once.
  send(id, 'input', {});
  run(h, 2);
  send(id, 'input', { jump: true });
  send(id, 'input', {});
  h.step();
  p = player(h, id);
  assert.ok(p.vy > 0 && !p.grounded, 'tap within one tick jumps');
  run(h, 90);
  assert.ok(player(h, id).grounded, 'landed after the tap jump');
  run(h, 5);
  assert.ok(player(h, id).grounded && player(h, id).vy === 0, 'tap does not repeat');
});

test('T21 setView first/third, refused outside Field', () => {
  const A = fresh();
  const { h, ids, send } = mkHost(A, 'views', 2);
  const [p1, p2] = ids;
  const ev = collect(h);
  assert.eq(A.session.commandset.get('setView').leaderOnly, false, 'setView is not leaderOnly');
  assert.eq(player(h, p1).view, 'first', 'default first person');

  assert.ok(send(p2, 'setView', { view: 'third' }).ok, 'non-leader may toggle');
  assert.eq(send(p2, 'setView', { view: 'top' }).reason, 'bad_payload');
  run(h, 1);
  assert.eq(player(h, p2).view, 'third');
  assert.ok(ev.some((e) => e.type === 'view_changed' && e.playerId === p2 && e.view === 'third'));

  send(p2, 'setMode', { mode: 'map' });
  run(h, 1);
  send(p2, 'setView', { view: 'first' });
  run(h, 1);
  assert.ok(ev.some((e) => e.type === 'cmd_rejected' && e.cmdType === 'setView' && e.reason === 'wrong_mode'), 'refused in Map');
  assert.eq(player(h, p2).view, 'third', 'view kept while in Map');
  send(p2, 'setMode', { mode: 'field' });
  run(h, 1);
  assert.eq(player(h, p2).view, 'third', 'view restored when back in Field');
  send(p2, 'setView', { view: 'first' });
  run(h, 1);
  assert.eq(player(h, p2).view, 'first');
  assert.eq(player(h, p1).view, 'first', 'per-player view');
});

test('T22 look intent changes yaw/pitch within clamps', () => {
  const A = fresh();
  const { h, ids, send } = mkHost(A, 'look', 1);
  const id = ids[0];
  const sens = MV.lookSensitivity;

  send(id, 'input', { lookDx: 100 });
  run(h, 1);
  assert.ok(Math.abs(player(h, id).yaw - (-100 * sens)) < 1e-12, 'mouse right turns right (yaw decreases)');
  run(h, 5);
  assert.ok(Math.abs(player(h, id).yaw - (-100 * sens)) < 1e-12, 'deltas are consumed once');
  assert.eq(player(h, id).intent.lookDx, 0);

  send(id, 'input', { lookDx: -40 });
  send(id, 'input', { lookDx: -60, lookDy: -100 });
  run(h, 1);
  assert.ok(Math.abs(player(h, id).yaw) < 1e-12, 'deltas from one tick accumulate');
  assert.ok(Math.abs(player(h, id).pitch - 100 * sens) < 1e-12, 'mouse up looks up');

  for (let i = 0; i < 5; i++) send(id, 'input', { lookDy: -2000 });
  run(h, 1);
  assert.eq(player(h, id).pitch, MV.pitchMax, 'pitch clamped at pitchMax');
  for (let i = 0; i < 5; i++) send(id, 'input', { lookDy: 4000 });
  run(h, 1);
  assert.eq(player(h, id).pitch, MV.pitchMin, 'pitch clamped at pitchMin');

  for (let i = 0; i < 4; i++) { send(id, 'input', { lookDx: -4000 }); run(h, 1); }
  const yaw = player(h, id).yaw;
  assert.ok(yaw >= -Math.PI && yaw <= Math.PI, 'yaw wrapped to [-pi, pi]');

  assert.eq(send(id, 'input', { lookDx: NaN }).reason, 'bad_payload');
  assert.eq(send(id, 'input', { lookDy: 1e9 }).reason, 'bad_payload');
  assert.eq(send(id, 'input', { jump: 1 }).reason, 'bad_payload');

  send(id, 'setMode', { mode: 'map' });
  run(h, 1);
  const before = player(h, id).yaw;
  send(id, 'input', { lookDx: 500 });
  run(h, 1);
  assert.eq(player(h, id).yaw, before, 'look ignored outside Field');
  assert.eq(player(h, id).intent.lookDx, 0, 'and not banked for later');
});

test('T23 weather is deterministic for the same seed and tick', () => {
  const W = fresh().world.weather;
  const W2 = fresh().world.weather;
  const seed = fresh().rng.seedFromText('weather');
  let rainy = 0;
  for (let c = 0; c < 400; c++) {
    const r = W.rainingForCycle(seed, c);
    assert.eq(r, W2.rainingForCycle(seed, c), 'cycle ' + c + ' same in another sandbox');
    if (r) rainy++;
  }
  assert.ok(rainy > 400 * (BAL.weather.rainChance - 0.1) && rainy < 400 * (BAL.weather.rainChance + 0.1), 'rain fraction ~ rainChance (' + rainy + '/400)');

  const cycleTicks = BAL.weather.cycleSec * BAL.session.hz;
  function drive(A) {
    const h = A.host.createHost('weather');
    const ev = collect(h);
    const samples = [];
    // Stop on the last tick of cycle 7 so the fade has finished.
    for (let t = 0; t < 8 * cycleTicks - 1; t++) {
      h.step();
      if (t % 997 === 0) samples.push(JSON.stringify(h.peekState().weather));
    }
    return { h, ev, samples };
  }
  const a = drive(fresh());
  const b = drive(fresh());
  assert.deepEq(a.samples, b.samples, 'same seed + tick => same weather');
  const st = a.h.peekState();
  const cycle = Math.floor(st.clock.tick / cycleTicks);
  assert.eq(st.weather.cycle, cycle);
  assert.eq(st.weather.raining, W.rainingForCycle(st.worldSeed, cycle), 'raining = rainingForCycle(worldSeed, cycle)');

  const changes = a.ev.filter((e) => e.type === 'weather_changed');
  let expected = 0;
  for (let c = 1; c < 8; c++) if (W.rainingForCycle(st.worldSeed, c) !== W.rainingForCycle(st.worldSeed, c - 1)) expected++;
  assert.eq(changes.length, expected, 'one weather_changed per rain flip');

  // Fully faded fog matches the data for the current state.
  const w = st.weather;
  const near = w.raining ? BAL.weather.rainFogNear : BAL.weather.fogNear;
  const far = w.raining ? BAL.weather.rainFogFar : BAL.weather.fogFar;
  assert.eq(w.intensity, w.raining ? 1 : 0, 'faded fully by the end of the cycle');
  assert.ok(Math.abs(w.fogNear - near) < 1e-9 && Math.abs(w.fogFar - far) < 1e-9, 'fog from balance');

  // Some seed starts in rain at tick 0 (no fade-in from clear).
  let wet = null;
  for (let i = 0; i < 50 && !wet; i++) if (W.rainingForCycle(fresh().rng.seedFromText('rain-' + i), 0)) wet = 'rain-' + i;
  assert.ok(wet, 'found a seed that starts in rain');
  const wh = fresh().host.createHost(wet).peekState().weather;
  assert.ok(wh.raining && wh.intensity === 1 && wh.fogNear === BAL.weather.rainFogNear, 'starts raining at full intensity');
});

test('T24 heightAtWorld matches the lattice and movement grounds on terrain', () => {
  const A = fresh();
  const K = A.world.chunks;
  const seed = A.rng.seedFromText('terrain');
  const S = BAL.world.chunkSize;
  const L = BAL.world.gen.heightLattice;
  const step = S / L;
  const opts = { difficulty: 'standard', playerCount: 1 };
  for (const [cx, cz] of [[2, 1], [-3, 4], [5, -5]]) {
    const spec = K.generateChunk(seed, cx, cz, opts);
    for (let iz = 0; iz <= L; iz++) {
      for (let ix = 0; ix <= L; ix++) {
        assert.eq(K.heightAtWorld(seed, cx * S + ix * step, cz * S + iz * step), spec.heights[iz][ix], 'lattice point ' + ix + ',' + iz);
      }
    }
    // Inside a cell: the (a, b, d) / (b, c, d) split of a THREE.PlaneGeometry quad.
    const hgt = spec.heights;
    for (const [tx, tz] of [[0.25, 0.25], [0.75, 0.6], [0.5, 0.1], [0.1, 0.8]]) {
      const x = cx * S + (1 + tx) * step;
      const z = cz * S + (2 + tz) * step;
      const h00 = hgt[2][1], h10 = hgt[2][2], h01 = hgt[3][1], h11 = hgt[3][2];
      const want = tx + tz <= 1
        ? h00 + (h10 - h00) * tx + (h01 - h00) * tz
        : h11 + (h01 - h11) * (1 - tx) + (h10 - h11) * (1 - tz);
      assert.ok(Math.abs(K.heightAtWorld(seed, x, z) - want) < 1e-9, 'triangle interpolation at ' + tx + ',' + tz);
    }
  }
  assert.eq(K.heightAtWorld(seed, 3, -4), 0, 'Haven is flat');
  for (let i = 0; i < 50; i++) {
    const z = 100 + i * 0.37;
    const x = 2 * S - 1e-7;
    assert.ok(Math.abs(K.heightAtWorld(seed, x, z) - K.heightAtWorld(seed, 2 * S, z)) < 1e-5, 'continuous across chunk edges');
  }

  const { h, ids, send } = mkHost(A, 'terrain', 1);
  const id = ids[0];
  const ev = collect(h);
  assert.eq(player(h, id).y, 0, 'spawns on the Haven floor');
  send(id, 'input', { mz: 1, mx: 0.4 });
  let maxErr = 0;
  let minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < 900; i++) {
    h.step();
    const p = player(h, id);
    const g = K.heightAtWorld(h.peekState().worldSeed, p.x, p.z);
    if (p.grounded) maxErr = Math.max(maxErr, Math.abs(p.y - g));
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const p = player(h, id);
  assert.ok(Math.hypot(p.x, p.z) > 40, 'walked out of the Haven');
  assert.ok(maxErr < 1e-9, 'grounded feet follow the terrain (max err ' + maxErr + ')');
  assert.ok(maxY - minY > 0.3, 'terrain is not flat along the walk');
  assert.ok(p.grounded, 'ends grounded');

  send(id, 'input', {});
  const g0 = K.heightAtWorld(h.peekState().worldSeed, p.x, p.z);
  p.y = g0 + 5;
  p.grounded = false;
  run(h, 90);
  const q = player(h, id);
  assert.ok(q.grounded && Math.abs(q.y - g0) < 1e-9, 'fell back onto the terrain');
  assert.ok(ev.some((e) => e.type === 'hard_landing' && e.playerId === id && e.height > MV.fallDamageAbove), 'hard_landing after a 5 m drop');
});
