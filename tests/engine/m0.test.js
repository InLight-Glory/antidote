'use strict';
// M0 foundation tests (T01-T17). Engines run inside the purity sandbox from tools/load-engine.js.

const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { test, assert, deepDiff } = require('../lib');
const { ROOT, loadEngine, readManifest, manifestOrder } = require('../../tools/load-engine');
const syncData = require('../../tools/sync-data');
const { buildVectors } = require('../../tools/make-golden-rng');

function fresh() { return loadEngine().A; }

function mkHost(A, seed, n, opts) {
  const h = A.host.createHost(seed == null ? 'antidote' : seed, opts);
  const ids = [];
  for (let i = 0; i < (n || 0); i++) ids.push(h.addPlayer({ name: 'P' + (i + 1) }).playerId);
  return { h, ids };
}

function seqGen() {
  const s = {};
  return (id) => (s[id] = (s[id] || 0) + 1);
}

function player(h, id) {
  return h.peekState().players.slots.find((p) => p && p.id === id);
}

// Test-only shortcut; movement itself is covered by the walking checks.
function teleport(h, id, x, z) {
  const p = player(h, id);
  p.x = x;
  p.z = z;
}

function run(h, n) { for (let i = 0; i < n; i++) h.step(); }

function collect(h) {
  const ev = [];
  h.on('*', (e, type) => { if (type !== 'tick') ev.push(e); });
  return ev;
}

function quiet(fn) {
  const { log, error } = console;
  console.log = () => {};
  console.error = () => {};
  try { return fn(); } finally { console.log = log; console.error = error; }
}

const BAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'balance.json'), 'utf8'));

// ---------------------------------------------------------------------------
test('T01 RNG golden vectors', () => {
  const A = fresh();
  const golden = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'golden', 'rng.json'), 'utf8'));
  assert.deepEq(buildVectors(A), golden, 'rng vectors vs tests/golden/rng.json');

  const f = A.rng.mulberry32(A.rng.hashSeed('distribution'));
  let sum = 0;
  for (let i = 0; i < 20000; i++) {
    const v = f();
    assert.ok(v >= 0 && v < 1, 'mulberry32 in [0,1)');
    sum += v;
  }
  assert.ok(Math.abs(sum / 20000 - 0.5) < 0.01, 'mean ~0.5');

  const r = A.rng.createRng(7);
  const first = r.next();
  const st = r.getState();
  const second = r.next();
  r.setState(st);
  assert.eq(r.next(), second, 'createRng getState/setState resumes');
  assert.ne(first, second);
  for (let i = 0; i < 200; i++) {
    const n = r.int(2, 5);
    assert.ok(n >= 2 && n <= 5 && Number.isInteger(n), 'int range inclusive');
  }
});

test('T02 chunk determinism + stream independence', () => {
  const A1 = fresh();
  const A2 = fresh();
  const seed = A1.rng.seedFromText('determinism');
  const opts = { difficulty: 'standard', playerCount: 1 };
  for (const [cx, cz] of [[0, 0], [3, -2], [-7, 11], [40, 40]]) {
    const a = A1.world.chunks.generateChunk(seed, cx, cz, opts);
    const b = A1.world.chunks.generateChunk(seed, cx, cz, opts);
    const c = A2.world.chunks.generateChunk(seed, cx, cz, opts);
    assert.deepEq(a, b, 'same sandbox');
    assert.deepEq(a, c, 'separate sandbox');
    assert.eq(JSON.stringify(a), JSON.stringify(c), 'byte-identical JSON');
  }
  assert.notDeepEq(
    A1.world.chunks.generateChunk(seed, 3, 3, opts).trees,
    A1.world.chunks.generateChunk(seed, 4, 3, opts).trees,
    'different chunks differ');

  // Difficulty only touches the NEST stream; everything else is identical and
  // the nest list is a stable prefix.
  let sawDiff = false;
  for (let cx = 2; cx < 12; cx++) {
    const lo = A1.world.chunks.generateChunk(seed, cx, 5, { difficulty: 'casual', playerCount: 1 });
    const hi = A1.world.chunks.generateChunk(seed, cx, 5, { difficulty: 'hard', playerCount: 4 });
    for (const k of ['heights', 'trees', 'rocks', 'loot', 'pois', 'zone']) assert.deepEq(lo[k], hi[k], 'stream ' + k + ' unaffected by nests');
    assert.deepEq(lo.nests, hi.nests.slice(0, lo.nests.length), 'nest prefix stable');
    if (hi.nests.length !== lo.nests.length) sawDiff = true;
  }
  assert.ok(sawDiff, 'difficulty changed some nest counts');

  const firsts = A1.rng.STREAMS.map((s) => A1.rng.chunkRng(seed, 1, 1, s).next());
  assert.eq(new Set(firsts).size, firsts.length, 'streams produce distinct sequences');
  const terrA = A1.rng.chunkRng(seed, 1, 1, 'TERRAIN');
  const nest = A1.rng.chunkRng(seed, 1, 1, 'NEST');
  for (let i = 0; i < 100; i++) nest.next();
  const terrB = A1.rng.chunkRng(seed, 1, 1, 'TERRAIN');
  for (let i = 0; i < 20; i++) assert.eq(terrA.next(), terrB.next(), 'TERRAIN independent of NEST draws');
  assert.throws(() => A1.rng.chunkRng(seed, 0, 0, 'BOGUS'), /unknown stream/);

  const L = BAL.world.gen.heightLattice;
  const left = A1.world.chunks.generateChunk(seed, 2, 2, opts);
  const right = A1.world.chunks.generateChunk(seed, 3, 2, opts);
  const below = A1.world.chunks.generateChunk(seed, 2, 3, opts);
  for (let i = 0; i <= L; i++) {
    assert.eq(left.heights[i][L], right.heights[i][0], 'shared east edge');
    assert.eq(left.heights[L][i], below.heights[0][i], 'shared south edge');
  }
});

