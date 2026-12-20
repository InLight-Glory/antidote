'use strict';
// M3 Outpost & escort tests (T35-T43): HQ, escort -> appeal -> survivor + perk, appeal failure,
// grid inventory + stash, crafting, save/load round trips, perks, loot, command replay.

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { test, assert } = require('../lib');
const { ROOT, loadEngine } = require('../../tools/load-engine');

const BAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'balance.json'), 'utf8'));
const PERKS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'perks.json'), 'utf8'));
const RECIPES = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'recipes.json'), 'utf8'));
const CB = BAL.combat;
const RS = BAL.restore;
const BS = BAL.base;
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
function ofType(ev, type) { return ev.filter((e) => e.type === type); }
function noSpawns(A) { A.dataApi.balance().combat.maxHosts = 0; }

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

function placeUnit(A, h, u, x, z) {
  u.x = x;
  u.z = z;
  u.y = A.world.chunks.heightAtWorld(h.peekState().worldSeed, x, z);
}

function modulePos(name) { return BS.modules[name]; }

// Stun + administer + stabilize `hst` (swarm cleared every tick so vitals stay full unless `hurt`
// is given: patient hp set to hurt * maxHp right after stabilizing starts).
function restoreHost(A, h, id, send, hst, hurt) {
  const st = h.peekState();
  A.combat.hosts.stun(st, hst, null, false, []);
  place(A, h, id, hst.x, hst.z + 1.5, 0);
  send(id, 'administer', { hold: true });
  for (let i = 0; i < 1 + Math.round(A.combat.restore.administerSec(st) * HZ) && hst.fsm !== 'stabilizing'; i++) h.step();
  send(id, 'administer', { hold: false });
  h.step();
  assert.eq(hst.fsm, 'stabilizing', 'stabilizing');
  if (hurt !== undefined) { hst.hp = hurt * hst.maxHp; h.step(); }
  for (let i = 0; i < Math.round(RS.stabilizeSec * HZ) + 2 && hst.fsm === 'stabilizing'; i++) {
    st.combat.swarm = [];
    h.step();
  }
  st.combat.swarm = [];
  assert.eq(hst.fsm, 'restored', 'restored');
}

// Restores a host of `kind` just outside the HQ, then the rescuer walks it in and stays for the appeal.
function escortHome(A, h, id, send, kind, opts) {
  const o = opts || {};
  const st = h.peekState();
  const hst = A.combat.hosts.spawnAt(st, kind, 0, 24, {});
  restoreHost(A, h, id, send, hst, o.hurt);
  const esc = A.base.survivors.escortOf(st, hst.id);
  assert.ok(esc && esc.fsm === 'escorting', 'escort record escorting');
  placeUnit(A, h, hst, 0, 22);
  place(A, h, id, 0, 3, Math.PI);
  for (let i = 0; i < 1200 && esc.fsm === 'escorting'; i++) h.step();
  assert.eq(esc.fsm, 'appealing', 'appealing once inside the HQ');
  return { hst, esc };
}

