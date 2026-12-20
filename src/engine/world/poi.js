/* ANTIDOTE engine: POI buildings (M4). F next to a shack / watchtower / depot searches its interior
   once: 1-3 rolls (per kind) from the common/rare loot tables go into the backpack. Contents come
   from the INTERIOR stream of the POI's chunk, so they are a pure function of seed + POI. Looted POIs
   are recorded in chunkState[key].poiLooted (created on first loot) and survive unload and saves. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};
  A.world = A.world || {};

  function P() { return A.dataApi.balance().poi; }

  function isLooted(state, key, id) {
    var e = state.world.chunkState[key];
    return !!(e && e.poiLooted && e.poiLooted.indexOf(id) >= 0);
  }

  function markLooted(state, key, id) {
    var cs = state.world.chunkState;
    if (!cs[key]) cs[key] = { taken: [], cured: [] };
    if (!cs[key].poiLooted) cs[key].poiLooted = [];
    if (cs[key].poiLooted.indexOf(id) >= 0) return false;
    cs[key].poiLooted.push(id);
    return true;
  }

  function pickRow(rows, r) {
    var total = 0, i;
    for (i = 0; i < rows.length; i++) total += rows[i].weight;
    var x = r * total;
    for (i = 0; i < rows.length; i++) {
      x -= rows[i].weight;
      if (x < 0) return rows[i];
    }
    return rows[rows.length - 1];
  }

  // Deterministic interior of one POI: [{itemId, qty}].
  function rollInterior(state, key, poi) {
    var c = P();
    var pc = A.ids.parseChunkKey(key);
    var rng = A.rng.chunkRng(state.worldSeed, pc.cx, pc.cz, 'INTERIOR');
    var range = c.rolls[poi.kind] || [1, 1];
    var n = rng.int(range[0], range[1]);
    var out = [];
    for (var r = 0; r < n; r++) {
      var table = rng.next() < (c.rareChance[poi.kind] || 0) ? 'rare' : 'common';
      var row = pickRow(A.dataApi.lootTable(table), rng.next());
      var qty = row.min + Math.floor(rng.next() * (row.max - row.min + 1));
      var found = null;
      for (var k = 0; k < out.length; k++) if (out[k].itemId === row.item) found = out[k];
      if (found) found.qty += qty;
      else out.push({ itemId: row.item, qty: qty });
    }
    var bonus = Math.round(A.base.survivors.perkBonus(state, 'loot_roll_bonus'));
    if (bonus > 0 && out.length) out[0].qty += bonus;
    return out;
  }

  function applyPlayerLootBonus(state, p, items) {
    if (!A.rpg || !items.length) return items;
    var extra = A.rpg.bonuses(state, p.id).lootBonus || 0;
    if (extra > 0) items[0].qty += extra;
    return items;
  }

  // Nearest POI whose footprint is within interactRange of the player (3x3 chunks around them).
  function nearest(state, p) {
    var cc = A.world.chunks.chunkCoordsAt(p.x, p.z);
    var range = P().interactRange;
    var dims = A.dataApi.balance().collision.poi;
    var best = null;
    for (var dz = -1; dz <= 1; dz++) {
      for (var dx = -1; dx <= 1; dx++) {
        var key = A.ids.chunkKey(cc.cx + dx, cc.cz + dz);
        var spec = A.world.chunks.getSpec(state, key);
        for (var i = 0; i < spec.pois.length; i++) {
          var poi = spec.pois[i];
          var d = dims[poi.kind];
          var box = { shape: 'box', x: poi.x, z: poi.z, hx: d.w / 2, hz: d.d / 2, rot: poi.rot };
          var pen = A.world.collision.penetration(box, p.x, p.z, range);
          if (!pen) continue;
          var gap = range - pen.depth;
          if (!best || gap < best.gap) best = { key: key, poi: poi, gap: gap };
        }
      }
    }
    return best;
  }

  // null when no POI is in reach (the caller tries other interactions).
  function interact(state, p) {
    if (p.mode !== 'field') return null;
    var near = nearest(state, p);
    if (!near) return null;
    if (isLooted(state, near.key, near.poi.id)) return { ok: false, reason: 'already_looted' };
    A.base.core.equipPlayer(p);
    if (A.rpg) A.rpg.ensurePack(state, p);
    var items = applyPlayerLootBonus(state, p, rollInterior(state, near.key, near.poi));
    var lost = 0;
    for (var k = 0; k < items.length; k++) lost += A.base.inventory.add(p.inv, items[k].itemId, items[k].qty);
    markLooted(state, near.key, near.poi.id);
    return {
      ok: true,
      events: [{ type: 'poi_looted', playerId: p.id, chunk: near.key, id: near.poi.id, kind: near.poi.kind, items: items, lost: lost }]
    };
  }

  A.world.poi = {
    isLooted: isLooted,
    markLooted: markLooted,
    rollInterior: rollInterior,
    nearest: nearest,
    interact: interact
  };
})(globalThis);
