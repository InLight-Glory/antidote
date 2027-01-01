/* ANTIDOTE view: stylized cartoon characters. Sculpted heads with painted faces, swept hair locks,
   lofted clothing and posed limbs. Used by player avatars and infected hosts. Cosmetic only. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};
  var CACHE = {};
  var TAU = Math.PI * 2;

  function K() { return A.view.meshKit; }
  function cached(key, fn) { return CACHE[key] || (CACHE[key] = fn()); }
  function grey(v) { return function (x, y, z, nx, ny, nz, c) { c.setScalar(v); }; }
  function shade(fn) { return function (x, y, z, nx, ny, nz, c) { var v = fn(x, y, z, nx, ny, nz); if (typeof v === 'number') c.setScalar(v); else c.setRGB(v[0], v[1], v[2]); }; }
  function gauss(d, w) { return Math.exp(-(d * d) / (w * w)); }

  // ---- head ---------------------------------------------------------------------------------
  var HW = 0.3, HH = 0.32, HD = 0.29;

  // theta 0 = front (-z), phi -PI/2..PI/2.
  function headPt(shape, th, ph, grow) {
    var k = K();
    var sy = Math.sin(ph), cp = Math.cos(ph);
    var low = k.sstep(0.1, -0.9, sy);
    var wide = 1 + 0.07 * gauss(sy + 0.3, 0.3) - (shape.jaw || 0.16) * low * low;
    var e = shape.e || 0.86;
    var x = -k.spow(Math.sin(th), e) * k.spow(cp, 0.92) * HW * wide;
    var z = -k.spow(Math.cos(th), e) * k.spow(cp, 0.92) * HD;
    var y = k.spow(sy, 0.95) * HH;
    var front = Math.max(0, Math.cos(th));
    // Flatter face, fuller cheeks, chin pushed forward.
    z *= 1 - 0.1 * front * gauss(sy - 0.05, 0.5);
    var cheek = gauss(Math.abs(x) - 0.17, 0.08) * gauss(sy + 0.32, 0.22) * front;
    z -= 0.022 * cheek; x *= 1 + 0.04 * cheek;
    z -= 0.03 * front * gauss(sy + 0.75, 0.25);
    var ax = Math.abs(x), fm = front * front;
    z += 0.016 * gauss(ax - 0.105, 0.06) * gauss(y - 0.01, 0.05) * fm;
    z -= 0.014 * gauss(ax - 0.1, 0.1) * gauss(y - 0.1, 0.04) * fm;
    if (shape.snarl) {
      z -= 0.03 * gauss(x, 0.13) * gauss(y + 0.16, 0.1) * fm;
      z += 0.03 * gauss(x, 0.07) * gauss(y + 0.17, 0.06) * fm;
      z += 0.02 * gauss(ax - 0.2, 0.05) * gauss(y + 0.14, 0.07) * fm;
    }
    if (z > 0) z *= 1 - 0.25 * low;
    if (shape.long) y *= 1 + shape.long * low;
    var g = grow || 1;
    return [x * g, y * g, z * g];
  }

  function headGeo(T, shape) {
    return K().grid(T, 48, 34, function (u, v) { return headPt(shape, (u - 0.5) * TAU, (v - 0.5) * Math.PI); });
  }

  var FACE = 0.34; // half extent of the painted face square
  function faceGeo(T, shape) {
    return K().grid(T, 40, 34, function (u, v) {
      var p = headPt(shape, lerpA(-1.75, 1.75, u), lerpA(-1.45, 1.2, v), 1.014);
      return [p[0], p[1], p[2], 0.5 - p[0] / (FACE * 2), 0.5 + p[1] / (FACE * 2)];
    }, { wrap: false });
  }
  function lerpA(a, b, t) { return a + (b - a) * t; }

  // Surface point for a face-space position (fx right on screen, fy up), pushed out by `out`.
  function onFace(shape, fx, fy, out) {
    var lo = -1.5, hi = 1.5, th = 0, ph = 0, i, p;
    for (i = 0; i < 18; i++) { ph = (lo + hi) / 2; if (headPt(shape, th, ph)[1] < fy) lo = ph; else hi = ph; }
    for (var it = 0; it < 2; it++) {
      lo = -1.8; hi = 1.8;
      for (i = 0; i < 18; i++) { th = (lo + hi) / 2; if (-headPt(shape, th, ph)[0] < fx) lo = th; else hi = th; }
      lo = -1.5; hi = 1.5;
      for (i = 0; i < 18; i++) { ph = (lo + hi) / 2; if (headPt(shape, th, ph)[1] < fy) lo = ph; else hi = ph; }
    }
    p = headPt(shape, th, ph);
    var l = Math.sqrt(p[0] * p[0] + p[1] * p[1] + p[2] * p[2]);
    return [p[0] * (1 + out / l), p[1] * (1 + out / l), p[2] * (1 + out / l)];
  }

  // ---- painted faces ------------------------------------------------------------------------
  function faceCanvas(fn) {
    var S = 512, c = root.document.createElement('canvas');
    c.width = c.height = S;
    var g = c.getContext('2d');
    var px = S / (FACE * 2);
    g.translate(S / 2, S / 2);
    g.scale(px / 1000, -px / 1000); // 1 unit = 1 mm, y up
    g.lineCap = 'round'; g.lineJoin = 'round';
    fn(g);
    return c;
  }
  function ell(g, x, y, rx, ry, fill, rot) { g.beginPath(); g.ellipse(x, y, rx, ry, rot || 0, 0, TAU); g.fillStyle = fill; g.fill(); }
  function soft(g, x, y, r, inner) {
    var gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, inner); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  function blotch(g, x, y, r, fill, rnd, n) {
    g.fillStyle = fill; g.beginPath();
    var pts = [];
    n = n || 9;
    for (var i = 0; i < n; i++) { var a = i / n * TAU, rr = r * (0.7 + rnd() * 0.5); pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr]); }
    g.moveTo((pts[n - 1][0] + pts[0][0]) / 2, (pts[n - 1][1] + pts[0][1]) / 2);
    for (i = 0; i < n; i++) { var q = pts[(i + 1) % n]; g.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + q[0]) / 2, (pts[i][1] + q[1]) / 2); }
    g.fill();
  }

  function calmEye(g, s, iris, lid) {
    var x = s * 105, y = 5;
    soft(g, x, y + 5, 95, 'rgba(120,60,40,0.28)');
    g.save();
    g.beginPath();
    g.moveTo(x - 58, y - 8);
    g.bezierCurveTo(x - 50, y + 62, x + 50, y + 62, x + 58, y - 4);
    g.bezierCurveTo(x + 40, y - 44, x - 40, y - 46, x - 58, y - 8);
    g.fillStyle = '#fbf6ee'; g.fill(); g.clip();
    var ix = x - s * 6;
    var gr = g.createRadialGradient(ix, y - 14, 4, ix, y, 38);
    gr.addColorStop(0, iris[0]); gr.addColorStop(1, iris[1]);
    ell(g, ix, y, 33, 37, gr);
    ell(g, ix, y, 17, 20, '#140c0a');
    ell(g, ix + 12, y + 12, 9, 9, '#ffffff');
    ell(g, ix - 11, y - 14, 4, 4, 'rgba(255,255,255,0.8)');
    var sh = g.createLinearGradient(0, y + 50, 0, y + 5);
    sh.addColorStop(0, 'rgba(60,30,20,0.55)'); sh.addColorStop(1, 'rgba(60,30,20,0)');
    g.fillStyle = sh; g.fillRect(x - 70, y - 60, 140, 120);
    g.restore();
    g.strokeStyle = '#2a1712'; g.lineWidth = 13;
    g.beginPath(); g.moveTo(x - 60, y - 6);
    g.bezierCurveTo(x - 50, y + 64, x + 50, y + 64, x + 60, y - 2); g.stroke();
    g.lineWidth = 9; g.beginPath(); g.moveTo(x + s * 52, y + 6); g.lineTo(x + s * 72, y + 14); g.stroke();
    g.strokeStyle = 'rgba(100,50,35,0.35)'; g.lineWidth = 5;
    g.beginPath(); g.moveTo(x - 40, y + 52); g.quadraticCurveTo(x, y + 76, x + 44, y + 50); g.stroke();
    g.strokeStyle = 'rgba(90,45,30,0.45)'; g.lineWidth = 5;
    g.beginPath(); g.moveTo(x - 36, y - 36); g.quadraticCurveTo(x, y - 50, x + 38, y - 34); g.stroke();
  }

  function paintCalm(g, o) {
    [-1, 1].forEach(function (s) {
      soft(g, s * 165, -85, 80, 'rgba(230,90,70,0.38)');
      calmEye(g, s, o.iris || ['#8a5a34', '#3a2214']);
    });
    if (o.freckles) {
      var r = K().rng(7);
      for (var i = 0; i < 16; i++) ell(g, (i % 2 ? 1 : -1) * (120 + r() * 80), -60 - r() * 45, 4, 4, 'rgba(130,60,35,0.5)');
    }
    soft(g, 0, -95, 45, 'rgba(110,50,30,0.35)');
    // Determined half smile.
    g.beginPath();
    g.moveTo(-62, -150); g.quadraticCurveTo(0, -160, 66, -140);
    g.quadraticCurveTo(40, -200, -4, -196); g.quadraticCurveTo(-44, -192, -62, -150);
    g.fillStyle = '#5a1e1c'; g.fill();
    g.save(); g.clip();
    g.fillStyle = '#fffaf0'; g.beginPath(); g.moveTo(-70, -140); g.lineTo(80, -130); g.lineTo(70, -162); g.quadraticCurveTo(0, -178, -70, -168); g.fill();
    ell(g, 0, -200, 34, 16, '#c9605a');
    g.restore();
    if (o.scratches) {
      g.strokeStyle = 'rgba(170,60,45,0.4)'; g.lineWidth = 4;
      for (var q = 0; q < 3; q++) { g.beginPath(); g.moveTo(-215 + q * 22, -70 - q * 4); g.lineTo(-195 + q * 22, -118 - q * 2); g.stroke(); }
      soft(g, 190, 60, 60, 'rgba(90,60,40,0.25)');
    }
    g.strokeStyle = 'rgba(90,40,30,0.35)'; g.lineWidth = 6;
    g.beginPath(); g.moveTo(-22, -214); g.quadraticCurveTo(0, -222, 22, -214); g.stroke();
  }

  function teethRow(g, x0, x1, y, dir, n, len, rnd) {
    var w = (x1 - x0) / n;
    for (var i = 0; i < n; i++) {
      var x = x0 + i * w, l = len * (0.75 + rnd() * 0.5);
      var tg = g.createLinearGradient(0, y, 0, y + dir * l); tg.addColorStop(0, '#a88a4a'); tg.addColorStop(0.5, i % 2 ? '#e8cf8a' : '#f3e2a8'); tg.addColorStop(1, '#fff4d0'); g.fillStyle = tg;
      g.strokeStyle = '#7a5a2a'; g.lineWidth = 3;
      g.beginPath();
      g.moveTo(x + 1, y - dir * 30); g.lineTo(x + w - 1, y - dir * 30);
      g.lineTo(x + w - 2, y + dir * l * 0.6); g.quadraticCurveTo(x + w / 2, y + dir * l * 1.25, x + 2, y + dir * l * 0.6);
      g.closePath(); g.fill(); g.stroke();
    }
  }

  function paintInfected(g, kind, glowOnly) {
    var r = K().rng(kind === 'brute' ? 11 : kind === 'howler' ? 23 : 5);
    var dark = '#1d1a2c', mid = 'rgba(45,40,75,0.55)';
    var eyes = kind === 'drifter' ? [[-108, 10, 50, 44], [112, 18, 44, 40]] : kind === 'howler' ? [[-105, 15, 46, 46], [108, 22, 40, 40]] : [[-112, 20, 44, 34], [112, 20, 44, 34]];
    if (glowOnly) {
      if (kind === 'drifter') return;
      eyes.forEach(function (e) { soft(g, e[0], e[1], e[2] * 2.6, 'rgba(120,220,255,0.75)'); soft(g, e[0], e[1], e[2] * 1.5, 'rgba(200,245,255,0.9)'); ell(g, e[0], e[1], e[2] * 0.82, e[3] * 0.82, '#f4fdff'); });
      return;
    }
    var i;
    for (i = 0; i < 9; i++) soft(g, (r() - 0.5) * 520, (r() - 0.5) * 480, 60 + r() * 70, i % 2 ? 'rgba(70,60,110,0.35)' : 'rgba(40,70,40,0.3)');
    // Veins.
    g.strokeStyle = 'rgba(50,40,80,0.5)'; g.lineWidth = 4;
    for (i = 0; i < 7; i++) {
      var vx = (r() - 0.5) * 460, vy = 60 + r() * 160;
      g.beginPath(); g.moveTo(vx, vy);
      for (var j = 0; j < 4; j++) { vx += (r() - 0.5) * 50; vy -= 25 + r() * 20; g.lineTo(vx, vy); }
      g.stroke();
    }
    if (kind === 'drifter') {
      // Weary, slack face with mismatched eyes and a drool trail.
      eyes.forEach(function (e, n) {
        soft(g, e[0], e[1] - 20, 100, 'rgba(70,50,90,0.6)');
        g.save(); g.beginPath(); g.ellipse(e[0], e[1], e[2] * 1.25, e[3] * 1.1, n ? 0.15 : -0.1, 0, TAU);
        g.fillStyle = '#f1ece0'; g.fill(); g.clip();
        ell(g, e[0] + (n ? 26 : -22), e[1] + (n ? -6 : 10), 20, 22, '#8d8f9c');
        ell(g, e[0] + (n ? 26 : -22), e[1] + (n ? -6 : 10), 9, 10, '#4a4a58');
        g.fillStyle = 'rgba(60,40,60,0.35)'; g.fillRect(e[0] - 80, e[1] + 25, 160, 40);
        g.restore();
        g.strokeStyle = '#3a2a34'; g.lineWidth = 10;
        g.beginPath(); g.ellipse(e[0], e[1], e[2] * 1.25, e[3] * 1.1, n ? 0.15 : -0.1, 0.1, Math.PI - 0.1); g.stroke();
        g.strokeStyle = 'rgba(70,50,80,0.6)'; g.lineWidth = 6;
        g.beginPath(); g.ellipse(e[0], e[1] - 14, e[2] * 1.1, e[3] * 1.1, 0, Math.PI * 1.2, Math.PI * 1.8); g.stroke();
      });
      blotch(g, 150, -190, 48, 'rgba(60,40,70,0.75)', r);
      blotch(g, -200, -110, 20, 'rgba(60,40,70,0.6)', r);
      g.beginPath(); g.moveTo(-70, -175); g.quadraticCurveTo(0, -95, 70, -170); g.quadraticCurveTo(0, -185, -70, -175);
      g.fillStyle = '#4a1c26'; g.fill(); g.strokeStyle = '#6e4a50'; g.lineWidth = 12; g.stroke();
      g.save(); g.clip(); g.fillStyle = '#e9dcc0'; g.fillRect(-60, -150, 120, 40); g.restore();
      g.strokeStyle = 'rgba(60,30,40,0.85)'; g.lineWidth = 22;
      g.beginPath(); g.moveTo(-20, -180); g.quadraticCurveTo(-30, -230, -18, -270); g.stroke();
      g.lineWidth = 10; g.beginPath(); g.moveTo(15, -182); g.lineTo(20, -235); g.stroke();
      g.strokeStyle = 'rgba(80,50,50,0.6)'; g.lineWidth = 5;
      g.beginPath(); g.moveTo(170, -70); g.lineTo(230, -130); g.moveTo(185, -75); g.lineTo(240, -115); g.stroke();
      return;
    }
    // Snarling face: dark sockets, glowing eyes, wide toothy mouth.
    var wide = kind === 'brute' ? 150 : 118, top = kind === 'brute' ? -95 : -80, bot = kind === 'brute' ? -235 : -275;
    soft(g, 0, -170, 230, 'rgba(40,35,70,0.55)');
    g.strokeStyle = 'rgba(40,50,60,0.55)'; g.lineWidth = 5;
    [-1, 1].forEach(function (s) {
      for (var w = 0; w < 3; w++) { g.beginPath(); g.moveTo(s * (150 + w * 22), -60 - w * 8); g.quadraticCurveTo(s * (185 + w * 22), -140, s * (150 + w * 25), -220 + w * 20); g.stroke(); }
      g.beginPath(); g.moveTo(s * 60, 110); g.quadraticCurveTo(s * 120, 150, s * 190, 120); g.stroke();
    });
    eyes.forEach(function (e) { blotch(g, e[0], e[1], e[2] * 1.75, mid, r); blotch(g, e[0], e[1], e[2] * 1.4, dark, r); });
    g.fillStyle = dark;
    g.beginPath(); g.moveTo(-wide - 30, top - 5); g.quadraticCurveTo(-wide * 0.6, top + 40, -40, top + 70); g.quadraticCurveTo(0, 20, 40, top + 70); g.quadraticCurveTo(wide * 0.6, top + 40, wide + 30, top - 5);
    g.quadraticCurveTo(wide + 30, bot - 30, 0, bot - 40); g.quadraticCurveTo(-wide - 30, bot - 30, -wide - 30, top - 5); g.fill();
    for (i = 0; i < 8; i++) blotch(g, (i % 2 ? 1 : -1) * (170 + r() * 90), -40 - r() * 160, 10 + r() * 22, dark, r, 7);
    g.strokeStyle = dark; g.lineWidth = 7;
    for (i = 0; i < 3; i++) { var sx = -30 + i * 30; g.beginPath(); g.moveTo(sx, 60); g.quadraticCurveTo(sx * 1.4, 130, sx * 1.8 + (r() - 0.5) * 30, 120 + r() * 50); g.stroke(); }
    g.beginPath();
    g.moveTo(-wide, top - 10); g.quadraticCurveTo(0, top + 30, wide, top - 10);
    g.quadraticCurveTo(wide + 5, bot + 10, 0, bot); g.quadraticCurveTo(-wide - 5, bot + 10, -wide, top - 10);
    g.fillStyle = '#0c0810'; g.fill();
    g.strokeStyle = '#4a4468'; g.lineWidth = 12; g.stroke();
    g.save(); g.clip();
    ell(g, 0, bot + 20, wide * 0.6, 30, '#5a2030');
    teethRow(g, -wide, wide, top - 8, -1, kind === 'brute' ? 8 : 6, 40, r);
    teethRow(g, -wide * 0.85, wide * 0.85, bot + 22, 1, kind === 'brute' ? 7 : 5, 38, r);
    g.restore();
    eyes.forEach(function (e) { ell(g, e[0], e[1], e[2] * 0.85, e[3] * 0.85, '#e8f6ff'); });
  }

  function faceTex(T, key, fn) {
    return cached('face:' + key, function () {
      var t = new T.CanvasTexture(faceCanvas(fn));
      t.anisotropy = 4;
      return t;
    });
  }

  // ---- hair ---------------------------------------------------------------------------------
  function hairCap(T, shape, grow, line) {
    // line(theta) -> lowest phi covered.
    return K().grid(T, 36, 14, function (u, v) {
      var th = (u - 0.5) * TAU;
      var ph = lerpA(line(th), Math.PI / 2, v);
      var g = grow * (0.985 + 0.075 * K().sstep(0, 0.25, v)) + 0.03 * v;
      return headPt(shape, th, ph, g);
    });
  }

  // A tapered lock following the scalp through [theta, phi, lift] waypoints.
  function lock(T, b, shape, way, w, th, tint) {
    var k = K();
    var pts = way.map(function (q, i) {
      var t = i / (way.length - 1);
      var p = headPt(shape, q[0], q[1], q[2]);
      var prof = i === way.length - 1 ? 0.04 : (0.8 + 0.5 * Math.sin(Math.min(1, t * 1.1) * Math.PI)) * (1 - t * 0.3);
      return [p[0], p[1], p[2], w * prof, th * prof];
    });
    b.add('hair', k.tube(T, pts, { center: [0, -0.05, 0], seg: 8, rows: 12, e: 0.8 }), tint);
  }

  function hairLine(front, side, back) {
    return function (th) {
      var a = Math.abs(th);
      return a < 1.5 ? lerpA(front, side, K().sstep(0.5, 1.5, a)) : lerpA(side, back, K().sstep(1.5, 2.6, a));
    };
  }

  function buildHair(T, b, shape, style) {
    var k = K(), r = k.rng(style.length * 31 + 3);
    var i, th, tint;
    function tn() { return grey(0.78 + r() * 0.4); }
    if (style === 'cap') {
      b.add('hair', hairCap(T, shape, 1.0, hairLine(0.7, 0.1, -0.7)), grey(0.75));
      for (i = 0; i < 26; i++) {
        th = 1.5 + (i + r() * 0.6) / 26 * (TAU - 3.0);
        var wr0 = th > Math.PI ? th - TAU : th, sw0 = (r() - 0.5) * 0.5;
        lock(T, b, shape, [[th, 0.45, 1.06], [th + sw0 * 0.4, 0.15, 1.12], [th + sw0, hairLine(0.7, 0.1, -0.7)(wr0) - 0.02 - r() * 0.18, 1.1 + r() * 0.12]], 0.07 + r() * 0.03, 0.03, tn());
      }
      for (i = 0; i < 2; i++) lock(T, b, shape, [[1.0 + i * 0.1, 0.6, 1.02], [1.15 + i * 0.12, 0.4, 1.08], [1.25 + i * 0.12, 0.15, 1.08]], 0.06, 0.025, tn());
      for (i = 0; i < 2; i++) lock(T, b, shape, [[-1.0 - i * 0.1, 0.6, 1.02], [-1.15 - i * 0.12, 0.4, 1.08], [-1.25 - i * 0.12, 0.15, 1.08]], 0.06, 0.025, tn());
      // Baseball cap.
      b.add('cap', k.grid(T, 32, 12, function (u, v) {
        var a = (u - 0.5) * TAU, p = lerpA(0.45 + 0.2 * Math.cos(a), Math.PI / 2, v);
        return headPt(shape, a, p, 1.13 + 0.04 * Math.sin(v * Math.PI));
      }), shade(function (x, y, z) { var a = Math.atan2(x, z); return 0.85 + 0.15 * Math.abs(Math.cos(a * 3)); }));
      b.add('cap', k.grid(T, 16, 6, function (u, v) {
        var a = (u - 0.5) * 2.3;
        var base = headPt(shape, a, 0.45 + 0.2 * Math.cos(a), 1.12);
        var ext = v * 0.26 * Math.pow(Math.cos(a / 1.15 * 1.4), 0.6);
        return [base[0] - Math.sin(a) * ext * 0.5, base[1] - ext * 0.3 - Math.abs(a) * 0.04 * v, base[2] - Math.cos(a) * ext];
      }, { wrap: false, flip: true }), grey(0.8));
      b.add('cap', k.grid(T, 16, 6, function (u, v) {
        var a = (u - 0.5) * 2.3;
        var base = headPt(shape, a, 0.45 + 0.2 * Math.cos(a), 1.12);
        var ext = v * 0.26 * Math.pow(Math.cos(a / 1.15 * 1.4), 0.6);
        return [base[0] - Math.sin(a) * ext * 0.5, base[1] - 0.02 - ext * 0.3 - Math.abs(a) * 0.04 * v, base[2] - Math.cos(a) * ext];
      }, { wrap: false }), grey(0.5));
      var top = headPt(shape, 0, Math.PI / 2, 1.14);
      b.add('cap', k.blob(T, 0.025, 0.015, 0.025, 1, 8, 6), grey(0.8), top[0], top[1], top[2]);
      var em = headPt(shape, 0, 0.98, 1.175);
      b.add('fixed', k.blob(T, 0.05, 0.04, 0.012, 0.8, 10, 6), 0xf2ead8, em[0], em[1], em[2], { r: [0.9, 0, 0] });
      b.add('fixed', k.blob(T, 0.03, 0.009, 0.016, 0.5, 8, 4), 0x3a8a5a, em[0], em[1] + 0.004, em[2] - 0.004, { r: [0.9, 0, 0] });
      b.add('fixed', k.blob(T, 0.009, 0.028, 0.016, 0.5, 8, 4), 0x3a8a5a, em[0], em[1] + 0.004, em[2] - 0.004, { r: [0.9, 0, 0] });
      return;
    }
    if (style === 'hardhat') {
      b.add('hair', hairCap(T, shape, 1.0, hairLine(0.7, 0.0, -0.85)), grey(0.75));
      for (i = 0; i < 12; i++) {
        th = 1.1 + i / 11 * (TAU - 2.2);
        lock(T, b, shape, [[th, 0.45, 1.05], [th, -0.1, 1.14], [th + (r() - 0.5) * 0.3, -0.7 - r() * 0.25, 1.2]], 0.075, 0.035, tn());
      }
      b.add('fixed', k.loft(T, [[0.14, 0.0], [0.14, 0.36, 0.4, -0.05], [0.16, 0.365, 0.405, -0.05], [0.18, 0.335, 0.335], [0.3, 0.31, 0.31], [0.4, 0.2, 0.22], [0.44, 0.0]], { seg: 28, rows: 18 }),
        shade(function (x, y) { var f = 0.75 + 0.25 * k.sstep(0.12, 0.4, y); return [1.0 * f, 0.5 * f, 0.1 * f]; }), 0, 0, 0, { r: [0.12, 0, 0.1] });
      b.add('fixed', k.tube(T, [[0, 0.2, -0.35, 0.04, 0.03], [0, 0.38, -0.2, 0.05, 0.04], [0, 0.45, 0, 0.05, 0.04], [0, 0.38, 0.2, 0.05, 0.04], [0, 0.2, 0.35, 0.04, 0.03]], { up: [0, 1, 0.01] }), 0xff9a30, 0, 0, 0, { r: [0.12, 0, 0.1] });
      return;
    }
    if (style === 'none') return;
    // Swept, layered hair.
    var messy = style === 'messy' || style === 'crest';
    var line = hairLine(0.62, 0.12, -0.75);
    b.add('hair', hairCap(T, shape, 1.01, line), grey(0.7));
    var n = messy ? 22 : 18;
    for (i = 0; i < n; i++) {
      th = 0.9 + (i + r() * 0.5) / n * (TAU - 1.8);
      var wrapped = th > Math.PI ? th - TAU : th;
      var end = line(wrapped) - 0.05 - r() * (messy ? 0.18 : 0.1);
      var drift = (r() - 0.5) * (messy ? 0.6 : 0.3);
      lock(T, b, shape, [[th * 0.9, 1.35, 1.06], [th + drift * 0.4, 0.85, 1.2], [th + drift, 0.3, 1.18], [th + drift * 1.3, end - 0.08, messy ? 1.2 + r() * 0.18 : 1.14]], 0.11 + r() * 0.03, 0.05, tn());
    }
    for (i = 0; i < 10; i++) {
      th = 1.4 + (i + 0.5) / 10 * (TAU - 2.8);
      lock(T, b, shape, [[th, 1.2, 1.1], [th + 0.1, 0.7, 1.24], [th + 0.15, 0.25 + r() * 0.2, 1.2]], 0.1, 0.04, grey(1.0 + r() * 0.3));
    }
    // Fringe swept from a side part across the forehead.
    var f = messy ? 7 : 6;
    for (i = 0; i < f; i++) {
      var t = i / (f - 1);
      tint = grey(0.85 + r() * 0.45);
      var drop = messy ? 0.36 + r() * 0.15 : 0.42 + r() * 0.08;
      lock(T, b, shape, [[-1.0 + t * 0.5, 1.3 - t * 0.2, 1.08], [-0.6 + t * 0.9, 1.0, 1.26], [-0.2 + t * 1.1, 0.7, 1.2], [0.05 + t * 1.15 + (r() - 0.5) * 0.2, drop + (t < 0.2 ? 0.1 : 0) - t * 0.25, 1.12]], 0.11, 0.045, tint);
    }
    for (i = 0; i < 3; i++) lock(T, b, shape, [[-0.7, 1.2, 1.08], [-0.95 - i * 0.12, 0.85, 1.2], [-1.05 - i * 0.15, 0.3 - i * 0.12, 1.14]], 0.09, 0.04, tn());
    if (style === 'crest') {
      // Big swept quiff falling over one eye.
      for (i = 0; i < 6; i++) {
        var u = i / 5;
        lock(T, b, shape, [[-1.3 + u * 0.6, 1.25, 1.1], [-0.9 + u * 0.8, 1.15, 1.42], [-0.3 + u * 1.0, 0.85, 1.4], [0.25 + u * 1.0, 0.5 - u * 0.35 + (i === 1 ? -0.3 : 0), 1.2 + r() * 0.1]], 0.12, 0.06, grey(0.9 + r() * 0.5));
      }
    }
    if (messy) {
      for (i = 0; i < 7; i++) {
        th = r() * TAU;
        lock(T, b, shape, [[th, 1.3, 1.1], [th + 0.3, 1.25, 1.32], [th + 0.6, 1.05, 1.45]], 0.05, 0.025, tn());
      }
    }
  }

  // ---- body ---------------------------------------------------------------------------------
  function torsoRings(bulk) {
    var w = bulk;
    return [[0.56, 0.0, 0.0], [0.57, 0.2 * w, 0.15 * w], [0.62, 0.215 * w, 0.16 * w], [0.74, 0.2 * w, 0.15 * w], [0.9, 0.225 * w, 0.165 * w], [1.0, 0.23 * w, 0.155 * w], [1.07, 0.17 * w, 0.12 * w], [1.11, 0.08, 0.08], [1.12, 0, 0]];
  }
  function torsoAt(bulk, y, a, grow) {
    var R = torsoRings(bulk), i = 1;
    while (i < R.length - 2 && R[i + 1][0] < y) i++;
    var t = K().clamp((y - R[i][0]) / (R[i + 1][0] - R[i][0]), 0, 1);
    var rx = lerpA(R[i][1], R[i + 1][1], t) * grow, rz = lerpA(R[i][2], R[i + 1][2], t) * grow;
    return [-K().spow(Math.sin(a), 0.8) * rx, y, -K().spow(Math.cos(a), 0.8) * rz];
  }
  // A shell hugging the torso between y0 and y1 over an angle range.
  function shell(T, bulk, y0, y1, a0, a1, grow, o) {
    o = o || {};
    return K().grid(T, o.seg || 24, o.rows || 8, function (u, v) {
      var a = lerpA(a0, a1, u);
      var lo = typeof y0 === 'function' ? y0(a) : y0, hi = typeof y1 === 'function' ? y1(a) : y1;
      var edge = Math.min(v, 1 - v) * 6, side = o.open ? Math.min(u, 1 - u) * 10 : 1;
      var g = 1 + (grow - 1) * K().clamp(Math.min(edge, side) + 0.2, 0, 1);
      var p = torsoAt(bulk, lerpA(lo, hi, v), a, g);
      return [p[0], p[1], p[2], u * 2, v];
    }, { wrap: !o.open });
  }
  function strap(T, bulk, way, w, grow) {
    return K().tube(T, way.map(function (q) { var p = torsoAt(bulk, q[1], q[0], grow || 1.04); return [p[0], p[1], p[2], w, w * 0.35]; }), { center: [0, 0.85, 0], seg: 6, rows: 14, e: 0.6 });
  }

  function buildBody(T, o) {
    var k = K(), b = k.batch(T), w = o.bulk;
    var folds = function (a, v) { return 0.985 + 0.015 * Math.sin(a * 7 + v * 9) * (1 - v); };
    var clothShade = shade(function (x, y, z, nx, ny) { return 0.72 + 0.3 * k.sstep(0.55, 1.05, y) + 0.04 * Math.sin(y * 60 + x * 20); });
    // Hips.
    b.add('pants', k.loft(T, [[0.4, 0, 0], [0.42, 0.14 * w, 0.1 * w], [0.48, 0.2 * w, 0.13 * w], [0.6, 0.19 * w, 0.14 * w], [0.66, 0.17 * w, 0.12 * w]], { e: 0.85, seg: 18 }), grey(0.85));
    b.add('cloth', k.loft(T, torsoRings(w), { e: 0.8, seg: 28, rows: 22, mod: folds, us: 3, vs: 2 }), clothShade);
    // Neck.
    b.add('skin', k.loft(T, [[1.02, 0.09 * w], [1.1, 0.075 * w], [1.25, 0.075 * w]], { seg: 14, rows: 4 }), shade(function (x, y) { return 0.95 - 0.35 * k.sstep(1.08, 1.2, y); }));

    if (o.outfit === 'jacket') {
      // Inner shirt, open jacket panels, hem, collar, hood, backpack.
      b.add('fixed', shell(T, w, 0.6, 1.1, -0.32, 0.32, 1.03, { open: true, seg: 8 }), 0x3a3f48);
      b.add('cloth', shell(T, w, 0.57, 1.1, 0.22, TAU - 0.22, 1.07, { open: true, seg: 30, rows: 12 }), shade(function (x, y) { return 0.78 + 0.25 * k.sstep(0.55, 1.05, y); }));
      b.add('cloth', shell(T, w, 0.56, 0.63, -Math.PI, Math.PI, 1.1), grey(0.62));
      [-1, 1].forEach(function (s) {
        b.add('fixed', strap(T, w, [[s * 0.24, 0.6], [s * 0.24, 0.8], [s * 0.26, 1.0], [s * 0.4, 1.09]], 0.012, 1.08), 0x2a2a2e);
        b.add('cloth', shell(T, w, 0.68, 0.78, s > 0 ? 0.5 : -1.15, s > 0 ? 1.15 : -0.5, 1.12, { open: true, seg: 8, rows: 4 }), grey(0.82));
        b.add('cloth', shell(T, w, 0.77, 0.8, s > 0 ? 0.48 : -1.17, s > 0 ? 1.17 : -0.48, 1.15, { open: true, seg: 8, rows: 2 }), grey(0.68));
        b.add('fixed', strap(T, w, [[s * 0.62, 0.72], [s * 0.7, 0.95], [s * 0.95, 1.08], [s * 1.9, 1.09], [s * 2.5, 1.0]], 0.03, 1.12), 0x4a3a2c);
        b.add('fixed', k.tube(T, [[s * 0.04, 1.08, -0.15, 0.008], [s * 0.045, 0.98, -0.185, 0.008], [s * 0.04, 0.92, -0.185, 0.008]], { seg: 5 }), 0xf0ebe0);
      });
      // Collar and hood.
      b.add('cloth', k.tube(T, (function () { var p = []; for (var i = 0; i <= 10; i++) { var a = 0.5 + i / 10 * (TAU - 1.0); var back = (1 - Math.cos(a)) / 2; p.push([-Math.sin(a) * 0.13, 1.1 + back * 0.02, -Math.cos(a) * 0.12 + back * 0.03, 0.035 + back * 0.04, 0.035 + back * 0.02]); } return p; })(), { up: [0, 1, 0], seg: 10, rows: 24 }), grey(0.85));
      b.add('cloth', k.blob(T, 0.15, 0.1, 0.08, 0.9), grey(0.75), 0, 1.06, 0.17);
      // ID badge.
      var bp = torsoAt(w, 0.9, 0.95, 1.12);
      b.add('fixed', k.blob(T, 0.035, 0.045, 0.008, 0.4, 8, 6), 0x2a2a30, bp[0], bp[1], bp[2] - 0.01, { r: [0, -0.6, 0] });
      b.add('fixed', k.blob(T, 0.027, 0.035, 0.01, 0.4, 8, 6), 0xf4f1e8, bp[0], bp[1], bp[2] - 0.012, { r: [0, -0.6, 0] });
      b.add('fixed', k.blob(T, 0.014, 0.014, 0.012, 0.6, 8, 6), 0x4a8ac0, bp[0], bp[1] + 0.008, bp[2] - 0.013, { r: [0, -0.6, 0] });
      // Backpack.
      var pk = 0x6b5a3e;
      b.add('fixed', k.blob(T, 0.17, 0.2, 0.1, 0.55, 16, 12), shade(function (x, y) { var f = 0.8 + y; return [0.42 * f, 0.36 * f, 0.25 * f]; }), 0, 0.84, 0.25);
      b.add('fixed', k.blob(T, 0.175, 0.07, 0.11, 0.6, 16, 8), 0x54452e, 0, 0.99, 0.26);
      b.add('fixed', k.blob(T, 0.12, 0.08, 0.05, 0.55, 12, 8), pk, 0, 0.76, 0.35);
      b.add('fixed', k.blob(T, 0.125, 0.03, 0.055, 0.55, 12, 6), 0x54452e, 0, 0.82, 0.355);
      [-1, 1].forEach(function (s) {
        b.add('fixed', k.blob(T, 0.015, 0.12, 0.012, 0.5, 6, 6), 0x2e241a, s * 0.08, 0.92, 0.36);
        b.add('fixed', k.blob(T, 0.022, 0.018, 0.015, 0.5, 6, 4), 0xb8a070, s * 0.08, 0.88, 0.37);
      });
      b.add('fixed', k.tube(T, [[-0.2, 0, 0, 0.0], [-0.19, 0, 0, 0.055], [0.19, 0, 0, 0.055], [0.2, 0, 0, 0]], { up: [0, 1, 0], seg: 12, rows: 12 }), 0x7a3a30, 0, 0.62, 0.27);
      b.add('fixed', k.tube(T, [[0, -0.08, 0, 0.03], [0, 0.08, 0, 0.03], [0, 0.1, 0, 0.015]], { seg: 10 }), 0x4fb8c8, 0.19, 0.8, 0.26);
    } else if (o.outfit === 'vest') {
      b.add('vest', shell(T, w, 0.64, function (a) { return 1.02 - 0.12 * gauss(Math.abs(a), 0.4) - 0.08 * gauss(Math.abs(a) - 1.57, 0.3); }, -Math.PI, Math.PI, 1.12, { seg: 32, rows: 10 }),
        shade(function (x, y, z, nx, ny) { return 0.7 + 0.5 * k.sstep(0.6, 1.0, y) + Math.max(0, ny) * 0.3; }));
      b.add('vest', shell(T, w, 0.8, 0.95, -0.9, 0.9, 1.2, { open: true, seg: 12 }), shade(function (x, y, z, nx, ny) { return 1.1 + Math.max(0, ny) * 0.6; }));
      b.add('vest', shell(T, w, 0.68, 0.77, -0.7, 0.7, 1.18, { open: true, seg: 10, rows: 4 }), grey(0.95));
      b.add('vest', shell(T, w, 0.72, 0.98, 2.3, 4.0, 1.18, { open: true, seg: 12 }), grey(1.0));
      [-1, 1].forEach(function (s) {
        b.add('vest', strap(T, w, [[s * 0.6, 0.92], [s * 0.75, 1.04], [s * 1.2, 1.09], [s * 2.0, 1.08], [s * 2.5, 0.98]], 0.045, 1.13), grey(1.2));
        b.add('fixed', k.blob(T, 0.04, 0.05, 0.03, 0.5, 8, 6), 0x5a4a36, -s * 0.2 * w, 0.68, -0.1 * w, { r: [0, s * 1.0, 0] });
      });
      // Scarf.
      b.add('cloth', k.tube(T, (function () { var p = []; for (var i = 0; i <= 13; i++) { var a = i / 12 * TAU; var fr = Math.max(0, Math.cos(a)); p.push([-Math.sin(a) * 0.13 * w, 1.08 - fr * 0.06, -Math.cos(a) * 0.12 * w - fr * 0.03, 0.05, 0.045]); } return p; })(), { up: [0, 1, 0], seg: 10, rows: 28 }), shade(function (x, y, z, nx, ny) { return 0.75 + 0.3 * ny; }));
      b.add('fixed', shell(T, w, 0.58, 0.63, -Math.PI, Math.PI, 1.06), 0x2a201a);
    } else if (o.outfit === 'hivis') {
      b.add('vest', shell(T, w, 0.6, function (a) { return 1.06 - 0.15 * gauss(Math.abs(a), 0.35); }, 0.12, TAU - 0.12, 1.08, { open: true, seg: 28, rows: 10 }), clothShade);
      b.add('fixed', shell(T, w, 0.72, 0.77, 0.14, TAU - 0.14, 1.11, { open: true, rows: 2 }), 0xd8dcd0);
      b.add('fixed', shell(T, w, 0.84, 0.88, 0.14, TAU - 0.14, 1.11, { open: true, rows: 2 }), 0xd8dcd0);
      b.add('cloth', shell(T, w, 0.55, 0.62, -Math.PI, Math.PI, 1.05), grey(0.7));
    } else {
      // Brute: torn tank top, heavy belt, bandolier.
      b.add('fixed', shell(T, w, 0.58, 0.68, -Math.PI, Math.PI, 1.08), 0x3a2a20);
      b.add('fixed', k.blob(T, 0.06, 0.05, 0.02, 0.5), 0xa08a60, 0, 0.63, -0.175 * w);
      b.add('vest', strap(T, w, [[-1.3, 0.66], [-0.4, 0.8], [0.5, 0.95], [1.2, 1.08], [2.2, 1.05], [3.2, 0.88], [4.4, 0.7]], 0.05, 1.06), grey(1));
      for (var i = 0; i < 4; i++) { var q = torsoAt(w, 0.76 + i * 0.06, -0.6 + i * 0.35, 1.12); b.add('fixed', k.blob(T, 0.035, 0.04, 0.025, 0.5, 8, 6), 0x6a5a40, q[0], q[1], q[2], { r: [0, -(-0.6 + i * 0.35), 0.5] }); }
    }
    if (o.infected) {
      var rr = k.rng(o.outfit.length * 7);
      for (var n = 0; n < 7; n++) {
        var an = rr() * TAU, tp = torsoAt(w, 0.6, an, 1.02);
        b.add('cloth', k.tube(T, [[tp[0], 0.64, tp[2], 0.05, 0.015], [tp[0] * 1.08, 0.56, tp[2] * 1.08, 0.04, 0.012], [tp[0] * 1.1, 0.5 - rr() * 0.06, tp[2] * 1.1, 0.004, 0.004]], { center: [0, 0.6, 0], seg: 6, rows: 5 }), grey(0.7));
      }
      if (o.kind === 'brute') {
        var gc = shade(function (x, y, z, nx, ny) { var f = 0.7 + 0.4 * ny; return [0.5 * f, 0.22 * f, 0.5 * f]; });
        for (n = 0; n < 8; n++) {
          var gp = torsoAt(w, 0.92 + rr() * 0.16, 1.0 + rr() * 2.4, 1.0), gs = 0.04 + rr() * 0.06;
          b.add('fixed', k.blob(T, gs, gs * 0.85, gs, 1, 10, 8), gc, gp[0], gp[1], gp[2]);
        }
      }
    }
    return b.build();
  }

  var KNEE = -0.2, ELBOW = -0.21;
  // Splits one limb into upper and lower halves so it can bend at the joint.
  function halves(T, joint) {
    var k = K(), up = k.batch(T), lo = k.batch(T);
    lo.push(0, -joint, 0);
    return {
      up: up, lo: lo,
      build: function () { return { up: up.build(), lo: lo.build() }; }
    };
  }

  function buildLeg(T, o) {
    var k = K(), H = halves(T, KNEE), w = o.bulk;
    var wr = function (a, v) { return 1 + 0.05 * Math.sin(v * 14 + a * 2); };
    // Pivot at hip (y = 0.5).
    H.up.add('pants', k.loft(T, [[-0.28, 0.0], [-0.26, 0.06 * w], [-0.2, 0.088 * w], [-0.08, 0.104 * w], [0.02, 0.105 * w], [0.08, 0.0]], { seg: 14, rows: 12, mod: wr }),
      shade(function (x, y) { return 0.9 + 0.15 * k.sstep(-0.25, 0, y); }));
    var b = H.lo;
    b.add('pants', k.loft(T, [[-0.4, 0.0], [-0.39, 0.078 * w], [-0.3, 0.084 * w], [-0.2, 0.087 * w], [-0.15, 0.06 * w], [-0.13, 0.0]], { seg: 14, rows: 12, mod: wr }),
      shade(function (x, y) { return 0.72 + 0.2 * k.sstep(-0.4, -0.2, y); }));
    if (o.outfit === 'jacket') {
      b.add('pants', k.loft(T, [[-0.33, 0.075 * w], [-0.32, 0.098 * w], [-0.26, 0.1 * w], [-0.25, 0.08 * w]], { seg: 14, rows: 6 }), grey(1.5));
      H.up.add('pants', k.blob(T, 0.022, 0.06, 0.06, 0.5, 8, 6), grey(1.15), o.side * 0.098, -0.12, 0);
    } else if (o.outfit === 'hivis') {
      b.add('fixed', k.loft(T, [[-0.29, 0.085], [-0.285, 0.097], [-0.25, 0.097], [-0.245, 0.085]], { seg: 14, rows: 4 }), 0xd8dcd0);
    } else {
      b.add('fixed', k.blob(T, 0.065 * w, 0.065, 0.045, 0.7, 10, 8), 0x2e2e32, 0, -0.21, -0.078 * w);
    }
    if (o.infected) b.add('fixed', k.blob(T, 0.035, 0.022, 0.02, 0.8, 8, 6), 0x2a2024, o.side * 0.03, -0.305, -0.08 * w, { r: [0, -o.side * 0.4, 0.3] });
    // Boot.
    var boot = o.shoe;
    b.add('fixed', k.loft(T, [[-0.47, 0.085 * w, 0.09 * w], [-0.4, 0.082 * w, 0.085 * w], [-0.33, 0.086 * w, 0.088 * w], [-0.32, 0.0]], { seg: 14, rows: 6 }), boot);
    b.add('fixed', k.blob(T, 0.09 * w, 0.062, 0.145, 0.75, 14, 10), boot, 0, -0.44, -0.05);
    b.add('fixed', k.blob(T, 0.098 * w, 0.024, 0.155, 0.5, 14, 6), 0x1e1a18, 0, -0.485, -0.05);
    b.add('fixed', k.blob(T, 0.04, 0.012, 0.04, 0.6, 8, 4), 0xcfc6b0, 0, -0.388, -0.1, { r: [-0.5, 0, 0] });
    return H.build();
  }

  function hand(T, b, key, col, x, y, z, side, s, open) {
    var k = K();
    b.push(x, y, z, { s: s });
    b.add(key, k.blob(T, 0.045, 0.06, 0.06, 0.85, 12, 10), col, 0, -0.04, 0);
    for (var i = 0; i < 4; i++) {
      var fz = -0.042 + i * 0.028, len = open ? 0.1 - Math.abs(i - 1.3) * 0.012 : 0.06;
      b.add(key, k.tube(T, [[0, -0.07, fz, 0.017], [-side * 0.01, -0.07 - len * 0.6, fz * (open ? 1.3 : 1), 0.016], [-side * (open ? 0.04 : 0.05), -0.07 - len, fz * (open ? 1.4 : 1), 0.012], [-side * (open ? 0.05 : 0.06), -0.075 - len, fz, 0]], { seg: 6, rows: 6 }), col);
    }
    b.add(key, k.tube(T, [[0, -0.03, -0.04, 0.02], [-side * 0.02, -0.06, -0.08, 0.018], [-side * 0.04, -0.1, -0.09, 0.008]], { seg: 6, rows: 6 }), col);
    b.pop();
  }

  function buildArm(T, o) {
    var k = K(), H = halves(T, ELBOW), b = H.up, lo = H.lo, w = o.armW || 1, s = o.side;
    var cl = shade(function (x, y) { return 0.75 + 0.28 * k.sstep(-0.45, 0.05, y); });
    var wr = function (a, v) { return 1 + 0.05 * Math.sin(v * 14 + a * 2); };
    var sleeveEnd = o.outfit === 'jacket' ? -0.4 : o.outfit === 'tank' ? 0.0 : -0.16;
    if (o.outfit === 'jacket') {
      b.add('cloth', k.loft(T, [[-0.28, 0.0], [-0.26, 0.05], [-0.21, 0.074], [-0.1, 0.08], [0.0, 0.085], [0.06, 0.06], [0.085, 0]], { seg: 14, rows: 14, mod: wr }), cl);
      lo.add('cloth', k.loft(T, [[-0.4, 0.0], [-0.4, 0.07], [-0.3, 0.077], [-0.21, 0.073], [-0.16, 0.05], [-0.145, 0]], { seg: 14, rows: 12, mod: wr }), cl);
      lo.add('cloth', k.loft(T, [[-0.44, 0.0], [-0.44, 0.06], [-0.42, 0.074], [-0.38, 0.074], [-0.37, 0.06]], { seg: 14, rows: 6 }), grey(0.62));
      b.add('cloth', k.blob(T, 0.015, 0.04, 0.04, 0.7, 8, 6), grey(0.6), s * 0.08, -0.1, 0);
    } else {
      var r0 = 0.062 * w;
      var sk = shade(function (x, y) { var d = k.sstep(-0.22, -0.43, y); return [1 - d * 0.45, 1 - d * 0.55, 1 - d * 0.3]; });
      b.add('skin', k.loft(T, [[-0.21 - r0, 0.0], [-0.21 - r0 * 0.7, r0 * 0.7], [-0.21, r0], [-0.12, r0 * 1.2], [0.0, r0 * 1.25], [0.06 * w, r0 * 0.8], [0.08 * w, 0]], { seg: 14, rows: 14 }), sk);
      lo.add('skin', k.loft(T, [[-0.43, 0.0], [-0.42, r0 * 0.8], [-0.31, r0 * 1.12], [-0.21, r0 * 0.98], [-0.21 + r0 * 0.7, r0 * 0.7], [-0.21 + r0, 0]], { seg: 14, rows: 12 }), sk);
      if (sleeveEnd < 0) b.add('cloth', k.loft(T, [[sleeveEnd, r0 * 1.1], [sleeveEnd + 0.01, r0 * 1.4], [-0.05, r0 * 1.42], [0.02, r0 * 1.4], [0.07, r0], [0.09, 0]], { seg: 14, rows: 10, warp: function (p, a, v) { if (v < 0.2) p[1] += 0.025 * Math.sin(a * 6); } }), cl);
      if (o.outfit === 'vest') {
        b.add('vest', k.loft(T, [[-0.03, 0.09], [-0.01, 0.12], [0.05, 0.105], [0.1, 0.05], [0.11, 0]], { seg: 14, rows: 8 }), shade(function (x, y, z, nx, ny) { return 0.9 + 0.6 * Math.max(0, ny); }), s * 0.02, 0, 0, { r: [0, 0, -s * 0.4] });
        b.add('fixed', k.blob(T, 0.012, 0.025, 0.035, 0.6, 8, 6), 0xc89060, s * 0.1, -0.1, 0);
        lo.add('fixed', k.loft(T, [[-0.43, 0.05], [-0.42, 0.074], [-0.28, 0.084], [-0.27, 0.06]], { seg: 12, rows: 6 }), 0x26262c);
      }
    }
    hand(T, lo, 'fixed', o.glove, 0, -0.42, 0, s, 1.2 * (o.armW ? 1.3 : 1), o.infected);
    return H.build();
  }

  function buildHead(T, o) {
    var k = K(), b = k.batch(T), sh = o.shape;
    b.add('skin', headGeo(T, sh), shade(function (x, y, z) {
      var f = 0.82 + 0.18 * k.sstep(-0.3, 0.05, y);
      return o.infected ? [f * 0.95, f, f * 0.95] : [f, f * 0.97, f * 0.95];
    }));
    [-1, 1].forEach(function (s) {
      var e = headPt(sh, s * 1.62, -0.08, 0.98);
      b.add('skin', k.blob(T, 0.035, 0.07, 0.05, 0.9, 12, 10), grey(0.95), e[0] - s * 0.01, e[1], e[2], { r: [0, s * 0.4, 0] });
      b.add('skin', k.blob(T, 0.02, 0.042, 0.028, 0.9, 8, 6), shade(function () { return [0.7, 0.55, 0.55]; }), e[0] - s * 0.035, e[1], e[2] - 0.008, { r: [0, s * 0.4, 0] });
    });
    buildHair(T, b, sh, o.hairStyle);
    return b.build();
  }

  function buildBrows(T, o, angry) {
    var k = K(), b = k.batch(T), sh = o.shape;
    [-1, 1].forEach(function (s) {
      var pts = [];
      for (var i = 0; i <= 4; i++) {
        var t = i / 4;
        var x = s * (0.045 + t * 0.125);
        var y = angry ? 0.07 + t * 0.05 : (o.kind === 'drifter' ? 0.115 - t * 0.035 : 0.088 + Math.sin(t * 3) * 0.018 + t * 0.004);
        var p = onFace(sh, x, y, 0.008);
        pts.push([p[0], p[1], p[2], (i === 0 ? 0.014 : 0.021 - t * 0.013) * (o.kind === 'brute' ? 1.4 : 1), 0.012]);
      }
      b.add('brow', k.tube(T, pts, { center: [0, 0, 0], seg: 6, rows: 8 }), 0xffffff);
    });
    if (!angry) {
      var n = onFace(sh, 0, -0.065, 0.0);
      b.add('skin', k.blob(T, 0.03, 0.026, 0.035, 1, 12, 8), shade(function () { return [1.0, 0.9, 0.88]; }), n[0], n[1], n[2] + 0.005);
    }
    return b.build();
  }

  function buildGrowths(T, o) {
    var k = K(), b = k.batch(T), sh = o.shape, r = k.rng(9);
    var col = shade(function (x, y, z, nx, ny) { var f = 0.7 + 0.4 * ny; return [0.55 * f, 0.25 * f, 0.6 * f]; });
    if (o.kind === 'howler') {
      // Growths breaking out along one side of the jaw and neck.
      for (var i = 0; i < 6; i++) {
        var p = headPt(sh, -1.25 - r() * 0.9, -0.55 - r() * 0.4, 0.97), s0 = 0.03 + r() * 0.035;
        b.add('fixed', k.blob(T, s0, s0 * 0.9, s0, 1, 10, 8), col, p[0], p[1], p[2]);
      }
    } else if (o.kind === 'brute') {
      for (var j = 0; j < 9; j++) {
        var c = headPt(sh, 0.9 + r() * 1.6, 0.3 + r() * 0.9, 0.98), s = 0.04 + r() * 0.06;
        b.add('fixed', k.blob(T, s, s * 0.8, s, 1, 10, 8), col, c[0], c[1], c[2]);
      }
    }
    return b.build();
  }

  var LOOKS = {
    survivor: { outfit: 'jacket', shape: { jaw: 0.14 }, hairStyle: 'cap', bulk: 1, shoe: 0x5a3a26, glove: 0x4a3426 },
    drifter: { outfit: 'hivis', shape: { jaw: 0.2, long: 0.08 }, hairStyle: 'hardhat', bulk: 0.95, shoe: 0x3a2c22, glove: 0x4e3a5a },
    howler: { outfit: 'vest', shape: { jaw: 0.12, long: 0.12, snarl: true }, hairStyle: 'crest', bulk: 1.05, shoe: 0x24242a, glove: 0x2a2a30 },
    brute: { outfit: 'tank', shape: { jaw: -0.12, e: 0.62, long: 0.05, snarl: true }, hairStyle: 'none', bulk: 1.3, armW: 1.45, shoe: 0x2a2420, glove: 0x3e3448 }
  };

  function makePerson(T, opts) {
    var k = K();
    var kind = opts.infected ? (opts.kind || 'drifter') : 'survivor';
    var variant = opts.variant || 0;
    var o = {};
    var L = LOOKS[kind];
    for (var key in L) o[key] = L[key];
    o.kind = kind; o.infected = !!opts.infected;
    if (kind === 'survivor' && variant % 2) o.hairStyle = 'swept';
    if (kind === 'drifter' && variant % 2) o.hairStyle = 'messy';
    var id = kind + ':' + o.hairStyle;
    var clothMap = cached(o.infected ? 'grimeTex' : 'clothTex', function () { return o.infected ? A.view.lookKit.grimeTex(T) : A.view.lookKit.clothTex(T); });

    var mats = {
      skin: k.toon(T, opts.skin, { shine: 10, spec: 0x0c0c0c, rim: 0.4, wrap: 0.22 }),
      cloth: k.toon(T, opts.cloth, { map: clothMap, shine: 6, spec: 0x080808, rim: 0.35 }),
      pants: k.toon(T, opts.pants || 0x2c3344, { map: clothMap, shine: 6, spec: 0x080808 }),
      vest: k.toon(T, opts.vest || 0x3a3e48, { shine: 24, spec: 0x262626, rim: 0.3 }),
      hair: k.toon(T, opts.hair || 0x3a2a20, { map: cached('hairTex', function () { return A.view.lookKit.hairTex(T); }), shine: 30, spec: 0x2a2a30, rim: 0.35 }),
      cap: k.toon(T, opts.cap || 0x5a4a3a, { map: clothMap, shine: 6 }),
      fixed: k.toon(T, 0xffffff, { shine: 18, spec: 0x1a1a1a }),
      brow: k.toon(T, o.infected ? 0x1c1824 : (opts.hair || 0x2a1c14), { rim: 0.1 })
    };
    var rootG = new T.Group(), body = new T.Group(), hips = new T.Group(), upper = new T.Group();
    // The upper body bends at the hips; `upper` keeps model-space coordinates inside that pivot.
    rootG.add(body); body.add(hips); hips.add(upper);
    hips.position.y = 0.55; upper.position.y = -0.55;

    k.attach(T, upper, cached(id + ':body', function () { return buildBody(T, o); }), mats);
    function limb(name, fn, side, x, y, joint) {
      var g = new T.Group(), j = new T.Group();
      g.position.set(x, y, 0);
      j.position.y = joint;
      g.add(j);
      g.userData.joint = j;
      var geo = cached(id + ':' + name + side, function () { var c = {}; for (var q in o) c[q] = o[q]; c.side = side; return fn(T, c); });
      k.attach(T, g, geo.up, mats);
      k.attach(T, j, geo.lo, mats);
      return g;
    }
    var legL = limb('leg', buildLeg, -1, -0.105 * o.bulk, 0.5, KNEE), legR = limb('leg', buildLeg, 1, 0.105 * o.bulk, 0.5, KNEE);
    body.add(legL, legR);
    var armL = limb('arm', buildArm, -1, -0.24 * o.bulk, 0.99, ELBOW), armR = limb('arm', buildArm, 1, 0.24 * o.bulk, 0.99, ELBOW);
    armL.rotation.z = -0.12; armR.rotation.z = 0.12;
    upper.add(armL, armR);
    var kneeL = legL.userData.joint, kneeR = legR.userData.joint, elbowL = armL.userData.joint, elbowR = armR.userData.joint;

    var head = new T.Group();
    head.position.set(0, 1.42, 0);
    var hs = opts.headScale || 1.08;
    head.scale.setScalar(hs);
    upper.add(head);
    k.attach(T, head, cached(id + ':head', function () { return buildHead(T, o); }), mats);

    var calm = faceTex(T, 'calm' + (variant % 2), function (g) { paintCalm(g, variant % 2 ? { iris: ['#5a8a6a', '#1e3a2a'], freckles: true, scratches: true } : { freckles: true, scratches: true }); });
    var sick = o.infected ? faceTex(T, kind, function (g) { paintInfected(g, kind, false); }) : calm;
    var fg = cached(kind + ':face', function () { return faceGeo(T, o.shape); });
    var faceMat = new T.MeshLambertMaterial({ map: sick, emissive: 0x555555, emissiveMap: sick, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    var face = new T.Mesh(fg, faceMat);
    face.renderOrder = 2;
    head.add(face);
    var marks = [];
    if (o.infected && kind !== 'drifter') {
      var gm = new T.MeshBasicMaterial({ map: faceTex(T, kind + 'g', function (g) { paintInfected(g, kind, true); }), transparent: true, blending: T.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
      var glow = new T.Mesh(fg, gm);
      glow.renderOrder = 3;
      head.add(glow); marks.push(glow);
      var gr = k.attach(T, new T.Group(), cached(id + ':growth', function () { return buildGrowths(T, o); }), mats);
      head.add(gr); marks.push(gr);
    }
    var angry = o.infected && kind !== 'drifter';
    var browsCalm = k.attach(T, new T.Group(), cached(kind + ':browC', function () { return buildBrows(T, { shape: o.shape, kind: kind === 'drifter' ? 'survivor' : kind }, false); }), mats, false);
    var browsSick = o.infected ? k.attach(T, new T.Group(), cached(kind + ':browS', function () { return buildBrows(T, o, angry); }), mats, false) : browsCalm;
    head.add(browsCalm);
    if (o.infected) { head.add(browsSick); browsCalm.visible = false; }

    var list = Object.keys(mats).map(function (m) { return mats[m]; });
    function setMood(mode) {
      var isCalm = mode === 'restored' || !o.infected;
      var t = isCalm ? calm : sick;
      faceMat.map = t; faceMat.emissiveMap = t;
      faceMat.color.setHex(mode === 'lost' ? 0x777777 : 0xffffff);
      marks.forEach(function (m) { m.visible = !isCalm; });
      if (o.infected) { browsCalm.visible = isCalm; browsSick.visible = !isCalm; }
      mats.brow.color.setHex(isCalm ? (opts.hair || 0x2a1c14) : 0x1c1824);
    }
    function setOpacity(a) {
      list.forEach(function (m) { m.transparent = a < 1; m.opacity = a; });
      faceMat.opacity = a;
      marks.forEach(function (m) { if (a < 1) m.visible = false; });
    }
    function setAura(r, g, b) { list.forEach(function (m) { m.userData.aura.setRGB(r, g, b); }); }
    var phase = Math.random() * 6, amp = 0, idle = Math.random() * 6;
    // Walk cycle driven by ground speed. `crouch` 0..1 bends both knees and lowers the body to match;
    // `limp` 0..1 shortens one stride.
    function animate(dt, speed, crouch, limp) {
      crouch = crouch || 0; limp = limp || 0;
      amp += (Math.min(1, speed / 3) - amp) * Math.min(1, dt * 10);
      phase += dt * (4 + speed * 2.2);
      idle += dt;
      var sw = Math.sin(phase) * amp, lift = Math.cos(phase) * amp;
      var bend = crouch * 0.85;
      legL.rotation.x = sw * 0.6 + bend;
      legR.rotation.x = -sw * 0.6 * (1 - limp * 0.6) + bend * (1 - limp * 0.4);
      kneeL.rotation.x = -(Math.max(0, lift) * 1.0 + 0.1 * amp + bend * 1.9);
      kneeR.rotation.x = -(Math.max(0, -lift) * 1.0 * (1 - limp * 0.7) + 0.1 * amp + bend * 1.9 * (1 - limp * 0.4));
      legL.rotation.z = -0.04 - crouch * 0.15; legR.rotation.z = 0.04 + crouch * 0.15;
      var drop = 0.5 * (1 - Math.cos(bend));
      var bob = Math.abs(Math.cos(phase)) * 0.04 * amp;
      legL.position.y = legR.position.y = 0.5 - drop + bob * 0.5;
      hips.position.y = 0.55 - drop + bob + Math.sin(idle * 2.2) * 0.005;
      hips.rotation.y = sw * 0.12;
      return sw;
    }

    return {
      group: rootG, body: body, upper: upper, hips: hips, head: head, skin: mats.skin, cloth: mats.cloth, pants: mats.pants, vest: mats.vest,
      hair: mats.hair, armL: armL, armR: armR, legL: legL, legR: legR, elbowL: elbowL, elbowR: elbowR, kneeL: kneeL, kneeR: kneeR,
      marks: marks, setMood: setMood, setOpacity: setOpacity, setAura: setAura,
      animate: animate, mats: list.concat([faceMat])
    };
  }

  A.view = A.view || {};
  A.view.styleKit = { makePerson: makePerson, hand: hand };
})(globalThis);