// ---------------------------------------------------------------------------
test('T35 HQ outpost at the Haven: modules, inHq, stash, backpack, infirmary', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids } = mkHost(A, 'hq', 2);
  const st = h.peekState();
  const b = st.base;
  assert.deepEq(b.hq, {
    x: 0, z: 0, radius: BAL.world.havenRadius, tier: 1,
    modules: { stash: true, workshop: true, infirmary: true },
    hp: BAL.defense.hqHp, maxHp: BAL.defense.hqHp
  });
  const O = A.base.outpost;
  assert.ok(O.inHq(st, 0, 0) && O.inHq(st, 17.9, 0) && O.inHq(st, 0, -18), 'inside');
  assert.ok(!O.inHq(st, 18.1, 0) && !O.inHq(st, 40, 40), 'outside');
  assert.eq(b.stash.w * b.stash.h, BS.stashW * BS.stashH);
  for (const row of BS.startStash) assert.eq(A.base.inventory.count(b.stash, row.item), row.qty, 'start stash ' + row.item);
  assert.deepEq(b.survivors, []);
  assert.deepEq(b.escorts, []);
  assert.eq(st.meta.saveVersion, 1);
  for (const id of ids) {
    const p = player(h, id);
    assert.eq(p.inv.w, BS.packW);
    assert.eq(p.inv.h, BS.packH);
    assert.eq(p.inv.grid.length, 24);
    assert.ok(p.inv.grid.every((c) => c === null), 'empty backpack');
  }
  const [a] = ids;
  place(A, h, a, modulePos('stash').x + 1, modulePos('stash').z, 0);
  h.step();
  assert.ok(player(h, a).nearStash && !player(h, a).nearWorkshop, 'at the stash');
  place(A, h, a, modulePos('workshop').x, modulePos('workshop').z - 2, 0);
  h.step();
  assert.ok(!player(h, a).nearStash && player(h, a).nearWorkshop, 'at the workshop');
  place(A, h, a, 30, 30, 0);
  h.step();
  assert.ok(!player(h, a).nearStash && !player(h, a).nearWorkshop, 'away');

  const pa = place(A, h, a, modulePos('infirmary').x, modulePos('infirmary').z, 0);
  const pb = place(A, h, ids[1], 3, 0, 0);
  pa.hp = 40;
  pb.hp = 40;
  run(h, HZ);
  assert.ok(Math.abs(pa.hp - (40 + CB.havenHealPerSec * BS.infirmaryHealMul)) < 0.01, 'infirmary heals x' + BS.infirmaryHealMul + ' (' + pa.hp + ')');
  assert.ok(Math.abs(pb.hp - (40 + CB.havenHealPerSec)) < 0.01, 'plain Haven heal (' + pb.hp + ')');
});

test('T36 restored host escorts to the HQ, appeals and stays: survivor + perk', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids, send } = mkHost(A, 'escort', 1);
  const id = ids[0];
  const st = h.peekState();
  const ev = collect(h);
  const { hst, esc } = escortHome(A, h, id, send, 'drifter');
  assert.eq(esc.minVitals, 1, 'patient never hurt');
  assert.eq(esc.rescuerId, id);
  assert.eq(ofType(ev, 'escort_start').length, 1);
  assert.eq(ofType(ev, 'appeal_start').length, 1);
  const expected = A.base.appeal.score(st, esc);
  assert.ok(expected.stay, 'a healthy drifter stays (' + expected.score + ')');
  const t0 = ofType(ev, 'appeal_start')[0].tick;
  for (let i = 0; i < Math.round(BS.appeal.sec * HZ) + 5 && st.base.survivors.length === 0; i++) h.step();
  const joined = ofType(ev, 'survivor_joined');
  assert.eq(joined.length, 1, 'joined');
  assert.ok(joined[0].tick - t0 >= Math.round(BS.appeal.sec * HZ) - 1, 'appeal took ~' + BS.appeal.sec + ' s');
  assert.eq(joined[0].score, expected.score, 'score as computed');
  const sv = st.base.survivors[0];
  assert.eq(sv.hostId, hst.id);
  assert.eq(sv.kindWas, 'drifter');
  assert.eq(sv.role, BS.survivors.roles.drifter.role);
  assert.ok(BS.survivors.names.includes(sv.name), 'named');
  assert.ok(PERKS.byKind.drifter.includes(sv.perkId), 'perk from the kind list: ' + sv.perkId);
  assert.ok(A.dataApi.perk(sv.perkId), 'perk exists');
  assert.ok(!st.combat.hosts.some((x) => x.id === hst.id), 'host body handed over to base.survivors');
  assert.deepEq(st.base.escorts, [], 'escort closed');
  assert.eq(st.base.stats.joined, 1);
  assert.deepEq(A.base.survivors.activePerks(st), [sv.perkId]);
  // The survivor walks to its post and starts working; it yields into the stockpile.
  for (let i = 0; i < 30 * HZ && sv.fsm !== 'working'; i++) h.step();
  assert.eq(sv.fsm, 'working', 'at its post');
  assert.ok(Math.hypot(sv.x - sv.postX, sv.z - sv.postZ) < 0.5, 'at the post');
  assert.ok(A.base.outpost.inHq(st, sv.x, sv.z), 'post inside the HQ');
  const item = BS.survivors.roles.drifter.yield;
  const before = st.base.stockpile[item];
  run(h, Math.round(BS.survivors.yieldSec * HZ) + 1);
  assert.eq(st.base.stockpile[item], before + 1, 'yielded one ' + item);
});

