/* ANTIDOTE engine: weather. Rain is decided once per cycle from the WEATHER stream, so it is a pure
   function of (worldSeed, clock tick); intensity and fog ease toward the current target. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  function cfg() { return A.dataApi.balance().weather; }

  function rainingForCycle(worldSeed, cycle) {
    return A.rng.chunkRng(worldSeed, cycle, 0, 'WEATHER').next() < cfg().rainChance;
  }

  function cycleOf(clock) { return Math.floor(clock.tick / Math.round(cfg().cycleSec * clock.hz)); }

  function applyFog(w) {
    var c = cfg();
    w.fogNear = c.fogNear + (c.rainFogNear - c.fogNear) * w.intensity;
    w.fogFar = c.fogFar + (c.rainFogFar - c.fogFar) * w.intensity;
  }

  // The first cycle starts at full strength: no fade-in at tick 0.
  function createState(worldSeed) {
    var raining = rainingForCycle(worldSeed, 0);
    var w = { cycle: 0, raining: raining, intensity: raining ? 1 : 0, fogNear: 0, fogFar: 0 };
    applyFog(w);
    return w;
  }

  function step(state, dt) {
    var w = state.weather;
    var events = [];
    var c = cycleOf(state.clock);
    if (c !== w.cycle) {
      w.cycle = c;
      var r = rainingForCycle(state.worldSeed, c);
      if (r !== w.raining) {
        w.raining = r;
        events.push({ type: 'weather_changed', raining: r, cycle: c });
      }
    }
    var target = w.raining ? 1 : 0;
    if (w.intensity !== target) {
      var d = dt / cfg().fadeSec;
      w.intensity = w.raining ? Math.min(1, w.intensity + d) : Math.max(0, w.intensity - d);
      applyFog(w);
    }
    return events;
  }

  A.world = A.world || {};
  A.world.weather = { createState: createState, rainingForCycle: rainingForCycle, cycleOf: cycleOf, step: step };
})(globalThis);
