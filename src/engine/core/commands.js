/* ANTIDOTE engine: command queue. Every gameplay change enters as {playerId, seq, type, payload}. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  function createState() { return { pending: [], lastSeq: {} }; }

  function isPlainObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
  }

  function reject(reason) { return { ok: false, reason: reason }; }

  // Immediate validation at submit time. Leader checks are repeated at apply time
  // because leadership can change earlier in the same tick.
  function submit(state, cmd) {
    var cs = A.session.commandset;
    var P = A.session.players;
    if (!isPlainObject(cmd) || typeof cmd.playerId !== 'string' || typeof cmd.type !== 'string' ||
        !Number.isInteger(cmd.seq) || cmd.seq < 0 ||
        (cmd.payload !== undefined && !isPlainObject(cmd.payload))) {
      return reject('bad_shape');
    }
    var def = cs.get(cmd.type);
    if (!def) return reject('unknown_type');
    var player = P.byId(state, cmd.playerId);
    if (!player) return reject('no_player');
    var q = state.cmd;
    var last = q.lastSeq[cmd.playerId];
    if (last !== undefined && cmd.seq <= last) return reject('stale_seq');
    if (def.leaderOnly && !P.isLeader(state, cmd.playerId)) return reject('not_leader');
    var payload = cmd.payload === undefined ? {} : JSON.parse(JSON.stringify(cmd.payload));
    var bad = def.validate ? def.validate(payload, state) : null;
    if (bad) return reject(typeof bad === 'string' ? bad : 'bad_payload');
    var mine = 0;
    for (var i = 0; i < q.pending.length; i++) if (q.pending[i].playerId === cmd.playerId) mine++;
    if (mine >= A.dataApi.bal('session.maxPendingPerPlayer')) return reject('queue_full');
    q.lastSeq[cmd.playerId] = cmd.seq;
    q.pending.push({ playerId: cmd.playerId, seq: cmd.seq, type: cmd.type, payload: payload });
    return { ok: true };
  }

  // Applies this tick's commands sorted by (slot, seq) with the per-player cap.
  // Returns [{cmd, ok, reason}] in apply order.
  function drain(state) {
    var cs = A.session.commandset;
    var P = A.session.players;
    var cap = A.dataApi.bal('session.cmdsPerTickPerPlayer');
    var q = state.cmd;
    var list = q.pending.slice();
    q.pending = [];
    var slotOf = function (c) {
      var p = P.byId(state, c.playerId);
      return p ? p.slot : 99;
    };
    list.sort(function (a, b) { return slotOf(a) - slotOf(b) || a.seq - b.seq; });
    var counts = {};
    var results = [];
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      var res;
      if (!P.byId(state, c.playerId)) {
        res = reject('no_player');
      } else {
        counts[c.playerId] = (counts[c.playerId] || 0) + 1;
        var def = cs.get(c.type);
        if (counts[c.playerId] > cap) res = reject('rate_limited');
        else if (def.leaderOnly && !P.isLeader(state, c.playerId)) res = reject('not_leader');
        else res = def.apply(state, c) || { ok: true };
      }
      results.push({ cmd: c, ok: !!res.ok, reason: res.reason || null, events: res.events || [] });
    }
    return results;
  }

  A.commands = { createState: createState, submit: submit, drain: drain };
})(globalThis);
