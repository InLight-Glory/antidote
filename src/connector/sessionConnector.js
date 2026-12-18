/* ANTIDOTE connector: owns the session host + transports and the local player roster.
   Everything the view does to the world goes through transport.sendCommand. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  function start(opts) {
    var o = opts || {};
    var max = A.dataApi.bal('session.maxPlayers');
    var localCount = Math.max(1, Math.min(max, o.localPlayers || 1));
    var remoteCount = Math.max(0, Math.min(max - localCount, o.remotePlayers || 0));
    var host = o.fromState
      ? A.host.createHost(null, { fromState: o.fromState })
      : A.host.createHost(o.seedText, { difficulty: o.difficulty, hardcore: !!o.hardcore });
    var transport = A.net.createLocalTransport(host, { clientId: 'local' });
    var remotes = [];
    var transportOf = {};
    var seqs = {};
    var local = [];

    // A loaded save already holds its players: reattach them (and continue their command seq).
    if (o.fromState) {
      var st = host.peekState();
      var byClient = {};
      var saved = A.session.players.list(st);
      for (var s = 0; s < saved.length; s++) {
        var sp = saved[s];
        seqs[sp.id] = st.cmd.lastSeq[sp.id] || 0;
        if (sp.clientId === transport.clientId) {
          local.push(sp.id);
          transportOf[sp.id] = transport;
          continue;
        }
        var rt = byClient[sp.clientId] = byClient[sp.clientId] || A.net.createLocalTransport(host, { clientId: sp.clientId, drive: false });
        remotes.push({ transport: rt, playerId: sp.id });
        transportOf[sp.id] = rt;
      }
      localCount = local.length ? 0 : 1;
      remoteCount = 0;
    }

    var origin = o.origin || 'ranger';
    for (var i = 0; i < localCount; i++) {
      var r = transport.join('P' + (i + 1), { origin: origin });
      if (!r.ok) { console.error('[Connector:session] join failed: ' + r.reason); continue; }
      local.push(r.playerId);
      transportOf[r.playerId] = transport;
    }
    // Simulated LAN machines: separate non-driving transports with their own clientId.
    for (var j = 0; j < remoteCount; j++) {
      var t = A.net.createLocalTransport(host, { clientId: 'lan-' + (j + 1), drive: false });
      var rr = t.join('LAN' + (j + 1), { origin: origin });
      if (!rr.ok) { console.error('[Connector:session] remote join failed: ' + rr.reason); continue; }
      remotes.push({ transport: t, playerId: rr.playerId });
      transportOf[rr.playerId] = t;
    }

    var activeIndex = 0;

    function send(playerId, type, payload) {
      var t = transportOf[playerId];
      if (!t) return { ok: false, reason: 'no_transport' };
      seqs[playerId] = (seqs[playerId] || 0) + 1;
      return t.sendCommand({ playerId: playerId, seq: seqs[playerId], type: type, payload: payload });
    }

    function joinLocal(name, joinOpts) {
      var max = A.dataApi.bal('session.maxPlayers');
      if (local.length + remotes.length >= max) return { ok: false, reason: 'full' };
      var jo = joinOpts || {};
      var r = transport.join(name || ('P' + (local.length + 1)), { origin: jo.origin || origin });
      if (!r.ok) return r;
      local.push(r.playerId);
      transportOf[r.playerId] = transport;
      seqs[r.playerId] = 0;
      return { ok: true, playerId: r.playerId };
    }

    function leaveLocal(playerId) {
      var ix = local.indexOf(playerId);
      if (ix < 0) return { ok: false, reason: 'not_local' };
      if (local.length <= 1) return { ok: false, reason: 'last_local' };
      var t = transportOf[playerId];
      if (t && t.leave) t.leave(playerId);
      else host.removePlayer(playerId);
      local.splice(ix, 1);
      delete transportOf[playerId];
      delete seqs[playerId];
      if (activeIndex >= local.length) activeIndex = 0;
      return { ok: true };
    }

    return {
      transport: transport,
      localIds: local,
      remoteIds: remotes.map(function (x) { return x.playerId; }),
      send: send,
      joinLocal: joinLocal,
      leaveLocal: leaveLocal,
      update: function (dt) {
        var n = transport.update(dt);
        for (var k = 0; k < remotes.length; k++) remotes[k].transport.update(0);
        return n;
      },
      snapshot: function () { return transport.latest(); },
      saveState: function () { return host.getState(); },
      loaded: !!o.fromState,
      activeId: function () { return local[activeIndex] || null; },
      nextLocal: function () {
        activeIndex = (activeIndex + 1) % Math.max(1, local.length);
        return local[activeIndex];
      },
      onEvent: function (fn) { return transport.onEvent(fn); },
      isLocal: function (id) { return local.indexOf(id) >= 0; }
    };
  }

  A.connector = A.connector || {};
  A.connector.session = { start: start };
})(globalThis);