test('T03 home chunk clear', () => {
  const A = fresh();
  const C = A.world.chunks;
  const w = BAL.world;
  const homes = [[-1, -1], [0, -1], [-1, 0], [0, 0]];
  for (const [cx, cz] of homes) assert.ok(C.isHomeChunk(cx, cz), 'home ' + cx + ',' + cz);
  assert.ok(!C.isHomeChunk(1, 0) && !C.isHomeChunk(-2, -1), 'outer chunks not home');
  for (let s = 0; s < 25; s++) {
    const seed = A.rng.seedFromText('home-' + s);
    for (const [cx, cz] of homes) {
      const spec = C.generateChunk(seed, cx, cz, { difficulty: 'hard', playerCount: 4 });
      assert.eq(spec.nests.length, 0, 'no nests in home chunk');
      assert.eq(spec.pois.length, 0, 'no POIs in home chunk');
      for (const list of [spec.trees, spec.rocks, spec.loot]) {
        for (const e of list) assert.ok(Math.hypot(e.x, e.z) > w.havenRadius + w.gen.havenClearance - 0.01, 'prop outside Haven');
      }
    }
    for (let cx = -3; cx <= 3; cx++) {
      for (let cz = -3; cz <= 3; cz++) {
        for (const n of C.generateChunk(seed, cx, cz, { difficulty: 'hard', playerCount: 4 }).nests) {
          assert.ok(Math.hypot(n.x, n.z) > w.havenRadius + w.gen.nestClearance, 'nest clearance');
        }
      }
    }
  }
});

test('T04 persistence: chunkState survives unload/reload and save/load', () => {
  const A = fresh();
  const { h, ids } = mkHost(A, 'persist', 1);
  const seq = seqGen();
  const p1 = ids[0];
  let target = null;
  for (const key of h.peekState().world.loaded) {
    const v = h.getChunk(key);
    if (v.loot.length && v.nests.length) { target = { key, loot: v.loot[0], nest: v.nests[0] }; break; }
  }
  assert.ok(target, 'found a loaded chunk with loot and a nest');

  const events = collect(h);
  teleport(h, p1, target.loot.x + 0.5, target.loot.z);
  h.submit({ playerId: p1, seq: seq(p1), type: 'interact' });
  run(h, 1);
  assert.ok(events.some((e) => e.type === 'loot_taken' && e.id === target.loot.id), 'interact took loot');
  assert.ok(!h.getChunk(target.key).loot.some((l) => l.id === target.loot.id), 'loot gone from view');
  A.world.chunks.markCured(h.peekState(), target.key, target.nest.id);

  teleport(h, p1, 1000, 1000);
  run(h, 2);
  assert.ok(!h.peekState().world.loaded.includes(target.key), 'chunk unloaded');
  assert.ok(h.peekState().world.chunkState[target.key], 'chunkState kept after unload');

  teleport(h, p1, target.loot.x, target.loot.z);
  run(h, 2);
  assert.ok(h.peekState().world.loaded.includes(target.key), 'chunk reloaded');
  const v = h.getChunk(target.key);
  assert.ok(!v.loot.some((l) => l.id === target.loot.id), 'loot still taken after reload');
  assert.ok(v.nests.find((n) => n.id === target.nest.id).cured, 'nest still cured after reload');

  const restored = A.host.createHost(null, { fromState: h.getState() });
  assert.deepEq(restored.getChunk(target.key), v, 'save/load keeps chunk progress');
  assert.deepEq(fresh().host.createHost(null, { fromState: h.getState() }).getState(), h.getState(), 'state round-trips into a new sandbox');
});

test('T05 difficulty / nest cap', () => {
  const A = fresh();
  const C = A.world.chunks;
  assert.eq(C.nestCap('casual', 1), BAL.difficulty.nestCapBase, 'casual cap = nestCapBase');
  assert.eq(C.nestCap('standard', 1), 4);
  assert.eq(C.nestCap('hard', 1), 5);
  assert.eq(C.nestCap('standard', 2), Math.floor(4 * 1.35), 'player scaling x(1+0.35(n-1))');
  assert.eq(C.nestCap('hard', 4), BAL.world.gen.nestHardCap, 'hard cap clamps');
  assert.ok(C.nestCap('casual', 1) <= C.nestCap('standard', 1) && C.nestCap('standard', 1) <= C.nestCap('hard', 1), 'monotonic');

  const seed = A.rng.seedFromText('nests');
  const totals = {};
  for (const level of ['casual', 'standard', 'hard']) {
    totals[level] = 0;
    for (let cx = -10; cx <= 10; cx++) {
      for (let cz = -10; cz <= 10; cz++) {
        const n = C.generateChunk(seed, cx, cz, { difficulty: level, playerCount: 1 }).nests.length;
        assert.le(n, C.nestCap(level, 1), 'nests <= cap');
        totals[level] += n;
      }
    }
  }
  assert.ok(totals.casual < totals.standard && totals.standard < totals.hard, 'more nests on harder levels ' + JSON.stringify(totals));

  const { h, ids } = mkHost(A, 'nests', 2);
  const seq = seqGen();
  const ev = collect(h);
  h.submit({ playerId: ids[1], seq: seq(ids[1]), type: 'setDifficulty', payload: { level: 'hard' } });
  assert.ok(ev.some((e) => e.type === 'cmd_rejected' && e.reason === 'not_leader'), 'non-leader cannot set difficulty');
  const before = h.peekState().world.loaded.reduce((s, k) => s + h.getChunk(k).nests.length, 0);
  assert.ok(h.submit({ playerId: ids[0], seq: seq(ids[0]), type: 'setDifficulty', payload: { level: 'hard' } }).ok);
  run(h, 1);
  assert.eq(h.peekState().difficulty, 'hard');
  const after = h.peekState().world.loaded.reduce((s, k) => s + h.getChunk(k).nests.length, 0);
  assert.ge(after, before, 'hard difficulty yields >= nests in loaded chunks');
  assert.ok(!h.submit({ playerId: ids[0], seq: seq(ids[0]), type: 'setDifficulty', payload: { level: 'insane' } }).ok, 'unknown level rejected');
});

