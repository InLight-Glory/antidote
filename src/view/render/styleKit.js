/* ANTIDOTE view: stylized cartoon kit. Chunky bodies, big heads, readable faces.
   Used by player avatars and infected hosts. Cosmetic only. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};
  var GEO = null;

  function smooth(T, color, extra) {
    var o = { color: color, shininess: 18, specular: 0x222222, flatShading: false };
    if (extra) for (var k in extra) o[k] = extra[k];
    return new T.MeshPhongMaterial(o);
  }

  function glow(T, color) {
    return new T.MeshBasicMaterial({ color: color });
  }

  function geos(T) {
    if (GEO) return GEO;
    GEO = {
      head: new T.SphereGeometry(0.34, 18, 14),
      ear: new T.SphereGeometry(0.07, 8, 6),
      eye: new T.SphereGeometry(0.105, 12, 10),
      pupil: new T.SphereGeometry(0.046, 8, 6),
      socket: new T.SphereGeometry(0.125, 10, 8),
      nose: new T.SphereGeometry(0.045, 8, 6),
      mouth: new T.SphereGeometry(0.07, 8, 6),
      tooth: new T.BoxGeometry(0.04, 0.055, 0.025),
      brow: new T.BoxGeometry(0.14, 0.035, 0.045),
      hair: new T.SphereGeometry(0.18, 10, 8),
      cap: new T.SphereGeometry(0.36, 14, 10),
      torso: new T.SphereGeometry(0.3, 14, 12),
      limb: new T.CylinderGeometry(0.075, 0.085, 0.36, 10),
      hand: new T.SphereGeometry(0.08, 8, 6),
      shoe: new T.SphereGeometry(0.1, 8, 6),
      neck: new T.CylinderGeometry(0.09, 0.11, 0.14, 10),
      pad: new T.SphereGeometry(0.13, 8, 6),
      belt: new T.CylinderGeometry(0.27, 0.27, 0.07, 12)
    };
    return GEO;
  }

  function mesh(T, geo, mat, x, y, z, sx, sy, sz) {
    var m = new T.Mesh(geo, mat);
    m.position.set(x, y, z);
    if (sx != null) m.scale.set(sx, sy == null ? sx : sy, sz == null ? sx : sz);
    return m;
  }

  function addHair(T, head, g, color, infected, bald) {
    var hair = smooth(T, color);
    if (bald) return hair;
    head.add(mesh(T, g.cap, hair, 0, 0.18, 0.06, 1.0, 0.58, 1.0));
    var spots = infected
      ? [[-0.2, 0.12, 0.1, 0.62, 0.7, 0.58], [0.22, 0.1, 0.08, 0.66, 0.78, 0.55], [-0.08, 0.36, 0.04, 0.5, 0.7, 0.45], [0.12, 0.34, 0.0, 0.42, 0.75, 0.4], [0.02, 0.14, 0.26, 0.85, 0.65, 0.5], [-0.16, 0.3, -0.02, 0.38, 0.55, 0.35]]
      : [[-0.2, 0.1, 0.08, 0.5, 0.7, 0.5], [0.2, 0.09, 0.06, 0.5, 0.74, 0.48], [0.0, 0.08, 0.24, 0.9, 0.7, 0.55]];
    spots.forEach(function (s) {
      head.add(mesh(T, g.hair, hair, s[0], s[1], s[2], s[3], s[4], s[5]));
    });
    return hair;
  }

  function limb(T, g, sleeve, skin, side, y, sleeved) {
    var pivot = new T.Group();
    pivot.position.set(side * 0.4, y, 0);
    if (sleeved) {
      pivot.add(mesh(T, g.limb, sleeve, 0, -0.16, 0, 1.15, 1.05, 1.15));
      pivot.add(mesh(T, g.limb, skin, 0, -0.4, 0, 0.95, 0.7, 0.95));
    } else {
      pivot.add(mesh(T, g.limb, skin, 0, -0.2, 0, 1.05, 1.15, 1.05));
    }
    pivot.add(mesh(T, g.hand, skin, 0, -0.56, 0.01, 1.05, 0.9, 1.15));
    return pivot;
  }

  function makePerson(T, opts) {
    var g = geos(T);
    var infected = !!opts.infected;
    var rootG = new T.Group();
    var body = new T.Group();
    rootG.add(body);

    var skin = smooth(T, opts.skin);
    var cloth = smooth(T, opts.cloth);
    var pants = smooth(T, opts.pants || 0x2a3140);
    var shoe = smooth(T, opts.shoe || 0x241c16);
    var bulk = opts.bulk || 1;

    [-1, 1].forEach(function (side) {
      body.add(mesh(T, g.limb, pants, side * 0.11 * bulk, 0.4, 0, 1.2 * bulk, 1.25, 1.2));
      body.add(mesh(T, g.shoe, shoe, side * 0.11 * bulk, 0.1, -0.04, 1.15, 0.72, 1.45));
    });

    body.add(mesh(T, g.torso, cloth, 0, 0.98, 0, 1.02 * bulk, 1.32, 0.74 * bulk));
    body.add(mesh(T, g.pad, cloth, -0.26 * bulk, 1.18, 0, 1.15, 0.72, 0.95));
    body.add(mesh(T, g.pad, cloth, 0.26 * bulk, 1.18, 0, 1.15, 0.72, 0.95));
    body.add(mesh(T, g.belt, cloth, 0, 0.78, 0, 1.05 * bulk, 1.6, 0.78 * bulk));
    body.add(mesh(T, g.belt, smooth(T, 0x3a2a20), 0, 0.7, 0, 1.02 * bulk, 1.15, 0.88 * bulk));
    if (infected) {
      var pad = smooth(T, 0x2a2c30);
      body.add(mesh(T, g.pad, pad, -0.28 * bulk, 1.16, 0.02, 1.3, 0.7, 1.1));
      body.add(mesh(T, g.pad, pad, 0.28 * bulk, 1.16, 0.02, 1.3, 0.7, 1.1));
      body.add(mesh(T, g.pad, pad, 0, 1.05, -0.2, 1.5, 0.85, 0.45));
    } else {
      var collar = smooth(T, opts.cloth);
      body.add(mesh(T, g.pad, collar, 0, 1.22, -0.02, 1.7, 0.45, 1.15));
    }
    body.add(mesh(T, g.neck, skin, 0, 1.28, 0));

    var armL = limb(T, g, cloth, skin, -1, 1.16, true);
    var armR = limb(T, g, cloth, skin, 1, 1.16, true);
    body.add(armL, armR);

    var headScale = opts.headScale || 1;
    var head = new T.Group();
    head.position.set(0, 1.58, 0);
    var headMesh = mesh(T, g.head, skin, 0, 0, 0, headScale, headScale * 1.02, headScale * 0.96);
    head.add(headMesh);
    head.add(mesh(T, g.ear, skin, -0.33 * headScale, -0.02, 0, 0.7, 1, 0.55));
    head.add(mesh(T, g.ear, skin, 0.33 * headScale, -0.02, 0, 0.7, 1, 0.55));

    var eyeWhite = glow(T, infected ? 0xf7fff8 : 0xfffaf4);
    var pupil = glow(T, infected ? 0x1a2420 : 0x1c1612);
    var socket = glow(T, 0x141816);
    var mouth = glow(T, infected ? 0x3a1218 : 0x7a4038);
    var tooth = glow(T, 0xf4ecd8);
    var brow = smooth(T, infected ? 0x243028 : 0x2c241c);
    var eyes = [];
    var teeth = [];
    var sockets = [];
    [-1, 1].forEach(function (side) {
      if (infected) {
        var sock = mesh(T, g.socket, socket, side * 0.125, 0.035, -0.25, headScale * 0.95, headScale, 0.5);
        head.add(sock);
        sockets.push(sock);
      }
      var eye = mesh(T, g.eye, eyeWhite, side * 0.125, 0.04, -0.3, headScale * (infected ? 1.05 : 1.08), headScale * (infected ? 1.12 : 1.12), 0.55);
      var p = mesh(T, g.pupil, pupil, side * 0.125, 0.035, -0.35, infected ? 0.7 : 0.85, infected ? 0.8 : 0.95, 0.4);
      head.add(eye, p);
      eyes.push(eye);
    });
    head.add(mesh(T, g.nose, skin, 0, -0.05, -0.33, 0.85, 0.7, 0.9));
    var mouthMesh = mesh(T, g.mouth, mouth, 0, -0.15, -0.31, infected ? 1.35 : 0.7, infected ? 1.05 : 0.32, 0.35);
    head.add(mouthMesh);
    if (infected) {
      [[-0.07, -0.1], [0.0, -0.09], [0.07, -0.1], [-0.05, -0.18], [0.05, -0.18]].forEach(function (t) {
        var bit = mesh(T, g.tooth, tooth, t[0], t[1], -0.33);
        head.add(bit);
        teeth.push(bit);
      });
    }
    var browL = mesh(T, g.brow, brow, -0.12, 0.16, -0.31, 1.05, infected ? 1.35 : 1.05, 1);
    var browR = mesh(T, g.brow, brow, 0.12, 0.16, -0.31, 1.05, infected ? 1.35 : 1.05, 1);
    browL.rotation.z = infected ? 0.35 : 0.08;
    browR.rotation.z = infected ? -0.35 : -0.08;
    head.add(browL, browR);

    var hair = addHair(T, head, g, opts.hair || 0x241c18, infected, !!opts.bald);
    body.add(head);

    var marks = [];
    if (infected) {
      var blot = smooth(T, 0x2a4034);
      marks.push(mesh(T, g.hair, blot, -0.18, -0.02, -0.24, 0.42, 0.28, 0.22));
      marks.push(mesh(T, g.hair, blot, 0.17, -0.1, -0.25, 0.32, 0.36, 0.2));
      marks.push(mesh(T, g.hair, blot, 0.08, -0.16, -0.22, 0.28, 0.2, 0.18));
      marks.forEach(function (m) { head.add(m); });
    }

    function setMood(mode) {
      var calm = mode === 'restored';
      var dim = mode === 'lost';
      teeth.forEach(function (t) { t.visible = !calm; });
      sockets.forEach(function (s) { s.visible = !calm; });
      marks.forEach(function (m) { m.visible = !calm; });
      mouthMesh.scale.set(calm ? 0.85 : (infected ? 1.45 : 0.85), calm ? 0.42 : (infected ? 1.15 : 0.42), 0.45);
      mouth.color.setHex(calm ? 0x7a4038 : (dim ? 0x333333 : (infected ? 0x3a1218 : 0x7a4038)));
      pupil.color.setHex(calm ? 0x1c1612 : (dim ? 0x888888 : 0x1c1612));
      eyeWhite.color.setHex(calm ? 0xfffaf4 : (dim ? 0xcccccc : (infected ? 0xf7fff8 : 0xfffaf4)));
      browL.rotation.z = calm ? 0.08 : (infected ? 0.35 : 0.08);
      browR.rotation.z = calm ? -0.08 : (infected ? -0.35 : -0.08);
    }

    return {
      group: rootG, body: body, head: head, skin: skin, cloth: cloth, pants: pants,
      armL: armL, armR: armR, hair: hair, marks: marks, pupil: pupil, setMood: setMood
    };
  }

  A.view = A.view || {};
  A.view.styleKit = { smooth: smooth, glow: glow, makePerson: makePerson };
})(globalThis);
