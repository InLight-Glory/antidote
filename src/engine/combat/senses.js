/* ANTIDOTE engine: senses. Sight = cone + range (scaled by night, rain and the target's crouch),
   always noticed inside `proximity`. Hearing = noise radius x rain mask x listener multiplier.
   No line-of-sight through props yet (kept cheap; see L4 gaps). */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};
  A.combat = A.combat || {};

  function cfg() { return A.dataApi.balance().combat.senses; }

  // Effective sight range for a listener with `base` range looking at player `p`.
  function sightRange(state, base, isSwarm, p) {
    var s = cfg();
    var r = base;
    if (state.clock.phase !== 'day') r *= isSwarm ? s.nightSwarmSight : s.nightHostSight;
    r *= 1 - (1 - s.rainSight) * state.weather.intensity;
    if (p && p.stance === 'crouch') r *= s.crouchSight;
    return r;
  }

  function canSee(state, u, base, isSwarm, p) {
    var s = cfg();
    var dx = p.x - u.x, dz = p.z - u.z;
    var d = Math.sqrt(dx * dx + dz * dz);
    if (d <= s.proximity) return true;
    if (d > sightRange(state, base, isSwarm, p)) return false;
    var fx = -Math.sin(u.yaw), fz = -Math.cos(u.yaw);
    return (fx * dx + fz * dz) / d >= Math.cos(s.coneDeg * Math.PI / 360);
  }

  function canHear(state, u, unitHear, noise) {
    var dx = noise.x - u.x, dz = noise.z - u.z;
    return Math.sqrt(dx * dx + dz * dz) <= noise.r * A.combat.noise.hearMul(state) * unitHear;
  }

  // Nearest targetable player this unit can see, or null.
  function seenPlayer(state, u, base, isSwarm) {
    var K = A.combat.core;
    var ps = A.session.players.list(state);
    var best = null, bd = Infinity;
    for (var i = 0; i < ps.length; i++) {
      var p = ps[i];
      if (!K.targetable(p) || !canSee(state, u, base, isSwarm, p)) continue;
      var d = K.dist(u.x, u.z, p.x, p.z);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  A.combat.senses = { sightRange: sightRange, canSee: canSee, canHear: canHear, seenPlayer: seenPlayer };
})(globalThis);
