/* ANTIDOTE engine: the appeal. A restored host brought into the HQ decides whether to stay.
   Deterministic score (balance.base.appeal):
     base 0.55 + rescued 0.15 (always: only restored hosts appeal)
     + 0.10 when this session has restored >= 2 hosts
     + 0.10 when a stim was used near the patient while it stabilized
     + kind modifier (howler -0.15, brute -0.05)
     - 0.30 x (1 - lowest patient vitals while stabilizing)
     - 0.10 when the escort was interrupted (rescuer overwhelmed)
     + [0, 0.1) from hash(worldSeed, hostId)
   stay = score >= 0.5. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};
  A.base = A.base || {};

  function cfg() { return A.dataApi.balance().base.appeal; }

  function round6(v) { return Math.round(v * 1e6) / 1e6; }

  function score(state, esc) {
    var c = cfg();
    var restored = state.combat ? state.combat.stats.restored : 0;
    var appealBonus = 0;
    if (A.rpg && esc.rescuerId) appealBonus = A.rpg.bonuses(state, esc.rescuerId).appealBonus || 0;
    var parts = {
      base: c.base,
      rescued: c.rescued,
      healed: restored >= c.healedMin ? c.healedBonus : 0,
      stim: esc.stimAssist ? c.stimBonus : 0,
      kind: c.kindMod[esc.kind] || 0,
      hurt: -c.hurtPenalty * (1 - Math.max(0, Math.min(1, esc.minVitals))),
      interrupted: esc.interrupted ? -c.interruptedPenalty : 0,
      noise: A.combat.core.roll(state.worldSeed + '|' + esc.hostId + '|appeal') * c.noiseMax,
      rpg: appealBonus
    };
    var s = 0;
    for (var k in parts) {
      parts[k] = round6(parts[k]);
      s += parts[k];
    }
    s = round6(s);
    return { score: s, stay: s >= c.stayAt, parts: parts };
  }

  A.base.appeal = { score: score };
})(globalThis);