test('T37 appeal is deterministic; a hurt howler refuses and leaves; no player = no progress', () => {
  const A = fresh();
  noSpawns(A);
  const ap = BS.appeal;
  const { h, ids, send } = mkHost(A, 'appeal', 1);
  const id = ids[0];
  const st = h.peekState();
  const S = A.base.appeal.score;
  const mk = (kind, minVitals, extra) => Object.assign({ hostId: 'ho_7', kind, minVitals, stimAssist: false, interrupted: false }, extra || {});
  const good = S(st, mk('drifter', 1));
  const sum = Object.values(good.parts).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - good.score) < 1e-5, 'parts add up');
  assert.ok(good.parts.noise >= 0 && good.parts.noise < ap.noiseMax, 'hash noise in [0, noiseMax)');
  assert.deepEq(S(st, mk('drifter', 1)), good, 'deterministic');
  assert.ok(good.stay && good.score >= ap.base + ap.rescued, 'healthy drifter stays');
  const bad = S(st, mk('howler', 0.1));
  assert.ok(!bad.stay, 'badly hurt howler refuses (' + bad.score + ')');
  assert.ok(Math.abs(bad.score - good.score - (ap.kindMod.howler - ap.hurtPenalty * 0.9)) < 1e-5, 'howler and hurt modifiers');
  assert.ok(Math.abs(S(st, mk('drifter', 1, { stimAssist: true })).score - good.score - ap.stimBonus) < 1e-5, 'stim bonus');
  assert.ok(Math.abs(good.score - S(st, mk('drifter', 1, { interrupted: true })).score - ap.interruptedPenalty) < 1e-5, 'interrupted penalty');
  st.combat.stats.restored = ap.healedMin;
  assert.ok(Math.abs(S(st, mk('drifter', 1)).score - good.score - ap.healedBonus) < 1e-5, 'healed >= 2 bonus');
  st.combat.stats.restored = 0;

  const ev = collect(h);
  const { hst, esc } = escortHome(A, h, id, send, 'howler', { hurt: 0.1 });
  assert.eq(esc.minVitals, 0.1, 'lowest vitals tracked while stabilizing');
  // Nobody near: the appeal waits.
  place(A, h, id, 60, 60, 0);
  const p0 = esc.appealProgress;
  run(h, 2 * HZ);
  assert.eq(esc.appealProgress, p0, 'no progress without a player in the HQ');
  place(A, h, id, 0, 3, Math.PI);
  for (let i = 0; i < Math.round(ap.sec * HZ) + 5 && esc.fsm === 'appealing'; i++) h.step();
  const failed = ofType(ev, 'appeal_failed');
  assert.eq(failed.length, 1, 'appeal failed');
  assert.eq(failed[0].score, S(st, esc).score);
  assert.eq(esc.fsm, 'leaving');
  assert.eq(st.base.survivors.length, 0, 'no survivor');
  assert.eq(st.base.stats.left, 1);
  const hx = hst.x, hz = hst.z;
  run(h, Math.round(BS.escort.leaveSec * HZ) + 2);
  assert.ok(!st.combat.hosts.some((x) => x.id === hst.id), 'candidate removed');
  assert.eq(ofType(ev, 'survivor_left').length, 1);
  assert.deepEq(st.base.escorts, []);
  assert.ok(Math.hypot(hx, hz) < 18, 'was inside the HQ when it refused');
});

