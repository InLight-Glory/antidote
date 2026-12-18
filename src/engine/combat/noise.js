/* ANTIDOTE engine: noise events and zone heat. Every loud action calls emit(); listeners query
   loudestHeard() during their think pass. Rain masks noise (hearing radius shrinks). */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};
  A.combat = A.combat || {};

  var MAX_NOISE = 32;

  function cfg() { return A.dataApi.balance().noise; }

  function zoneKey(x, z) {
    var S = A.dataApi.bal('world.chunkSize') * A.dataApi.bal('world.gen.zoneSizeChunks');
    return Math.floor(x / S) + ',' + Math.floor(z / S);
  }

  function heatAt(state, x, z) { return state.combat.heatByZone[zoneKey(x, z)] || 0; }

  function addHeat(state, x, z, amount) {
    var k = zoneKey(x, z);
    var h = state.combat.heatByZone;
    h[k] = Math.max(0, Math.min(100, (h[k] || 0) + amount));
  }

  // n = {x, z, r, kind, by?, heat?}. `by` is the emitting player id (HUD noise flash) or a unit id.
  function emit(state, n) {
    var c = cfg();
    var list = state.combat.noise;
    list.push({
      x: n.x, z: n.z, r: n.r, kind: n.kind, by: n.by || null,
      loud: n.r >= c.loudAt,
      untilTick: state.tick + Math.round(c.lifeSec * state.hz)
    });
    if (list.length > MAX_NOISE) list.shift();
    if (n.heat) addHeat(state, n.x, n.z, n.heat);
    var p = n.by ? A.session.players.byId(state, n.by) : null;
    if (p) { p.lastNoiseTick = state.tick; p.lastNoiseR = n.r; }
  }

  // Expires old noise; heat cools once per second.
  function decay(state) {
    var list = state.combat.noise;
    var keep = [];
    for (var i = 0; i < list.length; i++) if (list[i].untilTick >= state.tick) keep.push(list[i]);
    state.combat.noise = keep;
    if (state.tick % state.hz !== 0) return;
    var h = state.combat.heatByZone;
    var keys = Object.keys(h);
    for (var k = 0; k < keys.length; k++) {
      var v = Math.round((h[keys[k]] - cfg().heatDecayPerSec) * 1000) / 1000;
      if (v <= 0) delete h[keys[k]];
      else h[keys[k]] = v;
    }
  }

  // World hearing multiplier: rain masks sound.
  function hearMul(state) { return 1 - cfg().rainHearMul * state.weather.intensity; }

  // Loudest noise reaching (x, z) for a listener with `unitHear`; ignores noise made by `selfId`.
  function loudestHeard(state, x, z, unitHear, selfId) {
    var list = state.combat.noise;
    var m = hearMul(state) * unitHear;
    var best = null, bestK = 0;
    for (var i = 0; i < list.length; i++) {
      var n = list[i];
      if (selfId && n.by === selfId) continue;
      var reach = n.r * m;
      var dx = n.x - x, dz = n.z - z;
      var d = Math.sqrt(dx * dx + dz * dz);
      if (d > reach) continue;
      var k = 1 - d / Math.max(1e-6, reach);
      if (!best || k > bestK) { best = n; bestK = k; }
    }
    return best;
  }

  A.combat.noise = {
    zoneKey: zoneKey,
    heatAt: heatAt,
    addHeat: addHeat,
    emit: emit,
    decay: decay,
    hearMul: hearMul,
    loudestHeard: loudestHeard
  };
})(globalThis);
