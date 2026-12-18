/* ANTIDOTE connector: keyboard + pointer-locked mouse -> commands for the active local player.
   The event target and the pointer-lock query are handed in by app.js; this file only translates. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  var MOVE_KEYS = { KeyW: 1, KeyA: 1, KeyS: 1, KeyD: 1, ArrowLeft: 1, ArrowRight: 1, ShiftLeft: 1, ShiftRight: 1, Space: 1 };
  var WEAPON_KEYS = { Digit1: 'tranq', Digit2: 'baton', Digit3: 'purge' };
  var GADGET_CYCLE = ['flare', 'stim'];
  var LOOK_MAX = 4000;

  // opts.pointerLocked() -> true while mouse movement should turn the camera.
  // opts.canFire() -> true when a left click should fire (locked, or no pointer lock available).
  // opts.onInventory() / opts.onCharacter() / opts.onMenu(): view-side panel toggles (no command).
  // opts.mapKey(code) -> true when the Map view consumed the key (building tools 1-3, X remove).
  // opts.defenseKey(code) -> true when Defense consumed the key (tools 1-7, X remove).
  function create(target, session, notify, opts) {
    var o = opts || {};
    var pointerLocked = o.pointerLocked || function () { return false; };
    var canFire = o.canFire || pointerLocked;
    var down = {};
    var crouch = {};
    var aim = false;
    var holdE = false;
    var lastSent = {};
    var look = { dx: 0, dy: 0 };

    function intentFor(id) {
      return {
        mx: (down.KeyD ? 1 : 0) - (down.KeyA ? 1 : 0),
        mz: (down.KeyW ? 1 : 0) - (down.KeyS ? 1 : 0),
        turn: (down.ArrowLeft ? 1 : 0) - (down.ArrowRight ? 1 : 0),
        sprint: !!(down.ShiftLeft || down.ShiftRight),
        crouch: !!crouch[id],
        jump: !!down.Space,
        aim: aim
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

    function setHoldE(id, hold) {
      if (holdE === hold) return;
      holdE = hold;
      session.send(id, 'administer', { hold: hold });
    }

    function action(code) {
      var id = session.activeId();
      if (!id) return false;
      if (o.defenseKey && o.defenseKey(code)) return true;
      if (o.mapKey && o.mapKey(code)) return true;
      if (WEAPON_KEYS[code]) {
        session.send(id, 'setWeapon', { weapon: WEAPON_KEYS[code] });
        return true;
      }
      switch (code) {
        case 'Tab': {
          pushIntent(id, { mx: 0, mz: 0, turn: 0, sprint: false, crouch: !!crouch[id], jump: false, aim: false }, 0, 0);
          setHoldE(id, false);
          aim = false;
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
        case 'Space': {
          // M6 tactical pause: Space from Map (or while already paused) when canPause. Field Space stays jump.
          var snap = session.snapshot();
          var paused = !!(snap && snap.state.meta && snap.state.meta.tacticalPause);
          var mode = modeOf(id);
          if (paused || mode === 'map') {
            if (snap && A.session.permissions.canPause(snap.state)) {
              session.send(id, 'setTacticalPause', { on: !paused });
              notify(paused ? 'Resumed' : 'Tactical pause - issue orders', paused ? 'info' : 'warn');
              return true;
            }
          }
          return false;
        }
        case 'KeyF':
          session.send(id, 'interact', {});
          return true;
        case 'KeyP': {
          var pp = playerOf(id);
          if (pp) session.send(id, 'markPoi', { x: pp.x, z: pp.z });
          return true;
        }
        case 'KeyR':
          session.send(id, 'reload', {});
          return true;
        case 'KeyQ':
          session.send(id, 'useGadget', {});
          return true;
        case 'KeyG': {
          var gp = playerOf(id);
          var cur = gp ? GADGET_CYCLE.indexOf(gp.gadget) : -1;
          var g = GADGET_CYCLE[(cur + 1) % GADGET_CYCLE.length];
          session.send(id, 'setGadget', { gadget: g });
          notify('Gadget: ' + g, 'info');
          return true;
        }
        case 'Fire':
          session.send(id, 'fire', {});
          return true;
        case 'KeyI':
          if (!o.onInventory) return false;
          o.onInventory();
          return true;
        case 'KeyK':
          if (!o.onCharacter) return false;
          o.onCharacter();
          return true;
        case 'KeyX':
          if (o.onSkipTutorial && o.onSkipTutorial()) return true;
          return false;
        case 'Escape':
          if (!o.onMenu) return false;
          o.onMenu();
          return true;
        default:
          return false;
      }
    }

    function onKeyDown(e) {
      if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      // Space: tactical pause from Map (or resume) takes priority over jump.
      if (e.code === 'Space' && !e.repeat && action('Space')) {
        e.preventDefault();
        return;
      }
      if (MOVE_KEYS[e.code]) {
        down[e.code] = true;
        sync();
        e.preventDefault();
        return;
      }
      if (e.code === 'KeyE') {
        var id = session.activeId();
        if (id) setHoldE(id, true);
        e.preventDefault();
        return;
      }
      if (e.repeat) { if (e.code === 'Tab') e.preventDefault(); return; }
      if (action(e.code)) e.preventDefault();
    }

    function onKeyUp(e) {
      if (e.code === 'KeyE') {
        var id = session.activeId();
        if (id) setHoldE(id, false);
        return;
      }
      if (!MOVE_KEYS[e.code]) return;
      down[e.code] = false;
      sync();
    }

    function onMouseMove(e) {
      if (!pointerLocked()) return;
      look.dx += e.movementX || 0;
      look.dy += e.movementY || 0;
    }

    // LMB fires (only while the mouse is captured, so the capturing click does not shoot); RMB aims.
    function onMouseDown(e) {
      if (e.button === 0 && canFire()) action('Fire');
      else if (e.button === 2 && !aim) { aim = true; sync(); }
    }

    function onMouseUp(e) {
      if (e.button === 2 && aim) { aim = false; sync(); }
    }

    function onContextMenu(e) { e.preventDefault(); }

    function onBlur() {
      down = {};
      aim = false;
      look.dx = 0;
      look.dy = 0;
      var id = session.activeId();
      if (id) setHoldE(id, false);
      sync();
    }

    target.addEventListener('keydown', onKeyDown);
    target.addEventListener('keyup', onKeyUp);
    target.addEventListener('mousemove', onMouseMove);
    target.addEventListener('mousedown', onMouseDown);
    target.addEventListener('mouseup', onMouseUp);
    target.addEventListener('contextmenu', onContextMenu);
    target.addEventListener('blur', onBlur);

    return {
      action: action,
      flush: flush,
      holdingE: function () { return holdE; },
      dispose: function () {
        target.removeEventListener('keydown', onKeyDown);
        target.removeEventListener('keyup', onKeyUp);
        target.removeEventListener('mousemove', onMouseMove);
        target.removeEventListener('mousedown', onMouseDown);
        target.removeEventListener('mouseup', onMouseUp);
        target.removeEventListener('contextmenu', onContextMenu);
        target.removeEventListener('blur', onBlur);
      }
    };
  }

  A.connector = A.connector || {};
  A.connector.input = { create: create };
})(globalThis);
