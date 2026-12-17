/* ANTIDOTE connector: keyboard + pointer-locked mouse -> commands for the active local player.
   The event target and the pointer-lock query are handed in by app.js; this file only translates. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  var MOVE_KEYS = { KeyW: 1, KeyA: 1, KeyS: 1, KeyD: 1, KeyQ: 1, KeyE: 1, ShiftLeft: 1, ShiftRight: 1, Space: 1 };
  var LOOK_MAX = 4000;

  // opts.pointerLocked() -> true while mouse movement should turn the camera.
  function create(target, session, notify, opts) {
    var o = opts || {};
    var pointerLocked = o.pointerLocked || function () { return false; };
    var down = {};
    var crouch = {};
    var lastSent = {};
    var look = { dx: 0, dy: 0 };

    function intentFor(id) {
      return {
        mx: (down.KeyD ? 1 : 0) - (down.KeyA ? 1 : 0),
        mz: (down.KeyW ? 1 : 0) - (down.KeyS ? 1 : 0),
        turn: (down.KeyQ ? 1 : 0) - (down.KeyE ? 1 : 0),
        sprint: !!(down.ShiftLeft || down.ShiftRight),
        crouch: !!crouch[id],
        jump: !!down.Space
      };
    }

    // Held keys are sent on change; look deltas ride along whenever there are any.
    function pushIntent(id, intent, lookDx, lookDy) {
      var key = JSON.stringify(intent);
      var hasLook = lookDx !== 0 || lookDy !== 0;
      if (lastSent[id] === key && !hasLook) return;
      lastSent[id] = key;
      var payload = intent;
      if (hasLook) {
        payload = JSON.parse(key);
        payload.lookDx = lookDx;
        payload.lookDy = lookDy;
      }
      var res = session.send(id, 'input', payload);
      if (!res.ok) notify('input rejected: ' + res.reason, 'warn');
    }

    function sync() {
      var id = session.activeId();
      if (id) pushIntent(id, intentFor(id), 0, 0);
    }

    // Called once per frame by app.js: one command carries all mouse movement since the last frame.
    function flush() {
      if (look.dx === 0 && look.dy === 0) return;
      var id = session.activeId();
      var dx = Math.max(-LOOK_MAX, Math.min(LOOK_MAX, look.dx));
      var dy = Math.max(-LOOK_MAX, Math.min(LOOK_MAX, look.dy));
      look.dx = 0;
      look.dy = 0;
      if (id) pushIntent(id, intentFor(id), dx, dy);
    }

    function playerOf(id) {
      var snap = session.snapshot();
      return snap ? A.session.players.byId(snap.state, id) : null;
    }

    function modeOf(id) {
      var p = playerOf(id);
      return p ? p.mode : 'field';
    }

    function action(code) {
      var id = session.activeId();
      if (!id) return false;
      switch (code) {
        case 'Tab': {
          pushIntent(id, { mx: 0, mz: 0, turn: 0, sprint: false, crouch: !!crouch[id], jump: false }, 0, 0);
          look.dx = 0;
          look.dy = 0;
          var next = session.nextLocal();
          var np = playerOf(next);
          notify('Controlling ' + (np ? np.name : next), 'info');
          sync();
          return true;
        }
        case 'KeyC':
          crouch[id] = !crouch[id];
          sync();
          return true;
        case 'KeyV': {
          var p = playerOf(id);
          session.send(id, 'setView', { view: p && p.view === 'third' ? 'first' : 'third' });
          return true;
        }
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
          var pp = playerOf(id);
          if (pp) session.send(id, 'markPoi', { x: pp.x, z: pp.z });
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

    function onMouseMove(e) {
      if (!pointerLocked()) return;
      look.dx += e.movementX || 0;
      look.dy += e.movementY || 0;
    }

    function onBlur() {
      down = {};
      look.dx = 0;
      look.dy = 0;
      sync();
    }

    target.addEventListener('keydown', onKeyDown);
    target.addEventListener('keyup', onKeyUp);
    target.addEventListener('mousemove', onMouseMove);
    target.addEventListener('blur', onBlur);

    return {
      action: action,
      flush: flush,
      dispose: function () {
        target.removeEventListener('keydown', onKeyDown);
        target.removeEventListener('keyup', onKeyUp);
        target.removeEventListener('mousemove', onMouseMove);
        target.removeEventListener('blur', onBlur);
      }
    };
  }

  A.connector = A.connector || {};
  A.connector.input = { create: create };
})(globalThis);
