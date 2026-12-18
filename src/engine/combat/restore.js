/* ANTIDOTE engine: the Restore sequence. Stunned host + hold E in range -> administering (LOUD,
   administerSec) -> stabilizing (stabilizeSec, swarm waves converge, patient vitals = host.hp) ->
   restored (greet). Releasing E or stepping out of range cancels the administer; the patient dying
   or the rescuer being overwhelmed loses it. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};
  A.combat = A.combat || {};

  function R() { return A.dataApi.balance().restore; }
  function K() { return A.combat.core; }

  function hostById(state, id) { return K().byId(state.combat.hosts, id); }

  // Field Medic survivors + Restorer skills / Field Medic origin shorten the hold.
  function administerSec(state, p) {
    var mul = A.base.survivors.perkMul(state, 'cure_time_mult');
    if (p && A.rpg) mul *= A.rpg.bonuses(state, p.id).administerMul;
    return R().administerSec * mul;
  }

  // Nearest stunned host within administerRange of player p.
  function administerTarget(state, p) {
    var hs = state.combat.hosts;
    var range = R().administerRange;
    var best = null, bd = Infinity;
    for (var i = 0; i < hs.length; i++) {
      if (hs[i].fsm !== 'stunned') continue;
      var d = K().dist(p.x, p.z, hs[i].x, hs[i].z);
      if (d <= range && d < bd) { bd = d; best = hs[i]; }
    }
    return best;
  }

  function setHeld(p, hold) {
    p.administerHeld = !!hold;
    return { ok: true };
  }

  function emitAdminNoise(state, p, h) {
    var nz = A.dataApi.balance().noise;
    A.combat.noise.emit(state, { x: h.x, z: h.z, r: nz.administer, kind: 'administer', by: p.id, heat: 0 });
  }

  function start(state, p, h, events) {
    var nz = A.dataApi.balance().noise;
    h.fsm = 'administering';
    h.rescuerId = p.id;
    p.administering = { hostId: h.id, t: 0 };
    A.combat.noise.emit(state, { x: h.x, z: h.z, r: nz.administer, kind: 'administer', by: p.id, heat: nz.heatAdminister });
    events.push({ type: 'administer_start', playerId: p.id, hostId: h.id });
  }

  function cancel(state, p, h, reason, events) {
    p.administering = null;
    if (h && h.fsm === 'administering') {
      h.fsm = 'stunned';
      h.rescuerId = null;
    }
    events.push({ type: 'administer_cancel', playerId: p.id, hostId: h ? h.id : null, reason: reason });
  }

  function complete(state, p, h, events) {
    var r = R();
    p.administering = null;
    p.items.antidote_vial = Math.max(0, p.items.antidote_vial - 1);
    h.fsm = 'stabilizing';
    h.phaseTimer = 0;
    h.hp = h.maxHp;
    h.rescuerId = p.id;
    for (var w = 0; w < r.swarmWaves; w++) {
      var at = r.waveAtSec[Math.min(w, r.waveAtSec.length - 1)];
      state.combat.waves.push({ hostId: h.id, wave: w, atTick: state.tick + Math.round(at * state.hz), done: false });
    }
    events.push({ type: 'stabilize_start', playerId: p.id, hostId: h.id });
  }

  function restoreHost(state, h, events) {
    var lines = R().greetLines;
    h.fsm = 'restored';
    h.phaseTimer = 0;
    h.hp = h.maxHp;
    h.stunDarts = 0;
    h.targetPlayerId = null;
    if (h.nestId) state.combat.spentNests[h.nestId] = 'restored';
    state.combat.stats.restored++;
    var line = lines[Math.floor(K().roll(state.worldSeed + '|' + h.id + '|greet') * lines.length)];
    events.push({ type: 'host_restored', hostId: h.id, kind: h.kind, playerId: h.rescuerId });
    events.push({ type: 'greet', hostId: h.id, playerId: h.rescuerId, line: line });
  }

  function loseHost(state, h, reason, events) {
    if (h.fsm === 'lost' || h.fsm === 'restored') return;
    var ps = A.session.players.list(state);
    for (var i = 0; i < ps.length; i++) {
      if (ps[i].administering && ps[i].administering.hostId === h.id) ps[i].administering = null;
    }
    h.fsm = 'lost';
    h.phaseTimer = 0;
    state.combat.stats.lost++;
    state.combat.waves = state.combat.waves.filter(function (w) { return w.hostId !== h.id; });
    events.push({ type: 'host_lost', hostId: h.id, reason: reason, playerId: h.rescuerId });
  }

  function stepPlayer(state, p, dt, events) {
    var r = R();
    if (p.administering) {
      var h = hostById(state, p.administering.hostId);
      if (!h || h.fsm !== 'administering') { p.administering = null; return; }
      var reason = !p.administerHeld ? 'released'
        : (p.mode !== 'field' || p.hp <= 0) ? 'interrupted'
        : K().dist(p.x, p.z, h.x, h.z) > r.cancelRange ? 'out_of_range' : null;
      if (reason) { cancel(state, p, h, reason, events); return; }
      var every = Math.round(A.dataApi.bal('noise.administerEverySec') * state.hz);
      p.administering.t += dt;
      if (Math.round(p.administering.t * state.hz) % every === 0) emitAdminNoise(state, p, h);
      if (p.administering.t >= administerSec(state, p) - 1e-9) complete(state, p, h, events);
      return;
    }
    if (!p.administerHeld || p.mode !== 'field' || p.hp <= 0) return;
    var target = administerTarget(state, p);
    if (!target) return;
    if (!A.base.inventory.ensureBelt(p, 'antidote_vial', 1)) {
      p.administerHeld = false;
      events.push({ type: 'no_antidote', playerId: p.id, hostId: target.id });
      return;
    }
    start(state, p, target, events);
  }

  function step(state, dt, events) {
    var r = R();
    var cs = state.combat;
    var ps = A.session.players.list(state);
    var i;
    // Hosts first, so a patient whose administer completes this tick starts stabilizing next tick.
    // A host left in 'administering' with nobody administering (player left) goes back to stunned.
    for (i = 0; i < cs.hosts.length; i++) {
      var h = cs.hosts[i];
      if (h.fsm === 'administering') {
        var owner = false;
        for (var k = 0; k < ps.length; k++) if (ps[k].administering && ps[k].administering.hostId === h.id) owner = true;
        if (!owner) { h.fsm = 'stunned'; h.rescuerId = null; }
      } else if (h.fsm === 'stabilizing') {
        h.phaseTimer += dt;
        if (h.phaseTimer >= r.stabilizeSec - 1e-9) {
          cs.waves = cs.waves.filter(function (w) { return w.hostId !== h.id; });
          restoreHost(state, h, events);
        }
      }
    }
    for (i = 0; i < ps.length; i++) stepPlayer(state, ps[i], dt, events);
    var keep = [];
    for (i = 0; i < cs.waves.length; i++) {
      var w = cs.waves[i];
      var wh = hostById(state, w.hostId);
      if (!wh || wh.fsm !== 'stabilizing') continue;
      if (!w.done && state.tick >= w.atTick) {
        A.combat.swarm.spawnWave(state, wh, w.wave, events);
        w.done = true;
      }
      if (!w.done) keep.push(w);
    }
    cs.waves = keep;
  }

  // hp <= 0: respawn at the Haven with half health; patients being restored nearby (or by this
  // player) are lost. Hardcore: permanent death (no Haven wake).
  function overwhelm(state, p, events) {
    var r = R();
    var c = A.dataApi.balance().combat;
    var fx = p.x, fz = p.z;
    var hs = state.combat.hosts;
    for (var i = 0; i < hs.length; i++) {
      var h = hs[i];
      if (h.fsm !== 'administering' && h.fsm !== 'stabilizing') continue;
      if (h.rescuerId === p.id || K().dist(fx, fz, h.x, h.z) <= r.lostRadius) loseHost(state, h, 'overwhelmed', events);
    }
    p.administering = null;
    p.administerHeld = false;
    p.reloadTimer = 0;
    p.fireReq = false;
    state.combat.stats.overwhelmed++;
    if (state.meta && state.meta.hardcore) {
      p.hp = 0;
      p.dead = true;
      p.overwhelmed = true;
      p.graceTimer = 0;
      p.intent = A.session.players.emptyIntent(false);
      events.push({ type: 'overwhelmed', playerId: p.id, x: fx, z: fz, hardcore: true });
      events.push({ type: 'player_dead', playerId: p.id, x: fx, z: fz, reason: 'hardcore' });
      return;
    }
    var pos = A.session.players.spawnPosition(p.slot);
    p.x = pos.x;
    p.z = pos.z;
    p.y = A.world.chunks.heightAtWorld(state.worldSeed, pos.x, pos.z);
    p.vy = 0;
    p.grounded = true;
    p.vaulting = null;
    p.hp = Math.round(p.maxHp / 2);
    p.graceTimer = c.overwhelmedGraceSec;
    p.overwhelmed = true;
    events.push({ type: 'overwhelmed', playerId: p.id, x: fx, z: fz });
  }

  A.combat.restore = {
    administerTarget: administerTarget,
    administerSec: administerSec,
    setHeld: setHeld,
    loseHost: loseHost,
    overwhelm: overwhelm,
    step: step
  };
})(globalThis);
