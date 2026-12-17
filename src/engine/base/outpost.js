/* ANTIDOTE engine: the HQ outpost. One HQ at the Haven (always established with the session) with
   three modules: stash, workshop and infirmary. Module positions come from balance.base.modules;
   the state only records which modules are built. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};
  A.base = A.base || {};

  var MODULES = ['stash', 'workshop', 'infirmary'];

  function B() { return A.dataApi.balance().base; }

  function createHq(state) {
    var hv = state.world.haven;
    return {
      x: hv.x, z: hv.z, radius: hv.radius, tier: B().hqTier,
      modules: { stash: true, workshop: true, infirmary: true }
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

  A.base.outpost = {
    MODULES: MODULES.slice(),
    createHq: createHq,
    inHq: inHq,
    modulePos: modulePos,
    near: near,
    healMul: healMul,
    refreshPlayer: refreshPlayer
  };
})(globalThis);
