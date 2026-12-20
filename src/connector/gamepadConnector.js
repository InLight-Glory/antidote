/* ANTIDOTE connector: poll Gamepad API → padmap → commands per bound local seat (M9).
   Index 0 is reserved for keyboard+mouse (P1); pads bind to later local seats in join order. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  function create(session, opts) {
    var o = opts || {};
    var notify = o.notify || function () {};
    var bindings = {}; // gamepad.index -> playerId
    var prevEdge = {}; // padIndex -> { action: bool }
    var holdE = {};

    function locals() {
      return (session.localIds || []).slice();
    }

    function unboundSeats() {
      var used = {};
      Object.keys(bindings).forEach(function (k) { used[bindings[k]] = true; });
      var ids = locals();
      var out = [];
      // Skip first local (KB+M). Pads claim the rest.
      for (var i = 1; i < ids.length; i++) if (!used[ids[i]]) out.push(ids[i]);
      return out;
    }

    function bindPad(index, playerId) {
      bindings[index] = playerId;
      notify('Gamepad ' + (index + 1) + ' -> ' + playerId, 'info');
    }

    function poll() {
      if (!root.navigator || typeof root.navigator.getGamepads !== 'function') return;
      var pads = root.navigator.getGamepads();
      if (!pads) return;
      var free = unboundSeats();
      for (var i = 0; i < pads.length; i++) {
        var pad = pads[i];
        if (!pad) continue;
        if (!bindings[pad.index]) {
          // Press A (button 0) to claim a free seat.
          var claim = A.session.padmap.pressed(pad.buttons, 0);
          if (claim && free.length) {
            bindPad(pad.index, free.shift());
          }
          continue;
        }
        var playerId = bindings[pad.index];
        if (!session.isLocal(playerId)) continue;
        var snap = session.snapshot();
        if (!snap) continue;
        var pl = A.session.players.byId(snap.state, playerId);
        if (!pl || pl.suspended) continue;

        var mapped = A.session.padmap.mapPad(pad);
        session.send(playerId, 'input', mapped.intent);

        if (mapped.holdAdminister !== !!holdE[playerId]) {
          holdE[playerId] = mapped.holdAdminister;
          session.send(playerId, 'administer', { hold: mapped.holdAdminister });
        }

        var edge = prevEdge[pad.index] || {};
        var next = {};
        for (var a = 0; a < mapped.actions.length; a++) {
          var act = mapped.actions[a];
          next[act] = true;
          if (edge[act]) continue;
          if (act === 'fire') session.send(playerId, 'fire', {});
          else if (act === 'reload') session.send(playerId, 'reload', {});
          else if (act === 'toggleView') {
            session.send(playerId, 'setView', { view: pl.view === 'third' ? 'first' : 'third' });
          } else if (act === 'map') session.send(playerId, 'setMode', { mode: pl.mode === 'map' ? 'field' : 'map' });
          else if (act === 'defense') session.send(playerId, 'setMode', { mode: pl.mode === 'defense' ? 'field' : 'defense' });
          else if (act === 'inventory' && o.onInventory) o.onInventory(playerId);
          else if (act === 'menu' && o.onMenu) o.onMenu(playerId);
        }
        prevEdge[pad.index] = next;
      }
    }

    return {
      poll: poll,
      bindings: function () { return Object.assign({}, bindings); },
      unbind: function (index) { delete bindings[index]; delete prevEdge[index]; }
    };
  }

  A.connector = A.connector || {};
  A.connector.gamepad = { create: create };
})(globalThis);
