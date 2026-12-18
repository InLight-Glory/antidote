/* ANTIDOTE net: in-process transport. NetTransport (WebSocket, M10) implements the same interface:
     join(name) -> {ok, playerId, slot, reason}     leave(playerId)
     sendCommand(cmd) -> {ok, reason}               update(dtSec)
     onSnapshot(fn) -> off   (snapshot = {tick, state})
     onEvent(fn) -> off      latest() -> snapshot|null      close()
   Only the transport created with drive:true advances the host. Pure: no DOM or timers. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  function createLocalTransport(host, opts) {
    var o = opts || {};
    var clientId = o.clientId || 'local';
    var drive = o.drive !== false;
    var snapListeners = [];
    var eventListeners = [];
    var latest = null;
    var dirty = true;
    var closed = false;

    var offTick = host.on('tick', function () { dirty = true; });
    var offAll = host.on('*', function (e, type) {
      if (type === 'tick') return;
      for (var i = 0; i < eventListeners.length; i++) eventListeners[i](e);
    });

    function publish() {
      var state = host.getState();
      latest = { tick: state.tick, clientId: clientId, state: state };
      dirty = false;
      for (var i = 0; i < snapListeners.length; i++) snapListeners[i](latest);
    }

    function listen(list, fn) {
      list.push(fn);
      return function () { var i = list.indexOf(fn); if (i >= 0) list.splice(i, 1); };
    }

    return {
      kind: 'local',
      clientId: clientId,
      join: function (name, joinOpts) {
        if (closed) return { ok: false, reason: 'closed' };
        var jo = joinOpts || {};
        var res = host.addPlayer({ name: name, clientId: clientId, origin: jo.origin });
        dirty = true;
        return res;
      },
      leave: function (playerId) {
        var res = host.removePlayer(playerId);
        dirty = true;
        return res;
      },
      sendCommand: function (cmd) {
        if (closed) return { ok: false, reason: 'closed' };
        return host.submit(cmd);
      },
      update: function (dtSec) {
        if (closed) return 0;
        var n = drive ? host.step(dtSec) : 0;
        if (dirty) publish();
        return n;
      },
      onSnapshot: function (fn) { return listen(snapListeners, fn); },
      onEvent: function (fn) { return listen(eventListeners, fn); },
      latest: function () { return latest; },
      close: function () {
        closed = true;
        offTick();
        offAll();
        snapListeners = [];
        eventListeners = [];
      }
    };
  }

  A.net = A.net || {};
  A.net.createLocalTransport = createLocalTransport;
})(globalThis);
