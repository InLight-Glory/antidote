/* ANTIDOTE engine: pure Gamepad → intent/action mapper (M9). No DOM; tests feed synthetic pads.
   Standard mapping: 0A 1B 2X 3Y 4LB 5RB 6LT 7RT 8Back 9Start 10L3 11R3; axes 0/1 move, 2/3 look. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  var DEAD = 0.18;
  var LOOK_SCALE = 18;

  function pressed(buttons, i) {
    var b = buttons && buttons[i];
    if (b == null) return false;
    if (typeof b === 'object') return !!(b.pressed || (b.value > 0.5));
    return !!b;
  }

  function axis(axes, i) {
    var v = axes && axes[i];
    if (typeof v !== 'number' || !isFinite(v)) return 0;
    if (Math.abs(v) < DEAD) return 0;
    return v > 1 ? 1 : (v < -1 ? -1 : v);
  }

  function chord(buttons, a, b) { return pressed(buttons, a) && pressed(buttons, b); }

  // pad = { axes: number[], buttons: (bool|{pressed,value})[] }
  // Returns { intent, actions: string[], holdAdminister }.
  function mapPad(pad) {
    var axes = (pad && pad.axes) || [];
    var buttons = (pad && pad.buttons) || [];
    var mx = axis(axes, 0);
    var mz = -axis(axes, 1); // stick up = forward
    var lookDx = axis(axes, 2) * LOOK_SCALE;
    var lookDy = axis(axes, 3) * LOOK_SCALE;
    var intent = {
      mx: mx,
      mz: mz,
      turn: 0,
      sprint: pressed(buttons, 4), // LB
      crouch: pressed(buttons, 1), // B
      jump: pressed(buttons, 0), // A
      vault: pressed(buttons, 0),
      aim: pressed(buttons, 6) || axis(axes, 6) > 0.5, // LT
      lookDx: lookDx,
      lookDy: lookDy
    };
    var actions = [];
    if (pressed(buttons, 7) || axis(axes, 7) > 0.5) actions.push('fire'); // RT
    if (pressed(buttons, 2)) actions.push('reload'); // X
    if (pressed(buttons, 11)) actions.push('toggleView'); // R3
    if (pressed(buttons, 8)) actions.push('inventory'); // Back
    if (pressed(buttons, 9)) actions.push('menu'); // Start
    if (chord(buttons, 8, 3)) actions.push('map'); // Back+Y
    if (chord(buttons, 8, 2)) actions.push('defense'); // Back+X
    return {
      intent: intent,
      actions: actions,
      holdAdminister: pressed(buttons, 3) // Y hold
    };
  }

  A.session = A.session || {};
  A.session.padmap = {
    DEADZONE: DEAD,
    LOOK_SCALE: LOOK_SCALE,
    mapPad: mapPad,
    pressed: pressed,
    axis: axis
  };
})(globalThis);
