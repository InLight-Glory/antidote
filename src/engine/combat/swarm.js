/* ANTIDOTE engine: the swarm (the parasite's soldiers; killable). Waves spawn around a stabilizing
   patient and converge on it; they switch to players they see. FSM:
   idle / investigate / chase / attack / distracted (flare) / dead. Simple seek, no flow field yet. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};
  A.combat = A.combat || {};

  var KINDS = ['skitter', 'guard', 'broodmother'];
  var RESTORING = { administering: true, stabilizing: true };

  function C() { return A.dataApi.balance().combat; }
  function K() { return A.combat.core; }
  function dims(u) { return C().swarm[u.kind]; }

  function hostById(state, id) { return id ? K().byId(state.combat.hosts, id) : null; }

  function spawnAt(state, kind, x, z, opts) {
    var o = opts || {};
    if (KINDS.indexOf(kind) < 0) throw new Error('[Engine:swarm] unknown swarm kind ' + kind);
    var d = C().swarm[kind];
    var u = {
      id: A.ids.nextId(state, 'sw'), kind: kind,
      x: x, z: z, y: A.world.chunks.heightAtWorld(state.worldSeed, x, z), yaw: o.yaw || 0,
      hp: d.hp, maxHp: d.hp, fsm: 'idle', targetId: null, tx: x, tz: z, memory: 0,
      attackCd: 0, idleTimer: 0, waveHostId: o.waveHostId || null
    };
    K().keepOutOfHaven(state, u, 2);
    state.combat.swarm.push(u);
    return u;
  }

  function setChase(u, id, x, z, memory) {
    u.fsm = 'chase';
    u.targetId = id;
    u.tx = x;
    u.tz = z;
    u.memory = memory;
  }

  // One wave around a patient: swarmPerWave (+1 per heatPerExtraSwarm heat), a guard from guardsFromWave.
  function spawnWave(state, host, wave, events) {
    var r = A.dataApi.balance().restore;
    var c = C();
    var n = r.swarmPerWave + Math.floor(A.combat.noise.heatAt(state, host.x, host.z) / r.heatPerExtraSwarm);
    n = Math.max(0, Math.min(n, c.maxSwarm - state.combat.swarm.length));
    var base = K().roll(host.id + '|wave|' + wave) * Math.PI * 2;
    for (var i = 0; i < n; i++) {
      var a = base + i * Math.PI * 2 / n;
      var rad = r.waveRadius[0] + K().roll(host.id + '|wave|' + wave + '|' + i) * (r.waveRadius[1] - r.waveRadius[0]);
      var kind = wave >= r.guardsFromWave && i === 0 ? 'guard' : 'skitter';
      var x = host.x + Math.cos(a) * rad, z = host.z + Math.sin(a) * rad;
      var u = spawnAt(state, kind, x, z, { waveHostId: host.id, yaw: K().yawTo(host.x - x, host.z - z) });
      setChase(u, host.id, host.x, host.z, 0);
    }
    events.push({ type: 'swarm_wave', hostId: host.id, wave: wave, count: n });
    return n;
  }

  // A beacon contest wave (M4): n units on a ring around the beacon, converging on it; at night the
  // first unit is a guard.
  function spawnBeaconWave(state, b, wave, n, night, events) {
    var bc = A.dataApi.balance().beacon;
    var count = Math.max(0, Math.min(n, C().maxSwarm - state.combat.swarm.length));
    var base = K().roll(b.id + '|bwave|' + wave) * Math.PI * 2;
    for (var i = 0; i < count; i++) {
      var a = base + i * Math.PI * 2 / count;
      var rad = bc.waveRadius[0] + K().roll(b.id + '|bwave|' + wave + '|' + i) * (bc.waveRadius[1] - bc.waveRadius[0]);
      var x = b.x + Math.cos(a) * rad, z = b.z + Math.sin(a) * rad;
      var u = spawnAt(state, night && i === 0 ? 'guard' : 'skitter', x, z, { waveHostId: b.id, yaw: K().yawTo(b.x - x, b.z - z) });
      setChase(u, b.id, b.x, b.z, 0);
    }
    return count;
  }

  function beaconById(state, id) {
    if (!id || !A.world.build) return null;
    var b = A.world.build.byId(state, id);
    return b && A.world.beacon.isLive(state, b) ? b : null;
  }

  function damage(state, u, amount, p, events) {
    if (u.hp <= 0) return false;
    u.hp = Math.max(0, u.hp - amount);
    if (u.hp === 0) {
      u.fsm = 'dead';
      state.combat.stats.swarmKilled++;
      events.push({ type: 'swarm_killed', unitId: u.id, kind: u.kind, playerId: p ? p.id : null, x: u.x, z: u.z });
      return true;
    }
    if (p && K().targetable(p)) setChase(u, p.id, p.x, p.z, C().loseSightSec);
    events.push({ type: 'swarm_hit', unitId: u.id, kind: u.kind, playerId: p ? p.id : null, hp: u.hp });
    return true;
  }

  function think(state, u, thinkDt) {
    var dm = dims(u);
    // Broodmother ignores flares (boss).
    if (u.kind !== 'broodmother' && A.combat.weapons.flareNear(state, u.x, u.z)) { u.fsm = 'distracted'; return; }
    if (u.fsm === 'distracted') u.fsm = 'idle';
    // Raid units keep their wall/core target; retargeting lives in base.raid.actRaidUnit.
    if (u.waveHostId && String(u.waveHostId).indexOf('raid:') === 0) {
      if (A.base.raid) A.base.raid.retargetRaidUnit(state, u);
      return;
    }
    // Hive adds stay on the boss's current player target.
    if (u.waveHostId && String(u.waveHostId).indexOf('hive:') === 0 && u.kind !== 'broodmother') {
      var bossId = String(u.waveHostId).slice(5);
      // waveHostId is 'hive:'+boss.id for adds spawned from boss; boss itself uses 'hive:'+zoneKey.
      var sw = state.combat.swarm;
      for (var bi = 0; bi < sw.length; bi++) {
        if (sw[bi].kind === 'broodmother' && (sw[bi].id === bossId || ('hive:' + sw[bi].id) === u.waveHostId)) {
          if (sw[bi].targetId) {
            var bp = A.session.players.byId(state, sw[bi].targetId);
            if (bp && K().targetable(bp)) { setChase(u, bp.id, bp.x, bp.z, C().loseSightSec); return; }
          }
          break;
        }
      }
    }
    var seen = A.combat.senses.seenPlayer(state, u, dm.sight, true);
    if (seen) { setChase(u, seen.id, seen.x, seen.z, C().loseSightSec); return; }
    if (u.fsm === 'chase' || u.fsm === 'attack') {
      var tp = A.session.players.byId(state, u.targetId);
      if (tp) {
        u.memory -= thinkDt;
        if (u.memory > 0 && K().targetable(tp)) return;
      } else {
        var th = hostById(state, u.targetId);
        if (th && RESTORING[th.fsm]) return;
        if (beaconById(state, u.targetId)) return;
      }
    }
    var wh = hostById(state, u.waveHostId);
    if (wh && RESTORING[wh.fsm]) { setChase(u, wh.id, wh.x, wh.z, 0); return; }
    var wb = beaconById(state, u.waveHostId);
    if (wb) { setChase(u, wb.id, wb.x, wb.z, 0); return; }
    var n = A.combat.noise.loudestHeard(state, u.x, u.z, dm.hear, u.id);
    if (n) {
      u.fsm = 'investigate';
      u.tx = n.x;
      u.tz = n.z;
      u.targetId = null;
      return;
    }
    if (u.fsm !== 'investigate') { u.fsm = 'idle'; u.targetId = null; }
  }

  function attack(state, u, target, isHost, events) {
    var dm = dims(u);
    u.attackCd = dm.attackCd;
    if (!isHost) { K().damagePlayer(state, target, dm.dmg, 'swarm', events); return; }
    target.hp = Math.max(0, target.hp - dm.dmg);
    events.push({ type: 'patient_hurt', hostId: target.id, unitId: u.id, hp: target.hp });
    if (target.hp === 0) A.combat.restore.loseHost(state, target, 'swarm', events);
  }

  function act(state, u, dt, events) {
    var dm = dims(u);
    if (u.fsm === 'distracted') {
      var fl = A.combat.weapons.flareNear(state, u.x, u.z);
      if (fl) K().flee(state, u, fl.x, fl.z, dm.speed, dt, dm.radius, dm.height);
      else u.fsm = 'idle';
      return;
    }
    // M5 raid units: walls then HQ core (handled in base.raid so beacon / restore waves stay untouched).
    if (u.waveHostId && String(u.waveHostId).indexOf('raid:') === 0) {
      if (A.base.raid && A.base.raid.actRaidUnit(state, u, dt, events)) return;
    }
    if (u.fsm === 'chase' || u.fsm === 'attack') {
      var tp = A.session.players.byId(state, u.targetId);
      var th = tp ? null : hostById(state, u.targetId);
      var tb = tp || th ? null : beaconById(state, u.targetId);
      var isHost = !!th;
      var t = tp || th || tb;
      if (!t || (tp && !K().targetable(tp)) || (th && !RESTORING[th.fsm])) { u.fsm = 'idle'; u.targetId = null; return; }
      if (isHost || tb || u.memory > 0) { u.tx = t.x; u.tz = t.z; }
      var reach = dm.attackRange + (isHost ? C().hosts[th.kind].radius
        : tb ? A.world.build.def('beacon').radius : A.dataApi.bal('movement.capsuleRadius'));
      if (K().dist(u.x, u.z, t.x, t.z) <= reach) {
        u.fsm = 'attack';
        u.yaw = K().yawTo(t.x - u.x, t.z - u.z);
        if (u.attackCd <= 0) {
          if (tb) { u.attackCd = dm.attackCd; A.world.beacon.damage(state, tb, dm.dmg, u.id, events); }
          else attack(state, u, t, isHost, events);
        }
        return;
      }
      u.fsm = 'chase';
      K().seek(state, u, u.tx, u.tz, dm.speed, dt, reach * 0.8, dm.radius, dm.height);
      return;
    }
    if (u.fsm === 'investigate') {
      if (K().seek(state, u, u.tx, u.tz, dm.speed * 0.7, dt, 1.0, dm.radius, dm.height)) u.fsm = 'idle';
    }
  }

  function step(state, dt, events) {
    var c = C();
    var sw = state.combat.swarm;
    var keep = [];
    for (var i = 0; i < sw.length; i++) {
      var u = sw[i];
      if (u.hp <= 0) continue;
      u.attackCd = Math.max(0, u.attackCd - dt);
      var lod = K().lodFor(state, u);
      if (lod.nearestDist > c.swarmLeashDist) continue;
      if (lod.think) think(state, u, lod.thinkDt);
      if (lod.move) act(state, u, dt * lod.moveTicks, events);
      if (u.hp <= 0) continue;
      // Raid units may cross the Haven ring to hit walls / the HQ core (M5).
      if (!(u.waveHostId && String(u.waveHostId).indexOf('raid:') === 0)) K().keepOutOfHaven(state, u, 1);
      if (u.fsm === 'idle') {
        u.idleTimer += dt;
        if (u.idleTimer > c.swarmIdleDespawnSec) continue;
      } else {
        u.idleTimer = 0;
      }
      keep.push(u);
    }
    state.combat.swarm = keep;
  }

  A.combat.swarm = {
    KINDS: KINDS.slice(),
    spawnAt: spawnAt,
    spawnWave: spawnWave,
    spawnBeaconWave: spawnBeaconWave,
    damage: damage,
    step: step
  };
})(globalThis);