test('T06 streaming plan', () => {
  const A = fresh();
  const C = A.world.chunks;
  const S = BAL.world.chunkSize;
  const cfg = BAL.streaming;

  let plan = C.planStreaming([{ x: 1, z: 1 }], []);
  assert.eq(plan.radius, cfg.loadRadius);
  assert.eq(plan.load.length, 25, 'radius 2 => 25 chunks');
  assert.eq(plan.unload.length, 0);
  let loaded = plan.active;

  plan = C.planStreaming([{ x: S + 1, z: 1 }], loaded);
  assert.eq(plan.load.length, 5, 'step one chunk east loads one column');
  assert.eq(plan.unload.length, 0, 'hysteresis keeps the trailing column');
  loaded = plan.active;
  plan = C.planStreaming([{ x: 4 * S + 1, z: 1 }], loaded);
  assert.ok(plan.unload.includes('-2,0'), 'far trailing chunks unload');
  for (const k of plan.active) {
    const p = A.ids.parseChunkKey(k);
    assert.le(Math.max(Math.abs(p.cx - 4), Math.abs(p.cz)), cfg.unloadRadius, 'active within unload radius');
  }

  plan = C.planStreaming([{ x: 0, z: 0 }, { x: 2 * S, z: 0 }], []);
  assert.eq(plan.clusters, 1, 'nearby players form one cluster');
  assert.eq(plan.desired.length, 35, 'union of two overlapping squares');

  plan = C.planStreaming([{ x: 0, z: 0 }, { x: 20 * S, z: 0 }, { x: -20 * S, z: 0 }], []);
  assert.eq(plan.clusters, 3);
  assert.eq(plan.radius, cfg.shrunkLoadRadius, 'radius shrinks with >=3 clusters');
  assert.eq(plan.desired.length, 27);

  const spread = [{ x: 0, z: 0 }, { x: 30 * S, z: 0 }, { x: 0, z: 30 * S }, { x: 30 * S, z: 30 * S }];
  const preload = [];
  for (const pt of spread) {
    const cc = C.chunkCoordsAt(pt.x, pt.z);
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) preload.push((cc.cx + dx) + ',' + (cc.cz + dz));
  }
  plan = C.planStreaming(spread, preload);
  assert.le(plan.active.length, cfg.maxActiveChunks, 'hard cap on active chunks');
  for (const k of plan.desired) assert.ok(plan.active.includes(k), 'desired always active');
  const tight = Object.assign({}, cfg, { maxActiveChunks: 40 });
  assert.le(C.planStreaming(spread, preload, tight).active.length, 40, 'cap honoured with a tighter budget');

  const sorted = plan.active.slice().sort(A.ids.compareChunkKeys);
  assert.deepEq(plan.active, sorted, 'deterministic ordering');

  // Real walk through the host: ~266 m north on sprint, bounded loaded set.
  const { h, ids } = mkHost(A, 'walk', 1);
  h.submit({ playerId: ids[0], seq: 1, type: 'input', payload: { mz: 1, sprint: true } });
  let maxLoaded = 0;
  for (let i = 0; i < 2460; i++) {
    h.step();
    maxLoaded = Math.max(maxLoaded, h.peekState().world.loaded.length);
  }
  const p = player(h, ids[0]);
  assert.ok(p.z < -260, 'walked north ' + p.z.toFixed(1));
  assert.le(maxLoaded, 49, 'single player never exceeds the hysteresis square');
  assert.ok(!h.peekState().world.loaded.includes('0,0'), 'origin chunk unloaded behind the player');
});

test('T07 clock dawn/dusk events', () => {
  const A = fresh();
  const clock = A.clock.create();
  assert.eq(clock.dayLengthSec, 720, 'day length from balance');
  assert.eq(clock.dayTicks, 720 * 60);
  assert.eq(clock.phase, 'day');
  assert.eq(clock.day, 1);

  const { h } = mkHost(A, 'clock', 0);
  const ev = collect(h);
  run(h, 2 * clock.dayTicks);
  const seen = ev.filter((e) => e.type === 'dawn' || e.type === 'dusk').map((e) => e.type + ':' + e.day + '@' + e.tick);
  const duskT = clock.duskTick - clock.startTick;
  const dawnT = clock.dayTicks + clock.dawnTick - clock.startTick;
  assert.deepEq(seen, [
    'dusk:1@' + duskT,
    'dawn:2@' + dawnT,
    'dusk:2@' + (duskT + clock.dayTicks),
    'dawn:3@' + (dawnT + clock.dayTicks)
  ], 'event sequence (start 0.30, two full days)');
  assert.eq(h.peekState().clock.tick, 2 * clock.dayTicks);
  const tod = A.clock.timeOfDay(h.peekState().clock);
  assert.ok(Math.abs(tod - BAL.clock.startFrac) < 1e-9, 'two full days return to start time');

  const c2 = A.clock.create();
  const burst = A.clock.stepTicks(c2, clock.dayTicks);
  assert.deepEq(burst.map((e) => e.type), ['dusk', 'dawn'], 'multi-tick step reports every crossing');
});

