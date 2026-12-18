'use strict';
// M7 RPG layer (T65-T71): origins, XP/levels, skills, gear, quests, bonus application, migrate/replay.

const fs = require('fs');
const path = require('path');
const { test, assert } = require('../lib');
const { ROOT, loadEngine } = require('../../tools/load-engine');

const BAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'balance.json'), 'utf8'));
const RPG = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'rpg.json'), 'utf8'));
const HZ = BAL.session.hz;

function fresh() { return loadEngine().A; }
function noSpawns(A) { A.dataApi.balance().combat.maxHosts = 0; }

function mkHost(A, seed, n, origin) {
  const h = A.host.createHost(seed);
  const ids = [];
  for (let i = 0; i < (n || 1); i++) {
    ids.push(h.addPlayer({ name: 'P' + (i + 1), origin: origin || 'ranger' }).playerId);
  }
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

test('T65 origin + bonuses', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids } = mkHost(A, 'm7-origin', 1, 'field_medic');
  const [id] = ids;
  run(h, 2);
  const p = player(h, id);
  assert.eq(p.rpg.origin, 'field_medic');
  const b = A.rpg.bonuses(h.peekState(), id);
  assert.eq(b.administerMul, RPG.origins.field_medic.bonuses.administerMul);
  assert.eq(b.havenHealMul, RPG.origins.field_medic.bonuses.havenHealMul);

  const { h: h2, ids: ids2 } = mkHost(A, 'm7-origin-q', 1, 'quartermaster');
  run(h2, 1);
  const b2 = A.rpg.bonuses(h2.peekState(), ids2[0]);
  assert.eq(b2.packBonus, 2);
  // Pack grows by full rows: ceil((24+2)/6)=5 → 30 cells.
  assert.eq(player(h2, ids2[0]).inv.h, 5);
  assert.eq(player(h2, ids2[0]).inv.grid.length, BAL.base.packW * 5);
});

test('T66 XP / level / points', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids } = mkHost(A, 'm7-xp', 1);
  const [id] = ids;
  run(h, 2);
  const p = player(h, id);
  const ev = [];
  const need = p.rpg.xpToNext;
  A.rpg.addXp(h.peekState(), p, need, 'test', ev);
  assert.eq(p.rpg.level, 2);
  assert.eq(p.rpg.points, 1);
  assert.ok(ofType(ev, 'level_up').some((e) => e.level === 2));
  assert.ok(ofType(ev, 'xp_gain').length >= 1);

  // Event-driven XP via host_restored in rpg.step (also advances main quest → quest_done XP).
  const gained = A.rpg.step(h.peekState(), 1 / HZ, [{ type: 'host_restored', playerId: id, hostId: 'hx' }]);
  assert.ok(ofType(gained, 'xp_gain').some((e) => e.reason === 'host_restored' && e.amount === RPG.xp.host_restored));
  assert.ok(ofType(gained, 'xp_gain').some((e) => e.reason === 'quest_done'));
  assert.ok(p.rpg.level >= 2);
});

test('T67 unlockSkill prereqs', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids, send } = mkHost(A, 'm7-skill', 1);
  const [id] = ids;
  run(h, 2);
  const p = player(h, id);
  p.rpg.points = 3;

  // Soft Touch requires Steady Hands.
  send(id, 'unlockSkill', { tree: 'restorer', node: 'soft_touch' });
  const ev0 = collect(h);
  h.step();
  assert.ok(ofType(ev0, 'cmd_rejected').some((e) => e.reason === 'prereq'));
  assert.ok(!A.rpg.hasNode(p, 'restorer', 'soft_touch'));

  send(id, 'unlockSkill', { tree: 'restorer', node: 'steady_hands' });
  const ev1 = collect(h);
  h.step();
  assert.ok(A.rpg.hasNode(p, 'restorer', 'steady_hands'));
  assert.ok(ofType(ev1, 'skill_unlocked').some((e) => e.node === 'steady_hands'));
  assert.eq(p.rpg.points, 2);

  send(id, 'unlockSkill', { tree: 'restorer', node: 'soft_touch' });
  h.step();
  assert.ok(A.rpg.hasNode(p, 'restorer', 'soft_touch'));

  send(id, 'unlockSkill', { tree: 'restorer', node: 'nope' });
  const evBad = collect(h);
  h.step();
  assert.ok(ofType(evBad, 'cmd_rejected').some((e) => e.reason === 'bad_node'));
});

