/* ANTIDOTE view: world renderer. Three.js (global THREE, r128) with the CameraRig and rain when
   available, otherwise a canvas-2D top-down map. Draws chunk views handed in by worldConnector. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  var SAFE_COLOR = '#3ddc84';
  var EXPOSED_COLOR = '#ff4d4d';

  function now() { return root.performance && root.performance.now ? root.performance.now() : 0; }

  function createThree(container) {
    var T = root.THREE;
    var look = A.view.lookKit;
    var renderer = new T.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(1.5, root.devicePixelRatio || 1));
    var qs = root.location ? root.location.search : '';
    var gl = renderer.getContext(), dbg = gl.getExtension('WEBGL_debug_renderer_info');
    var software = /swiftshader|llvmpipe|software/i.test(String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : ''));
    // Real-time shadows are too costly on software WebGL; ?shadows=1 or ?shadows=0 overrides.
    renderer.shadowMap.enabled = /[?&]shadows=1/.test(qs) || (!software && !/[?&]shadows=0/.test(qs));
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);
    var scene = new T.Scene();
    scene.fog = new T.Fog(0xd8e6ea, 30, 110);
    var camera = new T.PerspectiveCamera(70, 1, 0.08, 1200);
    var hemi = new T.HemisphereLight(0xdce8ff, 0x6a5a48, 0.7);
    scene.add(hemi);
    var sun = new T.DirectionalLight(0xfff0d8, 1.0);
    var SUN_DIR = new T.Vector3(0.5, 0.8, 0.32).normalize();
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    var sc = sun.shadow.camera;
    sc.left = -32; sc.right = 32; sc.top = 32; sc.bottom = -32; sc.near = 1; sc.far = 160;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.04;
    scene.add(sun, sun.target);
    var fill = new T.DirectionalLight(0xa8c0e8, 0.3);
    fill.position.set(-36, 28, -24);
    scene.add(fill);

    var sky = look.skyDome(T);
    scene.add(sky);

    var chunks = {};
    var solidsByChunk = {};
    var worldSeed = null;

    function groundY(x, z) { return worldSeed === null ? 0 : A.world.chunks.heightAtWorld(worldSeed, x, z); }
    var world = A.view.worldKit.create(T, groundY);

    function addChunk(key, view, extra) {
      worldSeed = extra.worldSeed;
      var g = world.chunk(key, view);
      var S = view.size;
      g.userData.center = { x: view.cx * S + S / 2, z: view.cz * S + S / 2 };
      scene.add(g);
      chunks[key] = g;
      atmos.invalidate();
      solidsByChunk[key] = extra.solids;
    }

    function removeChunk(key) {
      var g = chunks[key];
      if (!g) return;
      scene.remove(g);
      g.children.forEach(function (c) { if (c.userData.ownGeo) c.geometry.dispose(); });
      delete chunks[key];
      delete solidsByChunk[key];
    }

    function solidsNear(x, z) {
      var S = A.dataApi.bal('world.chunkSize');
      var cx = Math.floor(x / S), cz = Math.floor(z / S);
      var out = [];
      for (var dz = -1; dz <= 1; dz++) {
        for (var dx = -1; dx <= 1; dx++) {
          var list = solidsByChunk[(cx + dx) + ',' + (cz + dz)];
          if (list) out = out.concat(list);
        }
      }
      return out;
    }

    var rig = A.view.cameraRig.create(camera, { ground: groundY, solidsNear: solidsNear });
    var rain = A.view.weatherFx.create(T, scene);
    var CS = A.dataApi.bal('world.chunkSize'), MODS = A.dataApi.balance().base.modules;
    function grassBlocked(x, z) {
      if (world.onStreet(x, z) || x * x + z * z < 30) return true;
      for (var id in MODS) if (Math.abs(x - MODS[id].x) < 2.2 && Math.abs(z - MODS[id].z) < 2.2) return true;
      var ch = chunks[Math.floor(x / CS) + ',' + Math.floor(z / CS)];
      var bl = ch ? ch.userData.blockers : [];
      for (var i = 0; i < bl.length; i++) { var dx = x - bl[i][0], dz = z - bl[i][1], rr = bl[i][2] * 0.75; if (dx * dx + dz * dz < rr * rr) return true; }
      return false;
    }
    var atmos = A.view.atmosFx.create(T, scene, groundY, { lite: software && !renderer.shadowMap.enabled, blocked: grassBlocked, groundColor: world.groundColor });
    var actors = A.view.actors.create(T, scene, camera, { ground: groundY });
    var mapLayer = A.view.mapLayer.create(T, scene, { ground: groundY });
    var raycaster = new T.Raycaster();
    var plane = new T.Plane(new T.Vector3(0, 1, 0), 0);
    var hit = new T.Vector3();
    var ndc = new T.Vector2();

    function screenToWorld(px, py) {
      var el = renderer.domElement;
      var w = el.clientWidth || 1, h = el.clientHeight || 1;
      ndc.set(px / w * 2 - 1, -(py / h) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      plane.constant = 0;
      if (!raycaster.ray.intersectPlane(plane, hit)) return null;
      plane.constant = -groundY(hit.x, hit.z);
      if (!raycaster.ray.intersectPlane(plane, hit)) return null;
      return { x: hit.x, z: hit.z };
    }

    var R = A.dataApi.bal('world.havenRadius');
    var ringMat = new T.MeshBasicMaterial({ color: SAFE_COLOR, side: T.DoubleSide, transparent: true, opacity: 0.55, depthWrite: false });
    var ring = new T.Mesh(new T.RingGeometry(R - 0.15, R + 0.15, 128), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.14;
    scene.add(ring);
    var wallMat = new T.MeshBasicMaterial({ color: SAFE_COLOR, transparent: true, opacity: 0.05, side: T.DoubleSide, depthWrite: false });
    var wall = new T.Mesh(new T.CylinderGeometry(R, R, 2.5, 96, 1, true), wallMat);
    wall.position.y = 1.25;
    scene.add(wall);

    var hqGroup = null;
    function label(text, color) {
      var c = root.document.createElement('canvas');
      c.width = 256;
      c.height = 64;
      var g2 = c.getContext('2d');
      g2.fillStyle = 'rgba(10,20,14,0.7)';
      g2.fillRect(0, 8, 256, 48);
      g2.fillStyle = color;
      g2.font = 'bold 30px system-ui, sans-serif';
      g2.textAlign = 'center';
      g2.textBaseline = 'middle';
      g2.fillText(text, 128, 33);
      var sp = new T.Sprite(new T.SpriteMaterial({ map: new T.CanvasTexture(c), transparent: true, depthWrite: false }));
      sp.scale.set(2.4, 0.6, 1);
      return sp;
    }
    function buildHq(hq) {
      var g = world.camp(hq, A.dataApi.balance().base.modules);
      var mods = A.dataApi.balance().base.modules;
      var tags = [['HQ', '#6fe3a0', 0, 0, 5.9], ['STASH', '#f2c94c', mods.stash.x, mods.stash.z, 2.4],
        ['WORKSHOP', '#f2c94c', mods.workshop.x, mods.workshop.z, 3.8], ['INFIRMARY', '#ff8a8a', mods.infirmary.x, mods.infirmary.z, 3.6]];
      tags.forEach(function (t) { var x = hq.x + t[2], z = hq.z + t[3]; var sp = label(t[0], t[1]); sp.position.set(x, groundY(x, z) + t[4], z); g.add(sp); });
      scene.add(g);
      return g;
    }

    var avatars = {};
    var crownGeo = new T.OctahedronGeometry(0.09, 0);
    crownGeo.scale(1, 1.4, 1);
    var crownMat = new T.MeshBasicMaterial({ color: 0xffd040 });
    var blobMat = new T.MeshBasicMaterial({ map: look.softTex(T), color: 0x000000, transparent: true, opacity: 0.5, depthWrite: false });
    var blobGeo = new T.PlaneGeometry(1.5, 1.5);
    blobGeo.rotateX(-Math.PI / 2);
    var SEAT_LOOK = [
      { skin: 0xe8b48c, hair: 0x4a3020, cap: 0x4a5a48, pants: 0x34405a },
      { skin: 0xc08860, hair: 0x2a1c16, cap: 0x3a3a44, pants: 0x4a4038 },
      { skin: 0x8a5a3c, hair: 0x1e1614, cap: 0x2e3440, pants: 0x8a5a34 },
      { skin: 0xf0c4a0, hair: 0x8a5a2a, cap: 0x5a3a3a, pants: 0x3a4a40 }
    ];
    function seatColor(c) { var col = new T.Color(c), hsl = {}; col.getHSL(hsl); return col.setHSL(hsl.h, hsl.s * 0.7, hsl.l * 0.82); }
    function avatar(p) {
      if (avatars[p.id]) return avatars[p.id];
      var seat = Math.max(0, (A.dataApi.balance().session.colors || []).indexOf(p.color));
      var L = SEAT_LOOK[seat % SEAT_LOOK.length];
      var built = A.view.styleKit.makePerson(T, { skin: L.skin, cloth: seatColor(p.color), pants: L.pants, hair: L.hair, cap: L.cap, variant: seat, infected: false });
      var g = built.group;
      var crown = new T.Mesh(crownGeo, crownMat);
      crown.position.y = 2.12;
      var blob = new T.Mesh(blobGeo, blobMat);
      blob.position.y = 0.1;
      var holder = new T.Group();
      holder.position.set(0, -0.5, -0.02);
      holder.rotation.x = -Math.PI / 2 + 0.3;
      holder.scale.setScalar(1.5);
      holder.position.y = 0.21 - 0.5;
      built.elbowR.add(holder);
      var guns = {};
      ['tranq', 'baton', 'purge'].forEach(function (k) {
        guns[k] = A.view.weaponKit.make(T, k);
        guns[k].position.set(0, 0.06, -0.03);
        if (k === 'baton') { guns[k].rotation.x = 1.2; guns[k].scale.setScalar(0.8); }
        holder.add(guns[k]);
      });
      g.add(crown, blob);
      g.userData = { crown: crown, guns: guns, holder: holder, lift: 0.5, crouch: 0, kit: built, lx: p.x, lz: p.z, speed: 0 };
      scene.add(g);
      avatars[p.id] = g;
      return g;
    }
    function poseAvatar(g, p, sp, dt, showGun, t) {
      var u = g.userData, kit = u.kit;
      var moved = Math.sqrt((p.x - u.lx) * (p.x - u.lx) + (p.z - u.lz) * (p.z - u.lz));
      u.lx = p.x; u.lz = p.z;
      if (dt > 0) u.speed += (Math.min(8, moved / dt) - u.speed) * Math.min(1, dt * 12);
      u.crouch += ((p.stance === 'crouch' ? 1 : 0) - u.crouch) * Math.min(1, dt * 12);
      var sw = kit.animate(dt, u.speed, u.crouch * 1.3 + 0.06);
      var pitch = sp ? Math.max(-0.8, Math.min(0.8, sp.pitch || 0)) : 0;
      var wk = p.weapon || 'tranq';
      var run = Math.min(1, u.speed / 5), lean = 0.12 * run + 0.3 * u.crouch;
      kit.hips.rotation.x = -lean;
      kit.head.rotation.x = pitch * 0.5 + lean * 0.8;
      kit.head.rotation.y = -kit.hips.rotation.y * 0.8;
      kit.armR.rotation.order = 'YXZ'; kit.armL.rotation.order = 'YXZ';
      u.holder.rotation.x = -Math.PI / 2 + 0.3;
      var eb = 0.25 + run * 0.8;
      if (!showGun) {
        kit.armR.rotation.set(sw * 0.5 + lean, 0, 0.12); kit.armL.rotation.set(-sw * 0.5 + lean, 0, -0.12);
        kit.elbowR.rotation.x = kit.elbowL.rotation.x = eb;
      } else if (wk === 'baton') {
        kit.armR.rotation.set(0.3 + sw * 0.2 + lean, 0, 0.15); kit.armL.rotation.set(-sw * 0.5 + lean, 0, -0.12);
        kit.elbowR.rotation.x = 0.9; kit.elbowL.rotation.x = eb;
        u.holder.rotation.x = -Math.PI / 2 - 0.3;
      } else {
        var hot = (sp && sp.aim) || (sp && sp.fireCd > 0);
        u.lift += ((hot ? 1 : 0) - u.lift) * Math.min(1, dt * (hot ? 18 : 4));
        var aim = 0.75 + (0.8 + pitch * 0.8) * u.lift + lean;
        var bend = 0.75 - 0.6 * u.lift;
        kit.armR.rotation.set(aim - bend, 0.15 + 0.15 * u.lift, 0);
        kit.elbowR.rotation.x = bend;
        u.holder.rotation.x = -Math.PI / 2;
        if (wk === 'purge' || u.lift > 0.3) {
          kit.armL.rotation.set(aim - bend - 0.1, -0.75, 0);
          kit.elbowL.rotation.x = bend + 0.25;
        } else { kit.armL.rotation.set(-sw * 0.5 + lean, 0, -0.12); kit.elbowL.rotation.x = eb; }
      }
      u.crown.rotation.y = t / 600;
      u.crown.position.y = 2.12 - u.crouch * 0.3 + Math.sin(t / 400) * 0.03;
    }
    var markGeo = new T.CylinderGeometry(0.15, 0.15, 6, 6);
    var markMeshes = [];
    var lastMarksSig = '';
    var hemiDay = new T.Color(0xdce8ff), hemiHaze = new T.Color(0xf0d8c8), hemiNight = new T.Color(0x8090c0);
    var sunDay = new T.Color(0xfff0d8), sunHaze = new T.Color(0xffc8a0), sunNight = new T.Color(0x8098d0);
    var haze = 0, hazeInit = false;

    var lastT = null;

    function render(state, vm) {
      if (!hqGroup && state.base && worldSeed !== null) hqGroup = buildHq(state.base.hq);
      var t = now();
      var dt = lastT === null ? 1 / 60 : Math.min(0.1, (t - lastT) / 1000);
      lastT = t;
      var P = A.session.players;
      var ap = vm.active ? P.byId(state, vm.active.id) : null;
      var seen = {};
      vm.players.forEach(function (p) {
        var g = avatar(p);
        seen[p.id] = true;
        var sp = P.byId(state, p.id);
        g.position.set(p.x, sp ? sp.y : groundY(p.x, p.z), p.z);
        g.rotation.y = sp ? sp.yaw : 0;
        var s = ap && ap.mode === 'map' ? 5 : 1;
        g.scale.set(s, s, s);
        g.userData.crown.visible = p.leader && vm.players.length > 1;
        var guns = g.userData.guns;
        var showGun = !sp || sp.mode === 'field';
        for (var wk in guns) guns[wk].visible = showGun && (p.weapon || 'tranq') === wk;
        poseAvatar(g, p, sp, dt, showGun, t);
        g.visible = true;
        g.userData.owner = p.id;
      });
      for (var id in avatars) if (!seen[id]) { scene.remove(avatars[id]); delete avatars[id]; }

      var marksSig = JSON.stringify(vm.marks || {});
      if (marksSig !== lastMarksSig) {
        lastMarksSig = marksSig;
        markMeshes.forEach(function (m) { scene.remove(m); m.material.dispose(); });
        markMeshes = [];
        Object.keys(vm.marks || {}).forEach(function (pid) {
          var pl = P.byId(state, pid);
          (vm.marks[pid] || []).forEach(function (mk) {
            var m = new T.Mesh(markGeo, new T.MeshBasicMaterial({ color: pl ? pl.color : '#ffffff' }));
            m.position.set(mk.x, groundY(mk.x, mk.z) + 3, mk.z);
            scene.add(m);
            markMeshes.push(m);
          });
        });
      }

      var col = vm.active && vm.active.banner === 'SAFE' ? SAFE_COLOR : EXPOSED_COLOR;
      ringMat.color.set(col);
      wallMat.color.set(col);

      var w = state.weather;
      var day = vm.clock.phase === 'day';
      var focus = ap || { x: 0, z: 0 };
      var hazeT = A.view.meshKit.sstep(R + 2, R + 30, Math.sqrt(focus.x * focus.x + focus.z * focus.z));
      haze += (hazeT - haze) * (hazeInit ? Math.min(1, dt * 1.5) : 1);
      hazeInit = true;
      var wet = w.intensity;
      A.view.meshKit.light.value = day ? 1 : 0.5;
      hemi.intensity = (day ? 0.72 : 0.45) * (1 - 0.1 * wet);
      hemi.color.copy(day ? hemiDay : hemiNight).lerp(hemiHaze, day ? haze * 0.7 : 0);
      sun.intensity = (day ? 1.05 - 0.3 * haze : 0.25) * (1 - 0.5 * wet);
      sun.color.copy(day ? sunDay : sunNight).lerp(sunHaze, day ? haze : 0);
      fill.intensity = day ? 0.3 : 0.15;
      var mood = !day ? 'night' : wet > 0.35 ? 'rain' : haze > 0.5 ? 'haze' : 'clear';
      scene.fog.color.copy(look.updateSky(T, sky, mood, dt));

      var mapCam = vm.map ? vm.map.camera : null;
      var defCam = vm.defense ? vm.defense.camera : null;
      var couch = vm.couch;
      var multi = couch && !couch.fullscreen && couch.panes && couch.panes.length > 1 &&
        couch.layout && couch.layout !== 'FULL';

      function paintFor(player, useMap, useDef) {
        var kind = player ? rig.update(player, dt, useMap ? mapCam : null, useDef ? defCam : null) : '';
        var hideId = kind === 'first' && player ? player.id : null;
        for (var aid in avatars) avatars[aid].visible = avatars[aid].userData.owner !== hideId;
        var far = 1200;
        var camH = useMap && mapCam ? mapCam.height : (useDef && defCam ? defCam.height : 150);
        if (kind === 'map') { scene.fog.near = camH + 250; scene.fog.far = camH + 500; }
        else if (kind === 'defense') { scene.fog.near = camH + 40; scene.fog.far = camH + 180; }
        else if (kind) {
          scene.fog.near = Math.min(w.fogNear, 35 - 29 * haze);
          scene.fog.far = Math.min(w.fogFar, 115 - 52 * haze);
          far = scene.fog.far;
        }
        var field = kind === 'first' || kind === 'third';
        atmos.update(dt, camera.position, field && worldSeed !== null, haze, scene.fog.color, day);
        if (field) {
          // Snap to whole metres to limit shadow shimmer.
          sun.target.position.set(Math.round(player.x), 0, Math.round(player.z));
          sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 80);
        } else sun.position.copy(SUN_DIR).multiplyScalar(80).add(sun.target.position);
        rain.update(dt, camera.position, w.intensity, kind === 'first' || kind === 'third');
        actors.update(dt, { player: player, cameraKind: kind, players: P.list(state) });
        mapLayer.update(vm, kind, camH, t / 1000);
        sky.position.copy(camera.position);
        return kind;
      }

      var kind = '';
      var W = renderer.domElement.width;
      var H = renderer.domElement.height;
      if (multi) {
        renderer.setScissorTest(true);
        var lastKind = '';
        for (var pi = 0; pi < couch.panes.length; pi++) {
          var pane = couch.panes[pi];
          if (!pane.rect || !pane.playerId) continue;
          if (pane.suspended) continue;
          var pp = P.byId(state, pane.playerId);
          if (!pp) continue;
          var rx = Math.floor(pane.rect.x * W), ry = Math.floor(pane.rect.y * H);
          var rw = Math.ceil(pane.rect.w * W), rh = Math.ceil(pane.rect.h * H);
          var sy = H - ry - rh;
          renderer.setViewport(rx, sy, rw, rh);
          renderer.setScissor(rx, sy, rw, rh);
          camera.aspect = rw / Math.max(1, rh);
          camera.updateProjectionMatrix();
          var isActive = pane.active;
          lastKind = paintFor(pp, isActive && pp.mode === 'map', isActive && pp.mode === 'defense');
          renderer.render(scene, camera);
        }
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, W, H);
        kind = lastKind;
      } else {
        kind = paintFor(ap, !!mapCam && ap && ap.mode === 'map', !!defCam && ap && ap.mode === 'defense');
        renderer.render(scene, camera);
      }
      return { camera: kind };
    }

    function resize(w, h) {
      renderer.setSize(w, h);
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
    }

    return {
      kind: 'three', element: renderer.domElement, addChunk: addChunk, removeChunk: removeChunk,
      syncCombat: actors.sync, render: render, resize: resize, screenToWorld: screenToWorld
    };
  }

  function createCanvas(container) {
    var canvas = root.document.createElement('canvas');
    container.appendChild(canvas);
    var ctx = canvas.getContext('2d');
    var views = {};
    var W = 1, H = 1;
    var combat = null;
    var flareR = A.dataApi.bal('combat.gadgets.flareRadius');
    var HOST_DOT = { stunned: '#4fe3e3', administering: '#4fe3e3', stabilizing: '#4fe3e3', restored: '#e2b48c', lost: '#666', chase: '#d0405a' };
    var ZONE_RGB = { infested: '122,63,176', contested: '242,163,58', restored: '216,194,90', thriving: '61,220,132' };
    var xf = { cx: 0, cz: 0, scale: 1 };

    function screenToWorld(px, py) { return { x: xf.cx + (px - W / 2) / xf.scale, z: xf.cz + (py - H / 2) / xf.scale }; }

    function drawZones(vm, sx, sz, scale) {
      var zs = vm.zones;
      if (!zs) return;
      ctx.textAlign = 'center';
      zs.list.forEach(function (z) {
        ctx.fillStyle = z.revealed ? 'rgba(' + ZONE_RGB[z.state] + ',' + (z.state === 'infested' ? 0.12 + 0.3 * z.infestation / 100 : 0.26) + ')' : 'rgba(20,24,28,0.6)';
        ctx.fillRect(sx(z.x0), sz(z.z0), z.size * scale, z.size * scale);
        ctx.strokeStyle = z.state === 'contested' ? '#ffc46b' : 'rgba(255,255,255,0.5)';
        ctx.lineWidth = 1;
        ctx.strokeRect(sx(z.x0), sz(z.z0), z.size * scale, z.size * scale);
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 12px system-ui, sans-serif';
        var mx = sx(z.x0 + z.size / 2), mz = sz(z.z0 + z.size / 2);
        ctx.fillText(z.revealed ? (z.home ? 'HAVEN' : z.name + ' T' + z.tier) : 'UNSCOUTED', mx, mz - 6);
        ctx.font = '11px system-ui, sans-serif';
        if (z.revealed && !z.home) {
          var second = z.label + ' ' + z.infestation + '%';
          if (z.hive) second += z.hive.cleared ? '  hive cleared' : (z.hive.active ? '  HIVE ACTIVE' : '  hive');
          ctx.fillText(second, mx, mz + 9);
        }
      });
    }

    function drawBuildings(vm, sx, sz, scale) {
      if (!vm.zones) return;
      vm.zones.buildings.forEach(function (b) {
        var r = Math.max(4, 1.2 * scale);
        ctx.fillStyle = b.kind === 'beacon' ? (b.underAttack ? '#ff4d4d' : '#ffc46b') : b.kind === 'stockpile' ? '#c98a4a' : '#56a8f5';
        ctx.beginPath(); ctx.arc(sx(b.x), sz(b.z), r, 0, 7); ctx.fill();
        ctx.strokeStyle = '#111'; ctx.lineWidth = 1; ctx.stroke();
        if (b.kind === 'beacon' && b.live) {
          ctx.strokeStyle = '#ffc46b'; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.arc(sx(b.x), sz(b.z), r + 4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * b.hp / b.maxHp); ctx.stroke();
        }
      });
      var g = vm.map && vm.map.ghost;
      if (g) {
        ctx.strokeStyle = g.ok ? '#4fe3e3' : '#ff4d4d';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(sx(g.x), sz(g.z), Math.max(6, (g.radius + 2) * scale), 0, 7); ctx.stroke();
      }
    }

    function render(state, vm) {
      var a = vm.active ? A.session.players.byId(state, vm.active.id) : null;
      var mapCam = a && a.mode === 'map' && vm.map ? vm.map.camera : null;
      var scale = mapCam ? H / (1.535 * mapCam.height) : (a && a.mode === 'map' ? 1.2 : 3.2);
      var cx = mapCam ? mapCam.x : (a ? a.x : 0), cz = mapCam ? mapCam.z : (a ? a.z : 0);
      xf.cx = cx; xf.cz = cz; xf.scale = scale;
      var sx = function (x) { return W / 2 + (x - cx) * scale; };
      var sz = function (z) { return H / 2 + (z - cz) * scale; };
      ctx.fillStyle = vm.clock.phase === 'day' ? '#6f9a5a' : '#2c3b2a';
      ctx.fillRect(0, 0, W, H);
      Object.keys(views).forEach(function (k) {
        var v = views[k];
        ctx.strokeStyle = 'rgba(0,0,0,0.15)';
        ctx.strokeRect(sx(v.cx * v.size), sz(v.cz * v.size), v.size * scale, v.size * scale);
        v.trees.forEach(function (t) { ctx.fillStyle = '#2f5d32'; ctx.beginPath(); ctx.arc(sx(t.x), sz(t.z), 1.4 * t.s * scale, 0, 7); ctx.fill(); });
        v.rocks.forEach(function (r) { ctx.fillStyle = '#8a8f96'; ctx.fillRect(sx(r.x) - r.s * scale / 2, sz(r.z) - r.s * scale / 2, r.s * scale, r.s * scale); });
        v.loot.forEach(function (l) { ctx.fillStyle = '#8a5a32'; ctx.fillRect(sx(l.x) - 3, sz(l.z) - 2, 6, 4); });
        v.nests.forEach(function (n) { ctx.fillStyle = n.cured ? '#6fe3a0' : '#9b2fae'; ctx.beginPath(); ctx.arc(sx(n.x), sz(n.z), 1.2 * scale, 0, 7); ctx.fill(); });
      });
      if (mapCam) drawZones(vm, sx, sz, scale);
      drawBuildings(vm, sx, sz, scale);
      if (state.base) {
        var mods = A.dataApi.balance().base.modules;
        var MOD_COL = { stash: '#f2c94c', workshop: '#c98a4a', infirmary: '#f0f0f0' };
        ctx.font = 'bold 11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        Object.keys(mods).forEach(function (id) {
          var mx = state.base.hq.x + mods[id].x, mz = state.base.hq.z + mods[id].z;
          ctx.fillStyle = MOD_COL[id];
          ctx.fillRect(sx(mx) - 1.2 * scale, sz(mz) - 1.2 * scale, 2.4 * scale, 2.4 * scale);
          ctx.fillStyle = '#fff';
          ctx.fillText(id.toUpperCase(), sx(mx), sz(mz) - 1.6 * scale);
        });
        ctx.fillText('HQ', sx(state.base.hq.x), sz(state.base.hq.z) - 4);
      }
      var R = state.world.haven.radius;
      ctx.lineWidth = 3;
      ctx.strokeStyle = vm.active && vm.active.banner === 'SAFE' ? SAFE_COLOR : EXPOSED_COLOR;
      ctx.beginPath(); ctx.arc(sx(0), sz(0), R * scale, 0, 7); ctx.stroke();
      if (combat) {
        combat.gadgets.forEach(function (g) {
          ctx.strokeStyle = 'rgba(255,122,64,0.6)'; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.arc(sx(g.x), sz(g.z), flareR * scale, 0, 7); ctx.stroke();
        });
        combat.hosts.forEach(function (h) {
          ctx.fillStyle = HOST_DOT[h.fsm] || '#b07acc';
          ctx.beginPath(); ctx.arc(sx(h.x), sz(h.z), 0.5 * scale + 2, 0, 7); ctx.fill();
          if (h.fsm === 'administering' || h.fsm === 'stabilizing') {
            ctx.strokeStyle = h.fsm === 'administering' ? '#4fe3e3' : '#6fe3a0'; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.arc(sx(h.x), sz(h.z), 1.4 * scale, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * h.progress); ctx.stroke();
          } else if (h.appeal !== null && h.appeal !== undefined) {
            ctx.strokeStyle = '#f2c94c'; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.arc(sx(h.x), sz(h.z), 1.4 * scale, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.02, h.appeal)); ctx.stroke();
          }
        });
        combat.swarm.forEach(function (u) {
          ctx.fillStyle = u.kind === 'guard' ? '#5a2a14' : '#24160e';
          ctx.fillRect(sx(u.x) - 3, sz(u.z) - 3, u.kind === 'guard' ? 8 : 6, u.kind === 'guard' ? 8 : 6);
        });
        ctx.lineWidth = 2;
        combat.tracers.forEach(function (t) {
          var sp = t.by ? A.session.players.byId(state, t.by) : null;
          var x0 = t.x0, z0 = t.z0;
          if (sp) {
            x0 = sp.x + Math.cos(sp.yaw) * 0.28 - Math.sin(sp.yaw) * 0.42;
            z0 = sp.z - Math.sin(sp.yaw) * 0.28 - Math.cos(sp.yaw) * 0.42;
          }
          ctx.strokeStyle = t.kind === 'dart' ? '#7ff' : '#9f6';
          ctx.beginPath(); ctx.moveTo(sx(x0), sz(z0)); ctx.lineTo(sx(t.x1), sz(t.z1)); ctx.stroke();
        });
      }
      vm.players.forEach(function (p) {
        var sp = A.session.players.byId(state, p.id);
        var yaw = sp ? sp.yaw : 0;
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(sx(p.x), sz(p.z), 0.6 * scale + 2, 0, 7); ctx.fill();
        ctx.strokeStyle = p.leader ? '#ffd700' : '#111';
        ctx.lineWidth = p.active ? 3 : 1;
        ctx.stroke();
        ctx.beginPath(); ctx.moveTo(sx(p.x), sz(p.z));
        ctx.lineTo(sx(p.x - Math.sin(yaw) * 2.5), sz(p.z - Math.cos(yaw) * 2.5)); ctx.stroke();
      });
      if (state.weather.raining) {
        ctx.fillStyle = 'rgba(90,110,140,' + (0.25 * state.weather.intensity) + ')';
        ctx.fillRect(0, 0, W, H);
      }
      return { camera: 'top' };
    }

    return {
      kind: 'canvas',
      element: canvas,
      addChunk: function (key, view) { views[key] = view; },
      removeChunk: function (key) { delete views[key]; },
      syncCombat: function (v) { combat = v; },
      render: render,
      screenToWorld: screenToWorld,
      resize: function (w, h) { W = canvas.width = w; H = canvas.height = h; }
    };
  }

  function create(container, opts) {
    var o = opts || {};
    if (!o.forceCanvas && root.THREE) {
      try {
        return createThree(container);
      } catch (err) {
        console.error('[View:renderer] WebGL unavailable, using canvas fallback: ' + err.message);
      }
    }
    return createCanvas(container);
  }

  A.view = A.view || {};
  A.view.renderer = { create: create };
})(globalThis);
