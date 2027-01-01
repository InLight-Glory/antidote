/* ANTIDOTE view: stylized cartoon kit. Chunky bodies, big heads, readable faces.
   Used by player avatars and infected hosts. Cosmetic only. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};
  var GEO = null;
  var TEX = null;

  function smooth(T, color, extra) {
    var o = { color: color, shininess: 18, specular: 0x242424, flatShading: false };
    if (extra) for (var k in extra) o[k] = extra[k];
    return new T.MeshPhongMaterial(o);
  }

  function glow(T, color) {
    return new T.MeshBasicMaterial({ color: color });
  }

  function geos(T) {
    if (GEO) return GEO;
    GEO = {
      head: new T.SphereGeometry(0.36, 22, 16),
      jaw: new T.SphereGeometry(0.22, 14, 12),
      chin: new T.SphereGeometry(0.1, 10, 8),
      cheek: new T.SphereGeometry(0.1, 10, 8),
      ear: new T.SphereGeometry(0.07, 10, 8),
      eye: new T.SphereGeometry(0.078, 14, 12),
      iris: new T.SphereGeometry(0.042, 12, 10),
      pupil: new T.SphereGeometry(0.022, 10, 8),
      shine: new T.SphereGeometry(0.012, 6, 5),
      lid: new T.SphereGeometry(0.09, 10, 8),
      nose: new T.SphereGeometry(0.048, 8, 6),
      mouth: new T.SphereGeometry(0.055, 10, 8),
      lip: new T.SphereGeometry(0.05, 8, 6),
      tooth: new T.BoxGeometry(0.028, 0.055, 0.022),
      brow: new T.SphereGeometry(0.055, 8, 6),
      hair: new T.SphereGeometry(0.15, 12, 10),
      bang: new T.SphereGeometry(0.11, 10, 8),
      torso: new T.SphereGeometry(0.28, 16, 12),
      hip: new T.SphereGeometry(0.24, 14, 10),
      jacket: new T.SphereGeometry(0.3, 14, 12),
      limb: new T.CylinderGeometry(0.082, 0.095, 0.32, 12),
      thigh: new T.CylinderGeometry(0.095, 0.105, 0.36, 12),
      hand: new T.SphereGeometry(0.078, 10, 8),
      finger: new T.SphereGeometry(0.024, 6, 5),
      shoe: new T.SphereGeometry(0.1, 10, 8),
      sole: new T.BoxGeometry(0.15, 0.04, 0.24),
      neck: new T.CylinderGeometry(0.09, 0.11, 0.14, 12),
      pad: new T.SphereGeometry(0.12, 10, 8),
      belt: new T.CylinderGeometry(0.26, 0.26, 0.06, 14),
      strap: new T.BoxGeometry(0.055, 0.46, 0.035),
      hood: new T.SphereGeometry(0.18, 12, 10),
      collar: new T.TorusGeometry(0.14, 0.038, 8, 14),
      buckle: new T.BoxGeometry(0.07, 0.05, 0.028),
      plate: new T.BoxGeometry(0.28, 0.34, 0.07),
      pack: new T.BoxGeometry(0.26, 0.3, 0.14),
      cuff: new T.CylinderGeometry(0.078, 0.078, 0.05, 10)
    };
    return GEO;
  }

  function textures(T) {
    if (TEX) return TEX;
    var look = A.view.lookKit;
    TEX = {
      cloth: look && look.clothTex ? look.clothTex(T) : null,
      skin: look && look.skinTex ? look.skinTex(T, false) : null,
      infected: look && look.skinTex ? look.skinTex(T, true) : null
    };
    return TEX;
  }

  function mesh(T, geo, mat, x, y, z, sx, sy, sz) {
    var m = new T.Mesh(geo, mat);
    m.position.set(x, y, z);
    if (sx != null) m.scale.set(sx, sy == null ? sx : sy, sz == null ? sx : sz);
    return m;
  }

  function addHair(T, head, g, color, infected, bald, howlish, R) {
    var hair = smooth(T, color, { shininess: 28, specular: 0x2a2620 });
    var hairLite = smooth(T, color, { shininess: 28, specular: 0x2a2620 });
    hairLite.color.offsetHSL(0, 0.02, 0.05);
    if (bald) {
      head.add(mesh(T, g.brow, smooth(T, color), 0, R * 0.62, 0.02, 2.6, 0.38, 2.2));
      return hair;
    }
    // Hair sits outside the head. Centers are in head-local units; R is the head radius.
    head.add(mesh(T, g.hair, hair, 0, R * 0.7, R * 0.2, 2.4, 1.2, 2.2));
    head.add(mesh(T, g.hair, hairLite, 0, R * 0.22, R * 0.78, 1.9, 1.35, 0.95));
    head.add(mesh(T, g.hair, hair, -R * 0.5, R * 0.18, R * 0.42, 0.85, 1.15, 0.7));
    head.add(mesh(T, g.hair, hairLite, R * 0.52, R * 0.14, R * 0.38, 0.8, 1.1, 0.66));
    head.add(mesh(T, g.hair, hair, -R * 0.38, R * 0.52, R * 0.3, 1.05, 0.8, 0.95));
    head.add(mesh(T, g.hair, hairLite, R * 0.4, R * 0.48, R * 0.26, 1.0, 0.78, 0.9));
    var spots = infected
      ? [
        [-0.78, 0.42, 0.18, 1.05, 1.15, 0.85], [0.8, 0.38, 0.14, 1.08, 1.2, 0.82],
        [-0.22, 1.05, 0.08, 0.72, 1.15, 0.62], [0.28, 1.08, 0.02, 0.66, 1.22, 0.58],
        [-0.55, 0.78, 0.02, 0.62, 0.95, 0.55], [0.58, 0.72, 0.28, 0.58, 0.9, 0.52],
        [-0.86, 0.08, 0.12, 0.48, 0.95, 0.5], [0.88, 0.02, 0.08, 0.46, 0.98, 0.48],
        [0.08, 0.55, -0.62, 0.85, 0.42, 0.48], [-0.42, 0.28, -0.7, 0.55, 0.7, 0.42],
        [0.48, 0.18, -0.66, 0.48, 0.78, 0.4]
      ]
      : [
        [-0.72, 0.38, 0.16, 0.95, 1.05, 0.78], [0.74, 0.36, 0.12, 0.98, 1.08, 0.76],
        [-0.28, 0.98, 0.1, 0.7, 0.78, 0.58], [0.32, 0.96, 0.06, 0.66, 0.82, 0.55],
        [0, 0.92, -0.08, 0.95, 0.62, 0.7],
        [-0.82, 0.05, 0.1, 0.42, 0.78, 0.42], [0.84, 0.02, 0.08, 0.4, 0.8, 0.4],
        [0.18, 0.62, -0.55, 0.7, 0.38, 0.42]
      ];
    spots.forEach(function (s, i) {
      head.add(mesh(T, g.hair, i % 2 ? hairLite : hair, s[0] * R, s[1] * R, s[2] * R, s[3], s[4], s[5]));
    });
    if (!infected) {
      var bangL = mesh(T, g.bang, hair, -0.11, R * 0.78, -R * 0.62, 1.15, 0.48, 0.62);
      var bangR = mesh(T, g.bang, hair, 0.12, R * 0.8, -R * 0.6, 1.2, 0.46, 0.58);
      var swoop = mesh(T, g.bang, hair, 0.16, R * 0.7, -R * 0.38, 0.78, 0.7, 0.55);
      swoop.rotation.z = -0.55;
      bangL.rotation.z = 0.28;
      head.add(bangL, bangR, swoop);
    } else {
      head.add(mesh(T, g.bang, hair, -0.16, R * 0.55, -R * 0.68, 0.82, 0.85, 0.48));
      head.add(mesh(T, g.bang, hair, 0.18, R * 0.42, -R * 0.62, 0.62, 0.95, 0.44));
      var spike = mesh(T, g.hair, hair, -0.05, R * 1.22, -0.02, 0.38, 1.15, 0.32);
      spike.rotation.z = 0.45;
      head.add(spike);
      var spike2 = mesh(T, g.hair, hair, 0.14, R * 1.12, 0.05, 0.32, 0.95, 0.28);
      spike2.rotation.z = -0.35;
      head.add(spike2);
    }
    if (howlish) head.add(mesh(T, g.hair, hair, 0, R * 1.28, 0.02, 0.42, 1.15, 0.36));
    return hair;
  }

  function limb(T, g, sleeve, skin, glove, side, y, bareForearm) {
    var pivot = new T.Group();
    pivot.position.set(side * 0.38, y, 0);
    pivot.add(mesh(T, g.limb, sleeve, 0, -0.14, 0, 1.15, 1.0, 1.15));
    var fore = bareForearm ? skin : sleeve;
    pivot.add(mesh(T, g.limb, fore, 0, -0.38, 0.01, 0.95, 0.82, 0.95));
    pivot.add(mesh(T, g.cuff, sleeve, 0, -0.26, 0.01, 1.05, 1, 1.05));
    pivot.add(mesh(T, g.hand, glove, 0, -0.58, 0.02, 1.05, 0.82, 1.15));
    pivot.add(mesh(T, g.finger, glove, side * 0.045, -0.6, -0.05, 1, 1.35, 1));
    pivot.add(mesh(T, g.finger, glove, 0, -0.64, 0.02, 1.05, 1.15, 1.05));
    pivot.add(mesh(T, g.finger, glove, -side * 0.04, -0.58, 0.05, 0.9, 1.1, 0.9));
    return pivot;
  }

  function makePerson(T, opts) {
    var g = geos(T);
    var tx = textures(T);
    var infected = !!opts.infected;
    var rootG = new T.Group();
    var body = new T.Group();
    rootG.add(body);

    var skinMap = infected ? tx.infected : tx.skin;
    var skin = smooth(T, opts.skin, { map: skinMap, shininess: 14, emissive: infected ? 0x142016 : 0x241810 });
    var cloth = smooth(T, opts.cloth, { map: tx.cloth, shininess: 14 });
    var pants = smooth(T, opts.pants || 0x2a3140, { map: tx.cloth });
    var shoe = smooth(T, opts.shoe || 0x241c16, { shininess: 26 });
    var glove = smooth(T, opts.glove || (infected ? 0x3a3030 : 0x2a2420));
    var trim = smooth(T, opts.trim || 0x2a2420, { map: tx.cloth });
    var bulk = opts.bulk || 1;
    var headScale = opts.headScale || 1.12;
    var R = 0.36 * headScale;
    var vest = null;

    [-1, 1].forEach(function (side) {
      body.add(mesh(T, g.thigh, pants, side * 0.11 * bulk, 0.4, 0, 1.08 * bulk, 1.12, 1.08));
      body.add(mesh(T, g.limb, pants, side * 0.11 * bulk, 0.2, 0.01, 0.98 * bulk, 0.68, 0.98));
      body.add(mesh(T, g.shoe, shoe, side * 0.11 * bulk, 0.09, -0.04, 1.15, 0.68, 1.45));
      body.add(mesh(T, g.sole, shoe, side * 0.11 * bulk, 0.032, -0.03, 1.02, 1, 1.08));
    });

    body.add(mesh(T, g.hip, pants, 0, 0.62, 0, 1.15 * bulk, 0.72, 0.85 * bulk));
    body.add(mesh(T, g.torso, cloth, 0, 0.9, 0, 1.02 * bulk, 1.12, 0.74 * bulk));
    body.add(mesh(T, g.jacket, cloth, 0, 0.96, 0.01, 1.1 * bulk, 1.0, 0.82 * bulk));
    body.add(mesh(T, g.jacket, trim, 0, 0.74, 0.01, 1.12 * bulk, 0.28, 0.84 * bulk));
    body.add(mesh(T, g.pad, cloth, -0.27 * bulk, 1.1, 0, 1.05, 0.48, 0.82));
    body.add(mesh(T, g.pad, cloth, 0.27 * bulk, 1.1, 0, 1.05, 0.48, 0.82));
    var collar = mesh(T, g.collar, trim, 0, 1.18, 0.01, 1.1, 1.1, 1.1);
    collar.rotation.x = Math.PI / 2;
    body.add(collar);
    body.add(mesh(T, g.belt, trim, 0, 0.66, 0, 1.02 * bulk, 1.15, 0.88 * bulk));
    body.add(mesh(T, g.buckle, smooth(T, 0xc4a15a, { shininess: 46 }), 0, 0.66, -0.22 * bulk));

    if (infected) {
      vest = smooth(T, opts.vest || 0x2a2e32, { map: tx.cloth });
      body.add(mesh(T, g.plate, vest, 0, 0.96, -0.22 * bulk, 1.15 * bulk, 1.05, 1));
      body.add(mesh(T, g.strap, vest, -0.1 * bulk, 1.02, -0.2, 1, 1, 1));
      body.add(mesh(T, g.strap, vest, 0.1 * bulk, 1.02, -0.2, 1, 1, 1));
      body.add(mesh(T, g.pad, vest, -0.3 * bulk, 1.12, 0.02, 1.25, 0.58, 1.05));
      body.add(mesh(T, g.pad, vest, 0.3 * bulk, 1.12, 0.02, 1.25, 0.58, 1.05));
      cloth.userData.vest = vest;
    } else {
      body.add(mesh(T, g.strap, trim, -0.09 * bulk, 1.0, -0.2, 1, 1.02, 1));
      body.add(mesh(T, g.strap, trim, 0.09 * bulk, 1.0, -0.2, 1, 1.02, 1));
      body.add(mesh(T, g.hood, cloth, 0, 1.16, 0.18, 1.1, 0.62, 0.8));
      body.add(mesh(T, g.pack, trim, 0, 0.88, 0.26, 1, 1, 1));
    }
    body.add(mesh(T, g.neck, skin, 0, 1.24, 0));

    var armL = limb(T, g, cloth, skin, glove, -1, 1.1, infected);
    var armR = limb(T, g, cloth, skin, glove, 1, 1.1, infected);
    body.add(armL, armR);

    var head = new T.Group();
    head.position.set(0, 1.54, 0);
    head.add(mesh(T, g.head, skin, 0, 0.02, 0, headScale, headScale * 1.06, headScale * 0.96));
    head.add(mesh(T, g.jaw, skin, 0, -0.16 * headScale, -0.06 * headScale, headScale * 1.05, headScale * 0.72, headScale * 0.9));
    head.add(mesh(T, g.chin, skin, 0, -0.24 * headScale, -R * 0.42, headScale, headScale * 0.7, headScale * 0.8));
    head.add(mesh(T, g.cheek, skin, -0.18 * headScale, -0.06, -R * 0.52, 1.0, 0.75, 0.65));
    head.add(mesh(T, g.cheek, skin, 0.18 * headScale, -0.06, -R * 0.52, 1.0, 0.75, 0.65));
    head.add(mesh(T, g.ear, skin, -R * 0.98, 0.0, 0.02, 0.65, 0.95, 0.48));
    head.add(mesh(T, g.ear, skin, R * 0.98, 0.0, 0.02, 0.65, 0.95, 0.48));

    var eyeWhite = glow(T, infected ? 0xf7fff4 : 0xfff8ee);
    var iris = glow(T, infected ? 0xd8f5c8 : 0x3a2a22);
    var pupil = glow(T, infected ? 0x1c2820 : 0x14100e);
    var shine = glow(T, 0xffffff);
    var mouth = glow(T, infected ? 0x3a1218 : 0x6a3030);
    var lip = smooth(T, infected ? 0x5a3030 : 0xb56a62);
    var tooth = glow(T, 0xf2e6c8);
    var brow = smooth(T, infected ? 0x1c2820 : 0x2a221c);
    var lidMat = smooth(T, opts.skin, { map: skinMap });
    var eyes = [];
    var teeth = [];
    var lids = [];
    var faceZ = -(R - 0.015);
    [-1, 1].forEach(function (side) {
      var ex = side * 0.115 * headScale;
      var eyeScale = infected ? 0.92 : 0.88;
      var eye = mesh(T, g.eye, eyeWhite, ex, 0.04, faceZ, headScale * eyeScale * 1.05, headScale * eyeScale * 1.18, 0.4);
      var ir = mesh(T, g.iris, iris, ex, 0.042, faceZ - 0.03, infected ? 0.85 : 1.0, infected ? 0.9 : 1.05, 0.36);
      var p = mesh(T, g.pupil, pupil, ex, 0.04, faceZ - 0.042, infected ? 0.7 : 0.95, infected ? 0.75 : 1.0, 0.32);
      var sh = mesh(T, g.shine, shine, ex + 0.02, 0.062, faceZ - 0.05, 1, 1, 0.4);
      var lid = mesh(T, g.lid, lidMat, ex, 0.09, faceZ + 0.004, headScale * 1.02, 0.38, 0.36);
      head.add(eye, ir, p, sh, lid);
      eyes.push(eye);
      lids.push(lid);
    });
    head.add(mesh(T, g.nose, skin, 0, -0.04, faceZ - 0.025, 0.95, 0.72, 1.2));
    var mouthMesh = mesh(T, g.mouth, mouth, 0, -0.16, faceZ - 0.012, infected ? 1.7 : 0.95, infected ? 0.72 : 0.38, 0.36);
    head.add(mouthMesh);
    head.add(mesh(T, g.lip, lip, 0, -0.138, faceZ - 0.016, infected ? 1.55 : 1.02, 0.28, 0.34));
    if (infected) {
      [[-0.07, -0.132], [-0.024, -0.126], [0.024, -0.126], [0.07, -0.132],
       [-0.046, -0.186], [0.0, -0.192], [0.048, -0.186]].forEach(function (t) {
        var bit = mesh(T, g.tooth, tooth, t[0], t[1], faceZ - 0.03, 1, 0.72, 1);
        head.add(bit);
        teeth.push(bit);
      });
    }
    var browL = mesh(T, g.brow, brow, -0.115 * headScale, 0.145, faceZ + 0.006, 1.55, infected ? 0.48 : 0.34, 0.55);
    var browR = mesh(T, g.brow, brow, 0.115 * headScale, 0.145, faceZ + 0.006, 1.55, infected ? 0.48 : 0.34, 0.55);
    browL.rotation.z = infected ? 0.42 : 0.16;
    browR.rotation.z = infected ? -0.42 : -0.16;
    head.add(browL, browR);

    var hair = addHair(T, head, g, opts.hair || 0x1c1612, infected, !!opts.bald, !!opts.crest, R);
    body.add(head);

    var marks = [];
    if (infected) {
      var blot = smooth(T, 0x24382c);
      var blot2 = smooth(T, 0x3a2a28);
      marks.push(mesh(T, g.hair, blot, -0.16, -0.02, faceZ + 0.05, 0.28, 0.18, 0.12));
      marks.push(mesh(T, g.hair, blot2, 0.15, -0.1, faceZ + 0.05, 0.22, 0.24, 0.11));
      marks.push(mesh(T, g.hair, blot, 0.04, -0.18, faceZ + 0.055, 0.18, 0.14, 0.1));
      marks.push(mesh(T, g.hair, blot, -0.05, 0.12, faceZ + 0.045, 0.14, 0.1, 0.08));
      marks.push(mesh(T, g.hair, blot2, 0.12, 0.02, -0.02, 0.12, 0.16, 0.1));
      marks.forEach(function (m) { head.add(m); });
    }

    function setMood(mode) {
      var calm = mode === 'restored';
      var dim = mode === 'lost';
      teeth.forEach(function (t) { t.visible = !calm; });
      marks.forEach(function (m) { m.visible = !calm; });
      mouthMesh.scale.set(calm ? 0.95 : (infected ? 1.7 : 0.95), calm ? 0.34 : (infected ? 0.72 : 0.38), 0.36);
      mouth.color.setHex(calm ? 0x6a3030 : (dim ? 0x333333 : (infected ? 0x3a1218 : 0x6a3030)));
      pupil.color.setHex(calm ? 0x14100e : (dim ? 0x888888 : (infected ? 0x1c2820 : 0x14100e)));
      iris.color.setHex(calm ? 0x3a2a22 : (dim ? 0x777777 : (infected ? 0xd8f5c8 : 0x3a2a22)));
      eyeWhite.color.setHex(calm ? 0xfff8ee : (dim ? 0xcccccc : (infected ? 0xf7fff4 : 0xfff8ee)));
      browL.rotation.z = calm ? 0.12 : (infected ? 0.46 : 0.14);
      browR.rotation.z = calm ? -0.12 : (infected ? -0.46 : -0.14);
    }

    var mats = [skin, cloth, pants, shoe, glove, hair, lidMat, trim];
    if (vest) mats.push(vest);

    return {
      group: rootG, body: body, head: head, skin: skin, cloth: cloth, pants: pants, vest: vest,
      armL: armL, armR: armR, hair: hair, marks: marks, pupil: pupil, setMood: setMood, mats: mats
    };
  }

  A.view = A.view || {};
  A.view.styleKit = { smooth: smooth, glow: glow, makePerson: makePerson };
})(globalThis);
