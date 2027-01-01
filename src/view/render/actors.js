/* ANTIDOTE view: combat actors for the Three.js renderer. Stylized hosts (stunned = cyan, restored =
   warm colours, lost = grey) with an administer/stabilize ring, insectoid swarm units, flares with a
   repel ring, shot tracers, and the first-person weapon viewmodel. Reads draw records from
   worldConnector.combatView only. Cosmetic randomness is allowed here (view layer). */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  var HOST_LOOK = {
    drifter: { skin: 0x8fbf78, cloth: 0xb07078, pants: 0x4a4038, hair: 0x1c1814, scale: [1, 1, 1] },
    howler: { skin: 0x78a86c, cloth: 0x6a3038, pants: 0x2c3330, hair: 0x2a2030, scale: [1, 1, 1] },
    brute: { skin: 0x6d9460, cloth: 0x3a4038, pants: 0x2a2e28, hair: 0x1a1814, scale: [1.35, 1.22, 1.3] }
  };
  var RESTORED_SKIN = 0xe2b48c;
  var RESTORED_CLOTH = { drifter: 0x3f7a5c, howler: 0x7a5a3a, brute: 0x3f5f7a };
  var STUN_SKIN = 0x5ff0f0, STUN_CLOTH = 0x2a9aa8;
  var LOST = 0x5c5c5c;
  var RING_STEPS = 48;
  var MAX_TRACERS = 16;

  function create(T, scene, camera, opts) {
    var ground = opts.ground;
    var clock = 0;

    function flat(color) { return new T.MeshPhongMaterial({ color: color, flatShading: false, shininess: 16, specular: 0x1c1c1c }); }

    var geo = {
      box: new T.BoxGeometry(1, 1, 1),
      torso: new T.CylinderGeometry(0.2, 0.27, 0.72, 6),
      head: new T.IcosahedronGeometry(0.19, 0),
      growth: new T.ConeGeometry(0.08, 0.3, 4),
      ringBg: new T.RingGeometry(1.05, 1.3, RING_STEPS),
      bugBody: new T.SphereGeometry(0.35, 10, 8),
      bugHead: new T.SphereGeometry(0.16, 10, 8),
      leg: new T.BoxGeometry(0.04, 0.04, 0.5),
      mandible: new T.ConeGeometry(0.05, 0.28, 4),
      puff: new T.IcosahedronGeometry(0.4, 0),
      flareStick: new T.CylinderGeometry(0.04, 0.04, 0.32, 6),
      glow: new T.SphereGeometry(0.28, 10, 8),
      flareRing: new T.RingGeometry(0.92, 1, 64)
    };
    geo.mandible.rotateX(-Math.PI / 2);
    var shared = {
      growth: flat(0x9b2fae),
      bug: flat(0x2b1d14),
      bugGuard: flat(0x4a2f1f),
      eye: new T.MeshBasicMaterial({ color: 0xff3a2a }),
      ringBg: new T.MeshBasicMaterial({ color: 0x0b1a1a, transparent: true, opacity: 0.45, side: T.DoubleSide, depthWrite: false }),
      puff: new T.MeshBasicMaterial({ color: 0x1a120c, transparent: true, opacity: 0.6, depthWrite: false }),
      flare: new T.MeshBasicMaterial({ color: 0xff5533 }),
      glow: new T.MeshBasicMaterial({ color: 0xff7a40, transparent: true, opacity: 0.7, blending: T.AdditiveBlending, depthWrite: false }),
      flareRing: new T.MeshBasicMaterial({ color: 0xff7a40, transparent: true, opacity: 0.35, side: T.DoubleSide, depthWrite: false })
    };

    function part(g, geom, mat, x, y, z, sx, sy, sz) {
      var m = new T.Mesh(geom, mat);
      m.position.set(x, y, z);
      m.scale.set(sx, sy, sz);
      g.add(m);
      return m;
    }

    // ---- hosts ----------------------------------------------------------------------------------
    var hosts = {};

    function makeHost(rec) {
      var look = HOST_LOOK[rec.kind];
      var built = A.view.styleKit.makePerson(T, {
        skin: look.skin, cloth: look.cloth, pants: look.pants, hair: look.hair,
        infected: true, headScale: rec.kind === 'brute' ? 1.02 : (rec.kind === 'howler' ? 1.14 : 1.08),
        bulk: rec.kind === 'brute' ? 1.12 : 1, bald: rec.kind === 'brute', crest: rec.kind === 'howler',
        vest: rec.kind === 'drifter' ? 0x3a3430 : 0x2a2e32, glove: rec.kind === 'drifter' ? 0x5a3a58 : 0x2a2420
      });
      var skin = built.skin, cloth = built.cloth, pants = built.pants;
      var g = built.group;
      var body = built.body;
      body.scale.set(look.scale[0], look.scale[1], look.scale[2]);
      var armL = built.armL, armR = built.armR, head = built.head;
      var growths = built.marks.slice();
      if (rec.kind === 'howler') {
        var crest = new T.Mesh(new T.ConeGeometry(0.08, 0.32, 6), shared.growth);
        crest.position.set(0, 0.42, 0.02);
        head.add(crest);
        growths.push(crest);
      }
      var blob = new T.Mesh(new T.CircleGeometry(0.58, 16), new T.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false }));
      blob.rotation.x = -Math.PI / 2;
      blob.position.y = 0.04;
      g.add(blob);
      var ringBg = new T.Mesh(geo.ringBg, shared.ringBg);
      ringBg.rotation.x = -Math.PI / 2;
      var arcMat = new T.MeshBasicMaterial({ color: 0x4fe3e3, side: T.DoubleSide, transparent: true, opacity: 0.95, depthWrite: false });
      var arc = new T.Mesh(new T.RingGeometry(1.05, 1.3, RING_STEPS, 1, 0, 0.01), arcMat);
      arc.rotation.x = -Math.PI / 2;
      var ring = new T.Group();
      ring.add(ringBg, arc);
      ring.visible = false;
      scene.add(g);
      scene.add(ring);
      return { g: g, body: body, skin: skin, cloth: cloth, pants: pants, armL: armL, armR: armR, head: head, growths: growths, ring: ring, arc: arc, arcMat: arcMat, arcStep: -1, kind: rec.kind, fsm: '', look: built };
    }

    function setArc(o, progress) {
      var step = Math.max(1, Math.round(progress * RING_STEPS));
      if (step === o.arcStep) return;
      o.arcStep = step;
      o.arc.geometry.dispose();
      o.arc.geometry = new T.RingGeometry(1.05, 1.3, RING_STEPS, 1, Math.PI / 2, -Math.PI * 2 * step / RING_STEPS);
    }

    function styleHost(o, rec) {
      if (o.fsm === rec.fsm) return;
      o.fsm = rec.fsm;
      var look = HOST_LOOK[rec.kind];
      var cared = rec.fsm === 'stunned' || rec.fsm === 'administering' || rec.fsm === 'stabilizing';
      var restored = rec.fsm === 'restored';
      var lost = rec.fsm === 'lost';
      o.skin.color.setHex(lost ? LOST : restored ? RESTORED_SKIN : cared ? STUN_SKIN : look.skin);
      o.cloth.color.setHex(lost ? 0x444444 : restored ? RESTORED_CLOTH[rec.kind] : cared ? STUN_CLOTH : look.cloth);
      if (o.pants) o.pants.color.setHex(lost ? 0x3a3a3a : restored ? 0x3a4450 : cared ? 0x1f6a72 : look.pants);
      if (o.look && o.look.vest) o.look.vest.color.setHex(lost ? 0x3a3a3a : restored ? 0x3a4450 : cared ? 0x1a5a62 : (rec.kind === 'drifter' ? 0x3a3430 : 0x2a2e32));
      o.skin.emissive.setHex(cared ? 0x0f4a4a : 0x000000);
      o.cloth.emissive.setHex(cared ? 0x062a30 : 0x000000);
      for (var i = 0; i < o.growths.length; i++) o.growths[i].visible = !restored;
      if (o.look && o.look.setMood) o.look.setMood(restored ? 'restored' : lost ? 'lost' : 'infected');
      o.skin.transparent = o.cloth.transparent = lost;
      if (o.pants) o.pants.transparent = lost;
      // Infected reach forward; patients rest their arms; restored hosts stand easy.
      var reach = rec.fsm === 'chase' ? -1.2 : (cared || lost || restored ? 0 : -0.45);
      o.armL.rotation.x = o.armR.rotation.x = reach;
    }

    function updateHost(o, rec, dt) {
      styleHost(o, rec);
      var cared = rec.fsm === 'stunned' || rec.fsm === 'administering' || rec.fsm === 'stabilizing';
      o.g.position.set(rec.x, rec.y, rec.z);
      o.g.rotation.y = rec.yaw;
      var slump = cared || rec.fsm === 'lost';
      var targetTilt = slump ? 0.55 : 0;
      o.body.rotation.x += (targetTilt - o.body.rotation.x) * Math.min(1, dt * 6);
      o.body.position.y = -0.35 * (o.body.rotation.x / 0.55);
      var pulse = rec.fsm === 'administering' ? 1 + 0.05 * Math.sin(clock * 14) : 1;
      o.g.scale.set(pulse, pulse, pulse);
      if (rec.fsm === 'chase' || rec.fsm === 'patrol' || rec.fsm === 'investigate') o.head.rotation.z = Math.sin(clock * 5 + rec.x) * 0.15;
      if (rec.fsm === 'lost') {
        var op = 1 - rec.fade;
        o.skin.opacity = o.cloth.opacity = op;
        if (o.pants) o.pants.opacity = op;
      }
      var appeal = rec.appeal !== null && rec.appeal !== undefined;
      var showRing = rec.fsm === 'administering' || rec.fsm === 'stabilizing' || appeal;
      o.ring.visible = showRing;
      if (showRing) {
        o.ring.position.set(rec.x, Math.max(rec.y, ground(rec.x, rec.z)) + 0.12, rec.z);
        setArc(o, Math.max(0.02, appeal ? rec.appeal : rec.progress));
        if (appeal) { o.arcMat.color.setHex(0xf2c94c); o.arcMat.opacity = 0.95; return; }
        if (rec.fsm === 'administering') o.arcMat.color.setHex(0x4fe3e3);
        else o.arcMat.color.setRGB(1 - rec.vitals * 0.7, 0.35 + 0.6 * rec.vitals, 0.35 + 0.2 * rec.vitals);
        o.arcMat.opacity = rec.fsm === 'stabilizing' && rec.vitals < 0.35 ? 0.6 + 0.4 * Math.sin(clock * 16) : 0.95;
      }
    }

    function removeHost(id) {
      var o = hosts[id];
      scene.remove(o.g);
      scene.remove(o.ring);
      o.skin.dispose();
      o.cloth.dispose();
      if (o.pants) o.pants.dispose();
      o.arc.geometry.dispose();
      o.arcMat.dispose();
      delete hosts[id];
    }

    // ---- swarm ----------------------------------------------------------------------------------
    var bugs = {};
    var puffs = [];

    function makeBug(rec) {
      var guard = rec.kind === 'guard';
      var boss = rec.kind === 'broodmother';
      var mat = (guard || boss ? shared.bugGuard : shared.bug).clone();
      var g = new T.Group();
      var body = new T.Group();
      g.add(body);
      var s = boss ? 2.8 : (guard ? 1.7 : 1);
      body.scale.set(s, s, s);
      part(body, geo.bugBody, mat, 0, 0.36, 0.08, 1.05, 0.62, 1.4);
      part(body, geo.bugHead, mat, 0, 0.4, -0.44, 1.05, 1.05, 1.05);
      part(body, geo.bugHead, mat, 0, 0.48, 0.18, 0.7, 0.35, 0.9);
      part(body, geo.box, shared.eye, -0.07, 0.44, -0.56, 0.05, 0.05, 0.05);
      part(body, geo.box, shared.eye, 0.07, 0.44, -0.56, 0.05, 0.05, 0.05);
      part(body, geo.box, shared.eye, -0.04, 0.46, -0.57, 0.02, 0.02, 0.02);
      part(body, geo.box, shared.eye, 0.1, 0.46, -0.57, 0.02, 0.02, 0.02);
      var legs = [];
      for (var i = 0; i < 6; i++) {
        var side = i < 3 ? -1 : 1;
        var leg = part(body, geo.leg, mat, side * 0.32, 0.22, -0.2 + (i % 3) * 0.22, 1, 1, 1);
        leg.rotation.y = side * (Math.PI / 2 - 0.3 + (i % 3) * 0.3);
        leg.rotation.z = side * 0.5;
        legs.push(leg);
      }
      if (guard || boss) {
        part(body, geo.mandible, mat, -0.08, 0.32, -0.62, 1, 1, 1).rotation.y = 0.3;
        part(body, geo.mandible, mat, 0.08, 0.32, -0.62, 1, 1, 1).rotation.y = -0.3;
        for (var k = 0; k < (boss ? 5 : 3); k++) part(body, geo.growth, shared.growth, 0, 0.58, 0.25 - k * 0.2, 0.8, 0.8, 0.8);
      }
      scene.add(g);
      return { g: g, body: body, mat: mat, legs: legs, lastX: rec.x, lastZ: rec.z, lastHp: rec.hp, flash: 0, x: rec.x, y: rec.y, z: rec.z };
    }

    function updateBug(o, rec, dt) {
      var moved = Math.abs(rec.x - o.lastX) + Math.abs(rec.z - o.lastZ) > 1e-4;
      o.lastX = rec.x;
      o.lastZ = rec.z;
      o.x = rec.x; o.y = rec.y; o.z = rec.z;
      o.g.position.set(rec.x, rec.y, rec.z);
      o.g.rotation.y = rec.yaw;
      var speed = moved ? 22 : 4;
      for (var i = 0; i < o.legs.length; i++) o.legs[i].rotation.x = Math.sin(clock * speed + i * 1.7) * (moved ? 0.45 : 0.08);
      o.body.position.y = moved ? Math.abs(Math.sin(clock * speed)) * 0.05 : 0;
      o.body.position.z = rec.fsm === 'attack' ? -Math.max(0, Math.sin(clock * 9)) * 0.25 : 0;
      if (rec.hp < o.lastHp) o.flash = 0.15;
      o.lastHp = rec.hp;
      o.flash = Math.max(0, o.flash - dt);
      o.mat.emissive.setHex(o.flash > 0 ? 0xffffff : (rec.fsm === 'distracted' ? 0x401808 : 0x000000));
    }

    function removeBug(id) {
      var o = bugs[id];
      var puff = new T.Mesh(geo.puff, shared.puff.clone());
      puff.position.set(o.x, o.y + 0.4, o.z);
      scene.add(puff);
      puffs.push({ m: puff, t: 0 });
      scene.remove(o.g);
      o.mat.dispose();
      delete bugs[id];
    }

    // ---- flares, tracers -------------------------------------------------------------------------
    // Flares glow without a PointLight: each extra light costs every lit fragment (halves fps on
    // software WebGL).
    var flares = {};
    var flareRadius = A.dataApi.bal('combat.gadgets.flareRadius');

    function makeFlare(rec) {
      var g = new T.Group();
      var stick = part(g, geo.flareStick, shared.flare, 0, 0.16, 0, 1, 1, 1);
      stick.rotation.z = 0.5;
      var glow = part(g, geo.glow, shared.glow.clone(), 0, 0.35, 0, 1, 1, 1);
      var ring = new T.Mesh(geo.flareRing, shared.flareRing);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.1;
      ring.scale.set(flareRadius, flareRadius, flareRadius);
      g.add(ring);
      g.position.set(rec.x, rec.y, rec.z);
      scene.add(g);
      return { g: g, glow: glow };
    }

    var tracerPos = new Float32Array(MAX_TRACERS * 6);
    var tracerCol = new Float32Array(MAX_TRACERS * 6);
    var tracerGeo = new T.BufferGeometry();
    tracerGeo.setAttribute('position', new T.BufferAttribute(tracerPos, 3));
    tracerGeo.setAttribute('color', new T.BufferAttribute(tracerCol, 3));
    var tracers = new T.LineSegments(tracerGeo, new T.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false }));
    tracers.frustumCulled = false;
    scene.add(tracers);
    var beamGeo = new T.CylinderGeometry(0.018, 0.018, 1, 5);
    var beamUp = new T.Vector3(0, 1, 0);
    var beamDir = new T.Vector3();
    var beamDart = new T.MeshBasicMaterial({ color: 0x7ffcff, transparent: true, opacity: 0.9, depthWrite: false });
    var beamPurge = new T.MeshBasicMaterial({ color: 0x9dff6a, transparent: true, opacity: 0.9, depthWrite: false });
    var beams = [];
    for (var bi = 0; bi < MAX_TRACERS; bi++) {
      var beam = new T.Mesh(beamGeo, beamDart);
      beam.visible = false;
      beam.frustumCulled = false;
      scene.add(beam);
      beams.push(beam);
    }
    var beamFrom = new T.Vector3();
    var beamTo = new T.Vector3();

    function playerById(list, id) {
      if (!list || !id) return null;
      for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
      return null;
    }

    // Drawn start sits at the weapon. The stored segment stays the eye ray used for the hit.
    // World-space muzzle, so every pane sees the shot leave the shooter's gun.
    function tracerStart(t, ctx) {
      var shooter = playerById(ctx && ctx.players, t.by);
      if (!shooter) return { x: t.x0, y: t.y0, z: t.z0 };
      var mv = A.dataApi.balance().movement;
      var eye = shooter.y + (shooter.stance === 'crouch' ? mv.crouchEyeHeight : mv.eyeHeight);
      var pitch = shooter.pitch || 0;
      var cp = Math.cos(pitch);
      var fx = -Math.sin(shooter.yaw) * cp, fy = Math.sin(pitch), fz = -Math.cos(shooter.yaw) * cp;
      var rx = Math.cos(shooter.yaw), rz = -Math.sin(shooter.yaw);
      return {
        x: shooter.x + rx * 0.18 + fx * 0.32,
        y: eye - 0.16 + fy * 0.32,
        z: shooter.z + rz * 0.18 + fz * 0.32
      };
    }

    function drawTracers(list, ctx) {
      var n = Math.min(MAX_TRACERS, list.length);
      for (var i = 0; i < n; i++) {
        var t = list[i];
        var start = tracerStart(t, ctx || {});
        var o = i * 6;
        tracerPos[o] = start.x; tracerPos[o + 1] = start.y; tracerPos[o + 2] = start.z;
        tracerPos[o + 3] = t.x1; tracerPos[o + 4] = t.y1; tracerPos[o + 5] = t.z1;
        var c = t.kind === 'dart' ? [0.45, 1, 1] : [0.55, 1, 0.35];
        for (var k = 0; k < 2; k++) { tracerCol[o + k * 3] = c[0]; tracerCol[o + k * 3 + 1] = c[1]; tracerCol[o + k * 3 + 2] = c[2]; }
      }
      tracerGeo.setDrawRange(0, n * 2);
      tracerGeo.attributes.position.needsUpdate = true;
      tracerGeo.attributes.color.needsUpdate = true;
      tracers.visible = n > 0;
      for (var b = 0; b < beams.length; b++) {
        if (b >= n) { beams[b].visible = false; continue; }
        var tr = list[b];
        var st = tracerStart(tr, ctx || {});
        beamFrom.set(st.x, st.y, st.z);
        beamTo.set(tr.x1, tr.y1, tr.z1);
        var len = beamFrom.distanceTo(beamTo);
        beams[b].visible = len > 0.05;
        if (!beams[b].visible) continue;
        beams[b].material = tr.kind === 'purge' ? beamPurge : beamDart;
        beams[b].position.copy(beamFrom).add(beamTo).multiplyScalar(0.5);
        beams[b].scale.set(1, len, 1);
        beamDir.copy(beamTo).sub(beamFrom).normalize();
        beams[b].quaternion.setFromUnitVectors(beamUp, beamDir);
      }
    }

    // ---- first-person viewmodel -----------------------------------------------------------------
    scene.add(camera);
    var vm = new T.Group();
    camera.add(vm);
    var guns = {};
    (function buildGuns() {
      var dark = flat(0x1c1e22), metal = flat(0x8a949c), cyan = new T.MeshBasicMaterial({ color: 0x4fe3e3 });
      var green = flat(0x3d8f4a), lime = new T.MeshBasicMaterial({ color: 0x9adf6a });
      var grip = flat(0x3a2a22), sleeve = flat(0xd4a24a), glove = flat(0x2c2824);
      var barrel = new T.CylinderGeometry(0.02, 0.024, 0.28, 12);
      barrel.rotateX(Math.PI / 2);
      var tq = new T.Group();
      part(tq, geo.box, grip, 0.0, -0.16, 0.07, 0.068, 0.26, 0.1).rotation.x = 0.32;
      part(tq, geo.box, dark, 0.0, -0.03, 0.0, 0.064, 0.06, 0.18);
      part(tq, geo.box, metal, 0.0, 0.035, -0.12, 0.07, 0.055, 0.4);
      part(tq, geo.box, dark, 0.0, 0.072, -0.08, 0.062, 0.022, 0.34);
      for (var si = 0; si < 6; si++) part(tq, geo.box, metal, 0, 0.086, 0.08 - si * 0.032, 0.074, 0.01, 0.012);
      part(tq, barrel, dark, 0, 0.038, -0.42, 1.15, 1.15, 1.15);
      part(tq, geo.box, cyan, 0, 0.04, -0.58, 0.03, 0.03, 0.03);
      part(tq, geo.box, dark, 0, 0.1, -0.28, 0.016, 0.03, 0.03);
      part(tq, geo.box, metal, 0, 0.1, 0.1, 0.022, 0.028, 0.03);
      part(tq, geo.box, dark, 0, -0.055, -0.02, 0.018, 0.045, 0.07);
      part(tq, geo.box, metal, 0.042, 0.04, -0.08, 0.012, 0.03, 0.08);
      tq.scale.set(1.55, 1.55, 1.55);
      tq.rotation.y = 0.55;
      tq.rotation.x = 0.04;
      tq.rotation.z = -0.06;
      var bt = new T.Group();
      var rod = part(bt, geo.box, dark, 0, 0.12, -0.12, 0.05, 0.05, 0.72);
      rod.rotation.x = 0.55;
      part(bt, geo.box, metal, 0, -0.06, 0.05, 0.07, 0.16, 0.07);
      part(bt, geo.box, grip, 0, 0.02, 0.08, 0.055, 0.055, 0.18).rotation.x = 0.55;
      var pg = new T.Group();
      part(pg, geo.box, green, 0, 0, -0.06, 0.15, 0.15, 0.5);
      part(pg, geo.box, lime, 0, 0.11, -0.04, 0.08, 0.07, 0.2);
      part(pg, barrel, dark, 0, 0.02, -0.36, 1.8, 1.8, 1.5);
      part(pg, geo.box, dark, 0, -0.13, 0.07, 0.06, 0.16, 0.07).rotation.x = 0.25;
      part(pg, geo.box, metal, 0, 0.03, -0.26, 0.16, 0.045, 0.09);
      guns = { tranq: tq, baton: bt, purge: pg };
      var hand = new T.Mesh(new T.SphereGeometry(0.09, 12, 10), glove);
      hand.position.set(-0.02, -0.08, 0.1);
      hand.scale.set(1.55, 1.05, 1.4);
      var thumb = new T.Mesh(new T.SphereGeometry(0.034, 8, 6), glove);
      thumb.position.set(-0.05, -0.08, 0.05);
      thumb.scale.set(1, 1.3, 1);
      var finger = new T.Mesh(new T.SphereGeometry(0.028, 8, 6), glove);
      finger.position.set(0.03, -0.16, 0.04);
      finger.scale.set(1, 1.55, 1);
      var finger2 = new T.Mesh(new T.SphereGeometry(0.024, 8, 6), glove);
      finger2.position.set(0.06, -0.14, 0.02);
      finger2.scale.set(1, 1.35, 1);
      var arm = new T.Mesh(new T.CylinderGeometry(0.065, 0.085, 0.46, 10), sleeve);
      arm.position.set(0.05, -0.26, 0.28);
      arm.rotation.x = 1.02;
      var cuff = new T.Mesh(new T.CylinderGeometry(0.078, 0.078, 0.06, 10), sleeve);
      cuff.position.set(0.03, -0.16, 0.16);
      cuff.rotation.x = 1.02;
      vm.add(tq, bt, pg, hand, thumb, finger, finger2, arm, cuff);
      vm.userData.sleeve = sleeve;
    })();
    var lastFireCd = 0;
    var kick = 0;
    var aimBlend = 0;

    function updateViewmodel(dt, ctx) {
      var p = ctx.player;
      vm.visible = !!p && ctx.cameraKind === 'first' && p.mode === 'field' && typeof p.hp === 'number';
      if (!vm.visible) return;
      if (vm.userData.sleeve && p.color) vm.userData.sleeve.color.set(p.color);
      for (var w in guns) guns[w].visible = w === p.weapon;
      if (p.fireCd > lastFireCd + 1e-6) kick = 1;
      lastFireCd = p.fireCd;
      kick = Math.max(0, kick - dt * 5);
      aimBlend += ((p.aim && p.weapon !== 'baton' ? 1 : 0) - aimBlend) * Math.min(1, dt * 12);
      var bob = p.sprinting ? Math.sin(clock * 12) * 0.012 : 0;
      vm.position.set(0.28 * (1 - aimBlend), -0.24 + 0.04 * aimBlend + bob, -0.5 + 0.05 * aimBlend + kick * 0.05);
      if (p.weapon === 'baton') {
        vm.rotation.set(-kick * 1.1, kick * 0.6, kick * 0.5);
      } else {
        vm.rotation.set(kick * 0.18, 0, 0);
      }
      var reloading = p.reloadTimer > 0;
      vm.position.y -= reloading ? 0.12 : 0;
    }

    // ---- sync + per-frame update -----------------------------------------------------------------
    var last = null;

    function sync(view) { last = view; }

    function update(dt, ctx) {
      clock += dt;
      var v = last;
      var seen = {};
      var i, id;
      if (v) {
        for (i = 0; i < v.hosts.length; i++) {
          var hr = v.hosts[i];
          seen[hr.id] = true;
          if (!hosts[hr.id]) hosts[hr.id] = makeHost(hr);
          updateHost(hosts[hr.id], hr, dt);
        }
      }
      for (id in hosts) if (!seen[id]) removeHost(id);
      seen = {};
      if (v) {
        for (i = 0; i < v.swarm.length; i++) {
          var sr = v.swarm[i];
          seen[sr.id] = true;
          if (!bugs[sr.id]) bugs[sr.id] = makeBug(sr);
          updateBug(bugs[sr.id], sr, dt);
        }
      }
      for (id in bugs) if (!seen[id]) removeBug(id);
      for (i = puffs.length - 1; i >= 0; i--) {
        var pf = puffs[i];
        pf.t += dt;
        var k = pf.t / 0.45;
        pf.m.scale.setScalar(1 + k * 1.8);
        pf.m.material.opacity = 0.6 * (1 - k);
        if (k >= 1) { scene.remove(pf.m); pf.m.material.dispose(); puffs.splice(i, 1); }
      }
      seen = {};
      if (v) {
        for (i = 0; i < v.gadgets.length; i++) {
          var gr = v.gadgets[i];
          if (gr.kind !== 'flare') continue;
          seen[gr.id] = true;
          if (!flares[gr.id]) flares[gr.id] = makeFlare(gr);
          var f = flares[gr.id];
          var flick = 0.75 + 0.25 * Math.sin(clock * 23 + i) * Math.sin(clock * 7.3);
          f.glow.material.opacity = 0.7 * flick * Math.min(1, gr.left);
          f.glow.scale.setScalar(0.9 + 0.3 * flick);
        }
      }
      for (id in flares) if (!seen[id]) { scene.remove(flares[id].g); flares[id].glow.material.dispose(); delete flares[id]; }
      drawTracers(v ? v.tracers : [], ctx);
      updateViewmodel(dt, ctx);
    }

    return { sync: sync, update: update };
  }

  A.view = A.view || {};
  A.view.actors = { create: create };
})(globalThis);