test('T38 grid inventory: stacks merge, move/split/swap, stash transfer only at the stash', () => {
  const A = fresh();
  noSpawns(A);
  const I = A.base.inventory;
  const g = I.createGrid(3, 2);
  assert.eq(I.add(g, 'scrap', 150), 0);
  assert.deepEq(g.grid.slice(0, 3), [{ itemId: 'scrap', qty: 99 }, { itemId: 'scrap', qty: 51 }, null], 'split at stack size 99');
  assert.eq(I.add(g, 'scrap', 10), 0);
  assert.eq(g.grid[1].qty, 61, 'merged into the open stack first');
  assert.eq(I.add(g, 'tranq_dart', 70), 0);
  assert.deepEq(g.grid.slice(2).map((c) => c && c.qty), [30, 30, 10, null]);
  assert.eq(I.spaceFor(g, 'tranq_dart'), 20 + 30, 'room for darts');
  assert.eq(I.add(g, 'flare', 9), 9 - 5, 'only one empty cell: 5 flares fit, 4 left over');
  assert.eq(I.count(g, 'tranq_dart'), 70);
  assert.eq(I.remove(g, 'tranq_dart', 15), 15);
  assert.eq(I.count(g, 'tranq_dart'), 55);
  assert.deepEq(g.grid.slice(2, 5).map((c) => c && c.qty), [30, 25, null], 'removed from the last stacks first');
  assert.eq(I.validate(g), null);

  const a = I.createGrid(2, 2), b = I.createGrid(2, 2);
  I.add(a, 'scrap', 10);
  I.add(b, 'scrap', 95);
  I.add(b, 'wood', 3);
  assert.deepEq(I.move(a, 0, b, 0), { ok: true, moved: 4, itemId: 'scrap' }, 'merge up to the stack size');
  assert.eq(a.grid[0].qty, 6, 'rest stays');
  assert.eq(I.move(a, 0, b, 0).reason, 'stack_full');
  assert.eq(I.move(a, 0, b, 1, 2).reason, 'occupied', 'cannot split onto a different item');
  assert.ok(I.move(a, 0, b, 1).swapped, 'whole stacks swap');
  assert.eq(a.grid[0].itemId, 'wood');
  assert.eq(b.grid[1].itemId, 'scrap');
  assert.ok(I.move(b, 1, b, 3, 2).ok, 'split inside one grid');
  assert.deepEq([b.grid[1].qty, b.grid[3].qty], [4, 2]);
  assert.eq(I.move(a, 1, b, 2).reason, 'empty_slot');
  assert.eq(I.move(a, 9, b, 2).reason, 'bad_slot');
  assert.ok(I.move(a, 0, b, -1).ok, 'auto-place');
  assert.eq(a.grid[0], null);
  assert.eq(I.count(b, 'wood'), 3);
  b.grid[0].qty = 200;
  assert.eq(I.validate(b), 'bad_qty');

  const { h, ids, send } = mkHost(A, 'inventory', 1);
  const id = ids[0];
  const st = h.peekState();
  const ev = collect(h);
  const p = player(h, id);
  I.add(p.inv, 'wood', 5);
  place(A, h, id, 30, 30, 0);
  assert.eq(send(id, 'invMove', { from: 'bag', indexFrom: 0, to: 'stash' }).reason, 'bad_payload');
  assert.eq(send(id, 'invMove', { from: 'inv', indexFrom: -1, to: 'stash' }).reason, 'bad_payload');
  assert.eq(send(id, 'invMove', { from: 'inv', indexFrom: 0, to: 'stash', qty: 0 }).reason, 'bad_payload');
  send(id, 'invMove', { from: 'inv', indexFrom: 0, to: 'stash' });
  h.step();
  assert.ok(ofType(ev, 'cmd_rejected').some((e) => e.cmdType === 'invMove' && e.reason === 'not_near_stash'), 'stash out of range');
  assert.eq(I.count(p.inv, 'wood'), 5, 'nothing moved');
  send(id, 'invMove', { from: 'inv', indexFrom: 0, to: 'inv', indexTo: 7, qty: 2 });
  h.step();
  assert.deepEq([p.inv.grid[0].qty, p.inv.grid[7].qty], [3, 2], 'backpack moves work anywhere');
  const woodBefore = I.count(st.base.stash, 'wood');
  place(A, h, id, modulePos('stash').x, modulePos('stash').z + 1, 0);
  send(id, 'invMove', { from: 'inv', indexFrom: 7, to: 'stash' });
  h.step();
  assert.eq(I.count(st.base.stash, 'wood'), woodBefore + 2, 'deposited at the stash');
  assert.ok(ofType(ev, 'inv_moved').some((e) => e.to === 'stash' && e.qty === 2), 'inv_moved event');
  const metalAt = st.base.stash.grid.findIndex((c) => c && c.itemId === 'metal');
  send(id, 'invMove', { from: 'stash', indexFrom: metalAt, to: 'inv', indexTo: 5 });
  h.step();
  assert.deepEq(p.inv.grid[5], { itemId: 'metal', qty: BS.startStash.find((r) => r.item === 'metal').qty }, 'withdrew metal');
  assert.eq(I.validate(p.inv), null);
  assert.eq(I.validate(st.base.stash), null);
});

