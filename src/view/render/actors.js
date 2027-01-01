/* ANTIDOTE view: combat actors for the Three.js renderer. Stylized hosts (stunned = kneeling with a cyan glow, restored =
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
    var LOST = 0x5c5c5c;
  var RING_STEPS = 48;
  var MAX_TRACERS = 16;

  function create(T, scene, camera, opts) {
    var ground = opts.ground;
    var clock = 0;

    function flat(color) { return new T.MeshPhongMaterial({ color: color, flatShading: false, shininess: 16, specular: 0x1c1c1c }); }

    var K = A.view.meshKit, soft = A.view.lookKit.softTex(T);
    var geo = {
      ringBg: new T.RingGeometry(1.05, 1.3, RING_STEPS),
      stunRing: new T.RingGeometry(0.62, 0.72, 40),
      leg: K.tube(T, [[0, 0, 0, 0.05], [0, 0.16, 0.22, 0.04], [0, 0.02, 0.42, 0.025], [0, -0.3, 0.5, 0.005]], { seg: 5, rows: 8, up: [1, 0, 0] }),
      flareStick: new T.CylinderGeometry(0.04, 0.04, 0.32, 6),
      flareRing: new T.RingGeometry(0.95, 1, 64)
    };
    var shared = {
      eye: new T.MeshBasicMaterial({ vertexColors: true }),
      ringBg: new T.MeshBasicMaterial({ color: 0x0b1a1a, transparent: true, opacity: 0.45, side: T.DoubleSide, depthWrite: false }),
      stun: new T.MeshBasicMaterial({ color: 0x4fe3e3, transparent: true, opacity: 0.8, side: T.DoubleSide, depthWrite: false }),
      spark: new T.SpriteMaterial({ map: soft, color: 0x7ffcff, transparent: true, blending: T.AdditiveBlending, depthWrite: false }),
      puff: new T.SpriteMaterial({ map: soft, color: 0x3a2030, transparent: true, opacity: 0.6, depthWrite: false }),
      flare: new T.MeshBasicMaterial({ color: 0xff5533 }),
      glow: new T.SpriteMaterial({ map: soft, color: 0xff7a40, transparent: true, opacity: 0.9, blending: T.AdditiveBlending, depthWrite: false }),
      flareRing: new T.MeshBasicMaterial({ color: 0xff7a40, transparent: true, opacity: 0.3, side: T.DoubleSide, depthWrite: false })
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
      var daze = new T.Group(), halo = new T.Mesh(geo.stunRing, shared.stun), motes = new T.Group();
      halo.rotation.x = -Math.PI / 2; halo.position.y = 0.12;
      motes.position.set(0, 1.5 * sc, -0.3 * sc);
      for (var m = 0; m < 4; m++) {
        var sp = new T.Sprite(shared.spark);
        sp.position.set(Math.cos(m * 1.57) * 0.36, (m % 2) * 0.08, Math.sin(m * 1.57) * 0.36);
        sp.scale.setScalar(0.16);
        motes.add(sp);
      }
      daze.add(halo, motes); daze.visible = false; g.add(daze);
      var ring = new T.Group();
      ring.add(ringBg, arc);
      ring.visible = false;
      scene.add(g);
      scene.add(ring);
      return { g: g, body: body, kit: built, daze: daze, motes: motes, pose: { lean: 0, crouch: 0, down: 0 }, pal: look, ring: ring, arc: arc, arcMat: arcMat, arcStep: -1, kind: rec.kind, fsm: '', lx: rec.x, lz: rec.z, speed: 0, reach: 0, seed: Math.random() * 10 };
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
      k.skin.color.setHex(lost ? LOST : restored ? RESTORED_SKIN : look.skin);
      k.cloth.color.setHex(lost ? 0x444444 : restored ? RESTORED_CLOTH[rec.kind] : look.cloth);
      k.pants.color.setHex(lost ? 0x3a3a3a : restored ? 0x3a4450 : look.pants);
      k.vest.color.setHex(lost ? 0x3a3a3a : look.vest);
      if (cared) k.skin.color.lerp(new T.Color(0x7fd8d8), 0.25);
      else k.setAura(0, 0, 0);
      o.daze.visible = cared;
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
        var dx = x - list[i].x, dz = z - list[i].z, d = Math.sqrt(dx * dx + dz * dz), min = (o.kind === 'brute' ? 1.8 : 1.5);
        if (d < min && d > 1e-3) { x = list[i].x + dx / d * min; z = list[i].z + dz / d * min; }
      }
      o.g.position.set(x, rec.y, z);
      o.g.rotation.y = rec.yaw;
      var slump = cared || rec.fsm === 'lost';
      var chase = rec.fsm === 'chase';
      var t = clock + o.seed, side = o.seed > 5 ? 1 : -1, ease = Math.min(1, dt * 6);
      var P = o.pose, heavy = o.kind === 'brute', limp = o.kind === 'drifter';
      P.down += ((slump ? 1 : 0) - P.down) * ease;
      P.lean += ((slump ? 0.4 : calm ? 0.03 : chase ? (heavy ? 0.4 : 0.34) : (limp ? 0.2 : 0.26)) - P.lean) * ease;
      P.crouch += ((slump ? 1.35 : calm ? 0 : chase ? 0.3 : 0.28) - P.crouch) * ease;
      if (cared) {
        var gl = rec.fsm === 'administering' ? 0.45 + 0.2 * Math.sin(clock * 14) : 0.3 + 0.08 * Math.sin(clock * 4);
        k.setAura(0.1 * gl, 0.85 * gl, 0.9 * gl);
        o.motes.rotation.y = clock * 3;
      }
      var pulse = rec.fsm === 'administering' ? 1 + 0.03 * Math.sin(clock * 14) : 1;
      o.g.scale.set(pulse, pulse, pulse);

      var sw = k.animate(dt, slump ? 0 : o.speed, P.crouch, limp && !calm ? 0.8 : 0);
      var want = chase ? 1.25 : (slump || calm ? 0 : heavy ? 0.2 : 0.3);
      o.reach += (want - o.reach) * ease;
      var wob = calm || slump ? 0 : Math.sin(t * (chase ? 8 : 2.5)) * 0.18;
      var swing = calm ? sw * 0.5 : sw * 0.2;
      var breathe = Math.sin(t * 2.4) * 0.03;
      var off = calm || chase || slump ? 1 : 0.45;
      var rL = o.reach * (side > 0 ? 1 : off) + P.lean, rR = o.reach * (side > 0 ? off : 1) + P.lean;
      k.armL.rotation.x = rL + wob + swing;
      k.armR.rotation.x = rR - wob - swing;
      var splay = heavy ? 0.32 : chase ? 0.12 : 0.16;
      k.armL.rotation.z = -splay; k.armR.rotation.z = splay;
      var bendE = slump ? 0.25 : calm ? 0.25 + Math.abs(sw) * 0.4 : chase ? 0.35 : 0.6;
      k.elbowL.rotation.x = bendE + Math.max(0, -wob) * 1.5;
      k.elbowR.rotation.x = bendE + Math.max(0, wob) * 1.5;
      k.hips.rotation.x = -P.lean + breathe;
      k.hips.rotation.z = calm || slump ? 0 : side * 0.07 + sw * 0.1;
      var twitch = !calm && !slump && Math.sin(t * 1.3) > 0.93 ? Math.sin(t * 40) * 0.06 : 0;
      k.head.rotation.z = calm ? 0 : slump ? 0.25 * side : side * (limp ? 0.38 : 0.2) + Math.sin(t * (chase ? 6 : 1.7)) * 0.08 + twitch;
      k.head.rotation.x = slump ? -0.15 : calm ? 0 : P.lean * 0.85 + (chase ? 0.05 : -0.05);
      k.head.rotation.y = calm || slump || chase ? 0 : Math.sin(t * 0.7) * 0.25;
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

    var bugGeo = {}, legMat = flat(0x3a2030);
    function buildBug(kind) {
      var b = K.batch(T), guard = kind !== 'bug', i;
      var c0 = new T.Color(0x2a1622), c1 = new T.Color(guard ? 0x8a4a34 : 0x7a3a5a);
      var shellC = function (x, y, z, nx, ny, nz, out) { out.copy(c0).lerp(c1, Math.max(0, ny * 0.8 + 0.2)); };
      b.add('shell', K.blob(T, 0.3, 0.22, 0.4, 1, 14, 10), shellC, 0, 0.38, 0.22);
      for (i = 0; i < 4; i++) {
        var s = 1 - Math.abs(i - 1.2) * 0.12;
        b.add('shell', K.blob(T, 0.33 * s, 0.2 * s, 0.14, 0.8, 12, 8), shellC, 0, 0.43, -0.02 + i * 0.15, { r: [0.25, 0, 0] });
      }
      b.add('shell', K.blob(T, 0.2, 0.16, 0.2, 0.9, 12, 8), shellC, 0, 0.36, -0.18);
      b.add('shell', K.blob(T, 0.17, 0.14, 0.15, 0.9, 12, 8), shellC, 0, 0.38, -0.42);
      [-1, 1].forEach(function (sd) {
        b.add('eye', K.blob(T, 0.045, 0.04, 0.03, 1, 8, 6), 0xff4a2a, sd * 0.08, 0.42, -0.55);
        b.add('eye', K.blob(T, 0.02, 0.02, 0.02, 1, 6, 4), 0xffa040, sd * 0.04, 0.48, -0.53);
        var L = guard ? 1.5 : 1;
        b.add('shell', K.tube(T, [[sd * 0.08, 0.32, -0.5, 0.035 * L], [sd * 0.16 * L, 0.3, -0.62 - 0.06 * L, 0.025 * L], [sd * 0.03, 0.3, -0.68 - 0.1 * L, 0.003]], { up: [0, 1, 0], seg: 5, rows: 6 }), 0xc8b090);
        b.add('eye', K.blob(T, 0.05, 0.05, 0.07, 1, 8, 6), 0xd060ff, sd * 0.2, 0.5, 0.3);
      });
      if (guard) for (i = 0; i < (kind === 'broodmother' ? 5 : 3); i++) b.add('shell', K.tube(T, [[0, 0.55, -0.05 + i * 0.14, 0.05], [0, 0.7, i * 0.14, 0.03], [0, 0.8, 0.08 + i * 0.14, 0.002]], { seg: 5, rows: 4 }), 0x9b4aae);
      return b.build();
    }

    function makeBug(rec) {
      var guard = rec.kind === 'guard';
      var boss = rec.kind === 'broodmother';
      var mat = K.toon(T, guard || boss ? 0xffc8a0 : 0xffffff, { shine: 50, spec: 0x553344, rim: 0.5 });
      var g = new T.Group();
      var body = new T.Group();
      g.add(body);
      var s = boss ? 2.8 : (guard ? 1.7 : 1);
      body.scale.set(s, s, s);
      var kind = boss ? 'broodmother' : guard ? 'guard' : 'bug';
      K.attach(T, body, bugGeo[kind] || (bugGeo[kind] = buildBug(kind)), { shell: mat, eye: shared.eye });
      var legs = [];
      for (var i = 0; i < 6; i++) {
        var side = i < 3 ? -1 : 1;
        var leg = new T.Group();
        leg.position.set(side * 0.18, 0.32, -0.22 + (i % 3) * 0.18);
        leg.rotation.y = side * (Math.PI / 2 + 0.5 - (i % 3) * 0.5);
        leg.userData.base = leg.rotation.y;
        var lm = part(leg, geo.leg, legMat, 0, 0, 0, 1, 1, 1);
        lm.castShadow = true;
        body.add(leg);
        legs.push(leg);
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
      for (var i = 0; i < o.legs.length; i++) { var lg = o.legs[i], ph = Math.sin(clock * speed + i * 2.1); lg.rotation.y = lg.userData.base + ph * (moved ? 0.35 : 0.05); lg.children[0].rotation.x = -Math.max(0, ph) * (moved ? 0.3 : 0.03); }
      o.body.position.y = moved ? Math.abs(Math.sin(clock * speed)) * 0.05 : 0;
      o.body.position.z = rec.fsm === 'attack' ? -Math.max(0, Math.sin(clock * 9)) * 0.25 : 0;
      if (rec.hp < o.lastHp) o.flash = 0.15;
      o.lastHp = rec.hp;
      o.flash = Math.max(0, o.flash - dt);
      o.mat.emissive.setHex(o.flash > 0 ? 0xffffff : (rec.fsm === 'distracted' ? 0x401808 : 0x000000));
    }

    function removeBug(id) {
      var o = bugs[id];
      var puff = new T.Sprite(shared.puff.clone());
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
      var glow = new T.Sprite(shared.glow.clone()); glow.position.y = 0.35; g.add(glow);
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
    var beamGeo = new T.CylinderGeometry(0.035, 0.004, 1, 8, 1, true);
    var beamUp = new T.Vector3(0, 1, 0);
    var beamDir = new T.Vector3();
    var beamDart = new T.MeshBasicMaterial({ color: 0x7ffcff, transparent: true, opacity: 0.6, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide });
    var beamPurge = new T.MeshBasicMaterial({ color: 0x9dff6a, transparent: true, opacity: 0.6, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide });
    var hitDart = new T.SpriteMaterial({ map: soft, color: 0x7ffcff, blending: T.AdditiveBlending, transparent: true, depthWrite: false });
    var hitPurge = new T.SpriteMaterial({ map: soft, color: 0x9dff6a, blending: T.AdditiveBlending, transparent: true, depthWrite: false });
    var beams = [], hits = [];
    for (var bi = 0; bi < MAX_TRACERS; bi++) {
      var beam = new T.Mesh(beamGeo, beamDart), hitS = new T.Sprite(hitDart);
      beam.visible = hitS.visible = false;
      beam.frustumCulled = false;
      scene.add(beam, hitS);
      beams.push(beam); hits.push(hitS);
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
      tracers.visible = false;
      for (var b = 0; b < beams.length; b++) {
        if (b >= n) { beams[b].visible = hits[b].visible = false; continue; }
        var tr = list[b];
        var st = tracerStart(tr, ctx || {});
        beamFrom.set(st.x, st.y, st.z);
        beamTo.set(tr.x1, tr.y1, tr.z1);
        var len = beamFrom.distanceTo(beamTo);
        beams[b].visible = hits[b].visible = len > 0.05;
        if (!beams[b].visible) continue;
        beams[b].material = tr.kind === 'purge' ? beamPurge : beamDart;
        beams[b].position.copy(beamFrom).add(beamTo).multiplyScalar(0.5);
        beams[b].scale.set(1, len, 1);
        beamDir.copy(beamTo).sub(beamFrom).normalize();
        beams[b].quaternion.setFromUnitVectors(beamUp, beamDir);
        hits[b].material = tr.kind === 'purge' ? hitPurge : hitDart;
        hits[b].position.copy(beamTo).addScaledVector(beamDir, -0.15);
        hits[b].scale.setScalar(Math.min(len * 0.12, tr.kind === 'purge' ? 0.9 : 0.5));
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
    var flash = new T.Sprite(new T.SpriteMaterial({ map: A.view.lookKit.flashTex(T), color: 0x7ffcff, blending: T.AdditiveBlending, transparent: true, depthWrite: false, fog: false }));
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
        vm.rotation.set(0.03 * hip + kick * 0.22, 0.12 * hip, 0.06 * hip);
      }
      var reloading = p.reloadTimer > 0;
      if (reloading) { vm.position.y -= 0.08; vm.rotation.z += 0.5; vm.rotation.x -= 0.2; }
      flash.visible = kick > 0.6 && p.weapon !== 'baton' && !!guns[p.weapon];
      if (flash.visible) {
        flash.position.copy(guns[p.weapon].userData.muzzle);
        flash.material.color.setHex(big ? 0x9dff6a : 0x7ffcff);
        flash.scale.setScalar((0.1 + kick * 0.14) * (big ? 1.6 : 1)); flash.material.rotation = clock * 7;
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
          f.glow.scale.setScalar(1.6 + 0.6 * flick);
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
