/* ANTIDOTE view: painted canvas textures and the sky dome. Cosmetic only. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};
  var CACHE = {};
  var TAU = Math.PI * 2;

  function canvas(w, h) { var c = root.document.createElement('canvas'); c.width = w; c.height = h || w; return c; }
  function rnd(s) { return A.view.meshKit.rng(s); }

  function tex(T, c, clampEdge) {
    var t = new T.CanvasTexture(c);
    if (!clampEdge) t.wrapS = t.wrapT = T.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  }
  function once(key, fn) { return CACHE[key] || (CACHE[key] = fn()); }

  function grain(g, S, amt, r) {
    var img = g.getImageData(0, 0, S, S), d = img.data;
    for (var i = 0; i < d.length; i += 4) { var n = (r() - 0.5) * amt; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
    g.putImageData(img, 0, 0);
  }
  // Draw at wrapped offsets so the tile is seamless.
  function tiled(S, x, y, rad, fn) {
    for (var i = -1; i <= 1; i++) for (var j = -1; j <= 1; j++) {
      var px = x + i * S, py = y + j * S;
      if (px > -rad && px < S + rad && py > -rad && py < S + rad) fn(px, py);
    }
  }
  function puff(g, x, y, rad, rgb, a) {
    var gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, 'rgba(' + rgb + ',' + a + ')'); gr.addColorStop(1, 'rgba(' + rgb + ',0)');
    g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }

  // Neutral-bright detail maps; vertex colours supply the hue.
  function grassTex(T) {
    return once('grass', function () {
      var S = 512, c = canvas(S), g = c.getContext('2d'), r = rnd(3), i;
      g.fillStyle = '#c8c8c8'; g.fillRect(0, 0, S, S);
      for (i = 0; i < 40; i++) (function (x, y, rad, col) { tiled(S, x, y, rad, function (a, b) { puff(g, a, b, rad, col, 0.22); }); })(r() * S, r() * S, 40 + r() * 80, r() < 0.5 ? '255,250,220' : '90,100,80');
      g.lineCap = 'round';
      for (i = 0; i < 900; i++) {
        var x = r() * S, y = r() * S, v = 140 + Math.floor(r() * 110), base = r() * TAU;
        g.strokeStyle = 'rgba(' + v + ',' + v + ',' + (v - 25) + ',0.6)'; g.lineWidth = 2 + r() * 2;
        g.beginPath();
        for (var j = 0; j < 6; j++) {
          var a = base + (j - 3) * 0.5, l = 6 + r() * 10;
          g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l * 0.6, y + Math.sin(a) * l * 0.6, x + Math.cos(a + 0.3) * l, y + Math.sin(a + 0.3) * l);
        }
        g.stroke();
      }
      return tex(T, c);
    });
  }

  // Road runs along v; u spans the full width.
  function roadTex(T, plain) {
    return once('road' + !!plain, function () {
      var S = 512, c = canvas(S), g = c.getContext('2d'), r = rnd(8), i;
      g.fillStyle = '#5a5658'; g.fillRect(0, 0, S, S);
      for (i = 0; i < 30; i++) (function (x, y, rad, col) { tiled(S, x, y, rad, function (a, b) { puff(g, a, b, rad, col, 0.3); }); })(r() * S, r() * S, 30 + r() * 70, r() < 0.5 ? '40,36,38' : '130,120,115');
      grain(g, S, 26, r);
      if (!plain) {
        g.fillStyle = 'rgba(30,28,30,0.18)';
        [90, 170, 320, 400].forEach(function (x) { g.fillRect(x, 0, 26, S); });
        g.fillStyle = 'rgba(222,170,60,0.85)'; g.fillRect(244, 0, 8, S); g.fillRect(260, 0, 8, S);
        g.fillStyle = 'rgba(230,225,215,0.6)'; g.fillRect(22, 0, 7, S); g.fillRect(483, 0, 7, S);
        for (i = 0; i < 160; i++) { g.fillStyle = 'rgba(90,86,88,0.6)'; g.fillRect(240 + r() * 30, r() * S, 3 + r() * 6, 2 + r() * 5); }
        var e = g.createLinearGradient(0, 0, S, 0);
        e.addColorStop(0, 'rgba(110,90,70,0.5)'); e.addColorStop(0.06, 'rgba(110,90,70,0)'); e.addColorStop(0.94, 'rgba(110,90,70,0)'); e.addColorStop(1, 'rgba(110,90,70,0.5)');
        g.fillStyle = e; g.fillRect(0, 0, S, S);
      }
      for (i = 0; i < 4; i++) { g.fillStyle = 'rgba(35,32,34,0.22)'; g.fillRect(r() * 400, r() * 400, 40 + r() * 70, 30 + r() * 80); }
      for (i = 0; i < 6; i++) puff(g, 60 + r() * 390, 60 + r() * 390, 20 + r() * 30, '20,18,20', 0.35);
      for (i = 0; i < 120; i++) { g.fillStyle = r() < 0.5 ? 'rgba(150,90,50,0.5)' : 'rgba(110,80,50,0.5)'; g.fillRect(plain ? r() * S : (r() < 0.5 ? r() * 50 : S - r() * 50), r() * S, 3 + r() * 4, 2 + r() * 3); }
      g.strokeStyle = 'rgba(25,22,24,0.55)'; g.lineWidth = 2;
      for (i = 0; i < 7; i++) {
        var x = 40 + r() * 430, y = 40 + r() * 430;
        g.beginPath(); g.moveTo(x, y);
        for (var j = 0; j < 7; j++) { x += (r() - 0.5) * 40; y += (r() - 0.3) * 30; g.lineTo(x, y); }
        g.stroke();
      }
      return tex(T, c);
    });
  }

  function walkTex(T) {
    return once('walk', function () {
      var S = 256, c = canvas(S), g = c.getContext('2d'), r = rnd(4);
      g.fillStyle = '#a8a298'; g.fillRect(0, 0, S, S);
      for (var i = 0; i < 12; i++) puff(g, r() * S, r() * S, 30 + r() * 50, '90,80,70', 0.25);
      grain(g, S, 18, r);
      g.fillStyle = 'rgba(60,55,50,0.6)'; g.fillRect(0, 0, S, 4); g.fillRect(0, 0, 4, S);
      g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(0, 4, S, 3);
      return tex(T, c);
    });
  }

  function sidingTex(T) {
    return once('siding', function () {
      var S = 256, c = canvas(S), g = c.getContext('2d'), r = rnd(5);
      for (var y = 0; y < S; y += 32) {
        var v = 225 + Math.floor(r() * 25);
        var gr = g.createLinearGradient(0, y, 0, y + 32);
        gr.addColorStop(0, 'rgb(150,150,150)'); gr.addColorStop(0.25, 'rgb(' + v + ',' + v + ',' + v + ')'); gr.addColorStop(1, 'rgb(250,250,250)');
        g.fillStyle = gr; g.fillRect(0, y, S, 32);
        g.fillStyle = 'rgba(0,0,0,0.15)'; g.fillRect(Math.floor(r() * S), y, 2, 32);
      }
      for (var i = 0; i < 14; i++) (function (x, y) { tiled(S, x, y, 50, function (a, b) { puff(g, a, b, 50, '80,70,60', 0.2); }); })(r() * S, r() * S);
      grain(g, S, 10, r);
      return tex(T, c);
    });
  }

  function roofTex(T) {
    return once('roof', function () {
      var S = 256, c = canvas(S), g = c.getContext('2d'), r = rnd(6);
      for (var row = 0; row < 8; row++) for (var col = -1; col < 8; col++) {
        var v = 170 + Math.floor(r() * 70), x = col * 32 + (row % 2) * 16, y = row * 32;
        var gr = g.createLinearGradient(0, y, 0, y + 32);
        gr.addColorStop(0, 'rgb(110,110,110)'); gr.addColorStop(0.4, 'rgb(' + v + ',' + v + ',' + v + ')'); gr.addColorStop(1, 'rgb(' + (v - 30) + ',' + (v - 30) + ',' + (v - 30) + ')');
        g.fillStyle = gr; g.fillRect(x, y, 32, 32);
        g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x, y, 2, 32); g.fillRect(x, y + 30, 32, 2);
      }
      grain(g, S, 14, r);
      return tex(T, c);
    });
  }

  function brickTex(T) {
    return once('brick', function () {
      var S = 256, c = canvas(S), g = c.getContext('2d'), r = rnd(12);
      g.fillStyle = '#e8e0d8'; g.fillRect(0, 0, S, S);
      for (var row = 0; row < 16; row++) for (var col = -1; col < 8; col++) {
        var v = 150 + Math.floor(r() * 60);
        g.fillStyle = 'rgb(' + v + ',' + (v - 20) + ',' + (v - 25) + ')';
        g.fillRect(col * 32 + (row % 2) * 16 + 1, row * 16 + 1, 30, 14);
      }
      grain(g, S, 16, r);
      return tex(T, c);
    });
  }

  function woodTex(T) {
    return once('wood', function () {
      var S = 256, c = canvas(S), g = c.getContext('2d'), r = rnd(13);
      for (var x = 0; x < S; x += 64) {
        var v = 200 + Math.floor(r() * 50);
        g.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')'; g.fillRect(x, 0, 64, S);
        g.strokeStyle = 'rgba(80,60,40,0.18)'; g.lineWidth = 2;
        for (var i = 0; i < 8; i++) { var gx = x + r() * 60; g.beginPath(); g.moveTo(gx, 0); g.bezierCurveTo(gx + 8, 80, gx - 8, 170, gx, S); g.stroke(); }
        g.fillStyle = 'rgba(40,30,20,0.5)'; g.fillRect(x, 0, 3, S);
      }
      return tex(T, c);
    });
  }

  function barkTex(T) {
    return once('bark', function () {
      var S = 256, c = canvas(S), g = c.getContext('2d'), r = rnd(14);
      g.fillStyle = '#c8c0b8'; g.fillRect(0, 0, S, S);
      for (var i = 0; i < 40; i++) {
        var x = r() * S; g.strokeStyle = r() < 0.6 ? 'rgba(60,45,35,0.45)' : 'rgba(255,245,230,0.4)'; g.lineWidth = 2 + r() * 5;
        g.beginPath(); g.moveTo(x, -5); g.bezierCurveTo(x + 12, 80, x - 12, 170, x, S + 5); g.stroke();
      }
      return tex(T, c);
    });
  }

  function clothTex(T) {
    return once('cloth', function () {
      var S = 128, c = canvas(S), g = c.getContext('2d'), r = rnd(15);
      g.fillStyle = '#f4f4f4'; g.fillRect(0, 0, S, S);
      for (var i = 0; i < S; i += 4) { g.fillStyle = 'rgba(0,0,0,0.04)'; g.fillRect(i, 0, 2, S); g.fillRect(0, i, S, 2); }
      for (i = 0; i < 6; i++) (function (x, y) { tiled(S, x, y, 30, function (a, b) { puff(g, a, b, 30, '0,0,0', 0.08); }); })(r() * S, r() * S);
      return tex(T, c);
    });
  }

  function hairTex(T) {
    return once('hair', function () {
      var S = 128, c = canvas(S), g = c.getContext('2d'), r = rnd(16);
      g.fillStyle = '#e0e0e0'; g.fillRect(0, 0, S, S);
      for (var i = 0; i < 60; i++) { g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.22)' : 'rgba(255,255,255,0.5)'; g.fillRect(r() * S, 0, 1 + r() * 3, S); }
      return tex(T, c);
    });
  }

  function grimeTex(T) {
    return once('grime', function () {
      var S = 128, c = canvas(S), g = c.getContext('2d'), r = rnd(17);
      g.fillStyle = '#f0f0f0'; g.fillRect(0, 0, S, S);
      for (var i = 0; i < 12; i++) (function (x, y) { tiled(S, x, y, 36, function (a, b) { puff(g, a, b, 36, '50,35,25', 0.3); }); })(r() * S, r() * S);
      g.strokeStyle = 'rgba(40,30,25,0.5)'; g.lineWidth = 2;
      for (i = 0; i < 5; i++) { var x = r() * S, y = r() * S; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 14, y + 5); g.lineTo(x + 8, y + 12); g.stroke(); }
      return tex(T, c);
    });
  }

  function flashTex(T) {
    return once('flash', function () {
      var c = canvas(128), g = c.getContext('2d'), r = rnd(18);
      puff(g, 64, 64, 50, '255,255,255', 0.8);
      g.fillStyle = 'rgba(255,255,255,0.9)'; g.beginPath();
      for (var i = 0; i < 20; i++) { var a = i / 20 * TAU, d = i % 2 ? 12 : 36 + r() * 26; g.lineTo(64 + Math.cos(a) * d, 64 + Math.sin(a) * d); }
      g.fill();
      return tex(T, c, true);
    });
  }

  // Lumpy smoke puff with soft edges.
  function smokeTex(T) {
    return once('smoke', function () {
      var c = canvas(256), g = c.getContext('2d'), r = rnd(19);
      for (var i = 0; i < 26; i++) { var a = r() * TAU, d = r() * 55; puff(g, 128 + Math.cos(a) * d, 128 + Math.sin(a) * d, 35 + r() * 35, '255,255,255', 0.32); }
      return tex(T, c, true);
    });
  }

  // Fog bank whose lower edge fades out before it meets the ground.
  function mistTex(T) {
    return once('mist', function () {
      var c = canvas(256), g = c.getContext('2d'), r = rnd(20);
      for (var i = 0; i < 30; i++) puff(g, 70 + r() * 116, 90 + r() * 60, 40 + r() * 30, '255,255,255', 0.3);
      g.globalCompositeOperation = 'destination-in';
      var gr = g.createLinearGradient(0, 0, 0, 256);
      gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.45, 'rgba(0,0,0,1)'); gr.addColorStop(0.6, 'rgba(0,0,0,1)'); gr.addColorStop(0.8, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
      return tex(T, c, true);
    });
  }

  // Distant skyline silhouette strip.
  function skylineTex(T) {
    return once('skyline', function () {
      var W = 2048, H = 256, c = canvas(W, H), g = c.getContext('2d'), r = rnd(33), x, i;
      function layer(col, fn) { g.fillStyle = col; fn(); g.fillRect(0, H - 40, W, 40); }
      layer('#b8b8b8', function () {
        g.beginPath(); g.moveTo(0, H);
        for (x = 0; x <= W; x += 16) g.lineTo(x, H - 70 - 25 * Math.sin(x / W * TAU * 3) - 12 * Math.sin(x / W * TAU * 11));
        g.lineTo(W, H); g.fill();
        for (i = 0; i < 26; i++) { var bx = 300 + r() * 500 + (i > 13 ? 900 : 0), bw = 24 + r() * 40, bh = 70 + r() * 130; g.fillRect(bx, H - bh, bw, bh); if (r() < 0.3) g.fillRect(bx + bw / 2, H - bh - 25, 3, 25); }
      });
      layer('#8a8a8a', function () {
        for (i = 0; i < 260; i++) {
          var tx = r() * W, tr = 10 + r() * 18, ty = H - 45 - r() * 25;
          [-W, 0, W].forEach(function (o) { g.beginPath(); g.arc(tx + o, ty, tr, 0, TAU); g.fill(); });
        }
      });
      var t = tex(T, c); t.wrapT = T.ClampToEdgeWrapping;
      return t;
    });
  }

  function leaf(g, x, y, len, ang, col) {
    g.save(); g.translate(x, y); g.rotate(ang);
    g.fillStyle = col; g.beginPath(); g.moveTo(0, 0);
    g.quadraticCurveTo(len * 0.5, -len * 0.42, len, 0); g.quadraticCurveTo(len * 0.5, len * 0.42, 0, 0); g.fill();
    g.restore();
  }

  // Alpha-cut leaf cluster card.
  function leafTex(T) {
    return once('leaf', function () {
      var S = 256, c = canvas(S), g = c.getContext('2d'), r = rnd(21);
      for (var i = 0; i < 260; i++) {
        var a = r() * TAU, d = Math.sqrt(r()) * 92;
        var x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d;
        var v = Math.floor(150 + (1 - y / S) * 70 + r() * 35);
        leaf(g, x, y, 26 + r() * 14, a + (r() - 0.5) * 1.5, 'rgb(' + v + ',' + v + ',' + (v - 15) + ')');
        leaf(g, x, y, 14, a, 'rgba(255,255,240,0.25)');
      }
      return tex(T, c, true);
    });
  }

  function leafFillTex(T) {
    return once('leaffill', function () {
      var S = 256, c = canvas(S), g = c.getContext('2d'), r = rnd(22);
      g.fillStyle = '#a8a8a8'; g.fillRect(0, 0, S, S);
      for (var i = 0; i < 260; i++) (function (x, y, a, v) { tiled(S, x, y, 30, function (p, q) { leaf(g, p, q, 26, a, 'rgb(' + v + ',' + v + ',' + v + ')'); }); })(r() * S, r() * S, r() * TAU, 150 + Math.floor(r() * 105));
      return tex(T, c);
    });
  }

  function tuftTex(T) {
    return once('tuft', function () {
      var S = 128, c = canvas(S), g = c.getContext('2d'), r = rnd(23);
      for (var i = 0; i < 34; i++) {
        var x = 14 + r() * 100, h = 50 + r() * 74, lean = (x - 64) * 0.6 + (r() - 0.5) * 24, v = 150 + Math.floor(r() * 100);
        g.fillStyle = 'rgb(' + v + ',' + v + ',' + (v - 20) + ')';
        g.beginPath(); g.moveTo(x - 6, S); g.quadraticCurveTo(x, S - h * 0.6, x + lean, S - h); g.quadraticCurveTo(x + 4, S - h * 0.5, x + 5, S); g.fill();
      }
      return tex(T, c, true);
    });
  }

  function softTex(T) {
    return once('soft', function () {
      var c = canvas(128), g = c.getContext('2d');
      var gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
      return tex(T, c, true);
    });
  }

  function cloudTex(T) {
    return once('cloud', function () {
      var W = 1024, H = 256, c = canvas(W, H), g = c.getContext('2d'), r = rnd(31);
      for (var i = 0; i < 16; i++) {
        var cx = r() * W, cy = 70 + r() * 120, s = 0.6 + r() * 0.8;
        for (var j = 0; j < 14; j++) {
          var x = cx + (r() - 0.5) * 160 * s, y = cy + (r() - 0.5) * 30 * s, rad = (20 + r() * 30) * s;
          [-W, 0, W].forEach(function (o) { puff(g, x + o, y, rad, '255,255,255', 0.55); });
        }
      }
      var t = tex(T, c); t.wrapT = T.ClampToEdgeWrapping;
      return t;
    });
  }

  // ---- sky ----------------------------------------------------------------------------------
  var MOODS = {
    clear: { top: 0x2f72c4, mid: 0x86bce8, hor: 0xd4e4ec, cloud: 0xffffff, cloudA: 0.95 },
    haze: { top: 0x9a8a84, mid: 0xc4a898, hor: 0x9a5e50, cloud: 0xe8d0c0, cloudA: 0.7 },
    rain: { top: 0x5a6470, mid: 0x7c848c, hor: 0x8c9094, cloud: 0xa0a6ac, cloudA: 0.8 },
    night: { top: 0x070a18, mid: 0x141a30, hor: 0x2a2c40, cloud: 0x3a4058, cloudA: 0.5 }
  };

  function skyDome(T) {
    var geo = new T.SphereGeometry(400, 32, 24);
    geo.setAttribute('color', new T.BufferAttribute(new Float32Array(geo.attributes.position.count * 3), 3));
    var mesh = new T.Mesh(geo, new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide, depthWrite: false, fog: false }));
    mesh.frustumCulled = false; mesh.renderOrder = -10;
    var cg = new T.CylinderGeometry(380, 380, 220, 32, 1, true);
    var clouds = new T.Mesh(cg, new T.MeshBasicMaterial({ map: cloudTex(T), transparent: true, side: T.BackSide, depthWrite: false, fog: false }));
    clouds.position.y = 120; clouds.renderOrder = -9; clouds.frustumCulled = false;
    mesh.add(clouds);
    var sun = new T.Sprite(new T.SpriteMaterial({ map: softTex(T), color: 0xfff0d0, blending: T.AdditiveBlending, transparent: true, depthWrite: false, fog: false, opacity: 0.7 }));
    sun.position.set(160, 230, 100); sun.scale.set(160, 160, 1); sun.renderOrder = -8;
    mesh.add(sun);
    var line = new T.Mesh(new T.CylinderGeometry(360, 360, 110, 48, 1, true), new T.MeshBasicMaterial({ map: skylineTex(T), transparent: true, side: T.BackSide, depthWrite: false, fog: false }));
    line.position.y = 32; line.renderOrder = -7; line.frustumCulled = false;
    mesh.add(line);
    mesh.userData = { clouds: clouds, sun: sun, line: line, cur: null };
    return mesh;
  }

  // Blends toward a mood; returns the horizon colour for fog.
  function updateSky(T, sky, mood, dt) {
    var m = MOODS[mood], u = sky.userData;
    if (!u.cur) u.cur = { top: new T.Color(m.top), mid: new T.Color(m.mid), hor: new T.Color(m.hor), cloud: new T.Color(m.cloud), a: m.cloudA, dirty: true };
    var f = Math.min(1, dt * 1.5), cur = u.cur, tmp = new T.Color();
    ['top', 'mid', 'hor', 'cloud'].forEach(function (k) { cur[k].lerp(tmp.setHex(m[k]), f); });
    cur.a += (m.cloudA - cur.a) * f;
    u.clouds.rotation.y += dt * 0.004;
    u.settle = u.mood === mood ? (u.settle || 0) + dt : 0;
    u.mood = mood;
    if (u.settle < 5 || cur.dirty) {
      cur.dirty = false;
      var pos = sky.geometry.attributes.position, col = sky.geometry.attributes.color;
      for (var i = 0; i < pos.count; i++) {
        var h = pos.getY(i) / 400;
        if (h <= 0) tmp.copy(cur.hor);
        else if (h < 0.22) tmp.copy(cur.hor).lerp(cur.mid, Math.pow(h / 0.22, 0.8));
        else tmp.copy(cur.mid).lerp(cur.top, Math.min(1, (h - 0.22) / 0.5));
        col.setXYZ(i, tmp.r, tmp.g, tmp.b);
      }
      col.needsUpdate = true;
      u.line.material.color.copy(cur.hor).lerp(tmp.setHex(0x40506a), mood === 'clear' ? 0.35 : 0.12);
      u.line.material.opacity = mood === 'clear' ? 0.8 : 0.6;
      u.clouds.material.color.copy(cur.cloud); u.clouds.material.opacity = cur.a;
      u.sun.material.opacity = mood === 'clear' ? 0.7 : mood === 'haze' ? 0.35 : 0;
    }
    return cur.hor;
  }

  A.view = A.view || {};
  A.view.lookKit = {
    grassTex: grassTex, roadTex: roadTex, walkTex: walkTex, sidingTex: sidingTex, roofTex: roofTex, brickTex: brickTex,
    barkTex: barkTex, woodTex: woodTex, clothTex: clothTex, leafTex: leafTex, leafFillTex: leafFillTex, tuftTex: tuftTex,
    softTex: softTex, hairTex: hairTex, grimeTex: grimeTex, flashTex: flashTex, smokeTex: smokeTex, mistTex: mistTex, skyDome: skyDome, updateSky: updateSky, MOODS: MOODS
  };
})(globalThis);