test('T39 crafting at the workshop: consumes ingredients, grants output, refuses when missing', () => {
  const A = fresh();
  noSpawns(A);
  const I = A.base.inventory;
  const { h, ids, send } = mkHost(A, 'craft', 1);
  const id = ids[0];
  const st = h.peekState();
  const ev = collect(h);
  const p = player(h, id);
  place(A, h, id, 30, 30, 0);
  send(id, 'craft', { recipeId: 'craft_tranq_pack' });
  h.step();
  assert.ok(ofType(ev, 'cmd_rejected').some((e) => e.cmdType === 'craft' && e.reason === 'not_near_workshop'), 'needs the workshop');
  assert.eq(send(id, 'craft', { recipeId: 'nope' }).reason, 'bad_payload', 'unknown recipe refused at submit');

  place(A, h, id, modulePos('workshop').x, modulePos('workshop').z + 1.5, 0);
  const R = RECIPES.recipes.craft_tranq_pack;
  const scrap0 = I.count(st.base.stash, 'scrap'), comp0 = I.count(st.base.stash, 'components');
  send(id, 'craft', { recipeId: 'craft_tranq_pack' });
  h.step();
  const done = ofType(ev, 'crafted');
  assert.eq(done.length, 1, 'crafted');
  assert.eq(done[0].itemId, 'tranq_dart');
  assert.eq(I.count(p.inv, 'tranq_dart'), R.out.qty, 'darts in the backpack');
  assert.eq(I.count(st.base.stash, 'scrap'), scrap0 - R.in.scrap);
  assert.eq(I.count(st.base.stash, 'components'), comp0 - R.in.components);

  // Backpack first, then stash, then stockpile.
  I.add(p.inv, 'scrap', 1);
  const stashScrap = I.count(st.base.stash, 'scrap');
  send(id, 'craft', { recipeId: 'craft_flare' });
  h.step();
  assert.eq(I.count(p.inv, 'scrap'), 0, 'pack scrap used first');
  assert.eq(I.count(st.base.stash, 'scrap'), stashScrap, 'stash scrap untouched');
  assert.eq(I.count(p.inv, 'flare'), 1);
  I.remove(st.base.stash, 'food', 99);
  const snap = JSON.stringify([p.inv, st.base.stash, st.base.stockpile]);
  send(id, 'craft', { recipeId: 'craft_stim' });
  h.step();
  assert.ok(ofType(ev, 'cmd_rejected').some((e) => e.cmdType === 'craft' && e.reason === 'missing_ingredients'), 'no food');
  assert.eq(JSON.stringify([p.inv, st.base.stash, st.base.stockpile]), snap, 'nothing consumed on failure');
  st.base.stockpile.food = 1;
  send(id, 'craft', { recipeId: 'craft_stim' });
  h.step();
  assert.eq(st.base.stockpile.food, 0, 'stockpile food used');
  assert.eq(I.count(p.inv, 'stim'), 1);
  assert.ok(A.base.craft.missing(st, p, A.dataApi.recipe('craft_stim')), 'HUD helper reports what is missing');

  // Crafted darts feed the belt when its reserve runs dry.
  p.mag.tranq = 0;
  p.ammo.tranq_dart = 0;
  place(A, h, id, 40, 40, 0);
  send(id, 'reload', {});
  run(h, Math.round(CB.weapons.tranq.reloadSec * HZ) + 1);
  assert.eq(p.mag.tranq, CB.weapons.tranq.mag, 'reloaded from backpack darts');
  assert.eq(I.count(p.inv, 'tranq_dart') + p.ammo.tranq_dart, R.out.qty - CB.weapons.tranq.mag);

  // No room anywhere: refused and nothing consumed.
  place(A, h, id, modulePos('workshop').x, modulePos('workshop').z + 1.5, 0);
  for (const g of [p.inv, st.base.stash]) for (let i = 0; i < g.grid.length; i++) g.grid[i] = { itemId: 'lure', qty: 3 };
  st.base.stockpile.scrap = 1;
  st.base.stockpile.wood = 1;
  send(id, 'craft', { recipeId: 'craft_flare' });
  h.step();
  assert.ok(ofType(ev, 'cmd_rejected').some((e) => e.cmdType === 'craft' && e.reason === 'no_space'), 'no space');
  assert.deepEq([st.base.stockpile.scrap, st.base.stockpile.wood], [1, 1], 'ingredients kept');
});

