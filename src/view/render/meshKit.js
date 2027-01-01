/* ANTIDOTE view: procedural modelling helpers. Parametric surfaces, lofts, swept tubes, rounded
   boxes and a batcher that merges many coloured parts into one mesh per material. Cosmetic only. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};
  var TAU = Math.PI * 2;

  function rng(seed) {
    var s = (seed >>> 0) || 1;
    return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function sstep(a, b, v) { var t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }

  // Catmull-Rom sample of a list of number arrays at t in 0..1.
  function spline(pts, t) {
    var n = pts.length - 1;
    var f = clamp(t, 0, 1) * n;
    var i = Math.min(n - 1, Math.floor(f));
    var u = f - i;
    var p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n, i + 2)];
    var out = [];
    for (var k = 0; k < p1.length; k++) {
      var a = p0[k], b = p1[k], c = p2[k], d = p3[k];
      out.push(0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u * u * u));
    }
    return out;
  }

  // fn(u, v) -> [x, y, z]. Faces point outward when u runs counter-clockwise seen from +v.
  function grid(T, nu, nv, fn, o) {
    o = o || {};
    var pos = [], uv = [], idx = [];
    for (var j = 0; j <= nv; j++) {
      for (var i = 0; i <= nu; i++) {
        var p = fn(i / nu, j / nv);
        pos.push(p[0], p[1], p[2]);
        uv.push(p.length > 3 ? p[3] : i / nu, p.length > 4 ? p[4] : j / nv);
      }
    }
    for (j = 0; j < nv; j++) {
      for (i = 0; i < nu; i++) {
        var a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
        if (o.flip) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
      }
    }
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    if (o.wrap !== false) {
      var n = g.attributes.normal;
      for (j = 0; j <= nv; j++) {
        var s = j * (nu + 1), e = s + nu;
        var x = n.getX(s) + n.getX(e), y = n.getY(s) + n.getY(e), z = n.getZ(s) + n.getZ(e);
        var l = Math.sqrt(x * x + y * y + z * z) || 1;
        n.setXYZ(s, x / l, y / l, z / l); n.setXYZ(e, x / l, y / l, z / l);
      }
    }
    return g;
  }

  function spow(v, e) { return (v < 0 ? -1 : 1) * Math.pow(Math.abs(v), e); }

  // Vertical loft. rings: [y, rx, rz, zOff?, xOff?] from bottom to top. Angle 0 faces -z (front).
  function loft(T, rings, o) {
    o = o || {};
    var R = rings.map(function (r) { return [r[0], r[1], r[2] == null ? r[1] : r[2], r[3] || 0, r[4] || 0]; });
    var e = o.e || 1;
    var a0 = o.a0 == null ? -Math.PI : o.a0, a1 = o.a1 == null ? Math.PI : o.a1;
    return grid(T, o.seg || 16, o.rows || Math.max(8, R.length * 3), function (u, v) {
      var r = spline(R, v);
      var a = lerp(a0, a1, u);
      var k = o.mod ? o.mod(a, v, r[0]) : 1;
      var rx = Math.max(0, r[1]) * k, rz = Math.max(0, r[2]) * k;
      var p = [r[4] - spow(Math.sin(a), e) * rx, r[0], r[3] - spow(Math.cos(a), e) * rz];
      if (o.warp) o.warp(p, a, v);
      return [p[0], p[1], p[2], u * (o.us || 1), v * (o.vs || 1)];
    }, { wrap: o.a0 == null });
  }

  // Swept tube. pts: [x, y, z, rw, rh?]. `up` orients the flat axis.
  function tube(T, pts, o) {
    o = o || {};
    var P = pts.map(function (p) { return [p[0], p[1], p[2], p[3], p[4] == null ? p[3] : p[4]]; });
    var rows = o.rows || Math.max(6, P.length * 3);
    var up = new T.Vector3().fromArray(o.up || [0, 0, 1]);
    var frames = [];
    for (var j = 0; j <= rows; j++) {
      var t = j / rows;
      var c = spline(P, t), c0 = spline(P, t - 0.01), c1 = spline(P, t + 0.01);
      var tg = new T.Vector3(c1[0] - c0[0], c1[1] - c0[1], c1[2] - c0[2]).normalize();
      var ref = o.center ? new T.Vector3(c[0] - o.center[0], c[1] - o.center[1], c[2] - o.center[2]).normalize() : up;
      var side = new T.Vector3().crossVectors(tg, ref);
      if (side.lengthSq() < 1e-6) side.set(1, 0, 0).cross(tg);
      side.normalize();
      var nrm = new T.Vector3().crossVectors(side, tg).normalize();
      frames.push({ c: c, s: side, n: nrm });
    }
    var e = o.e || 1;
    return grid(T, o.seg || 8, rows, function (u, v) {
      var f = frames[Math.round(v * rows)];
      var a = u * TAU;
      var w = spow(Math.cos(a), e) * Math.max(0, f.c[3]), h = spow(Math.sin(a), e) * Math.max(0, f.c[4]);
      return [f.c[0] + f.s.x * w + f.n.x * h, f.c[1] + f.s.y * w + f.n.y * h, f.c[2] + f.s.z * w + f.n.z * h, u, v];
    }, { flip: true });
  }

  // Superellipsoid. e=1 sphere, e~0.3 rounded box.
  function blob(T, rx, ry, rz, e, seg, rows) {
    e = e == null ? 1 : e;
    return grid(T, seg || 14, rows || 10, function (u, v) {
      var a = u * TAU, b = (v - 0.5) * Math.PI;
      var cb = spow(Math.cos(b), e);
      return [spow(Math.cos(a), e) * cb * rx, spow(Math.sin(b), e) * ry, -spow(Math.sin(a), e) * cb * rz];
    });
  }

  // Side profile [z, y] extruded across x with a bevel.
  function profile(T, pts, width, bevel) {
    var s = new T.Shape();
    pts.forEach(function (p, i) { if (i) s.lineTo(p[0], p[1]); else s.moveTo(p[0], p[1]); });
    s.closePath();
    var b = bevel == null ? 0.01 : bevel;
    var g = new T.ExtrudeGeometry(s, { depth: Math.max(0.001, width - 2 * b), bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelSegments: 2, curveSegments: 4 });
    g.translate(0, 0, -(width - 2 * b) / 2);
    g.rotateY(-Math.PI / 2);
    return g;
  }

  // Collects transformed, vertex-coloured parts per material key.
  function batch(T) {
    var bins = {};
    var stack = [new T.Matrix4()];
    var m = new T.Matrix4(), nm = new T.Matrix3(), v = new T.Vector3(), q = new T.Quaternion(), eu = new T.Euler(), sc = new T.Vector3(), tr = new T.Vector3();
    var col = new T.Color();
    function mat4(out, x, y, z, o) {
      o = o || {};
      var r = o.r || [0, 0, 0], s = o.s == null ? [1, 1, 1] : (typeof o.s === 'number' ? [o.s, o.s, o.s] : o.s);
      q.setFromEuler(eu.set(r[0], r[1], r[2], o.order || 'YXZ'));
      return out.compose(tr.set(x || 0, y || 0, z || 0), q, sc.set(s[0], s[1], s[2]));
    }
    var api = {
      push: function (x, y, z, o) { stack.push(new T.Matrix4().multiplyMatrices(stack[stack.length - 1], mat4(m, x, y, z, o))); return api; },
      pop: function () { stack.pop(); return api; },
      // color: hex or function(x, y, z, nx, ny, nz, outColor) in local geometry space.
      add: function (key, geo, color, x, y, z, o) {
        var bin = bins[key] || (bins[key] = { p: [], n: [], c: [], t: [], i: [], count: 0 });
        m.multiplyMatrices(stack[stack.length - 1], mat4(m, x, y, z, o));
        nm.getNormalMatrix(m);
        var P = geo.attributes.position, N = geo.attributes.normal, U = geo.attributes.uv, C = geo.attributes.color;
        var fn = typeof color === 'function' ? color : null;
        if (!fn) col.set(color == null ? 0xffffff : color);
        var us = (o && o.uv) || 1;
        for (var i = 0; i < P.count; i++) {
          var px = P.getX(i), py = P.getY(i), pz = P.getZ(i), nx = N.getX(i), ny = N.getY(i), nz = N.getZ(i);
          if (fn) fn(px, py, pz, nx, ny, nz, col);
          var cr = col.r, cg = col.g, cb = col.b;
          if (C) { cr *= C.getX(i); cg *= C.getY(i); cb *= C.getZ(i); }
          v.set(px, py, pz).applyMatrix4(m);
          bin.p.push(v.x, v.y, v.z);
          v.set(nx, ny, nz).applyMatrix3(nm).normalize();
          bin.n.push(v.x, v.y, v.z);
          bin.c.push(cr, cg, cb);
          bin.t.push(U ? U.getX(i) * us : 0, U ? U.getY(i) * us : 0);
        }
        var I = geo.index;
        if (I) for (i = 0; i < I.count; i++) bin.i.push(bin.count + I.getX(i));
        else for (i = 0; i < P.count; i++) bin.i.push(bin.count + i);
        bin.count += P.count;
        return api;
      },
      build: function () {
        var out = {};
        Object.keys(bins).forEach(function (k) {
          var b = bins[k], g = new T.BufferGeometry();
          g.setAttribute('position', new T.Float32BufferAttribute(b.p, 3));
          g.setAttribute('normal', new T.Float32BufferAttribute(b.n, 3));
          g.setAttribute('color', new T.Float32BufferAttribute(b.c, 3));
          g.setAttribute('uv', new T.Float32BufferAttribute(b.t, 2));
          g.setIndex(b.i);
          g.computeBoundingSphere();
          out[k] = g;
        });
        return out;
      }
    };
    return api;
  }

  function attach(T, parent, geos, mats, shadow) {
    Object.keys(geos).forEach(function (k) {
      var mesh = new T.Mesh(geos[k], mats[k]);
      mesh.userData.key = k;
      if (shadow !== false && !mats[k].isMeshBasicMaterial) { mesh.castShadow = true; mesh.receiveShadow = true; }
      parent.add(mesh);
    });
    return parent;
  }

  var LIGHT = { value: 1 };

  // Soft rim light and wrapped diffuse so characters read like painted animation models.
  function toon(T, color, o) {
    o = o || {};
    var mat = new T.MeshPhongMaterial({
      color: color, vertexColors: true, shininess: o.shine || 12, specular: o.spec == null ? 0x111111 : o.spec,
      map: o.map || null, side: o.side || T.FrontSide
    });
    var rim = (o.rim == null ? 0.22 : o.rim).toFixed(3);
    var wrap = (o.wrap == null ? 0.16 : o.wrap).toFixed(3);
    var aura = { value: new T.Color(0, 0, 0) };
    mat.userData.aura = aura.value;
    mat.onBeforeCompile = function (sh) {
      sh.uniforms.auraCol = aura;
      sh.uniforms.lightLevel = LIGHT;
      sh.fragmentShader = 'uniform vec3 auraCol;\nuniform float lightLevel;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n' +
        'float rimF = 1.0 - clamp(dot(normalize(vNormal), normalize(vViewPosition)), 0.0, 1.0);\n' +
        'float upF = clamp(vNormal.y * 0.5 + 0.5, 0.0, 1.0);\n' +
        'totalEmissiveRadiance += (diffuseColor.rgb * ' + wrap + ' * (0.7 + 0.5 * upF) + mix(diffuseColor.rgb, vec3(1.0, 0.86, 0.74), 0.45) * pow(rimF, 3.0) * ' + rim + ') * lightLevel;\n' +
        'totalEmissiveRadiance += auraCol * (0.12 + 1.6 * pow(rimF, 2.2));');
    };
    mat.customProgramCacheKey = function () { return 'toon' + rim + wrap; };
    return mat;
  }

  A.view = A.view || {};
  A.view.meshKit = { rng: rng, clamp: clamp, lerp: lerp, sstep: sstep, spline: spline, grid: grid, loft: loft, tube: tube, blob: blob, profile: profile, batch: batch, attach: attach, toon: toon, spow: spow, light: LIGHT };
})(globalThis);