test('T08 command rejections / rate limit / ordering', () => {
  const A = fresh();
  for (const t of A.session.commandset.types()) {
    assert.eq(typeof A.session.commandset.get(t).leaderOnly, 'boolean', t + ' declares leaderOnly');
  }
  assert.throws(() => A.session.commandset.register({ type: 'x', apply() {} }), /leaderOnly/);

  const { h, ids } = mkHost(A, 'cmds', 2);
  const [p1, p2] = ids;
  const sub = (c) => h.submit(c).reason || 'ok';
  assert.eq(sub({ playerId: p1, type: 'input' }), 'bad_shape');
  assert.eq(sub({ playerId: p1, seq: 1, type: 'input', payload: [1] }), 'bad_shape');
  assert.eq(sub({ playerId: p1, seq: -1, type: 'input' }), 'bad_shape');
  assert.eq(sub(null), 'bad_shape');
  assert.eq(sub({ playerId: p1, seq: 1, type: 'fly' }), 'unknown_type');
  assert.eq(sub({ playerId: 'pl_99', seq: 1, type: 'input' }), 'no_player');
  assert.eq(sub({ playerId: p1, seq: 1, type: 'input', payload: { mx: 5 } }), 'bad_payload');
  assert.eq(sub({ playerId: p1, seq: 1, type: 'input', payload: { mx: NaN } }), 'bad_payload');
  assert.eq(sub({ playerId: p1, seq: 1, type: 'setMode', payload: { mode: 'god' } }), 'bad_mode');
  assert.eq(sub({ playerId: p2, seq: 1, type: 'passLeadership' }), 'not_leader');
  assert.eq(sub({ playerId: p1, seq: 1, type: 'input', payload: { mz: 1 } }), 'ok');
  assert.eq(sub({ playerId: p1, seq: 1, type: 'input', payload: { mz: 1 } }), 'stale_seq', 'duplicate seq');
  assert.eq(sub({ playerId: p1, seq: 0, type: 'input' }), 'stale_seq', 'older seq');
  run(h, 1);

  const ev = collect(h);
  for (let i = 0; i < 10; i++) assert.eq(sub({ playerId: p1, seq: 10 + i, type: 'markPoi', payload: { x: i, z: 0 } }), 'ok');
  run(h, 1);
  const rl = ev.filter((e) => e.type === 'cmd_rejected' && e.reason === 'rate_limited');
  assert.eq(rl.length, 10 - BAL.session.cmdsPerTickPerPlayer, 'over-cap commands rejected');
  assert.deepEq(rl.map((e) => e.seq), [18, 19], 'the newest seqs are the ones dropped');
  assert.deepEq(h.peekState().marks[p1].map((m) => m.x), [0, 1, 2, 3, 4, 5, 6, 7], 'first 8 applied in seq order');

  ev.length = 0;
  sub({ playerId: p2, seq: 5, type: 'setMode', payload: { mode: 'map' } });
  sub({ playerId: p1, seq: 30, type: 'setMode', payload: { mode: 'map' } });
  sub({ playerId: p1, seq: 31, type: 'setMode', payload: { mode: 'field' } });
  assert.eq(sub({ playerId: p1, seq: 29, type: 'input' }), 'stale_seq', 'seq must grow at submit');
  run(h, 1);
  assert.deepEq(ev.filter((e) => e.type === 'mode_changed').map((e) => e.playerId + ':' + e.mode),
    [p1 + ':map', p1 + ':field', p2 + ':map'], 'applied by (slot, seq) regardless of submit order');

  for (let i = 0; i < BAL.session.maxPendingPerPlayer; i++) sub({ playerId: p2, seq: 100 + i, type: 'input' });
  assert.eq(sub({ playerId: p2, seq: 999, type: 'input' }), 'queue_full', 'pending queue bounded');
});