test('T40 getState/fromState round trip keeps inv, stash, survivors, combat; M2 saves migrate', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids, send } = mkHost(A, 'roundtrip', 2);
  const id = ids[0];
  const st = h.peekState();
  escortHome(A, h, id, send, 'drifter');
  run(h, Math.round(BS.appeal.sec * HZ) + 5);
  assert.eq(st.base.survivors.length, 1, 'one survivor');
  A.base.inventory.add(player(h, id).inv, 'scrap', 7);
  A.base.inventory.add(player(h, ids[1]).inv, 'stim', 2);
  A.base.inventory.remove(st.base.stash, 'metal', 1);
  const saved = h.getState();
  const B = fresh();
  B.dataApi.balance().combat.maxHosts = 0;
  const h2 = B.host.createHost(null, { fromState: saved });
  assert.deepEq(h2.getState(), saved, 'identical after load');
  const st2 = h2.peekState();
  assert.eq(B.base.inventory.count(st2.players.slots[0].inv, 'scrap'), 7, 'backpack kept');
  assert.eq(st2.base.survivors[0].name, st.base.survivors[0].name, 'survivors kept');
  assert.eq(B.base.inventory.count(st2.base.stash, 'metal'), BS.startStash.find((r) => r.item === 'metal').qty - 1, 'stash kept');
  assert.deepEq(st2.combat.stats, st.combat.stats, 'combat kept');
  run(h, 600);
  run(h2, 600);
  assert.eq(h2.hash(), h.hash(), 'continues identically');

  // An M2-shaped save: no base/meta/backpacks, a restored host without an escort record.
  const m2 = h.getState();
  delete m2.base;
  delete m2.meta;
  for (const p of m2.players.slots) if (p) { delete p.inv; delete p.nearStash; delete p.nearWorkshop; }
  const C = fresh();
  C.dataApi.balance().combat.maxHosts = 0;
  const hostSt = C.host.createHost(null, { fromState: m2 });
  const ms = hostSt.peekState();
  const rh = C.combat.hosts.spawnAt(ms, 'drifter', 30, 30, {});
  rh.fsm = 'restored';
  assert.ok(ms.base && ms.base.hq.x === 0 && ms.base.hq.z === 0, 'HQ established on load');
  assert.eq(ms.meta.saveVersion, 1);
  for (const row of BS.startStash) assert.eq(C.base.inventory.count(ms.base.stash, row.item), row.qty, 'fresh stash ' + row.item);
  for (const p of ms.players.slots) if (p) assert.eq(p.inv.grid.length, 24, 'backpack added');
  hostSt.step();
  const esc = C.base.survivors.escortOf(ms, rh.id);
  assert.ok(esc && esc.fsm === 'escorting', 'old restored host becomes an escort');
  run(hostSt, 300);
  assert.deepEq(JSON.parse(JSON.stringify(ms)), ms, 'migrated state stays JSON-clean');
});

