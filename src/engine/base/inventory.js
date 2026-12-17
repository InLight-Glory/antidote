/* ANTIDOTE engine: grid inventories. A grid is { w, h, grid: [cell|null x w*h] } with
   cell = { itemId, qty }, one stack per cell (stack size from items.json). Used for the player's
   6x4 backpack (p.inv) and the HQ stash (state.base.stash).
   The M2 kit (p.ammo / p.items, "belt") stays the live loadout: when the belt runs dry, reloads,
   gadgets and the antidote draw from the backpack. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};
  A.base = A.base || {};

  var CONTAINERS = ['inv', 'stash'];
  var BELT_AMMO = { tranq_dart: true, purge_canister: true };
  var BELT_ITEMS = { flare: true, stim: true, antidote_vial: true };

  function itemDef(id) {
    var items = A.dataApi.items().items;
    return typeof id === 'string' && Object.prototype.hasOwnProperty.call(items, id) ? items[id] : null;
  }

  function stackOf(id) {
    var d = itemDef(id);
    return d ? Math.max(1, d.stack || 1) : 0;
  }

  function createGrid(w, h) {
    var grid = [];
    for (var i = 0; i < w * h; i++) grid.push(null);
    return { w: w, h: h, grid: grid };
  }

  function count(inv, id) {
    if (!inv) return 0;
    var n = 0;
    for (var i = 0; i < inv.grid.length; i++) if (inv.grid[i] && inv.grid[i].itemId === id) n += inv.grid[i].qty;
    return n;
  }

  function totals(inv) {
    var out = {};
    if (!inv) return out;
    for (var i = 0; i < inv.grid.length; i++) {
      var c = inv.grid[i];
      if (c) out[c.itemId] = (out[c.itemId] || 0) + c.qty;
    }
    return out;
  }

  // How many of `id` still fit (topping up stacks, then empty cells).
  function spaceFor(inv, id) {
    var st = stackOf(id);
    if (!inv || !st) return 0;
    var n = 0;
    for (var i = 0; i < inv.grid.length; i++) {
      var c = inv.grid[i];
      if (!c) n += st;
      else if (c.itemId === id) n += Math.max(0, st - c.qty);
    }
    return n;
  }

  // Merges into existing stacks first, then fills empty cells in order. Returns what did not fit.
  function add(inv, id, qty) {
    var st = stackOf(id);
    var left = Math.max(0, Math.floor(qty));
    if (!inv || !st) return left;
    var i, c, take;
    for (i = 0; i < inv.grid.length && left > 0; i++) {
      c = inv.grid[i];
      if (!c || c.itemId !== id || c.qty >= st) continue;
      take = Math.min(st - c.qty, left);
      c.qty += take;
      left -= take;
    }
    for (i = 0; i < inv.grid.length && left > 0; i++) {
      if (inv.grid[i]) continue;
      take = Math.min(st, left);
      inv.grid[i] = { itemId: id, qty: take };
      left -= take;
    }
    return left;
  }

  // Takes up to `qty` of `id`, last cells first (front stacks stay full). Returns how many were taken.
  function remove(inv, id, qty) {
    var want = Math.max(0, Math.floor(qty));
    if (!inv) return 0;
    var got = 0;
    for (var i = inv.grid.length - 1; i >= 0 && got < want; i--) {
      var c = inv.grid[i];
      if (!c || c.itemId !== id) continue;
      var take = Math.min(c.qty, want - got);
      c.qty -= take;
      got += take;
      if (c.qty <= 0) inv.grid[i] = null;
    }
    return got;
  }

  function fail(reason) { return { ok: false, reason: reason }; }

  // Moves `qty` (default: the whole stack) from src cell i to dst cell j.
  // j < 0: auto-place into dst (merge, then empty cells). Empty target: move/split. Same item: merge up
  // to the stack size, the rest stays. Different item: swap (whole stacks only).
  function move(src, i, dst, j, qty) {
    if (!(i >= 0 && i < src.grid.length)) return fail('bad_slot');
    var cell = src.grid[i];
    if (!cell) return fail('empty_slot');
    var n = qty == null ? cell.qty : Math.min(Math.floor(qty), cell.qty);
    if (!(n > 0)) return fail('bad_payload');
    var id = cell.itemId;
    var st = stackOf(id);
    var moved;
    if (j < 0) {
      if (src === dst) return fail('bad_slot');
      moved = n - add(dst, id, n);
      if (moved === 0) return fail('no_space');
    } else {
      if (!(j < dst.grid.length)) return fail('bad_slot');
      if (src === dst && i === j) return { ok: true, moved: 0, itemId: id };
      var tgt = dst.grid[j];
      if (!tgt) {
        dst.grid[j] = { itemId: id, qty: n };
        moved = n;
      } else if (tgt.itemId === id) {
        moved = Math.min(n, st - tgt.qty);
        if (moved <= 0) return fail('stack_full');
        tgt.qty += moved;
      } else {
        if (n < cell.qty) return fail('occupied');
        dst.grid[j] = cell;
        src.grid[i] = tgt;
        return { ok: true, moved: n, itemId: id, swapped: true };
      }
    }
    cell.qty -= moved;
    if (cell.qty <= 0) src.grid[i] = null;
    return { ok: true, moved: moved, itemId: id };
  }

  // null when well formed, else a reason.
  function validate(inv) {
    if (!inv || !Array.isArray(inv.grid) || inv.grid.length !== inv.w * inv.h) return 'bad_shape';
    for (var i = 0; i < inv.grid.length; i++) {
      var c = inv.grid[i];
      if (c === null) continue;
      if (!c || !itemDef(c.itemId)) return 'unknown_item';
      if (!(c.qty >= 1 && c.qty <= stackOf(c.itemId) && Math.floor(c.qty) === c.qty)) return 'bad_qty';
    }
    return null;
  }

  // ---- belt (M2 kit) <-> backpack ---------------------------------------------------------------

  function beltCount(p, id) {
    if (BELT_AMMO[id]) return p.ammo ? p.ammo[id] || 0 : 0;
    if (BELT_ITEMS[id]) return p.items ? p.items[id] || 0 : 0;
    return 0;
  }

  function available(p, id) { return beltCount(p, id) + count(p.inv, id); }

  // Moves up to n of `id` from the backpack onto the belt. Returns how many moved.
  function pullToBelt(p, id, n) {
    if (!p.inv || !(n > 0)) return 0;
    var bag = BELT_AMMO[id] ? p.ammo : (BELT_ITEMS[id] ? p.items : null);
    if (!bag) return 0;
    var got = remove(p.inv, id, n);
    bag[id] = (bag[id] || 0) + got;
    return got;
  }

  // Ensures the belt holds at least `need` of `id` when the backpack can cover it.
  function ensureBelt(p, id, need) {
    var short = need - beltCount(p, id);
    if (short > 0) pullToBelt(p, id, short);
    return beltCount(p, id) >= need;
  }

  function container(state, p, name) {
    if (name === 'inv') return p.inv || null;
    if (name === 'stash') return state.base ? state.base.stash : null;
    return null;
  }

  // `invMove` command: {from, indexFrom, to, indexTo (-1 or omitted = auto), qty?}. The stash is only
  // reachable while standing at it.
  function invMove(state, p, pl) {
    var touchesStash = pl.from === 'stash' || pl.to === 'stash';
    if (touchesStash && !A.base.outpost.near(state, p, 'stash')) return fail('not_near_stash');
    var src = container(state, p, pl.from), dst = container(state, p, pl.to);
    if (!src || !dst) return fail('no_container');
    var j = pl.indexTo === undefined ? -1 : pl.indexTo;
    var res = move(src, pl.indexFrom, dst, j, pl.qty);
    if (!res.ok) return res;
    return {
      ok: true,
      events: res.moved > 0 ? [{ type: 'inv_moved', playerId: p.id, from: pl.from, to: pl.to, itemId: res.itemId, qty: res.moved, swapped: !!res.swapped }] : []
    };
  }

  function validateMove(pl) {
    if (CONTAINERS.indexOf(pl.from) < 0 || CONTAINERS.indexOf(pl.to) < 0) return 'bad_payload';
    if (!Number.isInteger(pl.indexFrom) || pl.indexFrom < 0 || pl.indexFrom > 255) return 'bad_payload';
    if (pl.indexTo !== undefined && (!Number.isInteger(pl.indexTo) || pl.indexTo < -1 || pl.indexTo > 255)) return 'bad_payload';
    if (pl.qty !== undefined && (!Number.isInteger(pl.qty) || pl.qty < 1 || pl.qty > 999)) return 'bad_payload';
    return null;
  }

  A.base.inventory = {
    CONTAINERS: CONTAINERS.slice(),
    itemDef: itemDef,
    stackOf: stackOf,
    createGrid: createGrid,
    count: count,
    totals: totals,
    spaceFor: spaceFor,
    add: add,
    remove: remove,
    move: move,
    validate: validate,
    beltCount: beltCount,
    available: available,
    pullToBelt: pullToBelt,
    ensureBelt: ensureBelt,
    container: container,
    invMove: invMove,
    validateMove: validateMove
  };
})(globalThis);