test('T09 players / topology / pause rule', () => {
  const A = fresh();
  const M = A.session.permissions;
  const P = A.session.players;
  const { h, ids } = mkHost(A, 'players', 4);
  const st = h.peekState();
  assert.deepEq(st.players.slots.map((p) => p.slot), [0, 1, 2, 3]);
  assert.eq(new Set(st.players.slots.map((p) => p.color)).size, 4, 'unique colors');
  assert.eq(new Set(st.players.slots.map((p) => p.glyph)).size, 4, 'unique glyphs');
  assert.eq(st.players.leaderSlot, 0, 'leader = slot 0');
  assert.eq(h.addPlayer({ name: 'P5' }).reason, 'full', '4-player cap');
  for (const p of st.players.slots) assert.ok(M.inSafeZone(st, p), 'spawn inside Haven');
  assert.eq(P.topology(st), 'couch');
  assert.ok(M.canPause(st), 'couch, all in Haven => can pause');
  assert.ok(M.canFullscreenDefense(st, ids[0]) && !M.canFullscreenDefense(st, ids[1]), 'fullscreen Defense: leader only');
  teleport(h, ids[2], 30, 0);
  assert.ok(!M.allInSafeZone(st) && !M.canPause(st), 'one player outside => no pause');
  teleport(h, ids[2], 3, 0);

  const solo = mkHost(A, 'solo', 1);
  assert.eq(P.topology(solo.h.peekState()), 'solo');
  assert.ok(M.canPause(solo.h.peekState()));
  teleport(solo.h, solo.ids[0], 0, 18.5);
  assert.ok(!M.canPause(solo.h.peekState()), 'solo outside Haven => no pause');

  const lan = A.host.createHost('lan');
  lan.addPlayer({ name: 'host' });
  lan.addPlayer({ name: 'remote', clientId: 'lan-1' });
  assert.eq(P.topology(lan.peekState()), 'lan');
  assert.ok(M.allInSafeZone(lan.peekState()), 'everyone in Haven');
  assert.ok(!M.canPause(lan.peekState()), 'LAN => never pause');
  assert.ok(!M.canFullscreenDefense(lan.peekState(), 'pl_1'), 'LAN => never fullscreen Defense');

  const mixed = A.host.createHost('mixed');
  mixed.addPlayer({ name: 'a' });
  mixed.addPlayer({ name: 'b' });
  mixed.addPlayer({ name: 'r', clientId: 'lan-1' });
  assert.eq(P.topology(mixed.peekState()), 'mixed');
  assert.ok(!M.canPause(mixed.peekState()), 'mixed => never pause');
  const remoteOnly = A.host.createHost('remote');
  remoteOnly.addPlayer({ name: 'r1', clientId: 'lan-1' });
  remoteOnly.addPlayer({ name: 'r2', clientId: 'lan-2' });
  assert.eq(P.topology(remoteOnly.peekState()), 'lan');

  const seq = seqGen();
  const ev = collect(h);
  h.submit({ playerId: ids[0], seq: seq(ids[0]), type: 'setMode', payload: { mode: 'defense' } });
  run(h, 1);
  assert.eq(player(h, ids[0]).mode, 'defense');
  h.submit({ playerId: ids[0], seq: seq(ids[0]), type: 'passLeadership', payload: { toSlot: 2 } });
  run(h, 1);
  assert.eq(st.players.leaderSlot, 2, 'leadership passed to slot 2');
  assert.eq(player(h, ids[0]).mode, 'field', 'old leader dropped out of Defense');
  assert.ok(ev.some((e) => e.type === 'mode_forced' && e.playerId === ids[0]));
  assert.eq(h.submit({ playerId: ids[0], seq: seq(ids[0]), type: 'passLeadership' }).reason, 'not_leader');

  h.submit({ playerId: ids[2], seq: seq(ids[2]), type: 'leave' });
  run(h, 1);
  assert.eq(st.players.leaderSlot, 3, 'automatic succession to next slot');
  h.removePlayer(ids[3]);
  assert.eq(st.players.leaderSlot, 0, 'succession wraps around');
  h.submit({ playerId: ids[0], seq: seq(ids[0]), type: 'passLeadership' });
  run(h, 1);
  assert.eq(st.players.leaderSlot, 1, 'default pass goes to next occupied slot');
  const joined = h.addPlayer({ name: 'late' });
  assert.eq(joined.slot, 2, 'rejoin fills the first free slot');
  assert.eq(st.players.leaderSlot, 1, 'joining does not steal leadership');
});

test('T10 permissions: non-leader Defense rejected, Map for all, safe-zone rule', () => {
  const A = fresh();
  const M = A.session.permissions;
  const { h, ids } = mkHost(A, 'perm', 2);
  const [p1, p2] = ids;
  const seq = seqGen();
  const ev = collect(h);

  h.submit({ playerId: p2, seq: seq(p2), type: 'setMode', payload: { mode: 'defense' } });
  run(h, 1);
  const rej = ev.find((e) => e.type === 'cmd_rejected' && e.playerId === p2);
  assert.ok(rej && rej.reason === 'not_leader', 'non-leader Defense rejected with not_leader');
  assert.eq(player(h, p2).mode, 'field', 'mode unchanged');
  assert.eq(M.setMode(h.peekState(), p2, 'defense').reason, 'not_leader', 'engine-level check too');

  h.submit({ playerId: p2, seq: seq(p2), type: 'setMode', payload: { mode: 'map' } });
  h.submit({ playerId: p2, seq: seq(p2), type: 'markPoi', payload: { x: 10, z: 12 } });
  h.submit({ playerId: p1, seq: seq(p1), type: 'setMode', payload: { mode: 'defense' } });
  run(h, 1);
  assert.eq(player(h, p2).mode, 'map', 'Map allowed for everyone');
  assert.deepEq(h.peekState().marks[p2], [{ x: 10, z: 12 }], 'non-leader can mark POIs');
  assert.eq(player(h, p1).mode, 'defense', 'leader may open Defense');

  assert.ok(player(h, p2).invulnerable, 'Map inside Haven => invulnerable');
  teleport(h, p2, 0, 25);
  h.submit({ playerId: p2, seq: seq(p2), type: 'input', payload: { mz: 1, sprint: true } });
  run(h, 30);
  const out = player(h, p2);
  assert.eq(out.z, 25, 'Map view leaves the avatar standing still');
  assert.ok(!out.invulnerable && !out.safe, 'Map outside Haven => exposed');
  assert.eq(out.stance, 'crouch', 'exposed avatar auto-crouches');
  assert.ok(!out.sprinting, 'exposed avatar cannot sprint');
  const s = h.status(p2).safety;
  assert.ok(s.exposed && s.distanceToSafety === 7, 'distance to safety reported');
  assert.ok(ev.some((e) => e.type === 'safe_exit' && e.playerId === p2));

  h.submit({ playerId: p2, seq: seq(p2), type: 'setMode', payload: { mode: 'field' } });
  teleport(h, p2, 1, 1);
  run(h, 1);
  assert.ok(player(h, p2).safe && !player(h, p2).invulnerable, 'Field inside Haven => no immunity');
  assert.ok(ev.some((e) => e.type === 'safe_enter' && e.playerId === p2));

  h.submit({ playerId: p1, seq: seq(p1), type: 'passLeadership', payload: { toSlot: 1 } });
  h.submit({ playerId: p2, seq: seq(p2), type: 'setMode', payload: { mode: 'defense' } });
  run(h, 1);
  assert.eq(player(h, p2).mode, 'defense', 'new leader can open Defense in the same tick');
  assert.eq(player(h, p1).mode, 'field');
});

