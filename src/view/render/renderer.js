/* ANTIDOTE view: throw-away M0 harness renderer. Three.js (global THREE, r128) when available,
   otherwise a canvas-2D top-down map. Replaced by the CameraRig renderer in M1. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  var SAFE_COLOR = '#3ddc84';
  var EXPOSED_COLOR = '#ff4d4d';

  function heightAt(view, x, z) {
    var L = view.heights.length - 1;
    var fx = (x - view.cx * view.size) / view.size * L;
    var fz = (z - view.cz * view.size) / view.size * L;
    var ix = Math.max(0, Math.min(L - 1, Math.floor(fx)));
    var iz = Math.max(0, Math.min(L - 1, Math.floor(fz)));
    var tx = Math.max(0, Math.min(1, fx - ix));
    var tz = Math.max(0, Math.min(1, fz - iz));
    var h = view.heights;
    var a = h[iz][ix] * (1 - tx) + h[iz][ix + 1] * tx;
    var b = h[iz + 1][ix] * (1 - tx) + h[iz + 1][ix + 1] * tx;
    return a * (1 - tz) + b * tz;
  }

  function createThree(container) {
    var T = root.THREE;
    var renderer = new T.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(2, root.devicePixelRatio || 1));
    container.appendChild(renderer.domElement);
    var scene = new T.Scene();
    scene.fog = new T.Fog(0x9fb7c9, 60, 170);
    var camera = new T.PerspectiveCamera(60, 1, 0.1, 600);
    var hemi = new T.HemisphereLight(0xdfefff, 0x4a5a3a, 0.9);
    scene.add(hemi);
    var sun = new T.DirectionalLight(0xffffff, 0.8);
    sun.position.set(60, 100, 40);
    scene.add(sun);

    // r128 Lambert ignores flatShading; Phong with no shininess gives the faceted look.
    function flat(color) { return new T.MeshPhongMaterial({ color: color, flatShading: true, shininess: 0 }); }

    var mats = {
      pine: flat(0x2f6b3a),
      oak: flat(0x4f8a3c),
      trunk: flat(0x6b4a2f),
      rock: flat(0x8a8f96),
      nest: flat(0x9b2fae),
      nestCured: flat(0x6fe3a0),
      loot: flat(0xf2c94c),
      poi: flat(0xb08968)
    };
    var geo = {
      pine: new T.ConeGeometry(1.4, 4.5, 6),
      oak: new T.IcosahedronGeometry(1.8, 0),
      trunk: new T.CylinderGeometry(0.25, 0.3, 1.6, 5),
      rock: new T.DodecahedronGeometry(1, 0),
      nest: new T.IcosahedronGeometry(1.2, 0),
      loot: new T.BoxGeometry(0.8, 0.6, 0.8),
      poi: new T.BoxGeometry(6, 4, 5)
    };
    var groundColors = [0x7fa865, 0x6f9a5a, 0x7c8f55, 0x8a8452];

    var chunks = {};
    var views = {};

    function addChunk(key, view) {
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
      g.add(ground);
      view.trees.forEach(function (t) {
        var y = heightAt(view, t.x, t.z);
        var trunk = new T.Mesh(geo.trunk, mats.trunk);
        trunk.position.set(t.x, y + 0.8 * t.s, t.z);
        trunk.scale.setScalar(t.s);
        g.add(trunk);
        var top = new T.Mesh(geo[t.kind], mats[t.kind]);
        top.position.set(t.x, y + (t.kind === 'pine' ? 3.6 : 3.0) * t.s, t.z);
        top.scale.setScalar(t.s);
        g.add(top);
      });
      view.rocks.forEach(function (r) {
        var m = new T.Mesh(geo.rock, mats.rock);
        m.position.set(r.x, heightAt(view, r.x, r.z) + 0.3 * r.s, r.z);
        m.scale.set(r.s, r.s * 0.7, r.s);
        g.add(m);
      });
      view.nests.forEach(function (n) {
        var m = new T.Mesh(geo.nest, n.cured ? mats.nestCured : mats.nest);
        m.position.set(n.x, heightAt(view, n.x, n.z) + 1, n.z);
        m.scale.setScalar(n.tier === 2 ? 1.4 : 1);
        g.add(m);
      });
      view.loot.forEach(function (l) {
        var m = new T.Mesh(geo.loot, mats.loot);
        m.position.set(l.x, heightAt(view, l.x, l.z) + 0.3, l.z);
        g.add(m);
      });
      view.pois.forEach(function (p) {
        var m = new T.Mesh(geo.poi, mats.poi);
        m.position.set(p.x, heightAt(view, p.x, p.z) + 2, p.z);
        m.rotation.y = p.rot;
        g.add(m);
      });
      scene.add(g);
      chunks[key] = g;
      views[key] = view;
    }

    function removeChunk(key) {
      var g = chunks[key];
      if (!g) return;
      scene.remove(g);
      g.children.forEach(function (c) {
        if (c.geometry && c.geometry.type === 'PlaneGeometry') { c.geometry.dispose(); c.material.dispose(); }
      });
      delete chunks[key];
      delete views[key];
    }

    function groundY(x, z) {
      var S = A.dataApi.bal('world.chunkSize');
      var v = views[Math.floor(x / S) + ',' + Math.floor(z / S)];
      return v ? heightAt(v, x, z) : 0;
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

    var avatars = {};
    var crownGeo = new T.ConeGeometry(0.28, 0.5, 5);
    var crownMat = new T.MeshBasicMaterial({ color: 0xffd700 });
    function avatar(p) {
      if (avatars[p.id]) return avatars[p.id];
      var mat = new T.MeshLambertMaterial({ color: p.color });
      var g = new T.Group();
      var body = new T.Mesh(new T.CylinderGeometry(0.4, 0.4, 1.0, 12), mat);
      body.position.y = 0.9;
      var top = new T.Mesh(new T.SphereGeometry(0.4, 12, 8), mat);
      top.position.y = 1.4;
      var bot = new T.Mesh(new T.SphereGeometry(0.4, 12, 8), mat);
      bot.position.y = 0.4;
      var nose = new T.Mesh(new T.BoxGeometry(0.18, 0.18, 0.4), new T.MeshBasicMaterial({ color: 0x222222 }));
      nose.position.set(0, 1.35, -0.45);
      var crown = new T.Mesh(crownGeo, crownMat);
      crown.position.y = 2.15;
      g.add(body, top, bot, nose, crown);
      g.userData = { body: g, crown: crown };
      scene.add(g);
      avatars[p.id] = g;
      return g;
    }

    var markGeo = new T.CylinderGeometry(0.15, 0.15, 6, 6);
    var markMeshes = [];
    var lastMarksSig = '';

    function render(state, vm) {
      var seen = {};
      var focus = null;
      vm.players.forEach(function (p) {
        var g = avatar(p);
        seen[p.id] = true;
        g.position.set(p.x, groundY(p.x, p.z), p.z);
        var sp = A.session.players.byId(state, p.id);
        g.rotation.y = sp ? sp.yaw : 0;
        var s = vm.active && vm.active.mode === 'map' ? 5 : 1;
        g.scale.set(s, s * (p.stance === 'crouch' ? 0.65 : 1), s);
        g.userData.crown.visible = p.leader;
        if (p.active) focus = { p: p, yaw: sp ? sp.yaw : 0 };
      });
      for (var id in avatars) if (!seen[id]) { scene.remove(avatars[id]); delete avatars[id]; }

      var marksSig = JSON.stringify(vm.marks || {});
      if (marksSig !== lastMarksSig) {
        lastMarksSig = marksSig;
        markMeshes.forEach(function (m) { scene.remove(m); m.material.dispose(); });
        markMeshes = [];
        Object.keys(vm.marks || {}).forEach(function (pid) {
          var pl = A.session.players.byId(state, pid);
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

      var day = vm.clock.phase === 'day';
      hemi.intensity = day ? 0.9 : 0.4;
      sun.intensity = day ? 0.8 : 0.15;
      var sky = new T.Color(day ? 0x9fb7c9 : 0x1b2433);
      scene.background = sky;
      scene.fog.color = sky;

      if (focus) {
        var p = focus.p;
        var y = groundY(p.x, p.z);
        if (p.mode === 'map') {
          camera.position.set(p.x, y + 150, p.z + 0.01);
          camera.lookAt(p.x, y, p.z);
          scene.fog.near = 400; scene.fog.far = 600;
        } else if (p.mode === 'defense') {
          camera.position.set(p.x + 38, y + 42, p.z + 38);
          camera.lookAt(p.x, y, p.z);
          scene.fog.near = 120; scene.fog.far = 260;
        } else {
          var fx = -Math.sin(focus.yaw), fz = -Math.cos(focus.yaw);
          camera.position.set(p.x - fx * 8, y + 4.5, p.z - fz * 8);
          camera.lookAt(p.x + fx * 4, y + 1.5, p.z + fz * 4);
          scene.fog.near = 60; scene.fog.far = 170;
        }
      }
      renderer.render(scene, camera);
    }

    function resize(w, h) {
      renderer.setSize(w, h);
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
    }

    return { kind: 'three', addChunk: addChunk, removeChunk: removeChunk, render: render, resize: resize };
  }

  function createCanvas(container) {
    var canvas = root.document.createElement('canvas');
    container.appendChild(canvas);
    var ctx = canvas.getContext('2d');
    var views = {};
    var W = 1, H = 1;

    function render(state, vm) {
      var a = vm.active ? A.session.players.byId(state, vm.active.id) : null;
      var scale = a && a.mode === 'map' ? 1.2 : 3.2;
      var cx = a ? a.x : 0, cz = a ? a.z : 0;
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
        v.loot.forEach(function (l) { ctx.fillStyle = '#f2c94c'; ctx.fillRect(sx(l.x) - 2, sz(l.z) - 2, 4, 4); });
        v.nests.forEach(function (n) { ctx.fillStyle = n.cured ? '#6fe3a0' : '#9b2fae'; ctx.beginPath(); ctx.arc(sx(n.x), sz(n.z), 1.2 * scale, 0, 7); ctx.fill(); });
      });
      var R = state.world.haven.radius;
      ctx.lineWidth = 3;
      ctx.strokeStyle = vm.active && vm.active.banner === 'SAFE' ? SAFE_COLOR : EXPOSED_COLOR;
      ctx.beginPath(); ctx.arc(sx(0), sz(0), R * scale, 0, 7); ctx.stroke();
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
    }

    return {
      kind: 'canvas',
      addChunk: function (key, view) { views[key] = view; },
      removeChunk: function (key) { delete views[key]; },
      render: render,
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
  A.view.renderer = { create: create, heightAt: heightAt };
})(globalThis);
