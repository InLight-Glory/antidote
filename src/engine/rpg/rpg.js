/* ANTIDOTE engine: RPG layer (M7). Origins, XP/levels, skill trees, gear slots, quests.
   Bonuses are pure lookups consumed by combat/craft/appeal. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  function R() { return A.dataApi.rpg(); }

  function xpToNext(level) {
    var r = R();
    var xp = r.baseXpToNext;
    for (var i = 1; i < level; i++) xp = Math.round(xp * r.xpScale);
    return xp;
  }

  function emptySkills() {
    return { restorer: {}, warden: {}, quartermaster: {}, commander: {} };
  }

  function emptyGear() {
    var g = {};
    var slots = R().gearSlots;
    for (var i = 0; i < slots.length; i++) g[slots[i]] = null;
    return g;
  }

  function createRpg(origin) {
    var r = R();
    // Unspecified / migrate default is survivor (neutral). Title pick passes an explicit origin.
    var o = origin && r.origins[origin] ? origin : 'survivor';
    return {
      origin: o,
      level: 1,
      xp: 0,
      xpToNext: xpToNext(1),
      points: 0,
      skills: emptySkills(),
      gear: emptyGear()
    };
  }

  function createQuests() {
    var main = R().quests.main[0];
    var c = R().quests.contract;
    return {
      main: { beat: 0, id: main.id, status: 'active', progress: 0, need: main.need },
      active: [{ id: c.id, name: c.name, desc: c.desc, when: c.when, progress: 0, need: c.need, kind: 'contract' }],
      done: []
    };
  }

  function migratePlayer(p) {
    if (!p.rpg) p.rpg = createRpg('survivor');
    if (!p.rpg.skills) p.rpg.skills = emptySkills();
    if (!p.rpg.gear) p.rpg.gear = emptyGear();
    if (typeof p.rpg.points !== 'number') p.rpg.points = 0;
    if (typeof p.rpg.level !== 'number') p.rpg.level = 1;
    if (typeof p.rpg.xp !== 'number') p.rpg.xp = 0;
    if (typeof p.rpg.xpToNext !== 'number') p.rpg.xpToNext = xpToNext(p.rpg.level);
    var slots = R().gearSlots;
    for (var i = 0; i < slots.length; i++) {
      if (!Object.prototype.hasOwnProperty.call(p.rpg.gear, slots[i])) p.rpg.gear[slots[i]] = null;
    }
  }

  function migrate(state) {
    if (!state.quests) state.quests = createQuests();
    var ps = A.session.players.list(state);
    for (var i = 0; i < ps.length; i++) {
      migratePlayer(ps[i]);
      applyMaxHp(ps[i], state);
      ensurePack(state, ps[i]);
    }
  }

  function nodeDef(tree, nodeId) {
    var t = R().trees[tree];
    if (!t) return null;
    for (var i = 0; i < t.nodes.length; i++) if (t.nodes[i].id === nodeId) return t.nodes[i];
    return null;
  }

  function hasNode(p, tree, nodeId) {
    return !!(p.rpg && p.rpg.skills[tree] && p.rpg.skills[tree][nodeId]);
  }

  // Merge origin + skills + gear into one bonus object (*Mul multiply, else add).
  function bonuses(state, playerId) {
    var p = A.session.players.byId(state, playerId);
    var out = {
      administerMul: 1, reloadMul: 1, havenHealMul: 1, sprintNoiseMul: 1, rangeMul: 1,
      craftCostMul: 1, wallHpMul: 1, batonDmgMul: 1,
      packBonus: 0, lootBonus: 0, maxHpAdd: 0, appealBonus: 0, rallyMorale: 0, escortResumeAdd: 0
    };
    if (!p || !p.rpg) return out;
    function apply(b) {
      if (!b) return;
      for (var k in b) {
        if (k.indexOf('Mul') >= 0) out[k] = (out[k] == null ? 1 : out[k]) * b[k];
        else out[k] = (out[k] || 0) + b[k];
      }
    }
    var origin = R().origins[p.rpg.origin];
    if (origin) apply(origin.bonuses);
    var trees = R().trees;
    for (var tree in trees) {
      var ranks = p.rpg.skills[tree] || {};
      for (var nid in ranks) {
        var n = nodeDef(tree, nid);
        if (n) apply(n.bonuses);
      }
    }
    var gear = p.rpg.gear || {};
    for (var slot in gear) {
      var gid = gear[slot];
      if (gid && R().gear[gid]) apply(R().gear[gid].bonuses);
    }
    return out;
  }

  function applyMaxHp(p, state) {
    var b = bonuses(state, p.id);
    var base = A.dataApi.balance().combat.playerMaxHp;
    var want = base + (b.maxHpAdd || 0);
    if (typeof p.maxHp !== 'number') p.maxHp = want;
    if (typeof p.hp !== 'number') p.hp = want;
    var ratio = p.maxHp > 0 ? p.hp / p.maxHp : 1;
    p.maxHp = want;
    p.hp = Math.min(want, Math.max(0, Math.round(want * ratio)));
  }

  // Grow the backpack when packBonus increases (never shrink while items remain).
  function ensurePack(state, p) {
    if (!A.base || !A.base.core) return;
    A.base.core.equipPlayer(p);
    var bal = A.dataApi.balance().base;
    var bonus = bonuses(state, p.id).packBonus || 0;
    var cells = bal.packW * bal.packH + Math.max(0, bonus);
    var h = Math.ceil(cells / bal.packW);
    if (p.inv.w !== bal.packW) return;
    if (p.inv.h >= h && p.inv.grid.length >= bal.packW * h) return;
    while (p.inv.grid.length < bal.packW * h) p.inv.grid.push(null);
    p.inv.h = h;
  }

  function addXp(state, p, amount, reason, events) {
    if (!p.rpg || !(amount > 0)) return;
    var mul = (state.meta && state.meta.hardcore) ? (A.dataApi.balance().difficulty.hardcoreXpMul || 1.25) : 1;
    amount = Math.round(amount * mul);
    if (!(amount > 0)) return;
    var r = R();
    p.rpg.xp += amount;
    events.push({ type: 'xp_gain', playerId: p.id, amount: amount, reason: reason, xp: p.rpg.xp });
    while (p.rpg.level < r.levelCap && p.rpg.xp >= p.rpg.xpToNext) {
      p.rpg.xp -= p.rpg.xpToNext;
      p.rpg.level++;
      p.rpg.points++;
      p.rpg.xpToNext = xpToNext(p.rpg.level);
      applyMaxHp(p, state);
      events.push({ type: 'level_up', playerId: p.id, level: p.rpg.level, points: p.rpg.points });
    }
  }

  function unlockSkill(state, p, tree, nodeId) {
    migratePlayer(p);
    if (!R().trees[tree]) return { ok: false, reason: 'bad_tree' };
    var node = nodeDef(tree, nodeId);
    if (!node) return { ok: false, reason: 'bad_node' };
    if (hasNode(p, tree, nodeId)) return { ok: false, reason: 'already_unlocked' };
    if (node.req && !hasNode(p, tree, node.req)) return { ok: false, reason: 'prereq' };
    var cost = node.cost || 1;
    if (p.rpg.points < cost) return { ok: false, reason: 'no_points' };
    p.rpg.points -= cost;
    if (!p.rpg.skills[tree]) p.rpg.skills[tree] = {};
    p.rpg.skills[tree][nodeId] = 1;
    applyMaxHp(p, state);
    ensurePack(state, p);
    return { ok: true, events: [{ type: 'skill_unlocked', playerId: p.id, tree: tree, node: nodeId, points: p.rpg.points }] };
  }

  function equipGear(state, p, slot, invIndex) {
    migratePlayer(p);
    ensurePack(state, p);
    if (R().gearSlots.indexOf(slot) < 0) return { ok: false, reason: 'bad_slot' };
    if (!(invIndex >= 0 && invIndex < p.inv.grid.length)) return { ok: false, reason: 'bad_slot' };
    var cell = p.inv.grid[invIndex];
    if (!cell) return { ok: false, reason: 'empty_slot' };
    var itemId = cell.itemId;
    var def = R().gear[itemId];
    if (!def || def.slot !== slot) return { ok: false, reason: 'bad_gear' };
    var prev = p.rpg.gear[slot];
    cell.qty--;
    if (cell.qty <= 0) p.inv.grid[invIndex] = null;
    if (prev) {
      var left = A.base.inventory.add(p.inv, prev, 1);
      if (left) {
        if (!p.inv.grid[invIndex]) p.inv.grid[invIndex] = { itemId: itemId, qty: 1 };
        else if (p.inv.grid[invIndex].itemId === itemId) p.inv.grid[invIndex].qty++;
        else A.base.inventory.add(p.inv, itemId, 1);
        return { ok: false, reason: 'no_space' };
      }
    }
    p.rpg.gear[slot] = itemId;
    applyMaxHp(p, state);
    ensurePack(state, p);
    return { ok: true, events: [{ type: 'gear_equipped', playerId: p.id, slot: slot, itemId: itemId }] };
  }

  function unequipGear(state, p, slot) {
    migratePlayer(p);
    ensurePack(state, p);
    if (R().gearSlots.indexOf(slot) < 0) return { ok: false, reason: 'bad_slot' };
    var id = p.rpg.gear[slot];
    if (!id) return { ok: false, reason: 'empty_slot' };
    var left = A.base.inventory.add(p.inv, id, 1);
    if (left) return { ok: false, reason: 'no_space' };
    p.rpg.gear[slot] = null;
    applyMaxHp(p, state);
    ensurePack(state, p);
    return { ok: true, events: [{ type: 'gear_unequipped', playerId: p.id, slot: slot, itemId: id }] };
  }

  function advanceMain(state, events) {
    var q = state.quests.main;
    var beats = R().quests.main;
    if (q.status !== 'active') return;
    if (q.progress < q.need) return;
    events.push({ type: 'quest_done', questId: q.id, kind: 'main', beat: q.beat });
    state.quests.done.push(q.id);
    var ps = A.session.players.list(state);
    for (var i = 0; i < ps.length; i++) addXp(state, ps[i], R().xp.quest_done, 'quest_done', events);
    var next = q.beat + 1;
    if (next >= beats.length) {
      q.status = 'complete';
      q.progress = q.need;
      return;
    }
    var b = beats[next];
    state.quests.main = { beat: next, id: b.id, status: 'active', progress: 0, need: b.need };
    events.push({ type: 'quest_ready', questId: b.id, kind: 'main', name: b.name, desc: b.desc });
  }

  function onQuestEvent(state, when, events) {
    var main = state.quests.main;
    var beats = R().quests.main;
    if (main.status === 'active') {
      var cur = beats[main.beat];
      if (cur && cur.when === when) {
        main.progress++;
        events.push({ type: 'quest_progress', questId: main.id, progress: main.progress, need: main.need });
        advanceMain(state, events);
      }
    }
    var active = state.quests.active;
    for (var i = 0; i < active.length; i++) {
      var c = active[i];
      if (c.when !== when || c.status === 'done') continue;
      c.progress++;
      events.push({ type: 'quest_progress', questId: c.id, progress: c.progress, need: c.need });
      if (c.progress >= c.need) {
        c.status = 'done';
        state.quests.done.push(c.id);
        events.push({ type: 'quest_done', questId: c.id, kind: c.kind || 'contract' });
        var ps = A.session.players.list(state);
        for (var j = 0; j < ps.length; j++) addXp(state, ps[j], R().xp.quest_done, 'quest_done', events);
      }
    }
    state.quests.active = active.filter(function (x) { return x.status !== 'done'; });
  }

  function grantXpFromEvent(state, e, events) {
    var table = R().xp;
    var p = null;
    var i;
    if (e.type === 'host_restored' && e.playerId) {
      p = A.session.players.byId(state, e.playerId);
      if (p) addXp(state, p, table.host_restored, e.type, events);
      onQuestEvent(state, 'host_restored', events);
    } else if (e.type === 'nest_cured' && e.playerId) {
      p = A.session.players.byId(state, e.playerId);
      if (p) addXp(state, p, table.nest_cured, e.type, events);
      onQuestEvent(state, 'nest_cured', events);
    } else if (e.type === 'swarm_killed' && e.playerId) {
      p = A.session.players.byId(state, e.playerId);
      if (p) addXp(state, p, table.swarm_killed, e.type, events);
    } else if (e.type === 'survivor_joined' && e.playerId) {
      p = A.session.players.byId(state, e.playerId);
      if (p) addXp(state, p, table.survivor_joined, e.type, events);
    } else if (e.type === 'zone_changed' && e.to === 'restored' && e.reason !== 'survivors') {
      var ps = A.session.players.list(state);
      for (i = 0; i < ps.length; i++) addXp(state, ps[i], table.zone_restored, 'zone_restored', events);
      onQuestEvent(state, 'zone_restored', events);
    } else if (e.type === 'raid_end' && e.survived) {
      var ps2 = A.session.players.list(state);
      for (i = 0; i < ps2.length; i++) addXp(state, ps2[i], table.raid_survived, 'raid_survived', events);
      onQuestEvent(state, 'raid_end_survived', events);
    } else if (e.type === 'boss_killed') {
      var amount = table.boss_killed || (A.dataApi.balance().hive && A.dataApi.balance().hive.bossXp) || 120;
      if (e.playerId) {
        p = A.session.players.byId(state, e.playerId);
        if (p) addXp(state, p, amount, 'boss_killed', events);
      } else {
        var ps3 = A.session.players.list(state);
        for (i = 0; i < ps3.length; i++) addXp(state, ps3[i], amount, 'boss_killed', events);
      }
    }
  }

  function step(state, dt, prior) {
    var events = [];
    if (!state.quests) state.quests = createQuests();
    var ps = A.session.players.list(state);
    var i;
    for (i = 0; i < ps.length; i++) {
      migratePlayer(ps[i]);
      ensurePack(state, ps[i]);
    }
    for (var k = 0; k < (prior || []).length; k++) grantXpFromEvent(state, prior[k], events);
    // Commander rally: slow morale bump near the player.
    for (i = 0; i < ps.length; i++) {
      var b = bonuses(state, ps[i].id);
      if (!(b.rallyMorale > 0) || !state.base) continue;
      var sv = state.base.survivors || [];
      for (var s = 0; s < sv.length; s++) {
        var d = A.combat.core.dist(ps[i].x, ps[i].z, sv[s].x, sv[s].z);
        if (d <= 16) {
          sv[s].morale = Math.min(1, Math.round((sv[s].morale + b.rallyMorale * dt) * 1000) / 1000);
        }
      }
    }
    return events;
  }

  // Ingredient qty after craftCostMul (cheaper crafts round up, never below 1 when original >= 1).
  function craftNeed(state, p, itemId, baseQty) {
    var mul = bonuses(state, p.id).craftCostMul;
    if (!(mul < 1)) return baseQty;
    return Math.max(1, Math.ceil(baseQty * mul));
  }

  A.rpg = {
    createRpg: createRpg,
    createQuests: createQuests,
    migrate: migrate,
    migratePlayer: migratePlayer,
    bonuses: bonuses,
    applyMaxHp: applyMaxHp,
    ensurePack: ensurePack,
    addXp: addXp,
    unlockSkill: unlockSkill,
    equipGear: equipGear,
    unequipGear: unequipGear,
    xpToNext: xpToNext,
    hasNode: hasNode,
    nodeDef: nodeDef,
    craftNeed: craftNeed,
    step: step
  };
})(globalThis);