test('T11 transport parity (direct host vs LocalTransport)', () => {
  const script = [];
  for (let t = 0; t < 600; t += 7) {
    script.push({ t, slot: t % 2, type: 'input', payload: { mz: (t % 3) - 1, mx: ((t >> 1) % 3) - 1, turn: 0.5, sprint: t % 4 === 0 } });
    if (t % 70 === 0) script.push({ t, slot: 1, type: 'setMode', payload: { mode: 'defense' } });
    if (t % 140 === 0) script.push({ t, slot: 0, type: 'setMode', payload: { mode: t % 280 ? 'field' : 'map' } });
  }

  function drive(useTransport) {
    const A = fresh();
    const h = A.host.createHost('parity');
    const tr = useTransport ? A.net.createLocalTransport(h, { clientId: 'local' }) : null;
    const join = (n) => (tr ? tr.join(n) : h.addPlayer({ name: n })).playerId;
    const ids = [join('a'), join('b')];
    const send = (c) => (tr ? tr.sendCommand(c) : h.submit(c));
    const seq = seqGen();
    const snaps = [];
    const evs = [];
    if (tr) { tr.onSnapshot((s) => snaps.push(s.tick)); tr.onEvent((e) => evs.push(e.type)); }
    let i = 0;
    for (let t = 0; t < 600; t++) {
      while (i < script.length && script[i].t === t) {
        const c = script[i++];
        send({ playerId: ids[c.slot], seq: seq(ids[c.slot]), type: c.type, payload: c.payload });
      }
      if (tr) tr.update(1 / 60); else h.step();
    }
    return { h, tr, snaps, evs };
  }

  const direct = drive(false);
  const viaT = drive(true);
  assert.deepEq(viaT.h.getState(), direct.h.getState(), 'identical final state');
  assert.eq(viaT.h.hash(), direct.h.hash());
  assert.deepEq(viaT.tr.latest().state, direct.h.getState(), 'latest snapshot == host state');
  assert.eq(viaT.snaps.length, 600, 'one snapshot per update that ticked');
  assert.ok(viaT.evs.includes('cmd_rejected'), 'events forwarded (non-leader Defense rejection)');

  const snap = viaT.tr.latest();
  snap.state.players.slots[0].x = 9999;
  assert.ne(viaT.h.peekState().players.slots[0].x, 9999, 'snapshots are copies');

  const A = fresh();
  const h = A.host.createHost('lan-sim');
  const server = A.net.createLocalTransport(h, { clientId: 'local' });
  const client = A.net.createLocalTransport(h, { clientId: 'lan-1', drive: false });
  server.join('host');
  const rid = client.join('remote').playerId;
  assert.eq(A.session.players.topology(h.peekState()), 'lan', 'second transport counts as a remote machine');
  assert.eq(client.update(1), 0, 'non-driving transport never advances the host');
  assert.eq(h.peekState().tick, 0);
  server.update(1 / 60);
  client.update(0);
  assert.eq(client.latest().tick, 1, 'client still receives snapshots');
  assert.eq(client.sendCommand({ playerId: rid, seq: 1, type: 'setMode', payload: { mode: 'map' } }).ok, true);
  client.close();
  assert.eq(client.sendCommand({ playerId: rid, seq: 2, type: 'input' }).reason, 'closed');
});

test('T12 10000-tick replay determinism', () => {
  const TICKS = 10000;
  function buildPlayers(h) {
    return [h.addPlayer({ name: 'a' }), h.addPlayer({ name: 'b' }), h.addPlayer({ name: 'c' }), h.addPlayer({ name: 'r', clientId: 'lan-1' })].map((r) => r.playerId);
  }
  const A = fresh();
  const h = A.host.createHost('replay-10k');
  const ids = buildPlayers(h);
  const rng = A.rng.createRng(A.rng.hashSeed('replay-script'));
  const seq = seqGen();
  const log = [];
  const checkpoints = [];
  const modes = ['field', 'field', 'map', 'defense'];
  const levels = ['casual', 'standard', 'hard'];
  for (let t = 0; t < TICKS; t++) {
    for (const id of ids) {
      const burst = rng.chance(0.002) ? 10 : (rng.chance(0.06) ? 1 : 0);
      for (let b = 0; b < burst; b++) {
        const roll = rng.next();
        const p = player(h, id);
        let cmd;
        if (roll < 0.5) cmd = { type: 'input', payload: { mx: rng.int(-1, 1), mz: rng.chance(0.7) ? 1 : rng.int(-1, 0), turn: rng.float(-1, 1), sprint: rng.chance(0.5), crouch: rng.chance(0.1) } };
        else if (roll < 0.62) cmd = { type: 'setMode', payload: { mode: rng.pick(modes) } };
        else if (roll < 0.7) cmd = { type: 'markPoi', payload: { x: p ? p.x : 0, z: p ? p.z : 0 } };
        else if (roll < 0.8) cmd = { type: 'interact' };
        else if (roll < 0.86) cmd = { type: 'passLeadership', payload: {} };
        else if (roll < 0.9) cmd = { type: 'setDifficulty', payload: { level: rng.pick(levels) } };
        else cmd = { type: 'input', payload: { mx: 3 } };
        const full = { playerId: id, seq: seq(id), type: cmd.type, payload: cmd.payload };
        log.push({ t, cmd: full });
        h.submit(full);
      }
    }
    h.step();
    if ((t + 1) % 1000 === 0) checkpoints.push(h.hash());
  }
  const finalA = h.getState();
  assert.eq(finalA.tick, TICKS);
  assert.ok(log.length > 2000, 'script exercised many commands (' + log.length + ')');
  assert.ok(Object.keys(finalA.world.chunkState).length > 0 || finalA.players.slots.some((p) => p.mode !== 'field'), 'script changed the world');

  function replay(B) {
    const h2 = B.host.createHost('replay-10k');
    buildPlayers(h2);
    const cps = [];
    let i = 0;
    for (let t = 0; t < TICKS; t++) {
      while (i < log.length && log[i].t === t) h2.submit(log[i++].cmd);
      h2.step();
      if ((t + 1) % 1000 === 0) cps.push(h2.hash());
    }
    return { state: h2.getState(), cps };
  }
  const r1 = replay(fresh());
  assert.deepEq(r1.cps, checkpoints, 'all 10 checkpoints match in a fresh sandbox');
  assert.deepEq(r1.state, finalA, 'final state identical');
  const r2 = replay(A);
  assert.deepEq(r2.cps, checkpoints, 'replay in the original sandbox (warm chunk cache) matches');
});

