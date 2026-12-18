/* ANTIDOTE engine: Map building placement (M4). The leader, in Map mode, places buildings that claim
   land: a beacon (starts a zone contest), a stockpile (F deposits backpack resources into the HQ
   stockpile) and an outpost marker (visual claim until M5). Registry: state.world.buildings.
   check() is a pure read used by both the command and the connector's ghost preview. Costs are paid
   from the HQ stockpile first, then the stash (the leader may be anywhere). */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};
  A.world = A.world || {};

  var KINDS = ['beacon', 'stockpile', 'outpost_marker'];
  var CLAIMS_LAND = { beacon: true, outpost_marker: true };

  function BD() { return A.dataApi.balance().buildings; }
  function def(kind) { return BD().kinds[kind] || null; }
  function I() { return A.base.inventory; }

  function byId(state, id) {
    var list = state.world.buildings || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function snap(v) { return Math.round(v); }

  function available(state, itemId) {
    var b = state.base;
    if (!b) return 0;
    return (b.stockpile[itemId] || 0) + I().count(b.stash, itemId);
  }

  function costOf(kind) { var d = def(kind); return d ? d.cost : {}; }

  // Items short for `kind` ({} when affordable).
  function shortfall(state, kind) {
    var cost = costOf(kind);
    var out = {};
    for (var k in cost) {
      var s = cost[k] - available(state, k);
      if (s > 0) out[k] = s;
    }
    return out;
  }

  function pay(state, kind) {
    var cost = costOf(kind);
    var keys = Object.keys(cost).sort();
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var need = cost[k];
      var fromPile = Math.min(need, state.base.stockpile[k] || 0);
      if (fromPile > 0) state.base.stockpile[k] -= fromPile;
      need -= fromPile;
      if (need > 0) I().remove(state.base.stash, k, need);
    }
  }

  // Validity of a placement at (x, z) after snapping. Pure: never mutates state (unknown zones are
  // seeded on the fly but not stored). Returns {ok, reason, x, z, key}.
  function check(state, kind, x, z) {
    var d = def(kind);
    var sx = snap(x), sz = snap(z);
    var out = { ok: false, reason: null, x: sx, z: sz, key: A.world.zones.keyAt(sx, sz), kind: kind };
    if (!d) { out.reason = 'bad_kind'; return out; }
    var lim = A.dataApi.bal('world.limit');
    if (Math.abs(sx) > lim || Math.abs(sz) > lim) { out.reason = 'out_of_bounds'; return out; }
    var zone = A.world.zones.get(state, out.key);
    if (!zone || !zone.revealed) { out.reason = 'not_revealed'; return out; }
    var hv = state.world.haven;
    var dh = Math.sqrt((sx - hv.x) * (sx - hv.x) + (sz - hv.z) * (sz - hv.z));
    if (CLAIMS_LAND[kind] && dh <= hv.radius + BD().havenMargin) { out.reason = 'in_haven'; return out; }
    if (kind === 'beacon') {
      if (zone.key === state.zones.homeKey) { out.reason = 'home_zone'; return out; }
      if (zone.beacon) { out.reason = 'zone_has_beacon'; return out; }
      if (zone.state === 'restored' || zone.state === 'thriving') { out.reason = 'zone_restored'; return out; }
    }
    if ((state.world.buildings || []).length >= BD().maxBuildings) { out.reason = 'too_many'; return out; }
    var solids = A.world.collision.solidsNear(state, sx, sz);
    for (var i = 0; i < solids.length; i++) {
      if (A.world.collision.penetration(solids[i], sx, sz, d.radius)) { out.reason = 'blocked'; return out; }
    }
    if (state.base && state.base.hq) {
      var mods = A.dataApi.balance().base.modules;
      for (var m in mods) {
        var mx = state.base.hq.x + mods[m].x, mz = state.base.hq.z + mods[m].z;
        if ((sx - mx) * (sx - mx) + (sz - mz) * (sz - mz) < (d.radius + 1.5) * (d.radius + 1.5)) { out.reason = 'blocked'; return out; }
      }
    }
    var bs = state.world.buildings || [];
    for (var j = 0; j < bs.length; j++) {
      var rr = d.radius + def(bs[j].kind).radius + 0.5;
      if ((sx - bs[j].x) * (sx - bs[j].x) + (sz - bs[j].z) * (sz - bs[j].z) < rr * rr) { out.reason = 'blocked'; return out; }
    }
    var short = shortfall(state, kind);
    if (Object.keys(short).length) { out.reason = 'cant_afford'; out.short = short; return out; }
    out.ok = true;
    return out;
  }

  function place(state, p, payload) {
    if (p.mode !== 'map') return { ok: false, reason: 'wrong_mode' };
    var chk = check(state, payload.kind, payload.x, payload.z);
    if (!chk.ok) return { ok: false, reason: chk.reason };
    var d = def(payload.kind);
    pay(state, payload.kind);
    var b = {
      id: A.ids.nextId(state, 'bd'), kind: payload.kind, x: chk.x, z: chk.z,
      y: A.world.chunks.heightAtWorld(state.worldSeed, chk.x, chk.z), zone: chk.key, by: p.id, tick: state.tick
    };
    if (d.hp) { b.hp = d.hp; b.maxHp = d.hp; }
    state.world.buildings.push(b);
    var events = [{ type: 'building_placed', buildingId: b.id, kind: b.kind, x: b.x, z: b.z, key: b.zone, playerId: p.id, cost: costOf(b.kind) }];
    if (b.kind === 'beacon') A.world.beacon.plant(state, A.world.zones.get(state, b.zone), b, events);
    return { ok: true, events: events };
  }

  // Leader takes a building down (no refund). A beacon can only be withdrawn while contested,
  // which hands the zone back to the infestation.
  function cancel(state, p, id) {
    if (p.mode !== 'map') return { ok: false, reason: 'wrong_mode' };
    var b = byId(state, id);
    if (!b) return { ok: false, reason: 'no_building' };
    var events = [];
    if (b.kind === 'beacon') {
      var z = A.world.zones.get(state, b.zone);
      if (z && z.beacon && z.beacon.id === b.id) {
        if (z.state !== 'contested') return { ok: false, reason: 'locked' };
        z.beacon = null;
        A.world.zones.setState(state, z, 'infested', 'beacon_withdrawn', events);
      }
    }
    state.world.buildings = state.world.buildings.filter(function (x) { return x.id !== id; });
    events.unshift({ type: 'building_removed', buildingId: id, kind: b.kind, playerId: p.id });
    return { ok: true, events: events };
  }

  function nearestOfKind(state, p, kind, range) {
    var bs = state.world.buildings || [];
    var best = null, bd = Infinity;
    for (var i = 0; i < bs.length; i++) {
      if (bs[i].kind !== kind) continue;
      var d = Math.sqrt((bs[i].x - p.x) * (bs[i].x - p.x) + (bs[i].z - p.z) * (bs[i].z - p.z));
      if (d <= range && d < bd) { bd = d; best = bs[i]; }
    }
    return best;
  }

  // F at a stockpile: every resource in the backpack goes to the HQ stockpile.
  function deposit(state, p) {
    var range = def('stockpile').depositRange;
    var sp = nearestOfKind(state, p, 'stockpile', range);
    if (!sp) return null;
    A.base.core.equipPlayer(p);
    var totals = I().totals(p.inv);
    var items = [];
    var keys = Object.keys(totals).sort();
    for (var i = 0; i < keys.length; i++) {
      var d = I().itemDef(keys[i]);
      if (!d || d.kind !== 'resource') continue;
      var n = I().remove(p.inv, keys[i], totals[keys[i]]);
      state.base.stockpile[keys[i]] = (state.base.stockpile[keys[i]] || 0) + n;
      items.push({ itemId: keys[i], qty: n });
    }
    if (!items.length) return { ok: false, reason: 'nothing_to_deposit' };
    return { ok: true, events: [{ type: 'stockpile_deposit', playerId: p.id, buildingId: sp.id, items: items }] };
  }

  A.world.build = {
    KINDS: KINDS.slice(),
    def: def,
    byId: byId,
    costOf: costOf,
    available: available,
    shortfall: shortfall,
    check: check,
    place: place,
    cancel: cancel,
    nearestOfKind: nearestOfKind,
    deposit: deposit
  };
})(globalThis);
