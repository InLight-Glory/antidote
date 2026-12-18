/* ANTIDOTE engine: view modes, safe-zone rule, pause/fullscreen preconditions.
   Enforced here (and server-side in LAN later), never only hidden in the UI. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  var MODES = ['field', 'map', 'defense'];
  var LEADER_MODES = { defense: true };

  function haven(state) { return state.world.haven; }

  function distanceToHaven(state, p) {
    var h = haven(state);
    var dx = p.x - h.x;
    var dz = p.z - h.z;
    return Math.sqrt(dx * dx + dz * dz);
  }

  function inSafeZone(state, p) { return distanceToHaven(state, p) <= haven(state).radius; }

  // Invulnerable only in Map/Defense AND inside the Haven. Field mode never grants it.
  function isInvulnerable(state, p) { return p.mode !== 'field' && inSafeZone(state, p); }

  function safety(state, p) {
    var d = distanceToHaven(state, p);
    var r = haven(state).radius;
    var safe = d <= r;
    return {
      inSafeZone: safe,
      invulnerable: p.mode !== 'field' && safe,
      exposed: p.mode !== 'field' && !safe,
      distanceToSafety: safe ? 0 : Math.round((d - r) * 10) / 10
    };
  }

  function canSetMode(state, playerId, mode) {
    var P = A.session.players;
    if (MODES.indexOf(mode) < 0) return { ok: false, reason: 'bad_mode' };
    if (!P.byId(state, playerId)) return { ok: false, reason: 'no_player' };
    if (LEADER_MODES[mode] && !P.isLeader(state, playerId)) return { ok: false, reason: 'not_leader' };
    // M5: Defense also requires standing near an outpost (HQ or a restored-zone marker).
    if (mode === 'defense') {
      var near = A.base.outpost.canAccessDefense(state, playerId);
      if (!near.ok) return near;
    }
    return { ok: true };
  }

  function setMode(state, playerId, mode) {
    var chk = canSetMode(state, playerId, mode);
    if (!chk.ok) return chk;
    var p = A.session.players.byId(state, playerId);
    if (p.suspended) return { ok: false, reason: 'suspended' };
    if (p.mode === mode) return { ok: true, events: [] };
    var from = p.mode;
    p.mode = mode;
    if (mode !== 'field') {
      p.intent = A.session.players.emptyIntent(p.intent.crouch);
    }
    var events = [{ type: 'mode_changed', playerId: playerId, from: from, mode: mode }];
    if (A.session.couch) events = events.concat(A.session.couch.onModeChanged(state, playerId, from, mode));
    return { ok: true, events: events.concat(refreshPlayer(state, p)) };
  }

  function allInSafeZone(state) {
    var P = A.session.players;
    var ps = P.list(state);
    var any = false;
    for (var i = 0; i < ps.length; i++) {
      if (!P.isLocal(state, ps[i])) continue;
      any = true;
      if (!inSafeZone(state, ps[i])) return false;
    }
    return any;
  }

  // Couch or solo only, and every local player inside the Haven. Never with any remote player.
  // Hardcore disables tactical / Esc world pause.
  function canPause(state) {
    if (state.meta && state.meta.hardcore) return false;
    var topo = A.session.players.topology(state);
    if (topo !== 'solo' && topo !== 'couch') return false;
    return allInSafeZone(state);
  }

  function canFullscreenDefense(state, playerId) {
    return A.session.players.isLeader(state, playerId) && canPause(state);
  }

  // Caches derived safety flags on the player and returns transition events.
  // Leaving Defense access range while in Defense forces Field (same as losing leadership).
  function refreshPlayer(state, p) {
    var s = safety(state, p);
    var events = [];
    if (s.inSafeZone !== p.safe) {
      events.push({ type: s.inSafeZone ? 'safe_enter' : 'safe_exit', playerId: p.id });
    }
    p.safe = s.inSafeZone;
    // Suspended (fullscreen Defense) and post-exit grace force invulnerability.
    var grace = A.session.couch && A.session.couch.inGrace(state, p.id);
    p.invulnerable = s.invulnerable || !!p.suspended || grace;
    if (s.exposed && !p.suspended) {
      p.stance = 'crouch';
      p.sprinting = false;
    }
    if (p.mode === 'defense' && !A.base.outpost.nearOutpost(state, p)) {
      p.mode = 'field';
      events.push({ type: 'mode_changed', playerId: p.id, from: 'defense', mode: 'field', reason: 'not_near_outpost' });
      if (A.session.couch) events = events.concat(A.session.couch.onModeChanged(state, p.id, 'defense', 'field'));
    }
    return events;
  }

  function refreshAll(state) {
    var ps = A.session.players.list(state);
    var events = [];
    for (var i = 0; i < ps.length; i++) events = events.concat(refreshPlayer(state, ps[i]));
    return events;
  }

  A.session = A.session || {};
  A.session.permissions = {
    MODES: MODES.slice(),
    distanceToHaven: distanceToHaven,
    inSafeZone: inSafeZone,
    isInvulnerable: isInvulnerable,
    safety: safety,
    canSetMode: canSetMode,
    setMode: setMode,
    allInSafeZone: allInSafeZone,
    canPause: canPause,
    canFullscreenDefense: canFullscreenDefense,
    refreshPlayer: refreshPlayer,
    refreshAll: refreshAll
  };
})(globalThis);
