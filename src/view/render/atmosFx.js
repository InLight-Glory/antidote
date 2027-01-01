/* ANTIDOTE view: atmosphere that follows the camera. Low fog banks, drifting motes, distant smoke
   columns and a field of near grass. Cosmetic only. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  function wrap(v, c, span) { return c + ((((v - c) % span) + span * 1.5) % span) - span / 2; }

  function create(T, scene, ground, opts) {
    var K = A.view.meshKit, L = A.view.lookKit;
    var r = K.rng(77), i;
    var group = new T.Group();
    scene.add(group);
    var time = 0;

    // ---- fog banks ----
    var FOG_SPAN = 90, banks = [];
    for (i = 0; i < (opts.lite ? 10 : 40); i++) {
      var m = new T.SpriteMaterial({ map: L.mistTex(T), transparent: true, depthWrite: false, fog: false, opacity: 0 });
      var s = new T.Sprite(m);
      var w = 18 + r() * 16;
      s.scale.set(w, w * 0.45, 1);
      s.renderOrder = 5;
      group.add(s);
      banks.push({ s: s, x: r() * FOG_SPAN, z: r() * FOG_SPAN, h: w * 0.45 * 0.2 + r() * 1.2, a: 0.7 + r() * 0.3, v: 0.4 + r() * 0.6 });
    }

    // ---- smoke columns on the horizon ----
    var cols = [];
    for (i = 0; i < 4; i++) {
      var col = { a: i * 1.7 + r(), puffs: [] };
      for (var j = 0; j < 9; j++) {
        var pm = new T.SpriteMaterial({ map: L.smokeTex(T), transparent: true, depthWrite: false, fog: false, opacity: 0 });
        var ps = new T.Sprite(pm);
        ps.renderOrder = -5;
        group.add(ps);
        col.puffs.push(ps);
      }
      cols.push(col);
    }

    // ---- motes ----
    var N = opts.lite ? 80 : 220, MS = 30, mp = new Float32Array(N * 3), mb = [];
    for (i = 0; i < N; i++) mb.push([r() * MS, r() * 7, r() * MS, r() * 6]);
    var mg = new T.BufferGeometry();
    mg.setAttribute('position', new T.BufferAttribute(mp, 3));
    var mm = new T.PointsMaterial({ map: L.softTex(T), size: 0.09, transparent: true, depthWrite: false, opacity: 0.7 });
    var motes = new T.Points(mg, mm);
    motes.frustumCulled = false;
    group.add(motes);

    // ---- near grass ----
    var G = opts.lite ? 250 : 2200, GS = opts.lite ? 20 : 40;
    var b = K.batch(T);
    for (i = 0; i < 3; i++) {
      var an = i / 3 * Math.PI, x = Math.cos(an) * 0.32, z = Math.sin(an) * 0.32;
      var q = new T.BufferGeometry();
      q.setAttribute('position', new T.Float32BufferAttribute([-x, -0.04, -z, x, -0.04, -z, x, 0.26, z, -x, 0.26, -z], 3));
      q.setAttribute('normal', new T.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
      q.setAttribute('uv', new T.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
      q.setIndex([0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2]); // both windings, so lighting stays upward on each side
      b.add('g', q, function (px, py, pz, nx, ny, nz, out) { out.setScalar(py > 0 ? 1.1 : 0.75); });
    }
    var gm = new T.MeshLambertMaterial({ map: L.tuftTex(T), alphaTest: 0.45, vertexColors: true });
    var wind = { value: 0 };
    gm.onBeforeCompile = function (sh) {
      sh.uniforms.windT = wind;
      sh.vertexShader = 'uniform float windT;\n' + sh.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n#ifdef USE_INSTANCING\ntransformed.x += sin(windT * 1.8 + instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 0.5) * 0.06 * uv.y;\n#endif');
    };
    var grass = new T.InstancedMesh(b.build().g, gm, G);
    grass.frustumCulled = false;
    group.add(grass);
    var seeds = [];
    for (i = 0; i < G; i++) seeds.push([r() * GS, r() * GS, 0.6 + r() * 0.9, r() * 3.14]);
    var mat4 = new T.Matrix4(), quat = new T.Quaternion(), pos = new T.Vector3(), scl = new T.Vector3(), up = new T.Vector3(0, 1, 0), c = new T.Color();
    var gx = 1e9, gz = 1e9;
    function layGrass(cx, cz) {
      gx = cx; gz = cz;
      for (var n = 0; n < G; n++) {
        var sd = seeds[n], wx = wrap(sd[0], cx, GS), wz = wrap(sd[1], cz, GS);
        var d = Math.hypot(wx - cx, wz - cz);
        var k = opts.blocked(wx, wz) ? 0 : sd[2] * K.sstep(GS * 0.5, GS * 0.32, d);
        pos.set(wx, ground(wx, wz), wz);
        quat.setFromAxisAngle(up, sd[3]);
        scl.set(k, k * (0.7 + (n % 5) * 0.12), k);
        grass.setMatrixAt(n, mat4.compose(pos, quat, scl));
        opts.groundColor(wx, wz, c);
        grass.setColorAt(n, c.multiplyScalar(0.85 + (n % 7) * 0.05));
      }
      grass.instanceMatrix.needsUpdate = true;
      grass.instanceColor.needsUpdate = true;
    }

    var fogC = new T.Color(), smokeC = new T.Color(), red = new T.Color(0x8a3a30), dark = new T.Color(0x4a2a28);
    var moteDay = new T.Color(0xfff4c0), moteHaze = new T.Color(0xffb080), moteNight = new T.Color(0xc8ff80);

    // haze 0..1, fogColor from the scene, day flag.
    function update(dt, cam, show, haze, fogColor, day) {
      group.visible = show;
      if (!show) return;
      time += dt;
      wind.value = time;
      if (Math.abs(cam.x - gx) + Math.abs(cam.z - gz) > 2.5) layGrass(cam.x, cam.z);
      fogC.copy(fogColor).lerp(red, day ? 0.3 : 0.15);
      var n;
      for (n = 0; n < banks.length; n++) {
        var f = banks[n];
        f.s.visible = haze > 0.02;
        if (!f.s.visible) continue;
        var bx = wrap(f.x + time * f.v, cam.x, FOG_SPAN), bz = wrap(f.z + time * f.v * 0.3, cam.z, FOG_SPAN);
        var d = Math.hypot(bx - cam.x, bz - cam.z);
        f.s.position.set(bx, ground(bx, bz) + f.h, bz);
        f.s.material.color.copy(fogC);
        f.s.material.opacity = 0.6 * f.a * haze * K.sstep(8, 22, d) * K.sstep(FOG_SPAN / 2, FOG_SPAN / 3, d);
      }
      smokeC.copy(fogColor).lerp(dark, day ? 0.55 : 0.3);
      for (n = 0; n < cols.length; n++) {
        var cl = cols[n], ox = Math.cos(cl.a) * 220, oz = Math.sin(cl.a) * 220;
        for (var p = 0; p < cl.puffs.length; p++) {
          var sp = cl.puffs[p];
          sp.visible = haze > 0.02;
          if (!sp.visible) continue;
          var t = (p / cl.puffs.length + time * 0.02 + n * 0.3) % 1;
          sp.position.set(cam.x + ox + t * t * 60, t * 110, cam.z + oz + Math.sin(p * 2.3) * 6);
          sp.scale.setScalar(40 + t * 80);
          sp.material.color.copy(smokeC).lerp(red, (1 - t) * 0.5);
          sp.material.opacity = haze * 0.6 * Math.sin(t * Math.PI);
        }
      }
      for (n = 0; n < N; n++) {
        var o = mb[n];
        mp[n * 3] = wrap(o[0] + time * 0.5 + Math.sin(time + o[3]) * 0.3, cam.x, MS);
        mp[n * 3 + 1] = cam.y - 2 + ((o[1] + time * 0.12) % 7);
        mp[n * 3 + 2] = wrap(o[2] + Math.cos(time * 0.7 + o[3]) * 0.3, cam.z, MS);
      }
      mg.attributes.position.needsUpdate = true;
      mm.color.copy(day ? moteDay : moteNight);
      if (day) mm.color.lerp(moteHaze, haze);
    }

    return { update: update, invalidate: function () { gx = 1e9; } };
  }

  A.view = A.view || {};
  A.view.atmosFx = { create: create };
})(globalThis);
