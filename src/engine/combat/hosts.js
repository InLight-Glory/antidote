/* ANTIDOTE engine: hosts (the infected; patients, never killed). One host per uncured nest spawns
   when its chunk is loaded (cap `maxHosts`, nearest nests first). FSM:
   idle/patrol/investigate/chase (wild) -> stunned (tranq) -> administering -> stabilizing -> restored,
   or lost when the restore fails. Darts and baton shoves are the only things that touch them. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};
  A.combat = A.combat || {};

  var KINDS = ['drifter', 'howler', 'brute'];
  var WILD = { idle: true, patrol: true, investigate: true, chase: true };

  function C() { return A.dataApi.balance().combat; }
  function K() { return A.combat.core; }
  function dims(h) { return C().hosts[h.kind]; }

  function isWild(h) { return !!WILD[h.fsm]; }

  function spawnAt(state, kind, x, z, opts) {
    var o = opts || {};
    if (KINDS.indexOf(kind) < 0) throw new Error('[Engine:hosts] unknown host kind ' + kind);
    var d = C().hosts[kind];
    var id = A.ids.nextId(state, 'ho');
    var h = {
      id: id, kind: kind, nestId: o.nestId || null, chunk: o.chunk || null,
      homeX: x, homeZ: z, x: x, z: z, y: A.world.chunks.heightAtWorld(state.worldSeed, x, z),
      yaw: o.yaw || 0, hp: d.maxHp, maxHp: d.maxHp,
      fsm: 'idle', stunDarts: 0, stunNeeded: d.stunNeeded, alertTimer: 0, targetPlayerId: null,
      phaseTimer: K().roll(id + '|idle|' + state.worldSeed) * C().patrolPauseSec,
      tx: x, tz: z, memory: 0, hitCd: 0, staggerTimer: 0, lastDartTick: -1, screamCd: 0, rescuerId: null
    };
    state.combat.hosts.push(h);
    return h;
  }

  function kindForNest(state, nest) {
    var w = C().kindWeights;
    var ws = { drifter: w.drifter, howler: w.howler, brute: w.brute * (nest.tier === 2 ? 2 : 1) };
    var total = ws.drifter + ws.howler + ws.brute;
    var r = K().roll(state.worldSeed + '|' + nest.id + '|kind') * total;
    for (var i = 0; i < KINDS.length; i++) {
      r -= ws[KINDS[i]];
      if (r < 0) return KINDS[i];
    }
    return 'drifter';
  }

  function spawnPos(state, nest) {
    var a = K().roll(state.worldSeed + '|' + nest.id + '|spawn') * Math.PI * 2;
    var off = C().hostSpawnOffset;
    return { x: nest.x + Math.cos(a) * off, z: nest.z + Math.sin(a) * off, yaw: a };
  }

  // Despawns wild/stunned hosts whose nest chunk unloaded, lets far restored hosts head home,
  // then fills up to maxHosts from the nearest uncured nests in loaded, non-home chunks.
  function spawnPass(state, events) {
    var c = C();
    var cs = state.combat;
    var CH = A.world.chunks;
    var loaded = {};
    var i;
    for (i = 0; i < state.world.loaded.length; i++) loaded[state.world.loaded[i]] = true;
    var keep = [];
    for (i = 0; i < cs.hosts.length; i++) {
      var h = cs.hosts[i];
      if (h.chunk && !loaded[h.chunk] && (isWild(h) || h.fsm === 'stunned')) continue;
      if (h.fsm === 'restored' && !A.base.outpost.inHq(state, h.x, h.z) &&
          K().nearestPlayer(state, h.x, h.z, null).d > A.dataApi.bal('restore.restoredLeaveDist')) {
        events.push({ type: 'host_departed', hostId: h.id });
        continue;
      }
      keep.push(h);
    }
    cs.hosts = keep;
    var active = 0;
    var have = {};
    for (i = 0; i < keep.length; i++) {
      if (keep[i].nestId) have[keep[i].nestId] = true;
      if (keep[i].fsm !== 'restored' && keep[i].fsm !== 'lost') active++;
    }
    if (active >= c.maxHosts) return;
    var cands = [];
    for (i = 0; i < state.world.loaded.length; i++) {
      var key = state.world.loaded[i];
      var pc = A.ids.parseChunkKey(key);
      if (CH.isHomeChunk(pc.cx, pc.cz)) continue;
      var spec = CH.getSpec(state, key);
      var entry = state.world.chunkState[key];
      var cured = entry ? entry.cured : [];
      for (var n = 0; n < spec.nests.length; n++) {
        var nest = spec.nests[n];
        if (have[nest.id] || cs.spentNests[nest.id] || cured.indexOf(nest.id) >= 0) continue;
        var pos = spawnPos(state, nest);
        var d = K().nearestPlayer(state, pos.x, pos.z, null).d;
        if (d < c.spawnMinPlayerDist) continue;
        cands.push({ nest: nest, key: key, pos: pos, d: d });
      }
    }
    cands.sort(function (a, b) { return a.d - b.d || (a.nest.id < b.nest.id ? -1 : 1); });
    for (i = 0; i < cands.length && active < c.maxHosts; i++) {
      var cd = cands[i];
      var nh = spawnAt(state, kindForNest(state, cd.nest), cd.pos.x, cd.pos.z, { nestId: cd.nest.id, chunk: cd.key, yaw: cd.pos.yaw });
      active++;
      events.push({ type: 'host_spawned', hostId: nh.id, kind: nh.kind, nestId: cd.nest.id });
    }
  }

  function stun(state, h, p, head, events) {
    h.fsm = 'stunned';
    h.phaseTimer = C().hostStunSec;
    h.targetPlayerId = null;
    h.memory = 0;
    h.staggerTimer = 0;
    events.push({ type: 'host_stunned', hostId: h.id, kind: h.kind, playerId: p ? p.id : null, head: !!head });
  }

  // A dart reached host `h`. Returns the effect: 'stunned' | 'hit' | 'none'.
  function tranqHit(state, h, head, p, events) {
    if (!isWild(h)) return 'none';
    h.stunDarts += head ? A.dataApi.bal('restore.tranqHeadMul') : 1;
    h.lastDartTick = state.tick;
    if (h.stunDarts >= h.stunNeeded - 1e-9) { stun(state, h, p, head, events); return 'stunned'; }
    alertTo(h, p, events);
    events.push({ type: 'host_hit', hostId: h.id, playerId: p.id, darts: h.stunDarts, needed: h.stunNeeded });
    return 'hit';
  }

  function alertTo(h, p, events) {
    if (h.fsm !== 'chase' || h.targetPlayerId !== p.id) events.push({ type: 'host_alerted', hostId: h.id, playerId: p.id });
    h.fsm = 'chase';
    h.targetPlayerId = p.id;
    h.tx = p.x;
    h.tz = p.z;
    h.memory = C().loseSightSec;
  }

  // Baton on a host: displaced and staggered, never hurt.
  function shove(state, h, p, events) {
    var c = C();
    var dx = h.x - p.x, dz = h.z - p.z;
    var d = Math.sqrt(dx * dx + dz * dz);
    if (d < 1e-6) { dx = -Math.sin(p.yaw); dz = -Math.cos(p.yaw); d = 1; }
    var dm = dims(h);
    K().moveUnit(state, h, dx / d * c.shoveDist, dz / d * c.shoveDist, dm.radius, dm.height);
    K().keepOutOfHaven(state, h, 1);
    h.staggerTimer = c.staggerSec;
    alertTo(h, p, events);
    events.push({ type: 'host_shoved', hostId: h.id, playerId: p.id });
  }

  function scream(state, h, events) {
    var nz = A.dataApi.balance().noise;
    A.combat.noise.emit(state, { x: h.x, z: h.z, r: nz.howlerScream, kind: 'scream', by: h.id, heat: nz.heatScream });
    h.screamCd = C().screamCooldownSec;
    events.push({ type: 'howler_scream', hostId: h.id, x: h.x, z: h.z });
  }

  function think(state, h, thinkDt, events) {
    var c = C();
    var dm = dims(h);
    var seen = A.combat.senses.seenPlayer(state, h, dm.sight, false);
    if (seen) {
      alertTo(h, seen, events);
      if (h.kind === 'howler' && h.screamCd <= 0) scream(state, h, events);
      return;
    }
    if (h.fsm === 'chase') {
      h.memory -= thinkDt;
      var t = A.session.players.byId(state, h.targetPlayerId);
      if (h.memory <= 0 || !K().targetable(t)) {
        h.fsm = 'investigate';
        h.alertTimer = c.investigateSec;
        h.targetPlayerId = null;
        h.memory = 0;
      }
      return;
    }
    var n = A.combat.noise.loudestHeard(state, h.x, h.z, dm.hear, h.id);
    if (n) {
      h.fsm = 'investigate';
      h.tx = n.x;
      h.tz = n.z;
      h.alertTimer = c.investigateSec;
    }
  }

  function act(state, h, dt, events) {
    var c = C();
    var dm = dims(h);
    var flare = A.combat.weapons.flareNear(state, h.x, h.z);
    if (flare) { K().flee(state, h, flare.x, flare.z, dm.chase, dt, dm.radius, dm.height); return; }
    if (h.fsm === 'chase') {
      var t = A.session.players.byId(state, h.targetPlayerId);
      if (t && K().targetable(t) && h.memory > 0) { h.tx = t.x; h.tz = t.z; }
      if (t && K().targetable(t) && K().dist(h.x, h.z, t.x, t.z) <= c.hostHitRange) {
        h.yaw = K().yawTo(t.x - h.x, t.z - h.z);
        if (h.hitCd <= 0) {
          K().damagePlayer(state, t, dm.hitDmg, 'host', events);
          h.hitCd = dm.hitCd;
        }
        return;
      }
      K().seek(state, h, h.tx, h.tz, dm.chase, dt, 1.0, dm.radius, dm.height);
      return;
    }
    if (h.fsm === 'investigate') {
      if (K().seek(state, h, h.tx, h.tz, dm.walk * 1.5, dt, 1.0, dm.radius, dm.height)) {
        h.alertTimer -= dt;
        if (h.alertTimer <= 0) { h.fsm = 'idle'; h.phaseTimer = c.patrolPauseSec; }
      }
      return;
    }
    if (h.fsm === 'idle') {
      h.phaseTimer -= dt;
      if (h.phaseTimer > 0) return;
      var key = h.id + '|patrol|' + state.tick;
      var a = K().roll(key + 'a') * Math.PI * 2;
      var r = K().roll(key + 'r') * c.patrolRadius;
      h.tx = h.homeX + Math.cos(a) * r;
      h.tz = h.homeZ + Math.sin(a) * r;
      h.fsm = 'patrol';
      return;
    }
    if (K().seek(state, h, h.tx, h.tz, dm.walk, dt, 0.3, dm.radius, dm.height)) {
      h.fsm = 'idle';
      h.phaseTimer = c.patrolPauseSec * (0.5 + K().roll(h.id + '|pause|' + state.tick));
    }
  }

  // Restored hosts stay near their rescuer; base.survivors decides when they escort, wait, appeal
  // or leave.
  function follow(state, h, dt) {
    var dm = dims(h);
    var resc = A.session.players.byId(state, h.rescuerId) || K().nearestPlayer(state, h.x, h.z, null).p;
    if (!resc) return;
    var fd = A.dataApi.bal('restore.restoredFollowDist');
    if (K().dist(h.x, h.z, resc.x, resc.z) > fd) K().seek(state, h, resc.x, resc.z, dm.walk * 2.5, dt, fd - 1, dm.radius, dm.height);
    else h.yaw = K().yawTo(resc.x - h.x, resc.z - h.z);
  }

  // Returns false when the host should be removed.
  function stepHost(state, h, dt, events) {
    var c = C();
    switch (h.fsm) {
      case 'lost':
        h.phaseTimer += dt;
        return h.phaseTimer < A.dataApi.bal('restore.lostLingerSec');
      case 'administering':
      case 'stabilizing':
        return true;
      case 'stunned':
        h.phaseTimer -= dt;
        if (h.phaseTimer <= 0) {
          h.fsm = 'idle';
          h.phaseTimer = c.patrolPauseSec;
          h.stunDarts = 0;
          events.push({ type: 'host_woke', hostId: h.id });
        }
        return true;
      case 'restored':
        A.base.survivors.moveRestored(state, h, dt);
        return true;
      default:
        break;
    }
    h.hitCd = Math.max(0, h.hitCd - dt);
    h.screamCd = Math.max(0, h.screamCd - dt);
    if (h.staggerTimer > 0) { h.staggerTimer = Math.max(0, h.staggerTimer - dt); return true; }
    if (h.stunDarts > 0 && state.tick - h.lastDartTick > c.dartFadeSec * state.hz) h.stunDarts = 0;
    var lod = K().lodFor(state, h);
    if (lod.think) think(state, h, lod.thinkDt, events);
    if (lod.move) act(state, h, dt * lod.moveTicks, events);
    K().keepOutOfHaven(state, h, 1);
    return true;
  }

  function step(state, dt, events) {
    if (state.tick % C().spawnEveryTicks === 0) spawnPass(state, events);
    var hs = state.combat.hosts;
    var keep = [];
    for (var i = 0; i < hs.length; i++) if (stepHost(state, hs[i], dt, events)) keep.push(hs[i]);
    state.combat.hosts = keep;
  }

  A.combat.hosts = {
    KINDS: KINDS.slice(),
    isWild: isWild,
    spawnAt: spawnAt,
    spawnPass: spawnPass,
    kindForNest: kindForNest,
    tranqHit: tranqHit,
    shove: shove,
    stun: stun,
    follow: follow,
    step: step
  };
})(globalThis);
