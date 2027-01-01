/* ANTIDOTE view: combat actors for the Three.js renderer. Stylized hosts (stunned = cyan, restored =
   warm colours, lost = grey) with an administer/stabilize ring, insectoid swarm units, flares with a
   repel ring, shot tracers, and the first-person weapon viewmodel. Reads draw records from
   worldConnector.combatView only. Cosmetic randomness is allowed here (view layer). */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  var HOST_LOOK = {
    drifter: [
      { skin: 0xc4a478, cloth: 0x5a4a50, pants: 0xb85a2a, vest: 0xe8701e, hair: 0x2a2024 },
      { skin: 0xb0a080, cloth: 0x4a5a6a, pants: 0x4a4a40, vest: 0xc8c030, hair: 0x6a5a50 }
    ],
    howler: [
      { skin: 0x8cc088, cloth: 0x9a2a2a, pants: 0x3a3e48, vest: 0x3a3e4a, hair: 0x2a2c3c },
      { skin: 0x9ab890, cloth: 0x6a2a4a, pants: 0x3a3430, vest: 0x44403a, hair: 0x3a2a24 }
    ],
    brute: [
      { skin: 0x8a9aa8, cloth: 0x8a8070, pants: 0x3a3430, vest: 0x4a3a2c, hair: 0x2a2020 },
      { skin: 0x9a8aa0, cloth: 0x6a7060, pants: 0x34383e, vest: 0x3a2e28, hair: 0x2a2020 }
    ]
  };
  var HOST_SCALE = { drifter: 1, howler: 1, brute: 1.22 };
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
      leg: A.view.meshKit.tube(T, [[0, 0, -0.25, 0.04], [0, 0.12, 0, 0.035], [0, -0.05, 0.25, 0.008]], { seg: 5, rows: 5, up: [1, 0, 0] }),
      mandible: new T.ConeGeometry(0.05, 0.28, 4),
      puff: new T.IcosahedronGeometry(0.4, 0),
      flareStick: new T.CylinderGeometry(0.04, 0.04, 0.32, 6),
      glow: new T.SphereGeometry(0.28, 10, 8),
      flareRing: new T.RingGeometry(0.92, 1, 64)
    };
    geo.mandible.rotateX(-Math.PI / 2);
    var shared = {
      growth: flat(0x9b2fae),
      bug: new T.MeshPhongMaterial({ color: 0x4a2a3a, shininess: 60, specular: 0x553344 }),
      bugGuard: new T.MeshPhongMaterial({ color: 0x5a3020, shininess: 60, specular: 0x554433 }),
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

    var blobGeo = new T.PlaneGeometry(1.6, 1.6);
    blobGeo.rotateX(-Math.PI / 2);
    var blobMat = new T.MeshBasicMaterial({ map: A.view.lookKit.softTex(T), color: 0x000000, transparent: true, opacity: 0.5, depthWrite: false });

    function makeHost(rec) {
      var v = A.rng.hashSeed(String(rec.id)) % 2;
      var look = HOST_LOOK[rec.kind][v];
      var built = A.view.styleKit.makePerson(T, {
        skin: look.skin, cloth: look.cloth, pants: look.pants, hair: look.hair, vest: look.vest,
        infected: true, kind: rec.kind, variant: v, headScale: rec.kind === 'brute' ? 0.98 : 1.08
      });
      var g = built.group, body = built.body;
      var sc = HOST_SCALE[rec.kind];
      body.scale.set(sc, sc, sc);
      if (rec.kind === 'brute') built.head.scale.set(1.05, 1.0, 1.0);
      var blob = new T.Mesh(blobGeo, blobMat);
      blob.position.y = 0.1;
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
      return { g: g, body: body, kit: built, pal: look, ring: ring, arc: arc, arcMat: arcMat, arcStep: -1, kind: rec.kind, fsm: '', lx: rec.x, lz: rec.z, speed: 0, reach: 0, seed: Math.random() * 10 };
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
      var look = o.pal, k = o.kit;
      var cared = rec.fsm === 'stunned' || rec.fsm === 'administering' || rec.fsm === 'stabilizing';
      var restored = rec.fsm === 'restored';
      var lost = rec.fsm === 'lost';
      k.skin.color.setHex(lost ? LOST : restored ? RESTORED_SKIN : cared ? STUN_SKIN : look.skin);
      k.cloth.color.setHex(lost ? 0x444444 : restored ? RESTORED_CLOTH[rec.kind] : cared ? STUN_CLOTH : look.cloth);
      k.pants.color.setHex(lost ? 0x3a3a3a : restored ? 0x3a4450 : cared ? 0x1f6a72 : look.pants);
      k.vest.color.setHex(lost ? 0x3a3a3a : cared ? 0x1a5a62 : look.vest);
      k.skin.emissive.setHex(cared ? 0x0f4a4a : 0x000000);
      k.cloth.emissive.setHex(cared ? 0x062a30 : 0x000000);
      k.setMood(restored ? 'restored' : lost ? 'lost' : 'infected');
      if (!lost) k.setOpacity(1);
    }

    function updateHost(o, rec, dt, ctx) {
      styleHost(o, rec);
      var k = o.kit;
      var cared = rec.fsm === 'stunned' || rec.fsm === 'administering' || rec.fsm === 'stabilizing';
      var calm = rec.fsm === 'restored';
      var moved = Math.sqrt((rec.x - o.lx) * (rec.x - o.lx) + (rec.z - o.lz) * (rec.z - o.lz));
      o.lx = rec.x; o.lz = rec.z;
      if (dt > 0) o.speed += (Math.min(6, moved / dt) - o.speed) * Math.min(1, dt * 8);
      // Keep the drawn body from overlapping a player; the simulated position is unchanged.
      var x = rec.x, z = rec.z, list = (ctx && ctx.players) || [];
      for (var i = 0; i < list.length; i++) {
        var dx = x - list[i].x, dz = z - list[i].z, d = Math.sqrt(dx * dx + dz * dz), min = (o.kind === 'brute' ? 1.6 : 1.35);
        if (d < min && d > 1e-3) { x = list[i].x + dx / d * min; z = list[i].z + dz / d * min; }
      }
      o.g.position.set(x, rec.y, z);
      o.g.rotation.y = rec.yaw;
      var slump = cared || rec.fsm === 'lost';
      var targetTilt = slump ? 0.55 : 0;
      o.body.rotation.x += (targetTilt - o.body.rotation.x) * Math.min(1, dt * 6);
      o.body.position.y = -0.35 * (o.body.rotation.x / 0.55);
      var pulse = rec.fsm === 'administering' ? 1 + 0.05 * Math.sin(clock * 14) : 1;
      o.g.scale.set(pulse, pulse, pulse);

      var sw = k.animate(dt, slump ? 0 : o.speed);
      var chase = rec.fsm === 'chase';
      var want = chase ? 1.35 : (slump || calm ? 0 : 0.45);
      o.reach += (want - o.reach) * Math.min(1, dt * 6);
      var t = clock + o.seed;
      var wob = calm || slump ? 0 : Math.sin(t * (chase ? 8 : 2.5)) * 0.15;
      var swing = calm ? sw * 0.5 : sw * 0.15;
      k.armL.rotation.x = o.reach + wob + swing;
      k.armR.rotation.x = o.reach * (chase ? 1 : 0.6) - wob - swing;
      k.upper.rotation.x = calm || slump ? 0 : (chase ? -0.22 : -0.12);
      k.upper.rotation.z = calm || slump ? 0 : sw * 0.06;
      k.head.rotation.z = calm ? 0 : slump ? 0.2 : 0.18 + Math.sin(t * (chase ? 6 : 1.7)) * 0.08;
      k.head.rotation.x = slump ? -0.3 : calm ? 0 : 0.12;
      if (rec.fsm === 'lost') k.setOpacity(Math.max(0, 1 - rec.fade));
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
      o.kit.mats.forEach(function (m) { m.dispose(); });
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
      if (vm.visible && ctx.player && ctx.player.id === t.by && guns[shooter.weapon]) {
        camera.updateMatrixWorld(true);
        muzzleW.copy(guns[shooter.weapon].userData.muzzle);
        return vm.localToWorld(muzzleW);
      }
      var pitch = shooter.pitch || 0;
      var cp = Math.cos(pitch);
      var fx = -Math.sin(shooter.yaw) * cp, fy = Math.sin(pitch), fz = -Math.cos(shooter.yaw) * cp;
      var rx = Math.cos(shooter.yaw), rz = -Math.sin(shooter.yaw);
      var low = shooter.stance === 'crouch' ? 0.65 : 1;
      return {
        x: shooter.x + rx * 0.2 + fx * 0.9,
        y: shooter.y + 1.0 * low + fy * 0.9,
        z: shooter.z + rz * 0.2 + fz * 0.9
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
    var WK = A.view.weaponKit;
    var guns = { tranq: WK.make(T, 'tranq', false), baton: WK.make(T, 'baton', false), purge: WK.make(T, 'purge', false) };
    var arm = WK.makeArm(T, 0xd8a83a);
    guns.baton.rotation.x = 1.15; guns.baton.position.set(0, -0.06, 0.04); guns.baton.scale.setScalar(0.85);
    vm.add(guns.tranq, guns.baton, guns.purge, arm);
    var flash = new T.Sprite(new T.SpriteMaterial({ map: A.view.lookKit.softTex(T), color: 0x7ffcff, blending: T.AdditiveBlending, transparent: true, depthWrite: false, fog: false }));
    flash.visible = false;
    vm.add(flash);
    vm.traverse(function (m) { m.frustumCulled = false; });
    var lastFireCd = 0;
    var kick = 0;
    var aimBlend = 0;
    var walkPhase = 0, walkAmp = 0, lastPX = null, lastPZ = 0, sleeveFor = null;
    var muzzleW = new T.Vector3();

    function updateViewmodel(dt, ctx) {
      var p = ctx.player;
      vm.visible = !!p && ctx.cameraKind === 'first' && p.mode === 'field' && typeof p.hp === 'number';
      if (!vm.visible) return;
      if (p.color && sleeveFor !== p.color) {
        sleeveFor = p.color;
        var hsl = {}; arm.userData.sleeve.color.set(p.color).getHSL(hsl);
        arm.userData.sleeve.color.setHSL(hsl.h, hsl.s * 0.7, hsl.l * 0.82);
      }
      for (var w in guns) guns[w].visible = w === p.weapon;
      if (p.fireCd > lastFireCd + 1e-6) kick = 1;
      lastFireCd = p.fireCd;
      kick = Math.max(0, kick - dt * 5);
      aimBlend += ((p.aim && p.weapon !== 'baton' ? 1 : 0) - aimBlend) * Math.min(1, dt * 12);
      var sp = lastPX === null || dt <= 0 ? 0 : Math.min(8, Math.sqrt((p.x - lastPX) * (p.x - lastPX) + (p.z - lastPZ) * (p.z - lastPZ)) / dt);
      lastPX = p.x; lastPZ = p.z;
      walkAmp += (Math.min(1, sp / 5) - walkAmp) * Math.min(1, dt * 8);
      walkPhase += dt * (6 + sp);
      var bobA = walkAmp * (1 - aimBlend * 0.8);
      var bx = Math.sin(walkPhase) * 0.008 * bobA, by = Math.abs(Math.cos(walkPhase)) * 0.008 * bobA + Math.sin(clock * 1.6) * 0.002;
      var hip = 1 - aimBlend;
      var big = p.weapon === 'purge' ? 1 : 0;
      vm.scale.setScalar(0.8);
      vm.position.set((0.16 + big * 0.04) * hip + bx, -0.15 - big * 0.03 + (0.055 - big * 0.05) * aimBlend + by, -0.42 - big * 0.06 + 0.08 * aimBlend + kick * 0.04);
      if (p.weapon === 'baton') {
        vm.position.x += 0.04;
        vm.rotation.set(-0.3 - kick * 1.0, 0.1 + kick * 0.7, 0.2 + kick * 0.4);
      } else {
        vm.rotation.set(0.03 * hip + kick * 0.22, 0.1 * hip, 0);
      }
      var reloading = p.reloadTimer > 0;
      if (reloading) { vm.position.y -= 0.08; vm.rotation.z += 0.5; vm.rotation.x -= 0.2; }
      flash.visible = kick > 0.6 && p.weapon !== 'baton' && !!guns[p.weapon];
      if (flash.visible) {
        flash.position.copy(guns[p.weapon].userData.muzzle);
        flash.material.color.setHex(big ? 0x9dff6a : 0x7ffcff);
        flash.scale.setScalar(0.12 + kick * 0.1);
      }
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
          updateHost(hosts[hr.id], hr, dt, ctx);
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
      updateViewmodel(dt, ctx);
      drawTracers(v ? v.tracers : [], ctx);
    }

    return { sync: sync, update: update };
  }

  A.view = A.view || {};
  A.view.actors = { create: create };
})(globalThis);