test('T41 save payload: JSON-clean state, saveConnector round trip, deterministic after load', () => {
  const { A, ctx } = loadEngine();
  noSpawns(A);
  const { h, ids, send } = mkHost(A, 'save', 1);
  const id = ids[0];
  run(h, 120);
  A.base.inventory.add(player(h, id).inv, 'wood', 4);
  const state = h.getState();
  assert.deepEq(JSON.parse(JSON.stringify(state)), state, 'JSON round trip lossless');
  (function checkPlain(v, p) {
    if (v === null || typeof v === 'string' || typeof v === 'boolean') return;
    if (typeof v === 'number') { assert.ok(Number.isFinite(v), p + ' finite'); return; }
    assert.eq(typeof v, 'object', p);
    for (const k of Object.keys(v)) { assert.ok(v[k] !== undefined, p + '.' + k); checkPlain(v[k], p + '.' + k); }
  })(state.base, '$.base');

  // The connector persists through an injected storage (localStorage in the browser).
  const store = {};
  const storage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'src/connector/saveConnector.js'), 'utf8'), ctx, { filename: 'saveConnector.js' });
  const S = A.connector.save;
  assert.eq(S.KEY, 'antidote2.m3.save');
  const saver = S.create(storage);
  assert.eq(saver.has(), false);
  const res = saver.save(state, { savedAt: '2026-12-17T00:00:00Z' });
  assert.ok(res.ok && res.bytes > 1000, 'saved');
  assert.ok(typeof store['antidote2.m3.save'] === 'string', 'written under antidote2.m3.save');
  const info = saver.info();
  assert.eq(info.seedText, 'save');
  assert.eq(info.tick, state.tick);
  assert.eq(info.survivors, 0);
  const loaded = saver.load();
  assert.ok(loaded.ok, 'loads');
  assert.deepEq(loaded.state, state, 'state identical');
  store['antidote2.m3.save'] = '{"format":"other"}';
  assert.eq(saver.load().ok, false, 'foreign payload refused');
  store['antidote2.m3.save'] = '{nope';
  assert.eq(saver.load().ok, false, 'corrupt payload refused');

  // Same commands after the save point => same world, whether or not the session was reloaded.
  const script = (hh, sendFn, pid) => {
    for (let t = 0; t < 900; t++) {
      if (t % 90 === 0) sendFn(pid, 'input', { mz: 1, turn: 0.2, sprint: t % 180 === 0 });
      if (t === 300) sendFn(pid, 'invMove', { from: 'inv', indexFrom: 0, to: 'inv', indexTo: 5 });
      hh.step();
    }
  };
  script(h, send, id);
  const B = fresh();
  B.dataApi.balance().combat.maxHosts = 0;
  const h2 = B.host.createHost(null, { fromState: loaded.state });
  const seqs = Object.assign({}, loaded.state.cmd.lastSeq);
  const send2 = (pid, type, payload) => h2.submit({ playerId: pid, seq: (seqs[pid] = (seqs[pid] || 0) + 1), type, payload });
  script(h2, send2, id);
  assert.eq(h2.hash(), h.hash(), 'deterministic across save/load');
});

test('T42 perks: field medic, light step, scavenger; overwhelmed rescuer leaves the escort waiting', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids, send } = mkHost(A, 'perks', 2);
  const [id, id2] = ids;
  const st = h.peekState();
  const ev = collect(h);
  const addSurvivor = (perkId) => st.base.survivors.push({
    id: 'sv_t' + st.base.survivors.length, hostId: null, name: 'T', kindWas: 'drifter', trait: 'steady', role: 'scavenger',
    morale: 1, loyalty: 0.5, perkId, x: 0, y: 0, z: 0, yaw: 0, fsm: 'working', postX: 0, postZ: 0, joinedTick: 0, yieldTimer: 0
  });
  // Field Medic: shorter administer.
  addSurvivor('field_medic');
  const sec = A.combat.restore.administerSec(st);
  assert.ok(Math.abs(sec - RS.administerSec * PERKS.perks.field_medic.value) < 1e-9, 'administer x0.85');
  const ho = A.combat.hosts.spawnAt(st, 'drifter', 40, 40, {});
  A.combat.hosts.stun(st, ho, null, false, []);
  place(A, h, id, 40, 41.5, 0);
  send(id, 'administer', { hold: true });
  let n = 0;
  while (ho.fsm !== 'stabilizing' && n < 400) { h.step(); n++; }
  assert.eq(n, Math.round(sec * HZ) + 1, 'completes after ' + Math.round(sec * HZ) + ' ticks (+1 to start)');
  send(id, 'administer', { hold: false });
  // Light Step: quieter sprint.
  addSurvivor('light_step');
  st.combat.noise = [];
  place(A, h, id2, 80, 80, 0);
  send(id2, 'input', { mz: 1, sprint: true });
  run(h, 3);
  const sprint = st.combat.noise.find((x) => x.kind === 'sprint' && x.by === id2);
  assert.ok(sprint && Math.abs(sprint.r - BAL.noise.sprint * PERKS.perks.light_step.value) < 1e-9, 'sprint noise x0.85');
  send(id2, 'input', {});
  // Scavenger: +1 on loot.
  const base = A.base.core.rollLoot(st, 'l:test:0', 'common');
  addSurvivor('scavenger');
  const more = A.base.core.rollLoot(st, 'l:test:0', 'common');
  assert.eq(more[0].qty, base[0].qty + 1, 'scavenger adds one');
  assert.deepEq(A.base.survivors.activePerks(st), ['field_medic', 'light_step', 'scavenger']);
  st.base.survivors = [];

  // Overwhelmed mid-escort: the candidate waits, then follows whoever comes back for it.
  for (let i = 0; i < Math.round(RS.stabilizeSec * HZ) + 2 && ho.fsm === 'stabilizing'; i++) { st.combat.swarm = []; h.step(); }
  st.combat.swarm = [];
  const esc = A.base.survivors.escortOf(st, ho.id);
  assert.ok(esc && esc.fsm === 'escorting', 'escorting');
  player(h, id).hp = 0;
  h.step();
  assert.ok(ofType(ev, 'overwhelmed').length >= 1);
  assert.eq(esc.fsm, 'waiting', 'waits where it stood');
  assert.ok(esc.interrupted);
  const wx = ho.x, wz = ho.z;
  run(h, 120);
  assert.ok(Math.hypot(ho.x - wx, ho.z - wz) < 0.01, 'does not wander');
  place(A, h, id2, ho.x + 3, ho.z, 0);
  h.step();
  assert.eq(esc.fsm, 'escorting', 'resumed');
  assert.eq(esc.rescuerId, id2, 'follows the player who came back');
  assert.ok(ofType(ev, 'escort_resumed').length === 1);
});

