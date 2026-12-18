/* ANTIDOTE engine: night raids on the HQ (M5). Dawn writes a forecast (side + strength); dusk
   starts the raid; swarm seeks walls on that side then the HQ core; dawn ends with a report and
   the next forecast. Unattended raids apply abstract damage when no living player is near. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};
  A.base = A.base || {};

  function D() { return A.dataApi.balance().defense; }
  function R() { return A.dataApi.balance().raid; }

  function createState() {
    return {
      forecast: null,
      active: null,
      lastReport: null,
      stats: { raids: 0, survived: 0, breached: 0 }
    };
  }

  function migrate(state) {
    if (!state.raid) state.raid = createState();
    if (state.base && state.base.hq) {
      var hp = D().hqHp;
      if (typeof state.base.hq.hp !== 'number') state.base.hq.hp = hp;
      if (typeof state.base.hq.maxHp !== 'number') state.base.hq.maxHp = hp;
    }
    A.world.defense.migrate(state);
  }

  function core(state) {
    var h = state.base && state.base.hq;
    return h ? { id: 'hq', x: h.x, z: h.z, hp: h.hp, maxHp: h.maxHp } : null;
  }

  function attended(state, op) {
    var ps = A.session.players.list(state);
    var r = D().attendDist;
    for (var i = 0; i < ps.length; i++) {
      if (!(ps[i].hp > 0)) continue;
      var dx = ps[i].x - op.x, dz = ps[i].z - op.z;
      if (dx * dx + dz * dz <= r * r) return true;
    }
    return false;
  }

  function sideVector(side) {
    if (side === 'N') return { x: 0, z: -1 };
    if (side === 'E') return { x: 1, z: 0 };
    if (side === 'S') return { x: 0, z: 1 };
    return { x: -1, z: 0 };
  }

  // Weakest cardinal: least wall hp in the wedge, with a small noise/heat bias so empty sides win.
  function pickSide(state, op) {
    var sides = D().sides;
    var best = sides[0], bestScore = Infinity;
    var heat = A.combat.noise.heatAt(state, op.x, op.z);
    for (var i = 0; i < sides.length; i++) {
      var s = sides[i];
      var hp = A.world.defense.wallHpOnSide(state, op.x, op.z, s);
      var score = hp * R().wallBias + heat * R().noiseBias * (i + 1) * 0.01;
      // Deterministic tie-break from seed + day.
      var jitter = A.combat.core.roll(state.worldSeed + '|raidSide|' + state.clock.day + '|' + s) * 0.5;
      score += jitter;
      if (score < bestScore) { bestScore = score; best = s; }
    }
    return best;
  }

  function strengthFor(state, op) {
    var day = state.clock.day;
    var heat = A.combat.noise.heatAt(state, op.x, op.z);
    var missing = 0;
    var sides = D().sides;
    for (var i = 0; i < sides.length; i++) {
      if (A.world.defense.wallHpOnSide(state, op.x, op.z, sides[i]) < 60) missing++;
    }
    var s = 1 + Math.min(2, Math.floor((day - 1) / 2) + Math.floor(heat / R().heatPerExtra) + Math.floor(missing / 2));
    return Math.max(1, Math.min(3, s));
  }

  function sizeFor(strength) {
    return R().baseSize + (strength - 1) * R().sizePerStrength;
  }

  function writeForecast(state, events) {
    var op = A.base.outpost.hqOutpost(state);
    if (!op) return null;
    var side = pickSide(state, op);
    var strength = strengthFor(state, op);
    var fc = {
      day: state.clock.day,
      side: side,
      strength: strength,
      size: sizeFor(strength),
      outpostId: op.id
    };
    state.raid.forecast = fc;
    events.push({ type: 'raid_forecast', day: fc.day, side: fc.side, strength: fc.strength, size: fc.size, outpostId: fc.outpostId });
    return fc;
  }

  function spawnRaid(state, active, events) {
    var op = A.base.outpost.byId(state, active.outpostId) || A.base.outpost.hqOutpost(state);
    if (!op) return 0;
    var dir = sideVector(active.side);
    var n = Math.max(0, Math.min(active.size, A.dataApi.balance().combat.maxSwarm - state.combat.swarm.length));
    var base = A.combat.core.roll(state.worldSeed + '|raid|' + active.day + '|' + active.side) * Math.PI * 2;
    var count = 0;
    for (var i = 0; i < n; i++) {
      var a = base + i * Math.PI * 2 / Math.max(1, n);
      // Spawn along the chosen side, spread on an arc facing the outpost.
      var sideAng = Math.atan2(dir.x, dir.z);
      var spread = (i - (n - 1) / 2) * 0.22;
      var ang = sideAng + spread;
      var rad = R().spawnRadius[0] + A.combat.core.roll(state.worldSeed + '|raidR|' + active.day + '|' + i) *
        (R().spawnRadius[1] - R().spawnRadius[0]);
      var x = op.x + Math.sin(ang) * rad;
      var z = op.z + Math.cos(ang) * rad;
      var kind = active.strength >= R().nightGuardFrom && i === 0 ? 'guard' : 'skitter';
      var u = A.combat.swarm.spawnAt(state, kind, x, z, {
        waveHostId: 'raid:' + op.id,
        yaw: A.combat.core.yawTo(op.x - x, op.z - z)
      });
      var wall = A.world.defense.nearestWall(state, u.x, u.z, active.side, op.x, op.z);
      if (wall) {
        u.fsm = 'chase';
        u.targetId = wall.id;
        u.tx = wall.x;
        u.tz = wall.z;
        u.memory = 0;
      } else {
        u.fsm = 'chase';
        u.targetId = 'hq';
        u.tx = op.x;
        u.tz = op.z;
        u.memory = 0;
      }
      count++;
    }
    active.spawned = count;
    events.push({ type: 'raid_wave', day: active.day, side: active.side, count: count, outpostId: op.id });
    return count;
  }

  function startRaid(state, events) {
    var fc = state.raid.forecast;
    if (!fc) fc = writeForecast(state, events);
    var active = {
      day: state.clock.day,
      side: fc.side,
      strength: fc.strength,
      size: fc.size,
      outpostId: fc.outpostId,
      spawned: 0,
      coreHits: 0,
      wallsBroken: 0,
      kills: 0,
      tick: state.tick,
      unattendedAcc: 0
    };
    state.raid.active = active;
    state.raid.forecast = null;
    state.raid.stats.raids++;
    events.push({
      type: 'raid_start', day: active.day, side: active.side, strength: active.strength,
      size: active.size, outpostId: active.outpostId
    });
    var op = A.base.outpost.byId(state, active.outpostId) || A.base.outpost.hqOutpost(state);
    if (op && attended(state, op)) spawnRaid(state, active, events);
    else {
      // Unattended: no bodies; damage ticks in step.
      events.push({ type: 'raid_wave', day: active.day, side: active.side, count: 0, outpostId: active.outpostId, unattended: true });
    }
  }

  function damageCore(state, amount, by, events) {
    var h = state.base && state.base.hq;
    if (!h || amount <= 0) return false;
    var before = h.hp;
    h.hp = Math.max(0, Math.round((h.hp - amount) * 100) / 100);
    events.push({ type: 'hq_hit', hp: h.hp, maxHp: h.maxHp, by: by || null });
    if (state.raid && state.raid.active) state.raid.active.coreHits = (state.raid.active.coreHits || 0) + 1;
    if (before > 0 && h.hp <= 0) {
      events.push({ type: 'hq_breached', hp: 0 });
      if (state.raid && state.raid.stats) state.raid.stats.breached++;
      // Soft clamp: keep the session playable at 1 hp after the breach event once.
      h.hp = 1;
    }
    return true;
  }

  function endRaid(state, events) {
    var active = state.raid.active;
    if (!active) return;
    // Despawn remaining raid swarm.
    var kept = [];
    var killed = 0;
    for (var i = 0; i < state.combat.swarm.length; i++) {
      var u = state.combat.swarm[i];
      if (u.waveHostId && String(u.waveHostId).indexOf('raid:') === 0) {
        if (u.hp > 0) killed++;
        continue;
      }
      kept.push(u);
    }
    state.combat.swarm = kept;
    var survived = (state.base.hq.hp / state.base.hq.maxHp) > 0.15 && active.wallsBroken < 99;
    if (survived) state.raid.stats.survived++;
    var report = {
      day: active.day,
      side: active.side,
      strength: active.strength,
      size: active.size,
      outpostId: active.outpostId,
      spawned: active.spawned,
      coreHits: active.coreHits,
      wallsBroken: active.wallsBroken,
      despawned: killed,
      survived: survived,
      hqHp: state.base.hq.hp
    };
    state.raid.lastReport = report;
    state.raid.active = null;
    events.push({
      type: 'raid_end', day: report.day, side: report.side, strength: report.strength,
      survived: report.survived, wallsBroken: report.wallsBroken, coreHits: report.coreHits,
      hqHp: report.hqHp, outpostId: report.outpostId
    });
    writeForecast(state, events);
  }

  function retargetRaidUnit(state, u) {
    if (!u.waveHostId || String(u.waveHostId).indexOf('raid:') !== 0) return;
    var active = state.raid && state.raid.active;
    if (!active) return;
    var op = A.base.outpost.byId(state, active.outpostId) || A.base.outpost.hqOutpost(state);
    if (!op) return;
    // Prefer a living wall on the raid side; else the HQ core.
    var wall = null;
    if (u.targetId && u.targetId !== 'hq') {
      var cur = A.world.defense.byId(state, u.targetId);
      if (cur && A.world.defense.isWall(cur.kind) && cur.hp > 0) wall = cur;
    }
    if (!wall) wall = A.world.defense.nearestWall(state, u.x, u.z, active.side, op.x, op.z);
    if (!wall) wall = A.world.defense.nearestWall(state, u.x, u.z, null, op.x, op.z);
    if (wall) {
      u.fsm = 'chase';
      u.targetId = wall.id;
      u.tx = wall.x;
      u.tz = wall.z;
      return;
    }
    u.fsm = 'chase';
    u.targetId = 'hq';
    u.tx = op.x;
    u.tz = op.z;
  }

  function actRaidUnit(state, u, dt, events) {
    if (!u.waveHostId || String(u.waveHostId).indexOf('raid:') !== 0) return false;
    retargetRaidUnit(state, u);
    var dm = A.dataApi.balance().combat.swarm[u.kind];
    if (u.targetId === 'hq') {
      var op = A.base.outpost.hqOutpost(state);
      if (!op) return true;
      var reach = R().coreReach;
      if (A.combat.core.dist(u.x, u.z, op.x, op.z) <= reach) {
        u.fsm = 'attack';
        u.yaw = A.combat.core.yawTo(op.x - u.x, op.z - u.z);
        if (u.attackCd <= 0) {
          u.attackCd = dm.attackCd;
          damageCore(state, dm.dmg, u.id, events);
        }
        return true;
      }
      u.fsm = 'chase';
      A.combat.core.seek(state, u, op.x, op.z, dm.speed, dt, reach * 0.8, dm.radius, dm.height);
      return true;
    }
    var wall = A.world.defense.byId(state, u.targetId);
    if (!wall || !(wall.hp > 0)) {
      retargetRaidUnit(state, u);
      return true;
    }
    var wReach = R().wallReach + (A.world.defense.def(wall.kind).radius || 0.5);
    if (A.combat.core.dist(u.x, u.z, wall.x, wall.z) <= wReach) {
      u.fsm = 'attack';
      u.yaw = A.combat.core.yawTo(wall.x - u.x, wall.z - u.z);
      if (u.attackCd <= 0) {
        u.attackCd = dm.attackCd;
        A.world.defense.damage(state, wall, dm.dmg, u.id, events);
      }
      return true;
    }
    u.fsm = 'chase';
    A.combat.core.seek(state, u, wall.x, wall.z, dm.speed, dt, wReach * 0.8, dm.radius, dm.height);
    return true;
  }

  function unattendedTick(state, dt, events) {
    var active = state.raid.active;
    if (!active) return;
    var op = A.base.outpost.byId(state, active.outpostId) || A.base.outpost.hqOutpost(state);
    if (!op || attended(state, op)) return;
    active.unattendedAcc = (active.unattendedAcc || 0) + dt * D().unattendedDmgPerSec;
    while (active.unattendedAcc >= 1) {
      active.unattendedAcc -= 1;
      var wall = A.world.defense.nearestWall(state, op.x, op.z, active.side, op.x, op.z);
      if (!wall) wall = A.world.defense.nearestWall(state, op.x, op.z, null, op.x, op.z);
      if (wall) A.world.defense.damage(state, wall, 1, 'unattended', events);
      else damageCore(state, 1, 'unattended', events);
    }
  }

  function onClockEvents(state, clockEvents, events) {
    for (var i = 0; i < clockEvents.length; i++) {
      var e = clockEvents[i];
      if (e.type === 'dusk') startRaid(state, events);
      else if (e.type === 'dawn') {
        if (state.raid.active) endRaid(state, events);
        else if (!state.raid.forecast) writeForecast(state, events);
      }
    }
  }

  function step(state, dt, priorEvents) {
    var events = [];
    if (!state.raid) state.raid = createState();
    // First dawn of a fresh session: seed a forecast if none yet and it is day.
    if (!state.raid.forecast && !state.raid.active && state.clock.phase === 'day' && state.tick === 1) {
      writeForecast(state, events);
    }
    onClockEvents(state, priorEvents || [], events);
    if (state.raid.active) unattendedTick(state, dt, events);
    return events;
  }

  A.base.raid = {
    createState: createState,
    migrate: migrate,
    core: core,
    pickSide: pickSide,
    strengthFor: strengthFor,
    writeForecast: writeForecast,
    startRaid: startRaid,
    endRaid: endRaid,
    damageCore: damageCore,
    actRaidUnit: actRaidUnit,
    retargetRaidUnit: retargetRaidUnit,
    attended: attended,
    step: step
  };
})(globalThis);
