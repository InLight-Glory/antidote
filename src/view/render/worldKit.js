/* ANTIDOTE view: suburban world dressing. Trees, rocks, roads, houses, cars, utility poles and the
   Haven camp, batched into a few meshes per chunk. Cosmetic only; collision stays in the engine. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};
  var TAU = Math.PI * 2;

  function create(T, groundY) {
    var K = A.view.meshKit, L = A.view.lookKit;
    var tmpC = new T.Color(), tmpD = new T.Color();

    function lam(o) { o.vertexColors = true; return new T.MeshLambertMaterial(o); }
    function decal(map, f) { return lam({ map: map, polygonOffset: true, polygonOffsetFactor: -f, polygonOffsetUnits: -f * 2 }); }
    var mats = {
      flat: lam({}),
      gloss: new T.MeshPhongMaterial({ vertexColors: true, shininess: 70, specular: 0x555555 }),
      siding: lam({ map: L.sidingTex(T) }),
      roof: lam({ map: L.roofTex(T) }),
      brick: lam({ map: L.brickTex(T) }),
      wood: lam({ map: L.woodTex(T) }),
      bark: lam({ map: L.barkTex(T) }),
      core: lam({ map: L.leafFillTex(T) }),
      leaf: lam({ map: L.leafTex(T), alphaTest: 0.5, side: T.DoubleSide }),
      tuft: lam({ map: L.tuftTex(T), alphaTest: 0.5, side: T.DoubleSide }),
      glow: new T.MeshBasicMaterial({ vertexColors: true }),
      road: decal(L.roadTex(T), 2),
      cross: decal(L.roadTex(T, true), 3),
      walk: decal(L.walkTex(T), 2),
      paint: decal(null, 4),
      shade: new T.MeshBasicMaterial({ map: L.softTex(T), color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -10 })
    };
    // Keep foliage normals pointing outward on both faces of a card.
    [mats.leaf, mats.tuft].forEach(function (m) {
      m.onBeforeCompile = function (sh) { sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);'); };
    });
    var NO_CAST = { road: 1, cross: 1, walk: 1, paint: 1, shade: 1, glow: 1, tuft: 1 };

    function finish(b, parent) {
      var geos = b.build();
      Object.keys(geos).forEach(function (k) {
        var m = new T.Mesh(geos[k], mats[k]);
        m.castShadow = !NO_CAST[k];
        m.receiveShadow = k !== 'glow' && k !== 'shade';
        m.userData.ownGeo = true;
        parent.add(m);
      });
      return parent;
    }

    // ---- primitives ----
    var boxCache = {};
    function boxGeo(w, h, d, tile) {
      var key = w.toFixed(2) + ',' + h.toFixed(2) + ',' + d.toFixed(2) + ',' + tile;
      if (boxCache[key]) return boxCache[key];
      var g = new T.BoxGeometry(w, h, d);
      if (tile) {
        var uv = g.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
        for (var i = 0; i < 24; i++) { var f = dims[i >> 2]; uv.setXY(i, uv.getX(i) * f[0] / tile, uv.getY(i) * f[1] / tile); }
      }
      return (boxCache[key] = g);
    }
    var TILE = { siding: 2.4, roof: 3, brick: 2.4, wood: 1.6 };
    function box(b, key, c, w, h, d, x, y, z, r) { b.add(key, boxGeo(w, h, d, TILE[key] || 0), c, x, y, z, r ? { r: r } : null); }
    var cylG = new T.CylinderGeometry(1, 1, 1, 12), cyl6 = new T.CylinderGeometry(1, 1, 1, 6);
    var coneG = new T.ConeGeometry(1, 1, 10), sphG = new T.SphereGeometry(1, 12, 8), sphL = new T.SphereGeometry(1, 8, 6);
    var rbox = K.blob(T, 0.5, 0.5, 0.5, 0.35, 12, 8);
    function cyl(b, key, c, r, h, x, y, z, rot, low) { b.add(key, low ? cyl6 : cylG, c, x, y, z, { s: [r, h, r], r: rot }); }
    function sph(b, key, c, rx, ry, rz, x, y, z) { b.add(key, sphG, c, x, y, z, { s: [rx, ry, rz] }); }
    function rb(b, key, c, w, h, d, x, y, z, r) { b.add(key, rbox, c, x, y, z, { s: [w, h, d], r: r }); }
    function beam(b, key, c, p, q, r) { b.add(key, K.tube(T, [[p[0], p[1], p[2], r], [q[0], q[1], q[2], r]], { seg: 5, rows: 1, up: [0.3, 1, 0.2] }), c); }

    function quad(pts, uvs, n) {
      var g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute([].concat.apply([], pts), 3));
      g.setAttribute('normal', new T.Float32BufferAttribute([].concat(n, n, n, n), 3));
      g.setAttribute('uv', new T.Float32BufferAttribute(uvs || [0, 0, 1, 0, 1, 1, 0, 1], 2));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      return g;
    }
    function tri(p, q, s, uvs) {
      var g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute([].concat(p, q, s), 3));
      g.setAttribute('uv', new T.Float32BufferAttribute(uvs || [0, 0, 1, 0, 0.5, 1], 2));
      g.computeVertexNormals();
      return g;
    }
    function grad(c0, c1, y0, y1) {
      var a = new T.Color(c0), z = new T.Color(c1);
      return function (x, y, zz, nx, ny, nz, out) { out.copy(a).lerp(z, K.clamp((y - y0) / (y1 - y0), 0, 1)); };
    }

    // ---- templates ----
    function bake(fn) { var b = K.batch(T); fn(b); return b.build(); }
    function stamp(b, tpl, x, y, z, o, tint) {
      for (var k in tpl) b.add(k, tpl[k], (tint && tint[k]) || 0xffffff, x, y, z, o);
    }

    function foliage(b, r, blobs, cards, lo, hi) {
      var cy = 0, cx = 0, cz = 0;
      blobs.forEach(function (q) { cx += q[0]; cy += q[1]; cz += q[2]; });
      cx /= blobs.length; cy /= blobs.length; cz /= blobs.length;
      var span = 0;
      blobs.forEach(function (q) { span = Math.max(span, Math.abs(q[1] - cy) + q[3]); });
      function col(x, y, z) {
        var t = K.clamp(0.5 + (y - cy) / (span * 1.5), 0, 1);
        return tmpC.setHex(lo).lerp(tmpD.setHex(hi), t);
      }
      blobs.forEach(function (q, bi) {
        var core = K.grid(T, 8, 6, function (u, v) {
          var a = u * TAU, p = (v - 0.5) * Math.PI, n = 1 + 0.12 * Math.sin(a * 3 + bi) * Math.cos(p * 4 + bi * 2);
          return [q[0] + Math.cos(a) * Math.cos(p) * q[3] * 0.72 * n, q[1] + Math.sin(p) * q[3] * 0.62 * n, q[2] - Math.sin(a) * Math.cos(p) * q[3] * 0.72 * n, u * 3, v * 2];
        });
        b.add('core', core, function (x, y, z, nx, ny, nz, out) { out.copy(col(x, y, z)).multiplyScalar(0.78 + 0.15 * ny); });
        for (var i = 0; i < cards; i++) {
          var a = r() * TAU, e = Math.asin(r() * 1.7 - 0.7);
          var d = new T.Vector3(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e));
          var c = new T.Vector3(q[0] + d.x * q[3] * 0.85, q[1] + d.y * q[3] * 0.72, q[2] + d.z * q[3] * 0.85);
          var fn = d.clone().add(new T.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(1.3)).normalize();
          var t1 = new T.Vector3().crossVectors(fn, new T.Vector3(0.1, 1, 0.05)).normalize(), t2 = new T.Vector3().crossVectors(fn, t1);
          var s = q[3] * (0.7 + r() * 0.3);
          var pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(function (o) { return [c.x + (t1.x * o[0] + t2.x * o[1]) * s, c.y + (t1.y * o[0] + t2.y * o[1]) * s, c.z + (t1.z * o[0] + t2.z * o[1]) * s]; });
          var nrm = new T.Vector3(c.x - cx, (c.y - cy) * 1.3 + 0.4, c.z - cz).normalize();
          var jit = (0.85 + r() * 0.25) * (0.8 + 0.3 * (d.y * 0.5 + 0.5));
          nrm.lerp(d, 0.35).normalize();
          b.add('leaf', quad(pts, null, [nrm.x, nrm.y, nrm.z]), function (x, y, z, nx, ny, nz, out) { out.copy(col(x, y, z)).multiplyScalar(jit); });
        }
      });
    }

    function oak(seed, lo, hi) {
      return bake(function (b) {
        var r = K.rng(seed), bark = grad(0x4a3628, 0x7a5c44, 0, 3);
        b.add('bark', K.tube(T, [[0, -0.4, 0, 0.42], [0, 0.3, 0, 0.28], [0.08, 1.6, 0, 0.22], [-0.05, 3.0, 0.05, 0.18], [0, 4.2, 0, 0.1]], { seg: 9, rows: 8, up: [0, 0, 1] }), bark);
        var blobs = [[0, 5.2, 0, 1.9], [0.7, 6.0, 0.3, 1.2], [-0.6, 5.8, -0.5, 1.2]];
        for (var i = 0; i < 6; i++) {
          var a = i / 6 * TAU + r() * 0.6, d = 1.5 + r() * 0.6, y = 3.9 + r() * 1.0;
          var x = Math.cos(a) * d, z = Math.sin(a) * d;
          b.add('bark', K.tube(T, [[0, 2.4 + r() * 0.5, 0, 0.15], [x * 0.5, 3.3, z * 0.5, 0.1], [x, y, z, 0.04]], { seg: 5, rows: 4, up: [0, 1, 0] }), bark);
          blobs.push([x, y + 0.2, z, 1.3 + r() * 0.4]);
        }
        foliage(b, r, blobs, 11, lo, hi);
      });
    }

    function pine(seed) {
      return bake(function (b) {
        var r = K.rng(seed);
        b.add('bark', K.tube(T, [[0, -0.4, 0, 0.4], [0, 0.4, 0, 0.28], [0, 3, 0, 0.2], [0, 6, 0, 0.06]], { seg: 8, rows: 5 }), grad(0x4a3428, 0x6e5040, 0, 3));
        var tiers = 6;
        for (var i = 0; i < tiers; i++) {
          var t = i / tiers, y0 = 2.3 + i * 0.85, R = 1.9 * (1 - t * 0.8), H = 1.7 - t * 0.4, ph = r() * 6;
          var g = K.grid(T, 20, 4, function (u, v) {
            var a = u * TAU, jag = 1 + 0.16 * Math.sin(a * 7 + ph) * (1 - v);
            var rad = R * Math.pow(1 - v, 1.1) * jag;
            return [Math.cos(a) * rad, y0 + v * H - 0.25 * (1 - v) * (jag - 0.9) * 3, -Math.sin(a) * rad, u * 4, v];
          });
          b.add('core', g, grad(0x24402e, 0x5a8a4a, y0 - 0.3, y0 + H * 1.1));
          b.add('core', K.grid(T, 10, 1, function (u, v) { var a = u * TAU; return [Math.cos(a) * R * 0.85 * v, y0 + 0.3 * (1 - v), -Math.sin(a) * R * 0.85 * v]; }), 0x1c3024);
        }
      });
    }

    function bush(seed, lo, hi) {
      return bake(function (b) { foliage(b, K.rng(seed), [[0, 0.55, 0, 0.75], [0.6, 0.4, 0.2, 0.55], [-0.5, 0.4, -0.2, 0.55]], 8, lo, hi); });
    }

    function rockT(seed) {
      return bake(function (b) {
        var g = K.grid(T, 12, 8, function (u, v) {
          var a = u * TAU, p = (v - 0.5) * Math.PI;
          var n = 1 + 0.14 * Math.sin(a * 2 + seed) + 0.08 * Math.sin(a * 5 + p * 3 + seed * 2) + 0.06 * Math.cos(p * 5 + a * 3);
          return [Math.cos(a) * K.spow(Math.cos(p), 0.8) * 0.8 * n, 0.3 + Math.sin(p) * 0.62 * n, -Math.sin(a) * K.spow(Math.cos(p), 0.8) * 0.72 * n];
        });
        b.add('flat', g, function (x, y, z, nx, ny, nz, out) {
          out.setHex(0x6e6a66).lerp(tmpD.setHex(0xa8a298), K.clamp(y + 0.2, 0, 1));
          if (ny > 0.75) out.lerp(tmpD.setHex(0x6a8040), 0.55);
        });
      });
    }

    var tuft = bake(function (b) {
      for (var i = 0; i < 3; i++) {
        var a = i / 3 * Math.PI, x = Math.cos(a) * 0.35, z = Math.sin(a) * 0.35;
        b.add('tuft', quad([[-x, -0.05, -z], [x, -0.05, -z], [x, 0.42, z], [-x, 0.42, -z]], null, [0, 1, 0]), grad(0x6a8a40, 0xb0c870, 0, 0.6));
      }
    });
    var flowers = bake(function (b) {
      var r = K.rng(4);
      for (var i = 0; i < 6; i++) b.add('flat', sphL, i % 2 ? 0xf4e8a0 : 0xf0f0f0, (r() - 0.5) * 1.2, 0.25 + r() * 0.15, (r() - 0.5) * 1.2, { s: [0.07, 0.04, 0.07] });
    });

    var OAKS = [oak(1, 0x24481e, 0x94bc4c), oak(2, 0x2c4c22, 0xaec050), oak(3, 0x20422a, 0x7cb054)];
    var AUTUMN = [oak(4, 0x5a3020, 0xc8783a), oak(5, 0x4a3a24, 0xa89048)];
    var PINES = [pine(1), pine(2)];
    var BUSHES = [bush(7, 0x2c4a24, 0x7aa048), bush(8, 0x34502a, 0x90a850)];
    var ROCKS = [rockT(1), rockT(2), rockT(3)];

    // ---- cars ----
    function carT(paint, kind) {
      return bake(function (b) {
        var len = kind ? 2.3 : 2.15;
        var dusty = grad(new T.Color(paint).lerp(new T.Color(0x6a5040), 0.6), paint, 0.35, 1.0);
        b.add('gloss', K.profile(T, [[-len, 0.35], [-len, 0.75], [-len + 0.15, 0.92], [-1.0, 1.0], [1.3, 1.0], [len, 0.95], [len, 0.35]], 1.85, 0.1), dusty);
        var cab = kind ? [[-1.05, 0.98], [-0.45, 1.6], [1.9, 1.6], [2.15, 0.98]] : [[-1.05, 0.98], [-0.4, 1.5], [0.8, 1.5], [1.45, 0.98]];
        b.add('gloss', K.profile(T, cab, 1.6, 0.06), 0x2a3440);
        var r0 = cab[1][0], r1 = cab[2][0], ry = cab[1][1];
        rb(b, 'gloss', paint, 1.62, 0.12, r1 - r0 + 0.15, 0, ry + 0.05, (r0 + r1) / 2);
        [-1, 1].forEach(function (s) {
          beam(b, 'gloss', paint, [s * 0.8, 1.0, cab[0][0]], [s * 0.78, ry + 0.03, r0], 0.05);
          beam(b, 'gloss', paint, [s * 0.8, 1.0, cab[3][0]], [s * 0.78, ry + 0.03, r1], 0.07);
          box(b, 'gloss', paint, 0.06, 0.55, 0.1, s * 0.8, 1.25, 0.25);
          rb(b, 'gloss', paint, 0.2, 0.12, 0.14, s * 1.02, 1.08, -0.85);
          box(b, 'flat', 0x222222, 0.02, 0.04, 0.18, s * 0.93, 0.85, 0.05);
          box(b, 'flat', 0x1a1a1a, 0.02, 0.5, 0.02, s * 0.93, 0.68, 0.25);
          [-1.35, 1.35].forEach(function (z) {
            cyl(b, 'flat', 0x1c1c1e, 0.36, 0.28, s * 0.84, 0.36, z, [0, 0, Math.PI / 2]);
            cyl(b, 'gloss', 0xb0b4b8, 0.21, 0.3, s * 0.84, 0.36, z, [0, 0, Math.PI / 2]);
          });
          rb(b, 'gloss', 0xd8d0b8, 0.4, 0.14, 0.08, s * 0.6, 0.72, -len - 0.1);
          rb(b, 'glow', 0xc02820, 0.42, 0.14, 0.08, s * 0.6, 0.8, len + 0.1);
        });
        rb(b, 'flat', 0x2a2a2c, 1.95, 0.2, 0.3, 0, 0.4, -len - 0.02);
        rb(b, 'flat', 0x2a2a2c, 1.95, 0.2, 0.3, 0, 0.4, len + 0.02);
        box(b, 'flat', 0x1a1a1a, 0.7, 0.14, 0.05, 0, 0.7, -len - 0.1);
        box(b, 'flat', 0xe8e4d8, 0.4, 0.16, 0.04, 0, 0.66, len + 0.11);
      });
    }
    function vanT(paint) {
      return bake(function (b) {
        b.add('gloss', K.profile(T, [[-2.5, 0.4], [-2.5, 1.0], [-2.1, 1.2], [-1.6, 2.2], [2.5, 2.25], [2.5, 0.4]], 2.0, 0.1), grad(0x6a5a4a, paint, 0.4, 1.3));
        box(b, 'gloss', 0x2a3440, 1.7, 0.75, 0.08, 0, 1.7, -1.95, [0.46, 0, 0]);
        [-1, 1].forEach(function (s) {
          box(b, 'gloss', 0x2a3440, 0.04, 0.6, 0.8, s * 1.01, 1.7, -1.2);
          box(b, 'flat', 0x8a3a2a, 0.04, 0.25, 3.0, s * 1.01, 1.3, 0.8);
          [-1.6, 1.6].forEach(function (z) {
            cyl(b, 'flat', 0x1c1c1e, 0.4, 0.3, s * 0.92, 0.4, z, [0, 0, Math.PI / 2]);
            cyl(b, 'gloss', 0xa0a4a8, 0.22, 0.32, s * 0.92, 0.4, z, [0, 0, Math.PI / 2]);
          });
          rb(b, 'gloss', 0xd8d0b8, 0.4, 0.18, 0.08, s * 0.65, 0.85, -2.6);
          rb(b, 'glow', 0xc02820, 0.18, 0.4, 0.08, s * 0.85, 1.0, 2.6);
        });
        rb(b, 'flat', 0x2a2a2c, 2.1, 0.22, 0.3, 0, 0.45, -2.55);
        rb(b, 'flat', 0x2a2a2c, 2.1, 0.22, 0.3, 0, 0.45, 2.55);
        box(b, 'flat', 0x1a1a1a, 0.03, 1.6, 0.04, 0, 1.35, 2.61);
      });
    }
    var CARS = [carT(0x8a2a26, 0), carT(0x2e4a6e, 1), carT(0xb8b4aa, 0), carT(0x3a4a3a, 0), carT(0x6a6e74, 1), carT(0xa88a40, 0), vanT(0xc8c4b8), vanT(0x5a6a7a)];

    // ---- buildings ----
    var worn = 0;
    function windowAt(b, x, y, z, w, h, ry, lit, shutter) {
      b.push(x, y, z, { r: [0, ry, 0] });
      var pick = worn ? ((x * 7.3 + y * 3.1 + z * 5.7 + worn * 91) % 1 + 1) % 1 : 1;
      if (pick < 0.3) {
        for (var n = 0; n < 4; n++) box(b, 'wood', n % 2 ? 0x9a7a58 : 0x86684a, w + 0.4, 0.22, 0.05, 0, -h * 0.38 + n * h * 0.26, 0.18, [0, 0, (n % 2 ? 0.12 : -0.1) * (1 + pick)]);
      } else if (pick < 0.45) {
        box(b, 'flat', 0x14100e, w, h, 0.03, 0, 0, 0.105);
      }
      box(b, 'flat', 0xeee8dc, w + 0.2, h + 0.2, 0.1, 0, 0, 0.03);
      box(b, lit ? 'glow' : 'gloss', lit ? 0xe8b870 : 0x34485a, w, h, 0.06, 0, 0, 0.07);
      if (!lit) box(b, 'gloss', 0x5a7488, w * 0.9, h * 0.35, 0.02, 0, h * 0.25, 0.1);
      box(b, 'flat', 0xeee8dc, 0.06, h, 0.06, 0, 0, 0.11);
      box(b, 'flat', 0xeee8dc, w, 0.06, 0.06, 0, 0.05, 0.11);
      box(b, 'flat', 0xd8d0c0, w + 0.35, 0.08, 0.22, 0, -h / 2 - 0.12, 0.1);
      if (shutter) [-1, 1].forEach(function (s) { box(b, 'siding', shutter, 0.38, h + 0.15, 0.06, s * (w / 2 + 0.32), 0, 0.04); });
      b.pop();
    }
    function doorAt(b, x, z, c, open) {
      box(b, 'flat', 0xeee8dc, 1.35, 2.3, 0.1, x, 1.15, z + 0.03);
      box(b, open ? 'flat' : 'wood', open ? 0x120e0c : c, 1.1, 2.15, 0.08, x, 1.08, z + 0.07);
      if (!open) {
        box(b, 'gloss', 0x34485a, 0.6, 0.5, 0.04, x, 1.65, z + 0.12);
        sph(b, 'gloss', 0xd0b060, 0.05, 0.05, 0.05, x + 0.4, 1.0, z + 0.14);
      }
    }
    // Gable roof with the ridge along x.
    function gable(b, w, d, y, rise, wallKey, wallC, roofC, over) {
      over = over == null ? 0.45 : over;
      var hw = w / 2, hd = d / 2, ang = Math.atan2(rise, hd), slope = Math.sqrt(hd * hd + rise * rise) + over;
      [-1, 1].forEach(function (s) {
        var cz = s * Math.cos(ang) * slope / 2, cy = y + rise - Math.sin(ang) * slope / 2 + 0.08;
        box(b, 'roof', roofC, w + over * 2, 0.16, slope, 0, cy, cz, [s * ang, 0, 0]);
        box(b, 'flat', 0xe8e0d0, w + over * 2, 0.18, 0.08, 0, y + rise - Math.sin(ang) * slope + 0.02, s * Math.cos(ang) * slope);
        var t = TILE[wallKey] || 2;
        var p = [s * hw, y, s * hd], q = [s * hw, y, -s * hd], top = [s * hw, y + rise, 0];
        b.add(wallKey, tri(p, q, top, [0, 0, d / t, 0, hd / t, rise / t]), wallC);
      });
      box(b, 'flat', 0x3a3434, w + over * 2 + 0.05, 0.14, 0.3, 0, y + rise + 0.16, 0);
    }
    function walls(b, key, c, w, h, d) {
      var dirty = new T.Color(c).lerp(new T.Color(0x5a4a40), worn ? 0.45 : 0.15);
      box(b, key, grad(dirty, c, -h / 2, h * 0.2), w, h, d, 0, h / 2, 0);
      box(b, 'brick', 0x9a948c, w + 0.2, 3.4, d + 0.2, 0, -1.3, 0);
      [-1, 1].forEach(function (i) { [-1, 1].forEach(function (j) { box(b, 'flat', 0xeee8dc, 0.18, h, 0.18, i * w / 2, h / 2, j * d / 2); }); });
    }

    var WALLS = [0xd8c8a8, 0x9ab4c0, 0xc8b088, 0xa8b898, 0xc89a88, 0xe0dcd0];
    var ROOFS = [0x6a5a58, 0x8a4a3a, 0x4e5660, 0x5e6a50];
    var DOORS = [0x8a2e2a, 0x2e4a6a, 0x3a5a40, 0x6a4a30];

    function house(b, w, d, h, rise, v, open, porch) {
      var wc = WALLS[Math.floor(v * 97) % WALLS.length], rc = ROOFS[Math.floor(v * 57) % ROOFS.length], dc = DOORS[Math.floor(v * 31) % DOORS.length];
      var brick = v > 0.75, key = brick ? 'brick' : 'siding', c = brick ? 0xc07a60 : wc;
      walls(b, key, c, w, h, d);
      gable(b, w, d, h, rise, key, c, rc);
      doorAt(b, 0, d / 2, dc, open);
      var lit = v > 0.4 && v < 0.6;
      [-1, 1].forEach(function (s) {
        windowAt(b, s * w * 0.3, 1.75, d / 2, 1.0, 1.2, 0, lit && s > 0, w > 6.5 ? dc : 0);
        windowAt(b, s * w * 0.25, 1.75, -d / 2, 1.0, 1.2, Math.PI, false, 0);
        windowAt(b, s * w / 2, 1.75, 0, 1.1, 1.2, s * Math.PI / 2, false, dc);
        if (h > 4.5) {
          windowAt(b, s * w * 0.28, 4.4, d / 2, 1.0, 1.1, 0, false, dc);
          windowAt(b, s * w * 0.28, 4.4, -d / 2, 1.0, 1.1, Math.PI, lit, 0);
        }
      });
      if (h > 4.5) { windowAt(b, 0, 4.4, d / 2, 0.8, 1.1, 0, false, 0); box(b, 'flat', 0xeee8dc, w + 0.1, 0.15, d + 0.1, 0, 3.0, 0); }
      box(b, 'brick', 0xb06a50, 0.8, rise + 1.6, 0.8, w * 0.28, h + rise / 2 + 0.3, -d * 0.2);
      box(b, 'flat', 0x55504c, 0.95, 0.15, 0.95, w * 0.28, h + rise + 1.15, -d * 0.2);
      if (porch) {
        var pw = Math.min(w - 0.6, 4.4);
        box(b, 'wood', 0x9a8068, pw, 0.3, 1.6, 0, 0.1, d / 2 + 0.8);
        box(b, 'flat', 0xa8a298, 1.6, 0.15, 0.4, 0, 0.0, d / 2 + 1.8);
        [-1, 1].forEach(function (s) {
          box(b, 'flat', 0xeee8dc, 0.16, 2.6, 0.16, s * (pw / 2 - 0.15), 1.4, d / 2 + 1.45);
          box(b, 'flat', 0xeee8dc, pw / 2 - 0.9, 0.08, 0.08, s * (pw / 4 + 0.35), 1.0, d / 2 + 1.45);
          for (var i = 0; i < 4; i++) box(b, 'flat', 0xeee8dc, 0.05, 0.8, 0.05, s * (0.95 + i * (pw / 2 - 1.2) / 4), 0.6, d / 2 + 1.45);
        });
        box(b, 'roof', rc, pw + 0.4, 0.14, 2.0, 0, 2.85, d / 2 + 0.9, [0.22, 0, 0]);
        sph(b, 'glow', 0xffd890, 0.1, 0.13, 0.1, 0.95, 2.1, d / 2 + 0.15);
      } else {
        box(b, 'wood', 0x9a8068, 1.8, 0.2, 0.9, 0, 0.05, d / 2 + 0.45);
        box(b, 'roof', rc, 1.9, 0.12, 0.9, 0, 2.6, d / 2 + 0.4, [0.3, 0, 0]);
      }
    }

    // Flat-roofed brick block with a shop front, awning and rooftop clutter.
    function shop(b, w, d, floors, v) {
      var h = 3.6 + floors * 3, c = [0xb87a62, 0xa89888, 0x8a7a78, 0xc0a080][Math.floor(v * 40) % 4];
      var acc = [0x7a2e2a, 0x2e5a4a, 0x2e4a6a, 0x8a6a2a][Math.floor(v * 77) % 4];
      walls(b, 'brick', c, w, h, d);
      box(b, 'flat', 0x8a847c, w + 0.5, 0.4, d + 0.5, 0, h + 0.1, 0);
      box(b, 'flat', 0x3a3838, w - 0.3, 0.1, d - 0.3, 0, h + 0.32, 0);
      box(b, 'flat', 0x9a948a, w + 0.2, 0.25, d + 0.2, 0, 3.6, 0);
      box(b, 'flat', 0x2a2a2c, w - 0.8, 2.6, 0.1, 0, 1.4, d / 2 + 0.03);
      var shut = v > 0.5;
      box(b, shut ? 'siding' : 'gloss', shut ? 0x8a8c8e : 0x2c3a46, w * 0.55, 2.1, 0.08, -w * 0.14, 1.5, d / 2 + 0.08);
      doorAt(b, w * 0.3, d / 2 + 0.05, acc, false);
      box(b, 'flat', acc, w - 0.6, 0.7, 0.2, 0, 3.1, d / 2 + 0.12);
      for (var i = 0; i < 7; i++) if ((i * 7 + Math.floor(v * 10)) % 4) box(b, i % 3 ? 'flat' : 'glow', 0xe8d8b0, 0.35, 0.38, 0.05, -1.8 + i * 0.6, 3.1, d / 2 + 0.24);
      for (i = 0; i < 8; i++) box(b, 'flat', i % 2 ? 0xd8d0c0 : acc, (w - 1) / 8, 0.08, 1.5, -(w - 1) / 2 + (i + 0.5) * (w - 1) / 8, 2.6, d / 2 + 0.75, [0.3, 0, 0]);
      for (var f = 0; f < floors; f++) for (i = -1; i <= 1; i++) {
        windowAt(b, i * w * 0.3, 5.1 + f * 3, d / 2, 1.0, 1.4, 0, (i + f + Math.floor(v * 9)) % 5 === 0, 0);
        windowAt(b, i * w * 0.3, 5.1 + f * 3, -d / 2, 1.0, 1.4, Math.PI, false, 0);
        if (i) windowAt(b, i * w / 2, 5.1 + f * 3, 0, 1.0, 1.4, i * Math.PI / 2, false, 0);
      }
      box(b, 'flat', 0x8a8e90, 1.5, 0.8, 1.2, w * 0.2, h + 0.75, -1);
      cyl(b, 'flat', 0x333333, 0.4, 0.1, w * 0.2, h + 1.18, -1);
      if (v > 0.6) {
        for (i = 0; i < 4; i++) box(b, 'flat', 0x3a3430, 0.12, 1.4, 0.12, -w * 0.22 + (i < 2 ? -0.6 : 0.6), h + 1, i % 2 ? -0.6 : 0.6);
        cyl(b, 'wood', 0x8a6a50, 1.1, 1.8, -w * 0.22, h + 2.6, 0);
        b.add('flat', coneG, 0x4a4440, -w * 0.22, h + 3.9, 0, { s: [1.25, 0.8, 1.25] });
      } else cyl(b, 'gloss', 0x555555, 0.04, 3, -w * 0.3, h + 1.8, 1, null, true);
    }

    var trash = bake(function (b) {
      [[0, 0, 0.38], [0.55, 0.2, 0.32], [0.2, 0.55, 0.28], [0.25, 0.2, 0.25]].forEach(function (q, i) {
        b.add('gloss', sphL, i % 2 ? 0x2a3034 : 0x1e2422, q[0], q[2] * 0.8 + (i === 3 ? 0.4 : 0), q[1], { s: [q[2], q[2] * 0.95, q[2] * 0.9] });
        b.add('flat', coneG, 0x222222, q[0], q[2] * 1.8 + (i === 3 ? 0.4 : 0), q[1], { s: [0.08, 0.15, 0.08] });
      });
    });
    var bin = bake(function (b) {
      rb(b, 'flat', 0x3a5a48, 0.6, 1.0, 0.7, 0, 0.5, 0);
      box(b, 'flat', 0x2a3a30, 0.66, 0.08, 0.78, 0, 1.03, 0);
      cyl(b, 'flat', 0x1a1a1a, 0.12, 0.66, 0, 0.12, -0.3, [0, 0, Math.PI / 2], true);
    });
    var rubble = bake(function (b) {
      var r = K.rng(51);
      for (var i = 0; i < 9; i++) { var s = 0.15 + r() * 0.3; box(b, 'flat', i % 3 ? 0x8a847c : 0x8a5040, s * 1.3, s * 0.7, s, (r() - 0.5) * 1.8, s * 0.25, (r() - 0.5) * 1.4, [r(), r() * 3, r()]); }
      box(b, 'wood', 0x8a6a4a, 1.8, 0.06, 0.2, 0, 0.25, 0, [0, 0.5, 0.2]);
    });
    var litter = bake(function (b) {
      var r = K.rng(52);
      for (var i = 0; i < 6; i++) box(b, 'flat', [0xc8c0b0, 0x8a6a4a, 0x7a4a30][i % 3], 0.25, 0.02, 0.18, (r() - 0.5) * 2.5, 0.09, (r() - 0.5) * 2.5, [0.1, r() * 3, 0.1]);
    });
    var tire = bake(function (b) {
      var g = new T.TorusGeometry(0.3, 0.13, 6, 12); g.rotateX(Math.PI / 2);
      b.add('flat', g, 0x222224, 0, 0.13, 0); b.add('flat', g, 0x2a2a2c, 0.05, 0.38, 0.03);
    });
    var mailbox = bake(function (b) {
      box(b, 'wood', 0x6a5040, 0.1, 1.1, 0.1, 0, 0.55, 0);
      rb(b, 'gloss', 0x3a4a6a, 0.25, 0.25, 0.5, 0, 1.2, 0);
      box(b, 'flat', 0xc03020, 0.03, 0.2, 0.05, 0.14, 1.35, 0);
    });
    var CLUTTER = [trash, bin, rubble, trash, tire];

    function fence(b, x0, z0, x1, z1, y, c) {
      var len = Math.hypot(x1 - x0, z1 - z0), n = Math.floor(len / 0.4);
      b.push((x0 + x1) / 2, y, (z0 + z1) / 2, { r: [0, -Math.atan2(z1 - z0, x1 - x0), 0] });
      for (var i = 0; i <= n; i++) {
        var x = -len / 2 + i * len / n;
        box(b, 'flat', c, 0.14, 1.0, 0.04, x, 0.45, 0);
        box(b, 'flat', c, 0.1, 0.1, 0.04, x, 0.95, 0, [0, 0, Math.PI / 4]);
      }
      box(b, 'flat', c, len, 0.08, 0.05, 0, 0.3, -0.04);
      box(b, 'flat', c, len, 0.08, 0.05, 0, 0.75, -0.04);
      b.pop();
    }

    function crate(b, x, y, z, w, h, d, ry, c) {
      b.push(x, y, z, { r: [0, ry || 0, 0] });
      c = c || 0xb08a5a;
      box(b, 'wood', c, w, h, d, 0, h / 2, 0);
      var e = 0.07, dk = 0x7a5a3a;
      [-1, 1].forEach(function (i) {
        [-1, 1].forEach(function (j) {
          box(b, 'flat', dk, e, h + 0.02, e, i * w / 2, h / 2, j * d / 2);
          box(b, 'flat', dk, w + 0.04, e, e, 0, j > 0 ? h : 0.03, i * d / 2);
          box(b, 'flat', dk, e, e, d + 0.04, i * w / 2, j > 0 ? h : 0.03, 0);
        });
      });
      b.pop();
    }
    function barrel(b, x, y, z, c) {
      cyl(b, 'gloss', c, 0.32, 0.95, x, y + 0.475, z);
      [0.3, 0.65].forEach(function (h) { cyl(b, 'flat', 0x333333, 0.335, 0.05, x, y + h, z); });
      cyl(b, 'flat', 0x444444, 0.28, 0.02, x, y + 0.96, z);
    }
    function sandbags(b, x, y, z, n, ry) {
      b.push(x, y, z, { r: [0, ry, 0] });
      for (var row = 0; row < 3; row++) for (var i = 0; i < n - row; i++) rb(b, 'flat', (i + row) % 2 ? 0xb0a080 : 0xa09070, 0.75, 0.3, 0.45, (i - (n - row - 1) / 2) * 0.68, 0.14 + row * 0.26, 0, [0, (i % 2 - 0.5) * 0.15, 0]);
      b.pop();
    }

    function poi(b, p, d) {
      var y = groundY(p.x, p.z), v = (A.rng.hashSeed(p.id) % 1000) / 1000;
      worn = v + 0.01;
      b.push(p.x, y, p.z, { r: [0, p.rot, 0] });
      if (p.kind === 'shack') {
        house(b, d.w, d.d, 2.8, Math.max(1.2, d.h - 2.8), v, p.looted, false);
        stamp(b, BUSHES[0], -d.w / 2 + 0.6, 0, d.d / 2 + 0.7, { s: 0.8 });
        stamp(b, BUSHES[1], d.w / 2 - 0.6, 0, d.d / 2 + 0.7, { s: 0.8 });
      } else if (p.kind === 'depot') {
        walls(b, 'brick', 0xc08068, d.w, d.h, d.d);
        box(b, 'flat', 0x6a6460, d.w + 0.4, 0.35, d.d + 0.4, 0, d.h, 0);
        box(b, 'flat', 0x3a3a3c, d.w - 0.2, 0.1, d.d - 0.2, 0, d.h + 0.2, 0);
        box(b, 'siding', p.looted ? 0x2a2420 : 0x9aa0a4, 2.6, 2.8, 0.12, -1.0, 1.4, d.d / 2 + 0.04);
        box(b, 'flat', 0x3a3e42, 2.9, 0.2, 0.2, -1.0, 2.9, d.d / 2 + 0.08);
        doorAt(b, 1.7, d.d / 2, 0x3a4a5a, p.looted);
        box(b, 'flat', 0x2e5a4a, 4.2, 0.8, 0.15, 0, 3.7, d.d / 2 + 0.1);
        for (var i = 0; i < 6; i++) box(b, 'glow', 0xf0d8a0, 0.4, 0.4, 0.05, -1.5 + i * 0.6, 3.7, d.d / 2 + 0.19);
        box(b, 'flat', 0x8a8e90, 1.4, 0.7, 1.1, 1.2, d.h + 0.55, -0.8);
        cyl(b, 'flat', 0x333333, 0.4, 0.1, 1.2, d.h + 0.92, -0.8);
        [-1, 1].forEach(function (s) { windowAt(b, s * d.w / 2, 2.4, 0, 1.6, 1.0, s * Math.PI / 2, false, 0); });
        barrel(b, -d.w / 2 - 0.5, 0, d.d / 2 - 0.5, 0x3a6a8a);
        barrel(b, -d.w / 2 - 0.6, 0, d.d / 2 - 1.3, 0x8a3a2a);
      } else {
        house(b, d.w, d.d, 2.8, 0.6, v, p.looted, false);
        var px = d.w / 2 - 0.4, pz = d.d / 2 - 0.4;
        for (var k = 0; k < 4; k++) box(b, 'wood', 0x8a6a4a, 0.3, 4.6, 0.3, k < 2 ? -px : px, 5, k % 2 ? -pz : pz);
        [-1, 1].forEach(function (s) {
          beam(b, 'wood', 0x7a5a3a, [-px, 3.6, s * pz], [px, 6.8, s * pz], 0.08);
          beam(b, 'wood', 0x7a5a3a, [px, 3.6, s * pz], [-px, 6.8, s * pz], 0.08);
          box(b, 'wood', 0x8a6a4a, d.w + 0.4, 0.1, 0.1, 0, 8.1, s * (d.d / 2 + 0.15));
          box(b, 'wood', 0x8a6a4a, 0.1, 0.1, d.d + 0.4, s * (d.w / 2 + 0.15), 8.1, 0);
          for (var j = 0; j < 2; j++) box(b, 'wood', 0x8a6a4a, 0.18, 2.4, 0.18, s * px, 8.3, j ? pz : -pz);
        });
        box(b, 'wood', 0x9a7a5a, d.w + 0.5, 0.25, d.d + 0.5, 0, 7.1, 0);
        gable(b, d.w - 0.6, d.d - 0.6, 9.4, 1.2, 'wood', 0x8a6a4a, 0x6a4a3a);
        sph(b, 'glow', 0xffd890, 0.18, 0.22, 0.18, 0, 9.0, 0);
      }
      worn = 0;
      b.pop();
    }

    function nest(b, n) {
      var s = n.tier === 2 ? 1.4 : 1, r = K.rng(A.rng.hashSeed(n.id));
      var base = n.cured ? 0x4a8a6a : 0x4a2448, tip = n.cured ? 0x9ae8b8 : 0xa04a90, gl = n.cured ? 0x9affc8 : 0xe070ff;
      b.push(n.x, groundY(n.x, n.z), n.z, { s: s });
      b.add('gloss', K.loft(T, [[-0.3, 1.3], [0.2, 1.15], [0.7, 0.85], [1.1, 0.5], [1.3, 0]], { seg: 16, rows: 10, mod: function (a, v) { return 1 + 0.12 * Math.sin(a * 5 + v * 6); } }), grad(base, tip, 0, 1.4));
      for (var i = 0; i < 7; i++) {
        var a = i / 7 * TAU + r(), ca = Math.cos(a), sa = Math.sin(a), h = 1.2 + r() * 1.1;
        b.add('gloss', K.tube(T, [[ca * 0.6, 0.3, sa * 0.6, 0.22], [ca * 1.1, h * 0.5, sa * 1.1, 0.15], [ca * 0.9, h, sa * 0.9, 0.07], [ca * 0.6, h + 0.2, sa * 0.6, 0.01]], { seg: 6, rows: 8 }), grad(base, tip, 0, h));
        b.add('glow', sphL, gl, ca * 0.95, 0.4 + r() * 0.5, sa * 0.95, { s: 0.1 + r() * 0.08 });
        b.add('flat', K.tube(T, [[ca, 0.1, sa, 0.15], [ca * 1.8, 0.05, sa * 1.8 + 0.3, 0.08], [ca * 2.6, -0.05, sa * 2.6, 0.01]], { seg: 5, rows: 4, up: [0, 1, 0] }), base);
      }
      b.add('glow', sphG, gl, 0, 1.3, 0, { s: 0.22 });
      b.pop();
    }

    function loot(b, l) {
      var y = groundY(l.x, l.z), ry = (A.rng.hashSeed(l.id) % 100) / 16;
      b.push(l.x, y, l.z, { r: [0, ry, 0] });
      crate(b, 0, 0, 0, 0.8, 0.45, 0.58, 0, 0x9a6a3a);
      box(b, 'wood', 0xd0a860, 0.88, 0.12, 0.66, 0, 0.5, 0);
      box(b, 'flat', 0x3a3028, 0.1, 0.58, 0.68, 0, 0.28, 0);
      box(b, 'glow', l.table === 'rare' ? 0x70d0ff : 0xffd060, 0.14, 0.12, 0.72, 0, 0.4, 0);
      b.pop();
    }

    // ---- ground decals ----
    // A grid draped on the terrain.
    function drape(b, key, x0, z0, x1, z1, lift, uvf, c) {
      // Split on the same 3 m lines as the terrain mesh so both surfaces share triangles.
      function cuts(a, c) { var o = [a]; for (var q = Math.floor(a / 3 + 1e-6) * 3 + 3; q < c - 1e-6; q += 3) o.push(q); o.push(c); return o; }
      var xs = cuts(x0, x1), zs = cuts(z0, z1).reverse(), nx = xs.length - 1, nz = zs.length - 1;
      var g = K.grid(T, nx, nz, function (u, v) {
        var x = xs[Math.round(u * nx)], z = zs[Math.round(v * nz)], t = uvf(x, z);
        return [x, groundY(x, z) + lift, z, t[0], t[1]];
      }, { wrap: false });
      b.add(key, g, c || 0xffffff);
    }
    function shadow(b, x, z, rx, rz) {
      drape(b, 'shade', x - rx, z - rz, x + rx, z + rz, 0.08, function (px, pz) { return [(px - x) / rx / 2 + 0.5, (pz - z) / rz / 2 + 0.5]; });
    }

    var RW = 4.5, SW = 6.5;
    function roads(b, mx, mz, S) {
      var h = S / 2, L0 = 0.04;
      var alongZ = function (x, z) { return [(x - mx) / (RW * 2) + 0.5, z / 9]; };
      var alongX = function (x, z) { return [(z - mz) / (RW * 2) + 0.5, x / 9]; };
      var flatUV = function (x, z) { return [x / 9, z / 9]; };
      var walkUV = function (x, z) { return [x / 2, z / 2]; };
      drape(b, 'road', mx - RW, mz - h, mx + RW, mz - SW - 3, L0, alongZ);
      drape(b, 'road', mx - RW, mz + SW + 3, mx + RW, mz + h, L0, alongZ);
      drape(b, 'road', mx - h, mz - RW, mx - SW - 3, mz + RW, L0, alongX);
      drape(b, 'road', mx + SW + 3, mz - RW, mx + h, mz + RW, L0, alongX);
      drape(b, 'cross', mx - RW, mz - SW - 3, mx + RW, mz + SW + 3, L0, flatUV);
      drape(b, 'cross', mx - SW - 3, mz - RW, mx - RW, mz + RW, L0, flatUV);
      drape(b, 'cross', mx + RW, mz - RW, mx + SW + 3, mz + RW, L0, flatUV);
      var one = function () { return [0, 0]; };
      [-1, 1].forEach(function (s) {
        for (var i = -3; i <= 3; i++) {
          var o = i * 1.2, a = s * (SW + 0.3), e = s * (SW + 2.5);
          drape(b, 'paint', mx + o - 0.3, mz + Math.min(a, e), mx + o + 0.3, mz + Math.max(a, e), L0 + 0.01, one, 0xa8a49c);
          drape(b, 'paint', mx + Math.min(a, e), mz + o - 0.3, mx + Math.max(a, e), mz + o + 0.3, L0 + 0.01, one, 0xa8a49c);
        }
        [-1, 1].forEach(function (t) {
          var xa = mx + s * RW, xb = mx + s * SW, za = mz + t * RW, zb = mz + t * h, zc = mz + t * SW, xc = mx + s * h;
          drape(b, 'walk', Math.min(xa, xb), Math.min(za, zb), Math.max(xa, xb), Math.max(za, zb), L0 + 0.03, walkUV, 0xb8b0a8);
          drape(b, 'walk', Math.min(xb, xc), Math.min(za, zc), Math.max(xb, xc), Math.max(za, zc), L0 + 0.03, walkUV, 0xb8b0a8);
        });
      });
    }

    function pole(b, x, z) {
      var y = groundY(x, z);
      b.add('bark', K.tube(T, [[x, y - 0.5, z, 0.17], [x, y + 8, z, 0.12]], { seg: 7, rows: 1 }), 0x6a5444);
      box(b, 'wood', 0x6a5444, 2.4, 0.14, 0.14, x, y + 7.4, z);
      [-1, 0, 1].forEach(function (o) { cyl(b, 'gloss', 0x8aa0a0, 0.06, 0.2, x + o, y + 7.57, z, null, true); });
      return y + 7.65;
    }
    function wires(b, x0, y0, z0, x1, y1, z1) {
      [-1, 0, 1].forEach(function (o) {
        var pts = [];
        for (var i = 0; i <= 6; i++) { var t = i / 6; pts.push([x0 + (x1 - x0) * t + o, y0 + (y1 - y0) * t - Math.sin(t * Math.PI) * 0.9, z0 + (z1 - z0) * t, 0.025]); }
        b.add('flat', K.tube(T, pts, { seg: 3, rows: 8, up: [0, 1, 0] }), 0x1a1a1c);
      });
    }
    function lamp(b, x, z, dir) {
      var y = groundY(x, z);
      b.add('gloss', K.tube(T, [[x, y - 0.3, z, 0.12], [x, y + 5, z, 0.08], [x + dir * 0.5, y + 5.8, z, 0.07], [x + dir * 1.6, y + 5.9, z, 0.06]], { seg: 6, rows: 10 }), 0x3e4448);
      rb(b, 'gloss', 0x3e4448, 0.8, 0.18, 0.4, x + dir * 1.8, y + 5.9, z);
      rb(b, 'glow', 0xffe0a0, 0.6, 0.08, 0.28, x + dir * 1.8, y + 5.8, z);
    }
    function signal(b, x, z) {
      var y = groundY(x, z);
      b.add('gloss', K.tube(T, [[x, y - 0.3, z, 0.14], [x, y + 5.6, z, 0.11], [x - 1, y + 6.2, z, 0.09], [x - 6, y + 6.3, z, 0.07]], { seg: 6, rows: 10 }), 0x55585a);
      [-3, -5.5].forEach(function (o) {
        rb(b, 'flat', 0xc8a030, 0.4, 1.1, 0.35, x + o, y + 5.7, z);
        [0xff3020, 0x4a3a10, 0x103a20].forEach(function (c, i) { b.add(i ? 'flat' : 'glow', sphL, c, x + o, y + 6.05 - i * 0.35, z, { s: [0.12, 0.12, 0.22] }); });
      });
    }
    function hydrant(b, x, z) {
      var y = groundY(x, z);
      cyl(b, 'gloss', 0xb02a20, 0.14, 0.7, x, y + 0.35, z);
      sph(b, 'gloss', 0xb02a20, 0.15, 0.12, 0.15, x, y + 0.7, z);
      cyl(b, 'gloss', 0xc8c0b0, 0.07, 0.5, x, y + 0.5, z, [0, 0, Math.PI / 2], true);
    }
    function cone(b, x, z) {
      var y = groundY(x, z);
      box(b, 'flat', 0x2a2a2a, 0.45, 0.05, 0.45, x, y + 0.08, z);
      b.add('flat', coneG, 0xe8601a, x, y + 0.42, z, { s: [0.18, 0.7, 0.18] });
      cyl(b, 'flat', 0xeeeeee, 0.1, 0.1, x, y + 0.45, z);
    }
    function barrier(b, x, z, ry) {
      b.push(x, groundY(x, z), z, { r: [0, ry, 0] });
      b.add('flat', K.profile(T, [[-0.35, -0.2], [-0.35, 0.2], [-0.12, 0.45], [-0.1, 0.9], [0.1, 0.9], [0.12, 0.45], [0.35, 0.2], [0.35, -0.2]], 2.6, 0.03), 0xa8a49c);
      for (var i = 0; i < 4; i++) box(b, 'flat', i % 2 ? 0xe8e8e8 : 0xd04a20, 0.6, 0.2, 0.26, -0.95 + i * 0.63, 0.75, 0);
      b.pop();
    }
    function sign(b, x, z) {
      var y = groundY(x, z);
      cyl(b, 'gloss', 0x8a8e90, 0.04, 2.8, x, y + 1.4, z, null, true);
      cyl(b, 'flat', 0xb02020, 0.4, 0.04, x, y + 2.6, z + 0.05, [Math.PI / 2, 0, 0]);
      box(b, 'flat', 0xf0f0f0, 0.45, 0.1, 0.06, x, y + 2.6, z + 0.06);
    }

    // ---- chunk ----
    var DIMS = A.dataApi.balance().collision.poi;
    var HAVEN = A.dataApi.bal('world.havenRadius');

    function groundColor(x, z, out) {
      var n = Math.sin(x * 0.11 + Math.sin(z * 0.07) * 2) * 0.5 + Math.sin(z * 0.13 + x * 0.05) * 0.3 + Math.sin(x * 0.31 + z * 0.27) * 0.2;
      var d = Math.sqrt(x * x + z * z);
      out.setHex(0x56843a).lerp(tmpD.setHex(0x7c9a48), K.clamp(n * 0.7 + 0.5, 0, 1));
      var dry = K.sstep(HAVEN + 5, HAVEN + 45, d);
      out.lerp(tmpD.setHex(0x6a6444).lerp(tmpC.setHex(0x8a7450), K.clamp(n + 0.5, 0, 1)), dry * 0.8);
      if (d < 7) out.lerp(tmpD.setHex(0x9a8464), K.sstep(6, 3, d + n) * 0.7);
      return out;
    }

    function terrain(view) {
      var S = view.size, N = 16, x0 = view.cx * S, z0 = view.cz * S;
      var g = K.grid(T, N, N, function (u, v) { var x = x0 + u * S, z = z0 + (1 - v) * S; return [x, groundY(x, z), z, x / 6, z / 6]; }, { wrap: false });
      var P = g.attributes.position, Nn = g.attributes.normal, col = new Float32Array(P.count * 3), c = new T.Color(), n = new T.Vector3();
      for (var i = 0; i < P.count; i++) {
        var x = P.getX(i), z = P.getZ(i);
        groundColor(x, z, c); col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
        n.set(groundY(x - 3, z) - groundY(x + 3, z), 6, groundY(x, z - 3) - groundY(x, z + 3)).normalize();
        Nn.setXYZ(i, n.x, n.y, n.z);
      }
      g.setAttribute('color', new T.BufferAttribute(col, 3));
      var m = new T.Mesh(g, groundMat);
      m.receiveShadow = true; m.userData.ownGeo = true;
      return m;
    }
    var groundMat = lam({ map: L.grassTex(T) });

    function chunk(key, view) {
      var g = new T.Group(), b = K.batch(T), S = view.size;
      var mx = view.cx * S + S / 2, mz = view.cz * S + S / 2;
      var r = K.rng(A.rng.hashSeed('dress' + key));
      g.add(terrain(view));
      var blockers = [];
      view.trees.forEach(function (t) { blockers.push([t.x, t.z, 0.8]); });
      view.rocks.forEach(function (t) { blockers.push([t.x, t.z, t.s]); });
      view.nests.forEach(function (t) { blockers.push([t.x, t.z, 3]); });
      view.pois.forEach(function (t) { blockers.push([t.x, t.z, 5]); });
      function clear(x, z, rad) {
        if (Math.hypot(x, z) < HAVEN + 6 + rad) return false;
        for (var i = 0; i < blockers.length; i++) if (Math.hypot(x - blockers[i][0], z - blockers[i][1]) < rad + blockers[i][2]) return false;
        return true;
      }
      function onRoad(x, z, pad) { return Math.abs(x - mx) < SW + pad || Math.abs(z - mz) < SW + pad; }

      roads(b, mx, mz, S);

      // Utility line along the north-south road, continuous across chunks.
      var px = mx + SW + 0.6, ys = [];
      [-12, 12].forEach(function (o) { ys.push(pole(b, px, mz + o)); });
      wires(b, px, ys[0], mz - 12, px, ys[1], mz + 12);
      wires(b, px, ys[1], mz + 12, px, groundY(px, mz + 36) + 7.65, mz + 36);
      if (r() < 0.5) cyl(b, 'gloss', 0x7a8084, 0.35, 0.9, px - 0.45, ys[0] - 1.6, mz - 12);
      lamp(b, mx - SW + 0.3, mz - 14, 1);
      lamp(b, mx - SW + 0.3, mz + 16, 1);
      if (r() < 0.45) signal(b, mx + SW - 0.4, mz + SW - 0.4); else sign(b, mx + SW - 0.4, mz + SW - 0.4);
      hydrant(b, mx - SW + 0.5, mz + 9);

      // Parked and abandoned cars.
      [[3.2, -15, 0], [-3.2, 15, Math.PI], [-3.2, -17, Math.PI], [3.2, 18, 0]].forEach(function (s, i) {
        var pick = r(), x = mx + s[0], z = mz + s[1] + (r() - 0.5) * 3, ci = Math.floor(r() * CARS.length);
        if (pick > (i < 2 ? 0.9 : 0.55) || !clear(x, z, 2.2)) return;
        var tilt = Math.atan2(groundY(x, z - 2) - groundY(x, z + 2), 4);
        b.push(x, groundY(x, z) + 0.05, z, { r: [tilt, 0, 0] });
        stamp(b, CARS[ci], 0, 0, 0, { r: [0, s[2] + (r() - 0.5) * 0.25, 0] });
        b.pop();
        shadow(b, x, z, 1.8, 3.2);
        blockers.push([x, z, 2.5]);
      });
      [[14, -3], [-16, 3.1], [19, 3.1]].forEach(function (s, i) {
        var cx = mx + s[0], cz = mz + s[1];
        if (r() < (i ? 0.4 : 0.7) && clear(cx, cz, 2.2)) {
          b.push(cx, groundY(cx, cz) + 0.05, cz, { r: [0, 0, Math.atan2(groundY(cx + 2, cz) - groundY(cx - 2, cz), 4)] });
          stamp(b, CARS[Math.floor(r() * CARS.length)], 0, 0, 0, { r: [0, Math.PI / 2 + (r() - 0.5) * 0.6, 0] });
          b.pop(); shadow(b, cx, cz, 3.2, 1.8); blockers.push([cx, cz, 2.5]);
        }
      });
      if (r() < 0.4 && clear(mx - 15, mz + 1.5, 2)) { barrier(b, mx - 15, mz + 1.5, Math.PI / 2 + 0.2); cone(b, mx - 13, mz - 0.5); cone(b, mx - 13.5, mz + 3); }

      // Buildings on the four lots, facing a road. Farther out they turn into taller brick blocks.
      var urban = K.sstep(50, 130, Math.hypot(mx, mz));
      [[1, 1], [-1, 1], [1, -1], [-1, -1]].forEach(function (q) {
        var v = r(), two = r() < 0.45, w = 7 + Math.floor(r() * 2), d = 6, isShop = r() < urban * 0.75;
        var spots = [[13, 13], [15, 13], [13, 16], [17, 16], [18, 13], [13, 19], [18, 19]];
        for (var i = 0; i < spots.length; i++) {
          var x = mx + q[0] * spots[i][0], z = mz + q[1] * spots[i][1];
          if (!clear(x, z, 4.3)) continue;
          var faceX = r() < 0.5;
          var ry = faceX ? (q[0] > 0 ? -Math.PI / 2 : Math.PI / 2) : (q[1] > 0 ? Math.PI : 0);
          var y = Math.max(groundY(x, z), groundY(x + 3, z + 3), groundY(x - 3, z - 3), groundY(x + 3, z - 3), groundY(x - 3, z + 3)) - 0.3;
          b.push(x, y, z, { r: [0, ry, 0] });
          worn = Math.hypot(x, z) > 45 ? v + 0.01 : 0;
          if (isShop) {
            shop(b, w + 1, d + 1, 1 + Math.floor(r() * 2.6), v);
            stamp(b, trash, -w / 2, 0, d / 2 + 1.2);
          } else {
            house(b, w, d, two ? 5.6 : 3.1, 2.0, v, false, true);
            stamp(b, BUSHES[0], -w / 2 + 0.5, 0, d / 2 + 0.8, { s: 1 });
            stamp(b, BUSHES[1], w / 2 - 0.5, 0, d / 2 + 0.8, { s: 1 });
            if (worn) stamp(b, bin, w / 2 + 0.8, 0, d / 2 - 0.5, { r: [0, 0.3, 0] });
          }
          worn = 0;
          b.pop();
          var wuv = function (a, c) { return [a / 2, c / 2]; };
          if (faceX) drape(b, 'walk', Math.min(x, mx + q[0] * SW), z - 0.7, Math.max(x, mx + q[0] * SW), z + 0.7, 0.06, wuv, 0xb8b0a8);
          else drape(b, 'walk', x - 0.7, Math.min(z, mz + q[1] * SW), x + 0.7, Math.max(z, mz + q[1] * SW), 0.06, wuv, 0xb8b0a8);
          if (!isShop) {
            var ex = faceX ? mx + q[0] * (SW + 1.2) : x, ez = faceX ? z : mz + q[1] * (SW + 1.2);
            [-1, 1].forEach(function (sd) {
              var o0 = sd * 1.4, o1 = sd * 5;
              var ax = faceX ? ex : ex + o0, az = faceX ? ez + o0 : ez, bx = faceX ? ex : ex + o1, bz = faceX ? ez + o1 : ez;
              if (clear((ax + bx) / 2, (az + bz) / 2, 1.5)) fence(b, ax, az, bx, bz, groundY((ax + bx) / 2, (az + bz) / 2), 0xcfc6b4);
            });
            var mbx = faceX ? ex : ex + 1.1, mbz = faceX ? ez + 1.1 : ez;
            stamp(b, mailbox, mbx, groundY(mbx, mbz), mbz, { r: [0, ry, 0] });
          }
          blockers.push([x, z, 5]);
          break;
        }
      });

      // Street clutter along the curbs.
      if (Math.hypot(mx, mz) > 40) {
        for (var n = 0; n < 12; n++) {
          var along = (r() < 0.5 ? -1 : 1) * (10 + r() * 13), off = (r() < 0.5 ? -1 : 1) * (n % 3 ? SW - 0.6 : RW - 0.6);
          var kx = n % 2 ? mx + off : mx + along, kz = n % 2 ? mz + along : mz + off;
          var tpl = n % 3 ? CLUTTER[Math.floor(r() * CLUTTER.length)] : litter;
          if (clear(kx, kz, 0.6)) stamp(b, tpl, kx, groundY(kx, kz) + 0.03, kz, { r: [0, r() * 6, 0] });
        }
        for (n = 0; n < 6; n++) {
          var lx = mx + (r() - 0.5) * 8, lz = mz + (r() - 0.5) * S;
          stamp(b, litter, lx, groundY(lx, lz) + 0.02, lz, { r: [0, r() * 6, 0] });
        }
        // Extra trees behind the lots thicken the skyline.
        for (n = 0; n < 3; n++) {
          var tx = mx + (r() < 0.5 ? -1 : 1) * (12 + r() * 11), tz = mz + (r() < 0.5 ? -1 : 1) * (12 + r() * 11);
          if (!clear(tx, tz, 2)) continue;
          stamp(b, r() < 0.4 ? AUTUMN[n % 2] : OAKS[n % 3], tx, groundY(tx, tz), tz, { s: 0.9 + r() * 0.4, r: [0, r() * 6, 0] });
          shadow(b, tx, tz, 2.8, 2.8);
          blockers.push([tx, tz, 1]);
        }
      }

      view.trees.forEach(function (t) {
        var h = A.rng.hashSeed(t.id), y = groundY(t.x, t.z), far = Math.hypot(t.x, t.z) > 60;
        var tpl = t.kind === 'pine' && h % 3 === 0 ? PINES[h % 2] : (far && h % 4 === 1 ? AUTUMN[(h >> 3) % 2] : OAKS[(h >> 2) % 3]);
        stamp(b, tpl, t.x, y, t.z, { s: t.s * 1.05, r: [0, (h % 628) / 100, 0] });
        if (onRoad(t.x, t.z, 0.5)) {
          // A tree standing in the street gets a broken concrete planter.
          cyl(b, 'flat', 0x8a847c, 1.1, 0.6, t.x, y + 0.1, t.z);
          cyl(b, 'flat', 0x4a3a2a, 0.95, 0.62, t.x, y + 0.11, t.z);
          stamp(b, BUSHES[h % 2], t.x, y + 0.2, t.z, { s: 0.8 });
        }
        shadow(b, t.x, t.z, 2.6 * t.s, 2.6 * t.s);
      });
      view.rocks.forEach(function (k) {
        var h = A.rng.hashSeed(k.id), y = groundY(k.x, k.z);
        stamp(b, ROCKS[h % 3], k.x, y, k.z, { s: k.s, r: [0, h % 6, 0] });
        if (onRoad(k.x, k.z, 0.5)) stamp(b, rubble, k.x, y, k.z, { s: 1.3 * k.s, r: [0, h % 6, 0] });
        stamp(b, ROCKS[(h + 1) % 3], k.x + 0.6 * k.s, y - 0.05, k.z + 0.3 * k.s, { s: k.s * 0.45, r: [0, h % 5, 0] });
      });
      view.nests.forEach(function (n) { nest(b, n); });
      view.loot.forEach(function (l) { loot(b, l); });
      view.pois.forEach(function (p) { poi(b, p, DIMS[p.kind]); });

      for (var i = 0; i < 48; i++) {
        var x = view.cx * S + r() * S, z = view.cz * S + r() * S, s = 0.6 + r() * 0.8, d0 = Math.hypot(x, z);
        if (onRoad(x, z, 0.3) || d0 < 8) continue;
        var dry = d0 > 45;
        stamp(b, tuft, x, groundY(x, z), z, { s: s, r: [0, r() * 3, 0] }, dry ? { tuft: 0xe0b890 } : null);
        if (!dry && i % 9 === 0) stamp(b, flowers, x, groundY(x, z), z, { r: [0, r() * 3, 0] });
        if (i % 12 === 0 && !onRoad(x, z, 1.5) && clear(x, z, 1)) stamp(b, BUSHES[i % 2], x, groundY(x, z) - 0.1, z, { s: 0.8 + r() * 0.6, r: [0, r() * 3, 0] });
      }
      g.userData.blockers = blockers;
      return finish(b, g);
    }

    // ---- Haven camp ----
    function camp(hq, mods) {
      var b = K.batch(T);
      function at(id) { var m = mods[id], x = hq.x + m.x, z = hq.z + m.z; return { x: x, z: z, y: groundY(x, z) }; }
      var s = at('stash');
      b.push(s.x, s.y, s.z);
      box(b, 'flat', 0x4a6a50, 3.4, 0.05, 2.8, 0, 0.03, 0);
      crate(b, -0.7, 0.05, 0, 1.1, 0.9, 1.0, 0.1);
      crate(b, 0.6, 0.05, 0.3, 1.0, 0.8, 0.9, -0.15, 0x9a7a50);
      crate(b, -0.5, 0.98, 0, 0.85, 0.65, 0.8, 0.4, 0xc09a68);
      barrel(b, 1.3, 0.05, -0.8, 0x3a6a8a);
      rb(b, 'flat', 0x5a6a3a, 0.7, 0.4, 0.45, 0.6, 1.08, 0.3, [0, 0.3, 0]);
      rb(b, 'gloss', 0x3a3e44, 0.72, 0.06, 0.47, 0.6, 1.1, 0.3, [0, 0.3, 0]);
      b.pop();

      var w = at('workshop');
      b.push(w.x, w.y, w.z);
      box(b, 'wood', 0x8a7058, 3.6, 0.1, 2.6, 0, 0.05, 0);
      box(b, 'wood', 0xa07a50, 2.5, 0.12, 1.0, 0, 0.95, -0.3);
      box(b, 'wood', 0x8a6a48, 2.3, 0.06, 0.8, 0, 0.35, -0.3);
      for (var i = 0; i < 4; i++) {
        box(b, 'wood', 0x6a4e36, 0.12, 0.9, 0.12, i < 2 ? -1.1 : 1.1, 0.5, i % 2 ? -0.7 : 0.1);
        box(b, 'wood', 0x6a4e36, 0.16, i % 2 ? 3.0 : 2.6, 0.16, i < 2 ? -1.6 : 1.6, i % 2 ? 1.5 : 1.3, i % 2 ? -1.1 : 1.1);
      }
      box(b, 'wood', 0x9a8060, 3.2, 1.6, 0.08, 0, 1.9, -1.1);
      for (i = 0; i < 6; i++) { box(b, 'gloss', 0x8a9098, 0.06, 0.45, 0.04, -1.1 + i * 0.42, 1.9, -1.03); box(b, 'flat', i % 2 ? 0xb03a2a : 0x3a3a3a, 0.2, 0.1, 0.06, -1.1 + i * 0.42, 2.12, -1.02); }
      for (i = 0; i < 8; i++) box(b, 'flat', i % 2 ? 0xe8e0d0 : 0xb04a3a, 0.5, 0.06, 3.0, -1.75 + i * 0.5, 2.85, 0.1, [0.18, 0, 0]);
      rb(b, 'gloss', 0x4a5a6a, 0.35, 0.25, 0.3, -0.8, 1.13, -0.1);
      rb(b, 'gloss', 0xb03a2a, 0.6, 0.28, 0.3, 0.6, 1.15, -0.4);
      for (i = 0; i < 3; i++) cyl(b, 'glow', 0x60e8f0, 0.05, 0.18, -0.2 + i * 0.15, 1.1, -0.5);
      sph(b, 'glow', 0xffd890, 0.12, 0.15, 0.12, 0, 2.5, 0.2);
      barrel(b, 2.2, 0, -0.5, 0x8a3a2a);
      b.pop();

      var f = at('infirmary');
      b.push(f.x, f.y, f.z, { r: [0, Math.PI, 0] });
      box(b, 'flat', 0xe6e0d2, 3.2, 1.8, 2.8, 0, 0.9, 0);
      [-1, 1].forEach(function (sd) {
        b.add('flat', tri([-sd * 1.6, 1.8, sd * 1.4], [sd * 1.6, 1.8, sd * 1.4], [0, 2.9, sd * 1.4]), 0xd8d0c0);
        box(b, 'flat', 0xf0ebe0, 2.3, 0.08, 3.3, sd * 0.9, 2.33, 0, [0, 0, -sd * 0.6]);
        box(b, 'flat', 0xc0392b, 0.1, 0.7, 0.22, sd * 1.62, 1.0, 0);
        box(b, 'flat', 0xc0392b, 0.1, 0.22, 0.7, sd * 1.62, 1.0, 0);
        beam(b, 'flat', 0x8a8070, [sd * 1.8, 1.75, 1.5], [sd * 2.6, 0, 2.0], 0.02);
        beam(b, 'flat', 0x8a8070, [sd * 1.8, 1.75, -1.5], [sd * 2.6, 0, -2.0], 0.02);
      });
      b.add('flat', tri([-0.6, 0, 1.42], [0.6, 0, 1.42], [0, 1.9, 1.42]), 0x4a4038);
      box(b, 'flat', 0xc0392b, 0.5, 0.15, 0.05, 0, 2.25, 1.43);
      box(b, 'flat', 0xc0392b, 0.15, 0.5, 0.05, 0, 2.25, 1.43);
      b.pop();

      var cy = groundY(hq.x, hq.z);
      b.push(hq.x, cy, hq.z);
      cyl(b, 'gloss', 0xb0b4b8, 0.06, 5.2, 0, 2.6, 0);
      sph(b, 'gloss', 0xd0b060, 0.1, 0.1, 0.1, 0, 5.25, 0);
      cyl(b, 'flat', 0x8a847a, 0.4, 0.3, 0, 0.15, 0);
      var flag = function (flip) {
        return K.grid(T, 10, 2, function (u, v) { return [0.05 + u * 1.5, 4.1 + v * 0.95 - u * 0.1, Math.sin(u * 7) * 0.08 * u]; }, { wrap: false, flip: flip });
      };
      b.add('flat', flag(false), 0x2eaa66); b.add('flat', flag(true), 0x2eaa66);
      box(b, 'flat', 0xffffff, 0.55, 0.16, 0.2, 0.8, 4.52, 0);
      box(b, 'flat', 0xffffff, 0.16, 0.55, 0.2, 0.8, 4.52, 0);
      b.pop();

      fence(b, hq.x - 4, hq.z - 11, hq.x + 4, hq.z - 11, cy, 0xe0d8c8);
      // Perimeter sandbags and lamp posts mark the Haven edge.
      for (i = 0; i < 12; i++) {
        var a = i / 12 * TAU + 0.26, R = HAVEN - 1.2, x = Math.cos(a) * R, z = Math.sin(a) * R;
        if (i % 2) sandbags(b, x, groundY(x, z), z, 4, -a + Math.PI / 2);
        else {
          var y = groundY(x, z);
          box(b, 'wood', 0x6a4e36, 0.16, 3, 0.16, x, y + 1.5, z);
          rb(b, 'flat', 0x2a2a2a, 0.36, 0.08, 0.36, x, y + 3.35, z);
          rb(b, 'glow', 0xffd080, 0.24, 0.32, 0.24, x, y + 3.16, z);
        }
      }
      return finish(b, new T.Group());
    }

    function onStreet(x, z) {
      var S = A.dataApi.bal('world.chunkSize'), fx = ((x % S) + S) % S - S / 2, fz = ((z % S) + S) % S - S / 2;
      return Math.abs(fx) < SW + 0.3 || Math.abs(fz) < SW + 0.3;
    }

    return { chunk: chunk, camp: camp, mats: mats, groundColor: groundColor, onStreet: onStreet };
  }

  A.view = A.view || {};
  A.view.worldKit = { create: create };
})(globalThis);