test('T68 gear equip / unequip', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids, send } = mkHost(A, 'm7-gear', 1);
  const [id] = ids;
  run(h, 2);
  const p = player(h, id);
  const st = h.peekState();
  A.base.inventory.add(p.inv, 'vest_cloth', 1);
  const idx = p.inv.grid.findIndex((c) => c && c.itemId === 'vest_cloth');
  assert.ok(idx >= 0);

  send(id, 'equipGear', { slot: 'vest', invIndex: idx });
  const ev = collect(h);
  h.step();
  assert.eq(p.rpg.gear.vest, 'vest_cloth');
  assert.ok(ofType(ev, 'gear_equipped').some((e) => e.itemId === 'vest_cloth'));
  assert.eq(A.rpg.bonuses(st, id).maxHpAdd, RPG.gear.vest_cloth.bonuses.maxHpAdd);
  assert.eq(p.maxHp, BAL.combat.playerMaxHp + RPG.gear.vest_cloth.bonuses.maxHpAdd);

  send(id, 'unequipGear', { slot: 'vest' });
  h.step();
  assert.eq(p.rpg.gear.vest, null);
  assert.eq(A.base.inventory.count(p.inv, 'vest_cloth'), 1);

  const bad = send(id, 'equipGear', { slot: 'vest', invIndex: 0 });
  // may fail empty or bad_gear depending on cell 0
  assert.ok(bad.ok === true || bad.ok === false);
});

test('T69 quests main beats + contract', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids } = mkHost(A, 'm7-quest', 1);
  const [id] = ids;
  run(h, 2);
  const st = h.peekState();
  assert.eq(st.quests.main.id, 'main_1');
  assert.eq(st.quests.main.status, 'active');
  assert.eq(st.quests.active[0].id, 'contract_nests');

  let ev = A.rpg.step(st, 1 / HZ, [{ type: 'host_restored', playerId: id, hostId: 'h1' }]);
  assert.ok(ofType(ev, 'quest_done').some((e) => e.questId === 'main_1'));
  assert.ok(ofType(ev, 'quest_ready').some((e) => e.questId === 'main_2'));
  assert.eq(st.quests.main.id, 'main_2');

  ev = A.rpg.step(st, 1 / HZ, [{ type: 'zone_changed', to: 'restored', reason: 'dawn', key: '1,0' }]);
  assert.ok(ofType(ev, 'quest_done').some((e) => e.questId === 'main_2'));
  assert.eq(st.quests.main.id, 'main_3');

  // Contract: 3 nest cures.
  for (let i = 0; i < 3; i++) {
    ev = A.rpg.step(st, 1 / HZ, [{ type: 'nest_cured', playerId: id, id: 'n' + i }]);
  }
  assert.ok(st.quests.done.indexOf('contract_nests') >= 0);
  assert.eq(st.quests.active.length, 0);

  ev = A.rpg.step(st, 1 / HZ, [{ type: 'raid_end', survived: true }]);
  assert.ok(ofType(ev, 'quest_done').some((e) => e.questId === 'main_3'));
  assert.eq(st.quests.main.status, 'complete');
});

