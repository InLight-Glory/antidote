/* ANTIDOTE connector: keyboard -> commands for the active local player.
   The key-event target is handed in by app.js; this file only translates. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  var MOVE_KEYS = { KeyW: 1, KeyA: 1, KeyS: 1, KeyD: 1, KeyQ: 1, KeyE: 1, ShiftLeft: 1, ShiftRight: 1 };

  function create(target, session, notify) {
    var down = {};
    var crouch = {};
    var lastSent = {};

    function intentFor(id) {
      return {
        mx: (down.KeyD ? 1 : 0) - (down.KeyA ? 1 : 0),
        mz: (down.KeyW ? 1 : 0) - (down.KeyS ? 1 : 0),
        turn: (down.KeyQ ? 1 : 0) - (down.KeyE ? 1 : 0),
        sprint: !!(down.ShiftLeft || down.ShiftRight),
        crouch: !!crouch[id]
      };
    }

    function pushIntent(id, intent) {
      var key = JSON.stringify(intent);
      if (lastSent[id] === key) return;
      lastSent[id] = key;
      var res = session.send(id, 'input', intent);
      if (!res.ok) notify('input rejected: ' + res.reason, 'warn');
    }

    function sync() {
      var id = session.activeId();
      if (id) pushIntent(id, intentFor(id));
    }

    function modeOf(id) {
      var snap = session.snapshot();
      var p = snap && A.session.players.byId(snap.state, id);
      return p ? p.mode : 'field';
    }

    function action(code) {
      var id = session.activeId();
      if (!id) return false;
      switch (code) {
        case 'Tab': {
          pushIntent(id, { mx: 0, mz: 0, turn: 0, sprint: false, crouch: !!crouch[id] });
          var next = session.nextLocal();
          var snapNow = session.snapshot();
          var np = snapNow && A.session.players.byId(snapNow.state, next);
          notify('Controlling ' + (np ? np.name : next), 'info');
          sync();
          return true;
        }
        case 'KeyC':
          crouch[id] = !crouch[id];
          sync();
          return true;
        case 'KeyL':
          session.send(id, 'passLeadership', {});
          return true;
        case 'KeyM':
          session.send(id, 'setMode', { mode: modeOf(id) === 'map' ? 'field' : 'map' });
          return true;
        case 'KeyB':
          session.send(id, 'setMode', { mode: modeOf(id) === 'defense' ? 'field' : 'defense' });
          return true;
        case 'KeyF':
          session.send(id, 'interact', {});
          return true;
        case 'KeyP': {
          var snap = session.snapshot();
          var p = snap && A.session.players.byId(snap.state, id);
          if (p) session.send(id, 'markPoi', { x: p.x, z: p.z });
          return true;
        }
        default:
          return false;
      }
    }

    function onKeyDown(e) {
      if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      if (MOVE_KEYS[e.code]) {
        down[e.code] = true;
        sync();
        e.preventDefault();
        return;
      }
      if (e.repeat) { if (e.code === 'Tab') e.preventDefault(); return; }
      if (action(e.code)) e.preventDefault();
    }

    function onKeyUp(e) {
      if (!MOVE_KEYS[e.code]) return;
      down[e.code] = false;
      sync();
    }

    function onBlur() {
      down = {};
      sync();
    }

    target.addEventListener('keydown', onKeyDown);
    target.addEventListener('keyup', onKeyUp);
    target.addEventListener('blur', onBlur);

    return {
      action: action,
      dispose: function () {
        target.removeEventListener('keydown', onKeyDown);
        target.removeEventListener('keyup', onKeyUp);
        target.removeEventListener('blur', onBlur);
      }
    };
  }

  A.connector = A.connector || {};
  A.connector.input = { create: create };
})(globalThis);
