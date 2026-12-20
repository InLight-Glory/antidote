/* ANTIDOTE engine: zone Hives + Broodmother boss (M8). Tier >= minTier zones get a seeded hive
   site. Challenge when infestation is low enough (or contested); kill the boss to clear the hive.
   Tier >= minTier zones cannot restore at dawn until hiveCleared. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};
  A.world = A.world || {};

  function H() { return A.dataApi.balance().hive; }
  function Zs() { return A.world.zones; }
  function K() { return A.combat.core; }

  function hivePos(state, z) {
    var b = Zs().bounds(z.zx, z.zz);
    var rng = A.rng.chunkRng(state.worldSeed, z.zx, z.zz, 'HIVE');
    var x = b.x0 + b.size * (0.35 + rng.next() * 0.3);
    var zz = b.z0 + b.size * (0.35 + rng.next() * 0.3);
    // Keep hives out of the Haven clearance.
    var hv = state.world.haven;
    var dx = x - hv.x, dz = zz - hv.z;
    var d = Math.sqrt(dx * dx + dz * dz);
    if (d < hv.radius + 12) {
      var s = (hv.radius + 16) / Math.max(0.1, d);
      x = hv.x + dx * s;
      zz = hv.z + dz * s;
    }
    return { x: Math.round(x * 10) / 10, z: Math.round(zz * 10) / 10 };
  }

  function ensureHive(state, z) {
    if (!z || z.key === '0,0' || (state.zones && z.key === state.zones.homeKey)) return null;
    if (z.tier < H().minTier) return null;
    if (z.hive) return z.hive;
    var p = hivePos(state, z);
    z.hive = { x: p.x, z: p.z, cleared: false, activeId: null, phase: 0 };
    return z.hive;
  }

  function migrateZone(state, z) {
    if (z.tier >= H().minTier && !z.hive) ensureHive(state, z);
    if (z.hive && typeof z.hive.cleared !== 'boolean') z.hive.cleared = false;
  }

  function migrate(state) {
    if (!state.zones) return;
    var keys = Object.keys(state.zones.byKey);
    for (var i = 0; i < keys.length; i++) migrateZone(state, state.zones.byKey[keys[i]]);
  }

  function nearestUncleared(state, p) {
    var best = null, bd = Infinity;
    var keys = Object.keys(state.zones.byKey);
    for (var i = 0; i < keys.length; i++) {
      var z = state.zones.byKey[keys[i]];
      ensureHive(state, z);
      if (!z.hive || z.hive.cleared || z.hive.activeId) continue;
      var d = K().dist(p.x, p.z, z.hive.x, z.hive.z);
      if (d < bd) { bd = d; best = z; }
    }
    return best && bd <= H().challengeRange ? best : null;
  }

  function canChallenge(state, z) {
    if (!z || !z.hive || z.hive.cleared || z.hive.activeId) return { ok: false, reason: 'no_hive' };
    if (z.tier < H().minTier) return { ok: false, reason: 'no_hive' };
    if (z.state === 'restored' || z.state === 'thriving') return { ok: false, reason: 'already_restored' };
    if (z.state !== 'contested' && z.infestation > H().awakenAt) return { ok: false, reason: 'hive_dormant' };
    return { ok: true };
  }

  function spawnAdds(state, boss, events) {
    var n = Math.min(H().addCount, A.dataApi.balance().combat.maxSwarm - state.combat.swarm.length);
    var base = K().roll(boss.id + '|adds|' + boss.phase) * Math.PI * 2;
    for (var i = 0; i < n; i++) {
      var a = base + i * Math.PI * 2 / Math.max(1, n);
      var x = boss.x + Math.cos(a) * 4, z = boss.z + Math.sin(a) * 4;
      var u = A.combat.swarm.spawnAt(state, i === 0 ? 'guard' : 'skitter', x, z, {
        waveHostId: 'hive:' + boss.id, yaw: K().yawTo(boss.x - x, boss.z - z)
      });
      u.fsm = 'chase';
      u.targetId = boss.targetId;
      u.tx = boss.tx; u.tz = boss.tz;
      u.memory = A.dataApi.balance().combat.loseSightSec;
    }
    if (n > 0) events.push({ type: 'boss_adds', bossId: boss.id, count: n, phase: boss.phase });
  }

  function challenge(state, p) {
    if (p.mode !== 'field') return { ok: false, reason: 'wrong_mode' };
    if (!(p.hp > 0) || p.dead) return { ok: false, reason: 'down' };
    var z = nearestUncleared(state, p);
    if (!z) return { ok: false, reason: 'no_hive' };
    var chk = canChallenge(state, z);
    if (!chk.ok) return chk;
    var hive = z.hive;
    var boss = A.combat.swarm.spawnAt(state, 'broodmother', hive.x, hive.z, {
      waveHostId: 'hive:' + z.key, yaw: K().yawTo(p.x - hive.x, p.z - hive.z)
    });
    boss.phase = 0;
    boss.hiveKey = z.key;
    boss.fsm = 'chase';
    boss.targetId = p.id;
    boss.tx = p.x; boss.tz = p.z;
    boss.memory = 99;
    hive.activeId = boss.id;
    hive.phase = 0;
    return {
      ok: true,
      events: [{ type: 'hive_awakened', key: z.key, bossId: boss.id, x: hive.x, z: hive.z, playerId: p.id }]
    };
  }

  function bossById(state, id) {
    var sw = state.combat.swarm;
    for (var i = 0; i < sw.length; i++) if (sw[i].id === id) return sw[i];
    return null;
  }

  function clearHive(state, z, boss, killerId, events) {
    if (!z.hive || (z.hive.cleared && !z.hive.activeId)) return;
    var wasActive = !!z.hive.activeId;
    z.hive.cleared = true;
    z.hive.activeId = null;
    z.hive.phase = boss ? boss.phase : z.hive.phase;
    if (wasActive) {
      events.push({
        type: 'boss_killed', key: z.key, bossId: boss ? boss.id : null,
        playerId: killerId || null, x: z.hive.x, z: z.hive.z
      });
    }
    events.push({ type: 'hive_cleared', key: z.key, playerId: killerId || null });
  }

  function stepBoss(state, z, events) {
    var hive = z.hive;
    if (!hive || hive.cleared || !hive.activeId) return;
    var boss = bossById(state, hive.activeId);
    if (!boss || boss.hp <= 0) {
      // Killer is whoever last hit; swarm_killed already fired — find from recent not available; use null.
      clearHive(state, z, boss, null, events);
      return;
    }
    var frac = boss.hp / boss.maxHp;
    var thresholds = H().phaseThresholds;
    var want = 0;
    for (var i = 0; i < thresholds.length; i++) if (frac <= thresholds[i]) want = i + 1;
    if (want > boss.phase) {
      boss.phase = want;
      hive.phase = want;
      events.push({ type: 'boss_phase', key: z.key, bossId: boss.id, phase: want, hp: boss.hp, maxHp: boss.maxHp });
      spawnAdds(state, boss, events);
    }
    // Soft leash: pull boss back toward hive if too far.
    if (K().dist(boss.x, boss.z, hive.x, hive.z) > H().leash) {
      boss.tx = hive.x; boss.tz = hive.z;
      boss.fsm = 'chase';
      boss.targetId = null;
    }
  }

  function onEvents(state, prior, events) {
    for (var i = 0; i < prior.length; i++) {
      var e = prior[i];
      if (e.type !== 'swarm_killed' || e.kind !== 'broodmother') continue;
      var keys = Object.keys(state.zones.byKey);
      for (var k = 0; k < keys.length; k++) {
        var z = state.zones.byKey[keys[k]];
        if (z.hive && z.hive.activeId === e.unitId) {
          clearHive(state, z, { id: e.unitId, phase: z.hive.phase }, e.playerId, events);
          break;
        }
      }
    }
  }

  function step(state, dt, prior) {
    var events = [];
    if (!state.zones) return events;
    migrate(state);
    onEvents(state, prior || [], events);
    var keys = Object.keys(state.zones.byKey);
    for (var i = 0; i < keys.length; i++) {
      ensureHive(state, state.zones.byKey[keys[i]]);
      stepBoss(state, state.zones.byKey[keys[i]], events);
    }
    return events;
  }

  function requiresClear(z) {
    return !!(z && z.tier >= H().minTier && z.hive && !z.hive.cleared);
  }

  A.world.hive = {
    ensureHive: ensureHive,
    migrate: migrate,
    canChallenge: canChallenge,
    nearestUncleared: nearestUncleared,
    challenge: challenge,
    requiresClear: requiresClear,
    step: step
  };
})(globalThis);
