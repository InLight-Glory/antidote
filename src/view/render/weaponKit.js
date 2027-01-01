/* ANTIDOTE view: weapon models shared by the first-person viewmodel and the third-person avatar.
   The origin is the grip and the barrel points down -z. Cosmetic only. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};
  var CACHE = {};
  var MUZZLE = { tranq: [0, 0.075, -0.3], purge: [0, 0.08, -0.5], baton: [0, 0, -0.6] };

  function zcyl(T, r0, r1, len, seg) {
    var g = new T.CylinderGeometry(r1, r0, len, seg || 16);
    g.rotateX(-Math.PI / 2);
    return g;
  }

  function build(T, kind) {
    var k = A.view.meshKit, b = k.batch(T);
    var steel = 0x3a4048, dark = 0x23262b, light = 0x6e7882, i;
    function box(key, c, w, h, d, x, y, z, r) { b.add(key, k.blob(T, w / 2, h / 2, d / 2, 0.3, 12, 8), c, x, y, z, { r: r }); }
    if (kind === 'tranq') {
      // Slide, frame, raked grip, guard, barrel and a glowing dart vial.
      b.add('metal', k.profile(T, [[0.06, 0.05], [0.06, 0.095], [0.045, 0.108], [-0.2, 0.108], [-0.225, 0.09], [-0.225, 0.05]], 0.05, 0.007), light);
      b.add('metal', k.profile(T, [[0.055, 0.05], [-0.21, 0.05], [-0.2, 0.025], [-0.02, 0.02], [0.07, 0.03]], 0.044, 0.006), dark);
      b.add('matte', k.profile(T, [[-0.015, 0.03], [0.055, 0.03], [0.09, -0.11], [0.075, -0.125], [0.025, -0.125]], 0.046, 0.01), 0x2c2f35);
      b.add('matte', k.profile(T, [[0.0, 0.0], [0.045, 0.0], [0.07, -0.1], [0.03, -0.1]], 0.054, 0.004), 0x6a4a32);
      box('metal', dark, 0.056, 0.018, 0.085, 0, -0.132, 0.058);
      for (i = 0; i < 6; i++) box('metal', steel, 0.054, 0.04, 0.006, 0, 0.078, 0.0 + i * 0.01);
      box('metal', dark, 0.054, 0.022, 0.06, 0, 0.09, -0.07);
      b.add('metal', zcyl(T, 0.016, 0.016, 0.09), steel, 0, 0.075, -0.26);
      b.add('metal', zcyl(T, 0.022, 0.022, 0.03), dark, 0, 0.075, -0.29);
      b.add('glow', zcyl(T, 0.01, 0.01, 0.005), 0x5ff4ff, 0, 0.075, -0.306);
      box('metal', dark, 0.01, 0.016, 0.02, 0, 0.118, -0.2);
      box('glow', 0x5ff4ff, 0.008, 0.008, 0.008, 0, 0.122, -0.19);
      [-1, 1].forEach(function (s) {
        box('metal', dark, 0.014, 0.016, 0.016, s * 0.014, 0.118, 0.045);
        box('glow', 0x5ff4ff, 0.006, 0.006, 0.006, s * 0.014, 0.12, 0.053);
        box('glow', 0x40d8e8, 0.006, 0.012, 0.09, s * 0.026, 0.072, -0.15);
      });
      b.add('metal', k.tube(T, [[0, 0.025, -0.09, 0.008], [0, -0.02, -0.085, 0.008], [0, -0.03, -0.04, 0.008], [0, -0.025, 0.0, 0.008]], { up: [1, 0, 0], seg: 6 }), dark);
      box('metal', light, 0.01, 0.03, 0.012, 0, 0.005, -0.035, [0.3, 0, 0]);
      // Top rail, side vial and accent plates.
      for (i = 0; i < 7; i++) box('metal', dark, 0.03, 0.01, 0.012, 0, 0.118, -0.02 - i * 0.022);
      b.add('glow', zcyl(T, 0.011, 0.011, 0.07), 0x5ff4ff, -0.036, 0.078, -0.06);
      b.add('metal', zcyl(T, 0.014, 0.014, 0.014), dark, -0.036, 0.078, -0.02);
      b.add('metal', zcyl(T, 0.014, 0.014, 0.014), dark, -0.036, 0.078, -0.1);
      box('metal', 0xd88a2a, 0.056, 0.012, 0.05, 0, 0.06, -0.19);
      box('metal', steel, 0.02, 0.02, 0.02, 0, 0.06, 0.07, [0.5, 0, 0]);
      b.add('glow', zcyl(T, 0.014, 0.014, 0.08), 0x5ff4ff, 0, 0.005, -0.15);
      b.add('metal', zcyl(T, 0.017, 0.017, 0.015), dark, 0, 0.005, -0.195);
      b.add('metal', zcyl(T, 0.017, 0.017, 0.015), dark, 0, 0.005, -0.105);
    } else if (kind === 'purge') {
      b.add('metal', zcyl(T, 0.06, 0.06, 0.42, 20), 0x6a9a50, 0, 0.08, -0.2);
      b.add('metal', zcyl(T, 0.07, 0.075, 0.08, 20), dark, 0, 0.08, -0.45);
      b.add('glow', zcyl(T, 0.05, 0.05, 0.01, 20), 0x9dff6a, 0, 0.08, -0.49);
      b.add('metal', zcyl(T, 0.035, 0.062, 0.1, 20), 0x4a5048, 0, 0.08, 0.05);
      b.add('glow', zcyl(T, 0.02, 0.02, 0.01, 16), 0x9dff6a, 0, 0.08, 0.1);
      for (i = 0; i < 4; i++) b.add('metal', zcyl(T, 0.066, 0.066, 0.02, 20), light, 0, 0.08, -0.08 - i * 0.09);
      var drum = new T.CylinderGeometry(0.075, 0.075, 0.09, 18); drum.rotateZ(Math.PI / 2);
      b.add('metal', drum, steel, 0, 0.0, -0.17);
      var core = new T.CylinderGeometry(0.05, 0.05, 0.1, 18); core.rotateZ(Math.PI / 2);
      b.add('glow', core, 0x8ae85a, 0, 0.0, -0.17);
      b.add('glow', zcyl(T, 0.025, 0.025, 0.16), 0x9dff6a, 0, 0.165, -0.18);
      b.add('metal', zcyl(T, 0.03, 0.03, 0.03), dark, 0, 0.165, -0.09);
      b.add('metal', zcyl(T, 0.03, 0.03, 0.03), dark, 0, 0.165, -0.27);
      b.add('matte', k.profile(T, [[-0.015, 0.03], [0.055, 0.03], [0.09, -0.11], [0.075, -0.125], [0.025, -0.125]], 0.046, 0.01), 0x2c2f35);
      box('matte', 0x2c2f35, 0.04, 0.12, 0.045, 0, -0.03, -0.33);
      box('metal', 0xd8a830, 0.126, 0.02, 0.06, 0, 0.08, -0.035);
    } else {
      b.add('matte', zcyl(T, 0.022, 0.022, 0.2), 0x5a3a26, 0, 0, 0);
      for (i = 0; i < 6; i++) b.add('matte', zcyl(T, 0.025, 0.025, 0.012), 0x3a2618, 0, 0, 0.08 - i * 0.03);
      b.add('metal', zcyl(T, 0.04, 0.04, 0.02), steel, 0, 0, -0.11);
      b.add('metal', zcyl(T, 0.02, 0.032, 0.5), dark, 0, 0, -0.37);
      for (i = 0; i < 3; i++) b.add('glow', zcyl(T, 0.034, 0.034, 0.015), 0x7fc8ff, 0, 0, -0.48 - i * 0.05);
      b.add('metal', k.blob(T, 0.034, 0.034, 0.03), steel, 0, 0, -0.62);
      b.add('metal', k.blob(T, 0.03, 0.03, 0.03), steel, 0, 0, 0.11);
    }
    return b.build();
  }

  function mats(T) {
    var k = A.view.meshKit;
    return CACHE.mats || (CACHE.mats = {
      metal: k.toon(T, 0xffffff, { shine: 60, spec: 0x666666, rim: 0.35, wrap: 0.22 }),
      matte: k.toon(T, 0xffffff, { shine: 10, rim: 0.25, wrap: 0.2 }),
      glow: new T.MeshBasicMaterial({ vertexColors: true })
    });
  }

  function make(T, kind, shadow) {
    var g = CACHE[kind] || (CACHE[kind] = build(T, kind));
    var grp = A.view.meshKit.attach(T, new T.Group(), g, mats(T), shadow);
    grp.userData.muzzle = new T.Vector3().fromArray(MUZZLE[kind]);
    return grp;
  }

  // Right hand wrapped around a grip, with the forearm running back toward the camera.
  function makeArm(T, sleeveColor) {
    var k = A.view.meshKit;
    var g = CACHE.arm || (CACHE.arm = (function () {
      var b = k.batch(T), glove = 0x4a3a30, i;
      b.add('fixed', k.blob(T, 0.035, 0.06, 0.055, 0.85), glove, 0.04, -0.055, 0.05, { r: [0.25, 0, 0] });
      b.add('fixed', k.blob(T, 0.045, 0.05, 0.04, 0.85), glove, 0.015, -0.05, 0.095);
      for (i = 0; i < 3; i++) {
        var y = -0.045 - i * 0.03, z = 0.0 + i * 0.008;
        b.add('fixed', k.tube(T, [[0.045, y, z + 0.04, 0.017], [0.03, y, z - 0.005, 0.017], [-0.01, y, z - 0.012, 0.017], [-0.035, y, z + 0.015, 0.015], [-0.035, y, z + 0.04, 0.006]], { up: [0, 1, 0], seg: 8, rows: 10 }), glove);
      }
      b.add('fixed', k.tube(T, [[0.04, -0.01, 0.03, 0.016], [0.035, -0.005, -0.03, 0.015], [0.012, -0.005, -0.055, 0.012], [0.0, -0.005, -0.055, 0.004]], { up: [0, 1, 0], seg: 8 }), glove);
      b.add('fixed', k.tube(T, [[0.0, -0.02, 0.1, 0.02], [-0.035, -0.005, 0.06, 0.018], [-0.038, 0.0, 0.0, 0.015], [-0.036, 0.0, -0.02, 0.004]], { up: [0, 1, 0], seg: 8 }), glove);
      b.add('fixed', k.blob(T, 0.012, 0.04, 0.035, 0.6), 0x2a2420, 0.072, -0.06, 0.055, { r: [0.25, 0, 0] });
      b.add('fixed', k.tube(T, [[0.02, -0.07, 0.1, 0.045], [0.04, -0.1, 0.16, 0.05]], { up: [0, 1, 0], seg: 12, rows: 3 }), 0x3a2a20);
      var sh = function (x, y, z, nx, ny, nz, c) { c.setScalar(0.72 + 0.2 * ny + 0.08 * Math.sin(z * 90 + x * 40)); };
      b.add('sleeve', k.tube(T, [[0.035, -0.095, 0.15, 0.0], [0.036, -0.096, 0.152, 0.062], [0.05, -0.115, 0.2, 0.064]], { up: [0, 1, 0], seg: 14, rows: 6 }), 0xa0a0a0);
      b.add('sleeve', k.tube(T, [[0.048, -0.112, 0.19, 0.06], [0.06, -0.13, 0.24, 0.07], [0.07, -0.15, 0.28, 0.066], [0.085, -0.175, 0.33, 0.074], [0.1, -0.2, 0.38, 0.072], [0.14, -0.27, 0.52, 0.085], [0.18, -0.35, 0.7, 0.1]], { up: [0, 1, 0], seg: 16, rows: 30 }), sh);
      return b.build();
    })());
    var sleeve = k.toon(T, sleeveColor, { shine: 6, wrap: 0.2, map: A.view.lookKit.grimeTex(T) });
    var grp = k.attach(T, new T.Group(), g, { fixed: mats(T).matte, sleeve: sleeve }, false);
    grp.userData.sleeve = sleeve;
    return grp;
  }

  A.view = A.view || {};
  A.view.weaponKit = { make: make, makeArm: makeArm, MUZZLE: MUZZLE };
})(globalThis);