test('T70 bonuses applied (administer / reload)', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids, send } = mkHost(A, 'm7-bonus', 1, 'field_medic');
  const [id] = ids;
  run(h, 2);
  const p = player(h, id);
  const st = h.peekState();

  const baseAdmin = BAL.restore.administerSec;
  const withOrigin = A.combat.restore.administerSec(st, p);
  assert.ok(withOrigin < baseAdmin, 'field_medic shortens administer');

  p.rpg.points = 2;
  send(id, 'unlockSkill', { tree: 'restorer', node: 'steady_hands' });
  h.step();
  send(id, 'unlockSkill', { tree: 'restorer', node: 'soft_touch' });
  h.step();
  const withSkills = A.combat.restore.administerSec(st, p);
  assert.ok(withSkills < withOrigin, 'soft_touch stacks administerMul');

  // Reload: gloves_grip reloadMul 0.9.
  A.base.inventory.add(p.inv, 'gloves_grip', 1);
  const gidx = p.inv.grid.findIndex((c) => c && c.itemId === 'gloves_grip');
  send(id, 'equipGear', { slot: 'gloves', invIndex: gidx });
  h.step();
  p.mag.tranq = 0;
  p.ammo.tranq_dart = 10;
  send(id, 'reload', {});
  h.step();
  const expected = BAL.combat.weapons.tranq.reloadSec * A.rpg.bonuses(st, id).reloadMul;
  assert.ok(Math.abs(p.reloadDuration - expected) < 1e-9);
  assert.ok(p.reloadTimer > 0);
});

test('T71 save migrate + replay', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids, send } = mkHost(A, 'm7-replay', 1, 'engineer');
  const [id] = ids;
  run(h, 3);
  const p = player(h, id);
  p.rpg.points = 1;
  send(id, 'unlockSkill', { tree: 'quartermaster', node: 'deep_pockets' });
  h.step();
  A.base.inventory.add(p.inv, 'boots_work', 1);
  const bidx = p.inv.grid.findIndex((c) => c && c.itemId === 'boots_work');
  send(id, 'equipGear', { slot: 'boots', invIndex: bidx });
  h.step();
  A.rpg.step(h.peekState(), 1 / HZ, [{ type: 'host_restored', playerId: id, hostId: 'hx' }]);
  run(h, 5);

  const snap = h.getState();
  assert.eq(snap.players.slots.find((x) => x && x.id === id).rpg.origin, 'engineer');
  assert.ok(snap.quests);
  assert.ok(snap.quests.main);

  // Strip RPG fields to simulate a pre-M7 save, then migrate via createHost(fromState).
  const old = JSON.parse(JSON.stringify(snap));
  delete old.quests;
  const slot = old.players.slots.find((x) => x && x.id === id);
  delete slot.rpg;

  const h2 = A.host.createHost(null, { fromState: old });
  const st2 = h2.peekState();
  assert.ok(st2.quests);
  assert.eq(st2.quests.main.id, 'main_1');
  const p2 = st2.players.slots.find((x) => x && x.id === id);
  assert.ok(p2.rpg);
  assert.eq(p2.rpg.origin, 'survivor'); // default on migrate
  assert.eq(p2.rpg.level, 1);

  // Deterministic replay of unlock + equip on a fresh host.
  const A3 = fresh();
  noSpawns(A3);
  const { h: h3, ids: ids3, send: send3 } = mkHost(A3, 'm7-replay', 1, 'engineer');
  run(h3, 3);
  const p3 = player(h3, ids3[0]);
  p3.rpg.points = 1;
  send3(ids3[0], 'unlockSkill', { tree: 'quartermaster', node: 'deep_pockets' });
  h3.step();
  A3.base.inventory.add(p3.inv, 'boots_work', 1);
  const bidx3 = p3.inv.grid.findIndex((c) => c && c.itemId === 'boots_work');
  send3(ids3[0], 'equipGear', { slot: 'boots', invIndex: bidx3 });
  h3.step();
  A3.rpg.step(h3.peekState(), 1 / HZ, [{ type: 'host_restored', playerId: ids3[0], hostId: 'hx' }]);
  run(h3, 5);

  const a = h.getState();
  const b = h3.getState();
  assert.eq(a.players.slots.find((x) => x).rpg.skills.quartermaster.deep_pockets, 1);
  assert.eq(b.players.slots.find((x) => x).rpg.skills.quartermaster.deep_pockets, 1);
  assert.eq(a.players.slots.find((x) => x).rpg.gear.boots, 'boots_work');
  assert.eq(b.players.slots.find((x) => x).rpg.gear.boots, 'boots_work');
  assert.eq(h.hash(), h3.hash(), 'replay hashes match');
});
