/* ANTIDOTE view: world renderer. Three.js (global THREE, r128) with the CameraRig and rain when
   available, otherwise a canvas-2D top-down map. Draws chunk views handed in by worldConnector. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  var SAFE_COLOR = '#3ddc84';
  var EXPOSED_COLOR = '#ff4d4d';

  function now() { return root.performance && root.performance.now ? root.performance.now() : 0; }

  // Stable per-entity variation (rotation, tint) from its id.
  function vary(id) { return (A.rng.hashSeed(id) % 1000) / 1000; }

  function createThree(container) {
    var T = root.THREE;
    var renderer = new T.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(2, root.devicePixelRatio || 1));
    container.appendChild(renderer.domElement);
    var scene = new T.Scene();
    scene.fog = new T.Fog(0xb7c6d2, 40, 140);
    var camera = new T.PerspectiveCamera(75, 1, 0.1, 1200);
    var hemi = new T.HemisphereLight(0xffe6cc, 0x4e5a3c, 1.0);
    scene.add(hemi);
    var sun = new T.DirectionalLight(0xffe2c0, 1.0);
    sun.position.set(46, 90, 28);
    scene.add(sun);
    var fill = new T.DirectionalLight(0xc5dcff, 0.32);
    fill.position.set(-36, 28, -24);
    scene.add(fill);

    // r128 Lambert ignores flatShading, so Phong with a black specular gives the faceted look.
    // shininess must stay > 0: pow(dotNH, 0) is undefined in GLSL and renders black on some GPUs.
    function flat(color) { return new T.MeshPhongMaterial({ color: color, flatShading: false, shininess: 14, specular: 0x1a1a1a }); }

    var mats = {
      pine: flat(0x3f8f4c),
      pineDark: flat(0x2d7340),
      oak: flat(0x4f9a42),
      oakLight: flat(0x6fb352),
      trunk: flat(0x7a5234),
      rock: flat(0x9aa0a6),
      rockDark: flat(0x7e858c),
      nest: flat(0x8d3aa0),
      nestCured: flat(0x6fe3a0),
      loot: flat(0x8a5a32),
      lootLid: flat(0xc4a15a),
      lootBand: flat(0x3d3428),
      wood: flat(0x9a7350),
      woodDark: flat(0x5c4634),
      roof: flat(0x8a4034),
      metal: flat(0x8b959e),
      door: flat(0x3a2a1e),
      doorOpen: flat(0x1a120e),
      glass: flat(0x6f8ea3),
      trim: flat(0xd8c7a6),
      canvas: flat(0xe7e1d4)
    };
    var geo = {
      trunk: new T.CylinderGeometry(0.22, 0.34, 2.4, 10),
      pineLow: new T.ConeGeometry(1.7, 2.6, 12),
      pineHigh: new T.ConeGeometry(1.15, 2.1, 12),
      oakBig: new T.SphereGeometry(1.65, 12, 10),
      oakSmall: new T.SphereGeometry(1.05, 10, 8),
      rock: new T.DodecahedronGeometry(1, 1),
      nest: new T.SphereGeometry(1.05, 10, 8),
      loot: new T.BoxGeometry(0.78, 0.42, 0.56),
      lootLid: new T.BoxGeometry(0.82, 0.1, 0.6),
      box: new T.BoxGeometry(1, 1, 1),
      pyramid: new T.ConeGeometry(Math.SQRT1_2, 1, 4)
    };
    geo.pyramid.rotateY(Math.PI / 4);
    var groundColors = [0x4e7340, 0x466838, 0x567244, 0x6a6840];
    var DIMS = A.dataApi.balance().collision.poi;

    function part(g, geom, mat, x, y, z, sx, sy, sz) {
      var m = new T.Mesh(geom, mat);
      m.position.set(x, y, z);
      m.scale.set(sx, sy, sz);
      g.add(m);
      return m;
    }

    function tree(g, t, y) {
      var s = t.s;
      var spin = vary(t.id) * Math.PI * 2;
      part(g, geo.trunk, mats.trunk, t.x, y + 1.2 * s, t.z, s, s, s);
      if (t.kind === 'pine') {
        part(g, geo.oakBig, mats.pine, t.x, y + 3.2 * s, t.z, s * 0.95, s * 0.85, s * 0.95).rotation.y = spin;
        part(g, geo.oakSmall, mats.pineDark, t.x + Math.cos(spin) * 0.45 * s, y + 4.15 * s, t.z + Math.sin(spin) * 0.35 * s, s * 0.85, s * 0.8, s * 0.85);
        part(g, geo.oakSmall, mats.pine, t.x - Math.cos(spin) * 0.3 * s, y + 4.9 * s, t.z - Math.sin(spin) * 0.25 * s, s * 0.62, s * 0.6, s * 0.62);
      } else {
        part(g, geo.oakBig, mats.oak, t.x, y + 3.5 * s, t.z, s * 1.05, s * 0.9, s * 1.05).rotation.y = spin;
        part(g, geo.oakSmall, mats.oakLight, t.x + Math.cos(spin) * 0.85 * s, y + 3.9 * s, t.z + Math.sin(spin) * 0.85 * s, s, s * 0.85, s);
        part(g, geo.oakSmall, mats.oak, t.x - Math.cos(spin) * 0.7 * s, y + 4.15 * s, t.z - Math.sin(spin) * 0.55 * s, s * 0.9, s * 0.8, s * 0.9);
        part(g, geo.oakSmall, mats.oakLight, t.x + Math.sin(spin) * 0.3 * s, y + 4.7 * s, t.z - Math.cos(spin) * 0.25 * s, s * 0.75, s * 0.7, s * 0.75);
      }
    }

    // Visual footprint ~0.72 s and top at +1.0 s, matching the rock collider.
    function rock(g, r, y) {
      var v = vary(r.id);
      var m = part(g, geo.rock, v < 0.5 ? mats.rock : mats.rockDark, r.x, y + 0.3 * r.s, r.z, 0.8 * r.s, 0.7 * r.s, 0.8 * r.s);
      m.rotation.set(v * 0.3, v * Math.PI * 2, 0);
    }

    // Buildings fill the collider box (w x d x h) of their kind.
    function poi(g, p, y) {
      var d = DIMS[p.kind];
      var door = p.looted ? mats.doorOpen : mats.door;
      var b = new T.Group();
      b.position.set(p.x, y, p.z);
      b.rotation.y = p.rot;
      if (p.kind === 'shack') {
        part(b, geo.box, mats.wood, 0, 1.35, 0, d.w, 2.7, d.d);
        part(b, geo.box, mats.trim, 0, 0.18, 0, d.w + 0.08, 0.28, d.d + 0.08);
        var rise = Math.max(0.7, d.h - 2.7);
        var roofL = part(b, geo.box, mats.roof, -d.w * 0.22, 2.7 + rise * 0.42, 0, d.w * 0.62, 0.12, d.d + 0.45);
        var roofR = part(b, geo.box, mats.roof, d.w * 0.22, 2.7 + rise * 0.42, 0, d.w * 0.62, 0.12, d.d + 0.45);
        roofL.rotation.z = 0.48;
        roofR.rotation.z = -0.48;
        part(b, geo.box, door, 0, 1.0, d.d / 2 + 0.04, 1.15, 1.95, 0.08);
        part(b, geo.box, mats.trim, -d.w * 0.28, 1.7, d.d / 2 + 0.03, 0.82, 0.82, 0.05);
        part(b, geo.box, mats.trim, d.w * 0.28, 1.7, d.d / 2 + 0.03, 0.82, 0.82, 0.05);
        part(b, geo.box, mats.glass, -d.w * 0.28, 1.7, d.d / 2 + 0.06, 0.62, 0.62, 0.04);
        part(b, geo.box, mats.glass, d.w * 0.28, 1.7, d.d / 2 + 0.06, 0.62, 0.62, 0.04);
      } else if (p.kind === 'depot') {
        part(b, geo.box, mats.metal, 0, (d.h - 0.25) / 2, 0, d.w, d.h - 0.25, d.d);
        part(b, geo.box, mats.trim, 0, 0.22, 0, d.w + 0.06, 0.36, d.d + 0.06);
        part(b, geo.box, mats.woodDark, 0, d.h - 0.08, 0, d.w + 0.45, 0.22, d.d + 0.45);
        part(b, geo.box, door, 0, 1.5, d.d / 2 + 0.04, 2.4, 2.9, 0.08);
        part(b, geo.box, mats.trim, -d.w * 0.28, 2.35, d.d / 2 + 0.03, 1.25, 0.95, 0.05);
        part(b, geo.box, mats.trim, d.w * 0.28, 2.35, d.d / 2 + 0.03, 1.25, 0.95, 0.05);
        part(b, geo.box, mats.glass, -d.w * 0.28, 2.35, d.d / 2 + 0.06, 1.05, 0.75, 0.04);
        part(b, geo.box, mats.glass, d.w * 0.28, 2.35, d.d / 2 + 0.06, 1.05, 0.75, 0.04);
      } else {
        part(b, geo.box, mats.woodDark, 0, 1.5, 0, d.w, 3, d.d);
        part(b, geo.box, mats.glass, 0, 1.8, d.d / 2 + 0.04, 0.7, 0.7, 0.05);
        var px = d.w / 2 - 0.3, pz = d.d / 2 - 0.3;
        for (var i = 0; i < 4; i++) {
          part(b, geo.box, mats.wood, i < 2 ? -px : px, 5, i % 2 ? -pz : pz, 0.32, 4, 0.32);
        }
        part(b, geo.box, mats.wood, 0, 7.05, 0, d.w + 0.4, 0.22, d.d + 0.4);
        var deckRise = Math.max(0.6, d.h - 7.2);
        var capL = part(b, geo.box, mats.roof, -d.w * 0.2, 7.2 + deckRise * 0.4, 0, d.w * 0.7, 0.12, d.d + 0.5);
        var capR = part(b, geo.box, mats.roof, d.w * 0.2, 7.2 + deckRise * 0.4, 0, d.w * 0.7, 0.12, d.d + 0.5);
        capL.rotation.z = 0.42;
        capR.rotation.z = -0.42;
        part(b, geo.box, door, 0, 1.0, d.d / 2 + 0.04, 1.15, 1.95, 0.08);
      }
      g.add(b);
    }

    var chunks = {};
    var solidsByChunk = {};
    var worldSeed = null;

    function groundY(x, z) { return worldSeed === null ? 0 : A.world.chunks.heightAtWorld(worldSeed, x, z); }

    function addChunk(key, view, extra) {
      worldSeed = extra.worldSeed;
      var g = new T.Group();
      var S = view.size;
      var L = view.heights.length - 1;
      var pg = new T.PlaneGeometry(S, S, L, L);
      pg.rotateX(-Math.PI / 2);
      var pos = pg.attributes.position;
      for (var i = 0; i < pos.count; i++) {
        var ix = Math.round((pos.getX(i) + S / 2) / S * L);
        var iz = Math.round((pos.getZ(i) + S / 2) / S * L);
        pos.setY(i, view.heights[iz][ix]);
      }
      pg.computeVertexNormals();
      var shade = groundColors[view.zone.tier % groundColors.length];
      if ((view.cx + view.cz) % 2) shade = new T.Color(shade).multiplyScalar(0.94).getHex();
      var ground = new T.Mesh(pg, flat(shade));
      ground.position.set(view.cx * S + S / 2, 0, view.cz * S + S / 2);
      ground.userData.own = true;
      g.add(ground);
      view.trees.forEach(function (t) { tree(g, t, groundY(t.x, t.z)); });
      view.rocks.forEach(function (r) { rock(g, r, groundY(r.x, r.z)); });
      view.nests.forEach(function (n) {
        var s = n.tier === 2 ? 1.4 : 1;
        var ny = groundY(n.x, n.z);
        var nestMat = n.cured ? mats.nestCured : mats.nest;
        part(g, geo.nest, nestMat, n.x, ny + 0.7 * s, n.z, s, s * 0.7, s);
        part(g, geo.nest, nestMat, n.x + 0.45 * s, ny + 0.55 * s, n.z + 0.2 * s, s * 0.55, s * 0.45, s * 0.55);
        part(g, geo.nest, nestMat, n.x - 0.35 * s, ny + 0.5 * s, n.z - 0.25 * s, s * 0.5, s * 0.4, s * 0.48);
      });
      view.loot.forEach(function (l) {
        var y = groundY(l.x, l.z);
        part(g, geo.loot, mats.loot, l.x, y + 0.21, l.z, 1, 1, 1);
        part(g, geo.lootLid, mats.lootLid, l.x, y + 0.47, l.z, 1, 1, 1);
        part(g, geo.box, mats.lootBand, l.x, y + 0.28, l.z, 0.08, 0.5, 0.6);
      });
      view.pois.forEach(function (p) { poi(g, p, groundY(p.x, p.z)); });
      g.userData.center = { x: view.cx * S + S / 2, z: view.cz * S + S / 2 };
      scene.add(g);
      chunks[key] = g;
      solidsByChunk[key] = extra.solids;
    }

    function removeChunk(key) {
      var g = chunks[key];
      if (!g) return;
      scene.remove(g);
      g.children.forEach(function (c) {
        if (c.userData.own) { c.geometry.dispose(); c.material.dispose(); }
      });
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
    var actors = A.view.actors.create(T, scene, camera, { ground: groundY });
    var mapLayer = A.view.mapLayer.create(T, scene, { ground: groundY });
    var raycaster = new T.Raycaster();
    var plane = new T.Plane(new T.Vector3(0, 1, 0), 0);
    var hit = new T.Vector3();
    var ndc = new T.Vector2();

    // Viewport pixel -> world point on the terrain (plane at y=0, refined once at the local height).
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
    var ringMat = new T.MeshBasicMaterial({ color: SAFE_COLOR, side: T.DoubleSide });
    var ring = new T.Mesh(new T.RingGeometry(R - 0.35, R + 0.35, 128), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    scene.add(ring);
    var wallMat = new T.MeshBasicMaterial({ color: SAFE_COLOR, transparent: true, opacity: 0.12, side: T.DoubleSide, depthWrite: false });
    var wall = new T.Mesh(new T.CylinderGeometry(R, R, 2.5, 96, 1, true), wallMat);
    wall.position.y = 1.25;
    scene.add(wall);

    // ---- HQ outpost: stash crates, workshop bench, infirmary tent, flag, floating labels ----------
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
      sp.scale.set(3.2, 0.8, 1);
      return sp;
    }
    function buildHq(hq) {
      var g = new T.Group();
      var mods = A.dataApi.balance().base.modules;
      var white = mats.canvas, red = flat(0xc0392b), green = flat(0x3ddc84), tarp = flat(0x3f6b4a);
      function at(id) { var m = mods[id]; var x = hq.x + m.x, z = hq.z + m.z; return { x: x, z: z, y: groundY(x, z) }; }
      var s = at('stash');
      part(g, geo.box, mats.wood, s.x - 0.6, s.y + 0.45, s.z, 1.1, 0.9, 1.1);
      part(g, geo.box, mats.woodDark, s.x + 0.7, s.y + 0.4, s.z + 0.3, 1.0, 0.8, 0.9);
      part(g, geo.box, mats.wood, s.x - 0.1, s.y + 1.2, s.z + 0.1, 0.9, 0.6, 0.9);
      part(g, geo.box, tarp, s.x, s.y + 0.03, s.z, 3, 0.06, 2.4);
      var w = at('workshop');
      part(g, geo.box, mats.woodDark, w.x, w.y + 0.9, w.z, 2.4, 0.12, 1.1);
      for (var i = 0; i < 4; i++) part(g, geo.box, mats.wood, w.x + (i < 2 ? -1.05 : 1.05), w.y + 0.42, w.z + (i % 2 ? -0.45 : 0.45), 0.12, 0.84, 0.12);
      part(g, geo.box, mats.metal, w.x - 0.6, w.y + 1.08, w.z, 0.35, 0.25, 0.3);
      part(g, geo.box, mats.metal, w.x + 0.5, w.y + 1.0, w.z - 0.2, 0.7, 0.08, 0.15);
      for (var k = 0; k < 2; k++) part(g, geo.box, mats.wood, w.x + (k ? 1.4 : -1.4), w.y + 1.3, w.z - 0.7, 0.12, 2.6, 0.12);
      part(g, geo.box, mats.roof, w.x, w.y + 2.6, w.z - 0.2, 3.2, 0.1, 1.8);
      var f = at('infirmary');
      part(g, geo.box, white, f.x, f.y + 0.85, f.z, 2.8, 1.7, 2.4);
      var tentL = part(g, geo.box, white, f.x - 0.7, f.y + 2.05, f.z, 1.7, 0.1, 2.6);
      var tentR = part(g, geo.box, white, f.x + 0.7, f.y + 2.05, f.z, 1.7, 0.1, 2.6);
      tentL.rotation.z = 0.55;
      tentR.rotation.z = -0.55;
      part(g, geo.box, mats.woodDark, f.x, f.y + 0.7, f.z + 1.22, 0.9, 1.3, 0.06);
      part(g, geo.box, red, f.x, f.y + 2.45, f.z, 0.7, 0.18, 0.18);
      part(g, geo.box, red, f.x, f.y + 2.45, f.z, 0.18, 0.18, 0.7);
      var cy = groundY(hq.x, hq.z);
      part(g, geo.box, mats.metal, hq.x, cy + 2.5, hq.z, 0.1, 5, 0.1);
      part(g, geo.box, green, hq.x + 0.55, cy + 4.6, hq.z, 1.0, 0.6, 0.04);
      var tags = [['HQ', '#6fe3a0', hq.x, cy + 5.6, hq.z], ['STASH', '#f2c94c', s.x, s.y + 2.4, s.z],
        ['WORKSHOP', '#f2c94c', w.x, w.y + 3.4, w.z], ['INFIRMARY', '#ff8a8a', f.x, f.y + 3.4, f.z]];
      tags.forEach(function (t) { var sp = label(t[0], t[1]); sp.position.set(t[2], t[3], t[4]); g.add(sp); });
      scene.add(g);
      return g;
    }

    var avatars = {};
    var crownGeo = new T.TorusGeometry(0.22, 0.035, 6, 12);
    var crownMat = new T.MeshBasicMaterial({ color: 0xffd700 });
    var skinMat = new T.MeshLambertMaterial({ color: 0xe2b48c });
    function heldGun(kind) {
      var g = new T.Group();
      var dark = new T.MeshLambertMaterial({ color: 0x2a2d33 });
      var metal = new T.MeshLambertMaterial({ color: 0x7d8a94 });
      var green = new T.MeshLambertMaterial({ color: 0x3d8f4a });
      if (kind === 'baton') {
        part(g, geo.box, dark, 0, 0, -0.34, 0.06, 0.06, 0.78);
      } else if (kind === 'purge') {
        part(g, geo.box, green, 0, 0, -0.22, 0.14, 0.14, 0.48);
        part(g, geo.box, dark, 0, 0, -0.5, 0.09, 0.09, 0.1);
      } else {
        part(g, geo.box, metal, 0, 0.01, -0.22, 0.07, 0.09, 0.42);
        part(g, geo.box, dark, 0, -0.09, 0.02, 0.06, 0.14, 0.07);
        part(g, geo.box, new T.MeshBasicMaterial({ color: 0x4fe3e3 }), 0, 0.02, -0.44, 0.04, 0.04, 0.04);
      }
      g.position.set(0.42, 0.62, -0.22);
      return g;
    }
    function avatar(p) {
      if (avatars[p.id]) return avatars[p.id];
      var built = A.view.styleKit.makePerson(T, {
        skin: 0xe0b089, cloth: p.color, pants: 0x2a3344, hair: 0x2a211c, infected: false, headScale: 1.05
      });
      var g = built.group;
      var crown = new T.Mesh(crownGeo, crownMat);
      crown.rotation.x = Math.PI / 2;
      crown.position.y = 2.16;
      var guns = { tranq: heldGun('tranq'), baton: heldGun('baton'), purge: heldGun('purge') };
      g.add(crown, guns.tranq, guns.baton, guns.purge);
      g.userData = { crown: crown, guns: guns };
      scene.add(g);
      avatars[p.id] = g;
      return g;
    }

    var markGeo = new T.CylinderGeometry(0.15, 0.15, 6, 6);
    var markMeshes = [];
    var lastMarksSig = '';
    var skyDay = new T.Color(0x8eafc8), skyNight = new T.Color(0x1a1822), skyRain = new T.Color(0xb09a90);
    var sky = new T.Color();
    var lastT = null;

    function render(state, vm) {
      if (!hqGroup && state.base && worldSeed !== null) hqGroup = buildHq(state.base.hq);
      var t = now();
      var dt = lastT === null ? 1 / 60 : Math.min(0.1, (t - lastT) / 1000);
      lastT = t;
      var P = A.session.players;
      var ap = vm.active ? P.byId(state, vm.active.id) : null;
      var firstPerson = !!ap && ap.mode === 'field' && ap.view !== 'third';

      var seen = {};
      vm.players.forEach(function (p) {
        var g = avatar(p);
        seen[p.id] = true;
        var sp = P.byId(state, p.id);
        g.position.set(p.x, sp ? sp.y : groundY(p.x, p.z), p.z);
        g.rotation.y = sp ? sp.yaw : 0;
        var s = ap && ap.mode === 'map' ? 5 : 1;
        g.scale.set(s, s * (p.stance === 'crouch' ? 0.65 : 1), s);
        g.userData.crown.visible = p.leader;
        var guns = g.userData.guns;
        var showGun = !sp || sp.mode === 'field';
        for (var wk in guns) guns[wk].visible = showGun && (p.weapon || 'tranq') === wk;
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
      hemi.intensity = (day ? 0.7 : 0.34) * (1 - 0.22 * w.intensity);
      sun.intensity = (day ? 1.15 : 0.18) * (1 - 0.5 * w.intensity);
      sky.copy(day ? skyDay : skyNight).lerp(skyRain, w.intensity * (day ? 0.8 : 0.25));
      scene.background = sky;
      scene.fog.color = sky;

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
        else if (kind) { scene.fog.near = Math.min(w.fogNear, 24); scene.fog.far = Math.min(w.fogFar, 105); far = w.fogFar; }
        var half = A.dataApi.bal('world.chunkSize') * 0.71;
        for (var key in chunks) {
          var c = chunks[key].userData.center;
          var dx = c.x - camera.position.x, dz = c.z - camera.position.z;
          chunks[key].visible = Math.sqrt(dx * dx + dz * dz) - half < far;
        }
        rain.update(dt, camera.position, w.intensity, kind === 'first' || kind === 'third');
        actors.update(dt, { player: player, cameraKind: kind, players: P.list(state) });
        mapLayer.update(vm, kind, camH, t / 1000);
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
          // CSS y is top-down; WebGL scissor y is bottom-up.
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
