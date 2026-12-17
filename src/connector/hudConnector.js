/* ANTIDOTE connector: snapshot -> HUD view-model, and events -> toast text. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  var REASONS = {
    not_leader: 'leader only',
    rate_limited: 'too many commands this tick',
    nothing_here: 'nothing in reach',
    wrong_mode: 'only in Field view',
    no_target: 'no other player to pass to'
  };

  function clockText(clock) {
    var tod = A.clock.timeOfDay(clock);
    var mins = Math.floor(tod * 24 * 60);
    var hh = Math.floor(mins / 60);
    var mm = mins % 60;
    return (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
  }

  function build(state, session) {
    var P = A.session.players;
    var M = A.session.permissions;
    var activeId = session.activeId();
    var players = P.list(state).map(function (p) {
      return {
        id: p.id, name: p.name, slot: p.slot, color: p.color, glyph: p.glyph,
        leader: P.isLeader(state, p.id), local: P.isLocal(state, p), active: p.id === activeId,
        mode: p.mode, safe: p.safe, invulnerable: p.invulnerable, stance: p.stance, sprinting: p.sprinting,
        x: p.x, z: p.z
      };
    });
    var ap = P.byId(state, activeId);
    var active = null;
    if (ap) {
      var s = M.safety(state, ap);
      active = {
        id: ap.id, name: ap.name, color: ap.color, glyph: ap.glyph, mode: ap.mode, view: ap.view,
        grounded: ap.grounded, vaulting: !!ap.vaulting,
        leader: P.isLeader(state, ap.id),
        banner: s.inSafeZone ? 'SAFE' : 'EXPOSED',
        detail: s.inSafeZone
          ? (s.invulnerable ? 'Inside Haven - invulnerable while in ' + ap.mode.toUpperCase() : 'Inside Haven - no immunity in FIELD view')
          : s.distanceToSafety + ' m to safety' + (s.exposed ? ' - VULNERABLE in ' + ap.mode.toUpperCase() : ''),
        safety: s
      };
    }
    return {
      tick: state.tick,
      seedText: state.seedText,
      difficulty: state.difficulty,
      players: players,
      active: active,
      clock: { day: state.clock.day, phase: state.clock.phase, text: clockText(state.clock), tod: A.clock.timeOfDay(state.clock) },
      weather: { raining: state.weather.raining, intensity: state.weather.intensity },
      topology: P.topology(state),
      canPause: M.canPause(state),
      canFullscreenDefense: ap ? M.canFullscreenDefense(state, ap.id) : false,
      chunks: { loaded: state.world.loaded.length, radius: state.world.stream.radius, clusters: state.world.stream.clusters },
      marks: state.marks
    };
  }

  function nameOf(state, id) {
    var p = A.session.players.byId(state, id);
    return p ? p.name : id;
  }

  // Returns {text, kind} or null. Rejections are only shown for this machine's players.
  function formatEvent(e, state, session) {
    switch (e.type) {
      case 'cmd_rejected':
        if (!session.isLocal(e.playerId) || e.cmdType === 'input') return null;
        return { text: nameOf(state, e.playerId) + ': ' + e.cmdType + ' refused (' + (REASONS[e.reason] || e.reason) + ')', kind: 'warn' };
      case 'leader_changed':
        return e.to ? { text: 'Leader is now ' + nameOf(state, e.to), kind: 'info' } : null;
      case 'mode_changed':
        return { text: nameOf(state, e.playerId) + ' -> ' + e.mode.toUpperCase(), kind: 'info' };
      case 'mode_forced':
        return { text: nameOf(state, e.playerId) + ' left Defense (' + e.reason + ')', kind: 'warn' };
      case 'dawn': return { text: 'Dawn - day ' + e.day, kind: 'info' };
      case 'dusk': return { text: 'Dusk falls', kind: 'warn' };
      case 'loot_taken': return { text: nameOf(state, e.playerId) + ' took loot', kind: 'info' };
      case 'nest_cured': return { text: nameOf(state, e.playerId) + ' cured a nest', kind: 'info' };
      case 'difficulty_changed': return { text: 'Difficulty: ' + e.level, kind: 'info' };
      case 'weather_changed': return { text: e.raining ? 'Rain is coming in' : 'The rain clears', kind: 'info' };
      case 'view_changed':
        return session.isLocal(e.playerId) ? { text: nameOf(state, e.playerId) + ': ' + (e.view === 'third' ? 'third' : 'first') + ' person', kind: 'info' } : null;
      case 'hard_landing':
        return session.isLocal(e.playerId) ? { text: nameOf(state, e.playerId) + ': hard landing (' + e.height.toFixed(1) + ' m)', kind: 'warn' } : null;
      default: return null;
    }
  }

  A.connector = A.connector || {};
  A.connector.hud = { build: build, formatEvent: formatEvent };
})(globalThis);
