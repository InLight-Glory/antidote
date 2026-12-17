/* ANTIDOTE engine: registered command types. Every entry MUST declare leaderOnly (test T08). */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  function finiteIn(v, lo, hi) { return typeof v === 'number' && isFinite(v) && v >= lo && v <= hi; }
  function optBool(v) { return v === undefined || typeof v === 'boolean'; }

  var defs = {};

  function register(def) {
    if (typeof def.leaderOnly !== 'boolean') throw new Error('[Engine:commandset] ' + def.type + ' must declare leaderOnly');
    defs[def.type] = def;
  }

  register({
    type: 'input',
    leaderOnly: false,
    validate: function (p) {
      var keys = ['mx', 'mz', 'turn'];
      for (var i = 0; i < keys.length; i++) {
        if (p[keys[i]] !== undefined && !finiteIn(p[keys[i]], -1, 1)) return 'bad_payload';
      }
      if (!optBool(p.sprint) || !optBool(p.crouch)) return 'bad_payload';
      return null;
    },
    apply: function (state, cmd) {
      var pl = A.session.players.byId(state, cmd.playerId);
      var p = cmd.payload;
      pl.intent = { mx: p.mx || 0, mz: p.mz || 0, turn: p.turn || 0, sprint: !!p.sprint, crouch: !!p.crouch };
      return { ok: true };
    }
  });

  register({
    type: 'setMode',
    leaderOnly: false, // 'defense' is leader-only; enforced per mode in permissions.setMode
    validate: function (p) { return A.session.permissions.MODES.indexOf(p.mode) < 0 ? 'bad_mode' : null; },
    apply: function (state, cmd) { return A.session.permissions.setMode(state, cmd.playerId, cmd.payload.mode); }
  });

  register({
    type: 'passLeadership',
    leaderOnly: true,
    validate: function (p) {
      return p.toSlot === undefined || Number.isInteger(p.toSlot) ? null : 'bad_payload';
    },
    apply: function (state, cmd) { return A.session.players.passLeadership(state, cmd.playerId, cmd.payload.toSlot); }
  });

  register({
    type: 'setDifficulty',
    leaderOnly: true,
    validate: function (p) {
      return Object.prototype.hasOwnProperty.call(A.dataApi.bal('difficulty.levels'), p.level) ? null : 'bad_payload';
    },
    apply: function (state, cmd) {
      var from = state.difficulty;
      state.difficulty = cmd.payload.level;
      return { ok: true, events: [{ type: 'difficulty_changed', from: from, level: state.difficulty }] };
    }
  });

  register({
    type: 'markPoi',
    leaderOnly: false,
    validate: function (p) {
      var lim = A.dataApi.bal('world.limit');
      return finiteIn(p.x, -lim, lim) && finiteIn(p.z, -lim, lim) ? null : 'bad_payload';
    },
    apply: function (state, cmd) {
      var list = state.marks[cmd.playerId] = state.marks[cmd.playerId] || [];
      list.push({ x: Math.round(cmd.payload.x * 10) / 10, z: Math.round(cmd.payload.z * 10) / 10 });
      if (list.length > 8) list.shift();
      return { ok: true };
    }
  });

  register({
    type: 'interact',
    leaderOnly: false,
    validate: function () { return null; },
    apply: function (state, cmd) { return A.world.chunks.interact(state, cmd.playerId); }
  });

  register({
    type: 'leave',
    leaderOnly: false,
    validate: function () { return null; },
    apply: function (state, cmd) { return A.session.players.remove(state, cmd.playerId); }
  });

  A.session = A.session || {};
  A.session.commandset = {
    get: function (type) { return Object.prototype.hasOwnProperty.call(defs, type) ? defs[type] : null; },
    types: function () { return Object.keys(defs).sort(); },
    register: register
  };
})(globalThis);
