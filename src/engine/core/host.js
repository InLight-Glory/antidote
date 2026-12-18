/* ANTIDOTE engine: session host. One simulation, fixed 60 Hz, commands in, JSON state out.
   The same file will run headless in Node as the LAN server (M10). */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  var MAX_CATCHUP_TICKS = 5;
  var EVENT_LOG_MAX = 1000;

  function createInitialState(seedText, o) {
    var D = A.dataApi;
    var hz = D.bal('session.hz');
    var worldSeed = A.rng.seedFromText(seedText);
    var st = {
      v: 1,
      seedText: String(seedText == null ? '' : seedText),
      worldSeed: worldSeed,
      genVersion: D.bal('world.gen.version'),
      tick: 0,
      hz: hz,
      difficulty: o.difficulty || D.bal('difficulty.default'),
      clock: A.clock.create({ hz: hz }),
      players: A.session.players.createState(o.hostClientId || 'local'),
      cmd: A.commands.createState(),
      world: A.world.chunks.createWorldState(),
      weather: A.world.weather.createState(worldSeed),
      combat: A.combat.core.createState(),
      base: null,
      zones: null,
      raid: null,
      quests: null,
      tutorial: null,
      couch: null,
      meta: { saveVersion: A.base.core.SAVE_VERSION, hardcore: !!o.hardcore, tacticalPause: false },
      marks: {},
      ids: {}
    };
    st.base = A.base.core.createState(st);
    st.zones = A.world.zones.createState(st);
    A.world.hive.migrate(st);
    st.raid = A.base.raid.createState();
    st.quests = A.rpg.createQuests();
    st.tutorial = A.session.tutorial.createState({ hardcore: !!o.hardcore });
    st.couch = A.session.couch.createState(st);
    st.alerts = [];
    return st;
  }

  function createHost(seedText, options) {
    var o = options || {};
    var state = o.fromState ? JSON.parse(JSON.stringify(o.fromState)) : createInitialState(seedText, o);
    if (o.fromState) {
      A.combat.core.migrate(state);
      A.base.core.migrate(state);
      A.world.zones.migrate(state);
      A.base.raid.migrate(state);
      A.rpg.migrate(state);
      A.world.hive.migrate(state);
      A.session.tutorial.migrate(state);
      A.session.couch.migrate(state);
      if (!state.meta) state.meta = { saveVersion: A.base.core.SAVE_VERSION };
      if (typeof state.meta.hardcore !== 'boolean') state.meta.hardcore = false;
    }
    var bus = A.events.createEventBus();
    var log = [];
    var accumulator = 0;
    var dt = 1 / state.hz;

    function emitAll(events) {
      for (var i = 0; i < events.length; i++) {
        var e = events[i];
        e.tick = state.tick;
        log.push(e);
        if (log.length > EVENT_LOG_MAX) log.shift();
        bus.emit(e.type, e);
      }
      return events;
    }

    function rejected(cmd, reason) {
      return { type: 'cmd_rejected', playerId: cmd && cmd.playerId, seq: cmd && cmd.seq, cmdType: cmd && cmd.type, reason: reason };
    }

    function addPlayer(opts) {
      var res = A.session.players.add(state, opts);
      if (!res.ok) return { ok: false, reason: res.reason };
      A.session.couch.rebuildPanes(state);
      var events = res.events.concat(A.session.permissions.refreshPlayer(state, res.player));
      events = events.concat(A.world.chunks.stepStreaming(state));
      emitAll(events);
      return { ok: true, playerId: res.player.id, slot: res.player.slot };
    }

    function removePlayer(id) {
      var res = A.session.players.remove(state, id);
      if (!res.ok) return res;
      A.session.couch.rebuildPanes(state);
      emitAll(res.events.concat(A.world.chunks.stepStreaming(state)));
      return { ok: true };
    }

    function submit(cmd) {
      var res = A.commands.submit(state, cmd);
      if (!res.ok) emitAll([rejected(cmd, res.reason)]);
      return res;
    }

    function applyCommands(cmds) {
      var out = [];
      for (var i = 0; i < cmds.length; i++) out.push(submit(cmds[i]));
      return out;
    }

    function tick() {
      state.tick++;
      var events = [];
      var results = A.commands.drain(state);
      for (var i = 0; i < results.length; i++) {
        var r = results[i];
        events = events.concat(r.ok ? r.events : [rejected(r.cmd, r.reason)]);
      }
      // M6 tactical pause: commands still apply (orders / pause toggle) but the world clock freezes.
      if (state.meta && state.meta.tacticalPause) {
        events = events.concat(A.session.permissions.refreshAll(state));
        emitAll(events);
        bus.emit('tick', { tick: state.tick, paused: true });
        return { tick: state.tick, events: events, paused: true };
      }
      events = events.concat(A.session.players.stepMovement(state, dt));
      events = events.concat(A.session.permissions.refreshAll(state));
      var clockEv = A.clock.stepTicks(state.clock, 1);
      events = events.concat(clockEv);
      events = events.concat(A.world.weather.step(state, dt));
      events = events.concat(A.combat.core.step(state, dt, events));
      events = events.concat(A.base.core.step(state, dt, events));
      events = events.concat(A.world.zones.step(state, dt, events));
      events = events.concat(A.base.raid.step(state, dt, clockEv));
      events = events.concat(A.world.defense.step(state, dt, []));
      // Survivors RTS after raid/defense so morale/alerts see this tick's events.
      events = events.concat(A.base.orders.step(state, dt, events));
      // RPG XP/quests after combat/base/zone/raid events so grants see this tick.
      events = events.concat(A.rpg.step(state, dt, events));
      events = events.concat(A.world.hive.step(state, dt, events));
      events = events.concat(A.session.tutorial.step(state, dt, events));
      events = events.concat(A.session.couch.step(state, dt, events));
      events = events.concat(A.world.chunks.stepStreaming(state));
      emitAll(events);
      bus.emit('tick', { tick: state.tick });
      return { tick: state.tick, events: events };
    }

    // Fixed-step driver: step() = one tick; step(dtSec) accumulates real time.
    function step(dtSec) {
      if (dtSec === undefined) { tick(); return 1; }
      accumulator = Math.min(accumulator + Math.max(0, dtSec), MAX_CATCHUP_TICKS * dt);
      var n = 0;
      while (accumulator >= dt - 1e-9) {
        tick();
        accumulator -= dt;
        n++;
      }
      return n;
    }

    function status(playerId) {
      var P = A.session.players;
      var M = A.session.permissions;
      var p = P.byId(state, playerId);
      if (!p) return null;
      return {
        safety: M.safety(state, p),
        isLeader: P.isLeader(state, playerId),
        topology: P.topology(state),
        canPause: M.canPause(state),
        canFullscreenDefense: M.canFullscreenDefense(state, playerId)
      };
    }

    return {
      addPlayer: addPlayer,
      removePlayer: removePlayer,
      submit: submit,
      applyCommands: applyCommands,
      tick: tick,
      step: step,
      status: status,
      getState: function () { return JSON.parse(JSON.stringify(state)); },
      peekState: function () { return state; },
      getChunk: function (key) { return A.world.chunks.chunkView(state, key); },
      hash: function () { return A.rng.hashSeed(JSON.stringify(state)); },
      on: bus.on,
      drainEvents: function () { var out = log; log = []; return out; }
    };
  }

  A.host = { createHost: createHost, createInitialState: createInitialState };
})(globalThis);
