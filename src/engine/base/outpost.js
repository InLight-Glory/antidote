/* ANTIDOTE engine: the HQ outpost. One HQ at the Haven (always established with the session) with
   three modules: stash, workshop and infirmary. Module positions come from balance.base.modules;
   the state only records which modules are built. M5: outpost list for Defense access — HQ always,
   plus outpost_marker buildings whose zone is restored or thriving. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};
  A.base = A.base || {};

  var MODULES = ['stash', 'workshop', 'infirmary'];

  function B() { return A.dataApi.balance().base; }
  function D() { return A.dataApi.balance().defense; }

  function createHq(state) {
    var hv = state.world.haven;
    var hp = D().hqHp;
    return {
      x: hv.x, z: hv.z, radius: hv.radius, tier: B().hqTier,
      modules: { stash: true, workshop: true, infirmary: true },
      hp: hp, maxHp: hp
    };
  }

  function hq(state) { return state.base ? state.base.hq : null; }

  function inHq(state, x, z) {
    var h = hq(state);
    if (!h) return false;
    var dx = x - h.x, dz = z - h.z;
    return dx * dx + dz * dz <= h.radius * h.radius;
  }

  function modulePos(state, id) {
    var h = hq(state);
    var m = B().modules[id];
    if (!h || !m) return null;
    return { x: h.x + m.x, z: h.z + m.z };
  }

  // True when `p` stands within moduleRange of a built module.
  function near(state, p, id) {
    var h = hq(state);
    if (!h || !p || !h.modules[id]) return false;
    var pos = modulePos(state, id);
    var dx = p.x - pos.x, dz = p.z - pos.z;
    var r = B().moduleRange;
    return dx * dx + dz * dz <= r * r;
  }

  // Haven heal rate multiplier for a player (infirmary).
  function healMul(state, p) {
    return near(state, p, 'infirmary') ? B().infirmaryHealMul : 1;
  }

  function refreshPlayer(state, p) {
    p.nearStash = near(state, p, 'stash');
    p.nearWorkshop = near(state, p, 'workshop');
  }

  function hqOutpost(state) {
    var h = hq(state);
    if (!h) return null;
    return { id: 'hq', kind: 'hq', x: h.x, z: h.z, radius: h.radius, hp: h.hp, maxHp: h.maxHp };
  }

  // HQ + restored/thriving outpost markers.
  function list(state) {
    var out = [];
    var h = hqOutpost(state);
    if (h) out.push(h);
    var bs = (state.world && state.world.buildings) || [];
    for (var i = 0; i < bs.length; i++) {
      var b = bs[i];
      if (b.kind !== 'outpost_marker') continue;
      var z = A.world.zones.get(state, b.zone);
      if (!z || (z.state !== 'restored' && z.state !== 'thriving')) continue;
      out.push({ id: b.id, kind: 'outpost', x: b.x, z: b.z, radius: 8, buildingId: b.id });
    }
    return out;
  }

  function byId(state, id) {
    var ops = list(state);
    for (var i = 0; i < ops.length; i++) if (ops[i].id === id) return ops[i];
    return null;
  }

  function nearest(state, x, z, maxDist) {
    var ops = list(state);
    var best = null, bd = maxDist == null ? Infinity : maxDist * maxDist;
    for (var i = 0; i < ops.length; i++) {
      var d = (ops[i].x - x) * (ops[i].x - x) + (ops[i].z - z) * (ops[i].z - z);
      if (d <= bd) { bd = d; best = ops[i]; }
    }
    return best;
  }

  function nearOutpost(state, p) {
    if (!p) return null;
    return nearest(state, p.x, p.z, D().accessRange);
  }

  function canAccessDefense(state, playerId) {
    var p = A.session.players.byId(state, playerId);
    if (!p) return { ok: false, reason: 'no_player' };
    if (!A.session.players.isLeader(state, playerId)) return { ok: false, reason: 'not_leader' };
    if (!nearOutpost(state, p)) return { ok: false, reason: 'not_near_outpost' };
    return { ok: true };
  }

  A.base.outpost = {
    MODULES: MODULES.slice(),
    createHq: createHq,
    hq: hq,
    inHq: inHq,
    modulePos: modulePos,
    near: near,
    healMul: healMul,
    refreshPlayer: refreshPlayer,
    hqOutpost: hqOutpost,
    list: list,
    byId: byId,
    nearest: nearest,
    nearOutpost: nearOutpost,
    canAccessDefense: canAccessDefense
  };
})(globalThis);
