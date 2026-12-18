/* ANTIDOTE engine: base tick glue (M3). Owns state.base (HQ, stash, stockpile, escorts, survivors),
   the player's backpack, loot pickup into the backpack and the M2 -> M3 save migration.
   Runs from host.tick after combat.step (reads this tick's combat events), before streaming. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};
  A.base = A.base || {};

  var SAVE_VERSION = 1;

  function B() { return A.dataApi.balance().base; }
  function I() { return A.base.inventory; }

  function createState(state) {
    var b = B();
    var stash = I().createGrid(b.stashW, b.stashH);
    for (var i = 0; i < b.startStash.length; i++) I().add(stash, b.startStash[i].item, b.startStash[i].qty);
    return {
      hq: A.base.outpost.createHq(state),
      stash: stash,
      stockpile: JSON.parse(JSON.stringify(b.startStockpile)),
      escorts: [],
      survivors: [],
      stats: { joined: 0, left: 0 }
    };
  }

  function equipPlayer(p) {
    var b = B();
    if (!p.inv) p.inv = I().createGrid(b.packW, b.packH);
    if (typeof p.nearStash !== 'boolean') p.nearStash = false;
    if (typeof p.nearWorkshop !== 'boolean') p.nearWorkshop = false;
    return p;
  }

  // M2 saves (no base, no backpack, no meta) gain an HQ with its starting stash and empty packs.
  // M5: HQ gains core hp; raid state is created; defense solids resync.
  // M6: survivor orders fields + alerts + tacticalPause.
  // M7: RPG migrate runs from host after this.
  function migrate(state) {
    if (!state.base) state.base = createState(state);
    if (!state.meta) state.meta = { saveVersion: SAVE_VERSION };
    if (state.base.hq && typeof state.base.hq.hp !== 'number') {
      var hp = A.dataApi.balance().defense.hqHp;
      state.base.hq.hp = hp;
      state.base.hq.maxHp = hp;
    }
    if (!state.raid) state.raid = A.base.raid.createState();
    if (A.world.defense) A.world.defense.migrate(state);
    if (A.base.orders) A.base.orders.migrate(state);
    var ps = A.session.players.list(state);
    for (var i = 0; i < ps.length; i++) equipPlayer(ps[i]);
  }

  // ---- loot -> backpack ---------------------------------------------------------------------------

  function lootRow(rows, r) {
    var total = 0, i;
    for (i = 0; i < rows.length; i++) total += rows[i].weight;
    var x = r * total;
    for (i = 0; i < rows.length; i++) {
      x -= rows[i].weight;
      if (x < 0) return rows[i];
    }
    return rows[rows.length - 1];
  }

  // Deterministic contents of one loot crate: lootRolls rows from its table, keyed by seed + loot id.
  function rollLoot(state, lootId, table) {
    var rows = A.dataApi.lootTable(table) || A.dataApi.lootTable('common');
    var roll = A.combat.core.roll;
    var out = [];
    for (var r = 0; r < B().lootRolls; r++) {
      var key = state.worldSeed + '|' + lootId + '|loot|' + r;
      var row = lootRow(rows, roll(key + 'i'));
      var qty = row.min + Math.floor(roll(key + 'q') * (row.max - row.min + 1));
      var found = null;
      for (var k = 0; k < out.length; k++) if (out[k].itemId === row.item) found = out[k];
      if (found) found.qty += qty;
      else out.push({ itemId: row.item, qty: qty });
    }
    var bonus = Math.round(A.base.survivors.perkBonus(state, 'loot_roll_bonus'));
    if (bonus > 0 && out.length) out[0].qty += bonus;
    return out;
  }

  function lootTableOf(state, chunkKey, lootId) {
    var spec = A.world.chunks.getSpec(state, chunkKey);
    for (var i = 0; i < spec.loot.length; i++) if (spec.loot[i].id === lootId) return spec.loot[i].table;
    return 'common';
  }

  // Called with the events of a successful `interact`: loot goes into the taker's backpack.
  // The loot_taken event is annotated with {items, lost} (what did not fit is left behind).
  function onInteract(state, events) {
    for (var i = 0; i < events.length; i++) {
      var e = events[i];
      if (e.type !== 'loot_taken') continue;
      var p = A.session.players.byId(state, e.playerId);
      if (!p) continue;
      equipPlayer(p);
      if (A.rpg) A.rpg.ensurePack(state, p);
      var items = rollLoot(state, e.id, lootTableOf(state, e.chunk, e.id));
      var lootBonus = A.rpg ? (A.rpg.bonuses(state, p.id).lootBonus || 0) : 0;
      if (lootBonus > 0 && items.length) items[0].qty += lootBonus;
      var lost = 0;
      for (var k = 0; k < items.length; k++) lost += I().add(p.inv, items[k].itemId, items[k].qty);
      e.items = items;
      e.lost = lost;
    }
  }

  // ---- tick ---------------------------------------------------------------------------------------

  function step(state, dt, prior) {
    if (!state.base || !state.meta) migrate(state);
    var ev = [];
    var ps = A.session.players.list(state);
    for (var i = 0; i < ps.length; i++) {
      equipPlayer(ps[i]);
      A.base.outpost.refreshPlayer(state, ps[i]);
    }
    A.base.survivors.onEvents(state, prior || [], ev);
    A.base.survivors.stepEscorts(state, dt, ev);
    A.base.survivors.stepSurvivors(state, dt, ev);
    return ev;
  }

  A.base.core = {
    SAVE_VERSION: SAVE_VERSION,
    createState: createState,
    equipPlayer: equipPlayer,
    migrate: migrate,
    rollLoot: rollLoot,
    onInteract: onInteract,
    step: step
  };
})(globalThis);