test('T13 engine purity (sandbox + static scan)', () => {
  const { A, ctx, manifest } = loadEngine();
  assert.throws(() => vm.runInContext('Math.random()', ctx), /Math\.random is forbidden/);
  assert.throws(() => vm.runInContext('Date.now()', ctx), /Date\.now is forbidden/);
  assert.throws(() => vm.runInContext('new Date()', ctx), /Date is forbidden/);
  for (const g of ['window', 'document', 'performance', 'setTimeout', 'requestAnimationFrame', 'localStorage', 'THREE']) {
    assert.eq(vm.runInContext('typeof ' + g, ctx), 'undefined', g + ' absent in sandbox');
  }

  const FORBIDDEN = [
    /\bTHREE\b/, /\bdocument\b/, /\bwindow\b/, /\blocalStorage\b/, /\bsessionStorage\b/, /\bperformance\b/,
    /\bsetTimeout\b/, /\bsetInterval\b/, /\brequestAnimationFrame\b/, /\bDate\b/, /Math\.random/,
    /\bnew (Map|Set|WeakMap)\b/, /\bfetch\s*\(/, /\bXMLHttpRequest\b/, /\brequire\s*\(/, /^\s*(import|export)\b/m
  ];
  const files = manifest.engine.concat(manifest.net);
  for (const rel of files) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
    for (const re of FORBIDDEN) assert.ok(!re.test(code), rel + ' uses forbidden ' + re);
    assert.ok(/\(function \(root\) \{/.test(code) && /\}\)\(globalThis\);\s*$/.test(code), rel + ' is a classic IIFE on globalThis');
  }
  const onDisk = [];
  (function walk(dir) {
    for (const f of fs.readdirSync(path.join(ROOT, dir))) {
      const rel = dir + '/' + f;
      if (fs.statSync(path.join(ROOT, rel)).isDirectory()) walk(rel);
      else if (f.endsWith('.js')) onDisk.push(rel);
    }
  })('src/engine');
  assert.deepEq(onDisk.sort(), manifest.engine.slice().sort(), 'every engine file is in the manifest');

  const h = A.host.createHost('purity');
  const ids = [h.addPlayer({ name: 'a' }).playerId, h.addPlayer({ name: 'b' }).playerId];
  let s = 0;
  for (let t = 0; t < 2000; t++) {
    if (t % 50 === 0) {
      for (const id of ids) {
        h.submit({ playerId: id, seq: ++s, type: 'input', payload: { mz: 1, turn: (t % 200) / 200, sprint: true } });
        h.submit({ playerId: id, seq: ++s, type: 'interact' });
      }
    }
    h.step(1 / 60);
  }
  assert.eq(h.peekState().tick, 2000, 'ran 2000 ticks with Math.random/Date throwing');
});

test('T14 data / mirror / hash sync', () => {
  assert.eq(quiet(() => syncData.run(['--check'])), 0, 'committed mirrors up to date');
  const A = fresh();
  for (const name of ['balance', 'items', 'perks']) {
    const src = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', name + '.json'), 'utf8'));
    assert.deepEq(A.data[name], src, name + ' mirror == json');
  }
  const { hash, names } = syncData.buildOutputs(ROOT);
  assert.eq(A.data._hash.hash, hash, '_hash matches recomputed SHA-256');
  assert.deepEq(A.data._hash.files, names);
  assert.ok(/^[0-9a-f]{64}$/.test(hash));

  const b = A.dataApi.balance();
  assert.eq(b.world.chunkSize, 48);
  assert.eq(b.world.havenRadius, 18);
  assert.eq(b.world.gen.version, 1);
  assert.eq(b.clock.dayLengthSec, 720);
  assert.eq(b.session.maxPlayers, 4);
  assert.eq(b.session.cmdsPerTickPerPlayer, 8);
  assert.eq(b.difficulty.nestCapBase, 3);
  assert.throws(() => A.dataApi.bal('world.nope'), /missing key/);
  assert.eq(A.dataApi.bal('world.nope', 7), 7);
  for (const id of Object.keys(A.dataApi.items().lootTables)) {
    for (const row of A.dataApi.lootTable(id)) assert.ok(A.dataApi.item(row.item), 'loot table ' + id + ' references known item ' + row.item);
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'antidote-sync-'));
  fs.mkdirSync(path.join(tmp, 'data'));
  for (const f of fs.readdirSync(path.join(ROOT, 'data'))) fs.copyFileSync(path.join(ROOT, 'data', f), path.join(tmp, 'data', f));
  assert.eq(quiet(() => syncData.run(['--check', '--root', tmp])), 0);
  const bal = JSON.parse(fs.readFileSync(path.join(tmp, 'data', 'balance.json'), 'utf8'));
  bal.clock.dayLengthSec = 600;
  fs.writeFileSync(path.join(tmp, 'data', 'balance.json'), JSON.stringify(bal, null, 2));
  assert.eq(quiet(() => syncData.run(['--check', '--root', tmp])), 1, 'stale mirror detected');
  assert.ne(syncData.buildOutputs(tmp).hash, hash, 'hash changes with data');
  quiet(() => syncData.run(['--root', tmp]));
  assert.eq(quiet(() => syncData.run(['--check', '--root', tmp])), 0, 'resync fixes it');
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('T15 manifest order matches index.html script tags', () => {
  const manifest = readManifest();
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const tags = [...html.matchAll(/<script\b([^>]*)>/g)].map((m) => m[1]);
  const local = [];
  for (const attrs of tags) {
    const src = /\bsrc="([^"]+)"/.exec(attrs);
    if (!src || /^https?:/.test(src[1])) continue;
    assert.ok(!/type="module"/.test(attrs), src[1] + ' must be a classic script');
    local.push(src[1]);
  }
  const expected = manifestOrder(manifest);
  assert.deepEq(local, expected, 'index.html local scripts == manifest order');
  for (const rel of expected) assert.ok(fs.existsSync(path.join(ROOT, rel)), rel + ' exists');
  assert.ok(!/\.php\b/.test(html), 'no PHP needed');
});