test('T43 loot goes into the backpack; M3 commands not leaderOnly; scripted replay deterministic', () => {
  const A = fresh();
  const cs = A.session.commandset;
  for (const t of ['invMove', 'craft']) assert.eq(cs.get(t).leaderOnly, false, t + ' not leaderOnly');
  const { h, ids, send } = mkHost(A, 'loot', 1);
  const id = ids[0];
  const st = h.peekState();
  const ev = collect(h);
  let crate = null;
  for (const key of st.world.loaded) {
    const v = h.getChunk(key);
    if (v.loot.length) { crate = v.loot[0]; break; }
  }
  assert.ok(crate, 'a loot crate nearby');
  place(A, h, id, crate.x, crate.z, 0);
  send(id, 'interact', {});
  h.step();
  const taken = ofType(ev, 'loot_taken')[0];
  assert.ok(taken && Array.isArray(taken.items) && taken.items.length >= 1, 'loot contents listed');
  for (const it of taken.items) assert.eq(A.base.inventory.count(player(h, id).inv, it.itemId), it.qty, it.itemId + ' in the backpack');
  assert.deepEq(taken.items, A.base.core.rollLoot(st, crate.id, crate.table), 'contents are a pure function of seed + crate');

  function script(B) {
    const hh = B.host.createHost('m3-replay');
    const pids = [hh.addPlayer({ name: 'a' }).playerId, hh.addPlayer({ name: 'b' }).playerId];
    const rng = B.rng.createRng(B.rng.hashSeed('m3-script'));
    let s = 0;
    const recipes = Object.keys(RECIPES.recipes);
    for (let t = 0; t < 3000; t++) {
      for (const pid of pids) {
        if (!rng.chance(0.05)) continue;
        const r = rng.next();
        let cmd;
        if (r < 0.4) cmd = { type: 'input', payload: { mx: rng.int(-1, 1), mz: rng.int(-1, 1), sprint: rng.chance(0.3) } };
        else if (r < 0.6) cmd = { type: 'invMove', payload: { from: rng.pick(['inv', 'stash']), indexFrom: rng.int(0, 23), to: rng.pick(['inv', 'stash']), indexTo: rng.int(-1, 23) } };
        else if (r < 0.75) cmd = { type: 'craft', payload: { recipeId: rng.pick(recipes) } };
        else if (r < 0.9) cmd = { type: 'interact', payload: {} };
        else cmd = { type: 'fire', payload: {} };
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
  for (const p of fin.players.slots) if (p) assert.eq(A.base.inventory.validate(p.inv), null, 'backpack valid');
  assert.eq(A.base.inventory.validate(fin.base.stash), null, 'stash valid');
});