test('T16 JSON-clean state', () => {
  const A = fresh();
  const h = A.host.createHost('json');
  const ids = [h.addPlayer({ name: 'a' }), h.addPlayer({ name: 'b' }), h.addPlayer({ name: 'r', clientId: 'lan-1' })].map((r) => r.playerId);
  let s = 0;
  for (let t = 0; t < 3000; t++) {
    if (t % 97 === 0) {
      for (const id of ids) {
        h.submit({ playerId: id, seq: ++s, type: 'input', payload: { mz: 1, turn: 0.3, sprint: t % 2 === 0 } });
        h.submit({ playerId: id, seq: ++s, type: 'markPoi', payload: { x: t % 50, z: 1 } });
        h.submit({ playerId: id, seq: ++s, type: 'interact' });
        h.submit({ playerId: id, seq: ++s, type: 'setMode', payload: { mode: t % 3 ? 'field' : 'map' } });
      }
    }
    h.step();
  }
  A.world.chunks.markCured(h.peekState(), '2,2', 'n:2:2:0');

  function checkPlain(v, p) {
    if (v === null || typeof v === 'string' || typeof v === 'boolean') return;
    if (typeof v === 'number') { assert.ok(Number.isFinite(v), p + ' is a finite number'); return; }
    assert.eq(typeof v, 'object', p + ' type');
    if (Array.isArray(v)) {
      assert.eq(Object.keys(v).length, v.length, p + ' has no holes');
      v.forEach((x, i) => checkPlain(x, p + '[' + i + ']'));
      return;
    }
    assert.eq(Object.prototype.toString.call(v), '[object Object]', p + ' is a plain object');
    const proto = Object.getPrototypeOf(v);
    assert.ok(proto === null || Object.getPrototypeOf(proto) === null, p + ' has a plain prototype');
    for (const k of Object.keys(v)) {
      assert.ok(v[k] !== undefined, p + '.' + k + ' is not undefined');
      checkPlain(v[k], p + '.' + k);
    }
  }
  const live = h.peekState();
  checkPlain(live, '$');
  assert.deepEq(JSON.parse(JSON.stringify(live)), live, 'JSON round-trip is lossless');
  const copy = h.getState();
  copy.tick = -1;
  assert.ne(h.peekState().tick, -1, 'getState returns a copy');
});

test('T17 seed-text rule (same seed text => same world)', () => {
  const A = fresh();
  const R = A.rng;
  assert.eq(R.seedFromText('Seed Alpha'), R.seedFromText('  seed   ALPHA '), 'trim / collapse / case-insensitive');
  assert.eq(R.seedFromText(12345), R.seedFromText('12345'), 'numbers behave like their text');
  assert.ne(R.seedFromText('Seed Alpha'), R.seedFromText('Seed Beta'));

  const a = A.host.createHost('Seed Alpha');
  const b = fresh().host.createHost('  seed   ALPHA ');
  const c = A.host.createHost('Seed Beta');
  assert.eq(a.peekState().worldSeed, b.peekState().worldSeed);
  assert.eq(a.peekState().seedText, 'Seed Alpha', 'original text kept for display');
  let differs = false;
  for (let cx = -2; cx <= 2; cx++) {
    for (let cz = -2; cz <= 2; cz++) {
      const key = cx + ',' + cz;
      assert.deepEq(a.getChunk(key), b.getChunk(key), 'same text => same chunk ' + key);
      if (deepDiff(a.getChunk(key), c.getChunk(key))) differs = true;
    }
  }
  assert.ok(differs, 'different seed text => different world');
});
