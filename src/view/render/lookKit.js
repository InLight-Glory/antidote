/* ANTIDOTE view: shared cartoon textures, sky, and suburban dressing. Cosmetic only. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  function canvas(w, h) {
    var c = root.document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  function tex(T, c, repeat) {
    var t = new T.CanvasTexture(c);
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.anisotropy = 4;
    if (repeat) t.repeat.set(repeat, repeat);
    if (T.sRGBEncoding) t.encoding = T.sRGBEncoding;
    t.needsUpdate = true;
    return t;
  }

  function noise(ctx, w, h, alpha, dark) {
    var img = ctx.getImageData(0, 0, w, h);
    var d = img.data;
    for (var i = 0; i < d.length; i += 4) {
      var n = (Math.random() - 0.5) * dark;
      d[i] = Math.max(0, Math.min(255, d[i] + n));
      d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
      d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n * 0.8));
      d[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    ctx.globalAlpha = alpha;
  }

  function grassTex(T) {
    var c = canvas(256, 256);
    var g = c.getContext('2d');
    g.fillStyle = '#d5ddc4';
    g.fillRect(0, 0, 256, 256);
    for (var i = 0; i < 700; i++) {
      var x = Math.random() * 256, y = Math.random() * 256;
      g.strokeStyle = Math.random() < 0.5 ? '#b7c898' : '#d2deb8';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (Math.random() - 0.5) * 3, y - 3 - Math.random() * 5);
      g.stroke();
    }
    for (var k = 0; k < 18; k++) {
      g.fillStyle = 'rgba(110,92,52,0.12)';
      g.beginPath();
      g.ellipse(Math.random() * 256, Math.random() * 256, 6 + Math.random() * 12, 4 + Math.random() * 8, Math.random(), 0, Math.PI * 2);
      g.fill();
    }
    noise(g, 256, 256, 1, 10);
    return tex(T, c, 8);
  }

  function asphaltTex(T) {
    var c = canvas(256, 256);
    var g = c.getContext('2d');
    g.fillStyle = '#3a3d42';
    g.fillRect(0, 0, 256, 256);
    noise(g, 256, 256, 1, 22);
    g.strokeStyle = 'rgba(210,190,90,0.55)';
    g.lineWidth = 6;
    g.setLineDash([28, 22]);
    g.beginPath();
    g.moveTo(128, 0);
    g.lineTo(128, 256);
    g.stroke();
    return tex(T, c, 3);
  }

  function walkTex(T) {
    var c = canvas(128, 128);
    var g = c.getContext('2d');
    g.fillStyle = '#8a8478';
    g.fillRect(0, 0, 128, 128);
    g.strokeStyle = 'rgba(60,56,50,0.35)';
    for (var y = 0; y < 128; y += 32) {
      g.beginPath(); g.moveTo(0, y); g.lineTo(128, y); g.stroke();
    }
    for (var x = 0; x < 128; x += 32) {
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 128); g.stroke();
    }
    noise(g, 128, 128, 1, 14);
    return tex(T, c, 4);
  }

  function sidingTex(T, hex) {
    var c = canvas(128, 128);
    var g = c.getContext('2d');
    var col = '#' + ('000000' + hex.toString(16)).slice(-6);
    g.fillStyle = col;
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = 'rgba(0,0,0,0.12)';
    for (var y = 0; y < 128; y += 10) g.fillRect(0, y, 128, 2);
    noise(g, 128, 128, 1, 10);
    return tex(T, c, 2);
  }

  function barkTex(T) {
    var c = canvas(64, 128);
    var g = c.getContext('2d');
    g.fillStyle = '#6a4630';
    g.fillRect(0, 0, 64, 128);
    g.strokeStyle = 'rgba(40,24,14,0.45)';
    for (var i = 0; i < 18; i++) {
      g.beginPath();
      g.moveTo(Math.random() * 64, 0);
      g.bezierCurveTo(Math.random() * 64, 40, Math.random() * 64, 80, Math.random() * 64, 128);
      g.stroke();
    }
    return tex(T, c, 1);
  }

  function clothTex(T) {
    var c = canvas(64, 64);
    var g = c.getContext('2d');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, 64, 64);
    g.strokeStyle = 'rgba(0,0,0,0.035)';
    for (var i = 0; i < 64; i += 4) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 64); g.stroke();
      g.beginPath(); g.moveTo(0, i); g.lineTo(64, i); g.stroke();
    }
    return tex(T, c, 3);
  }

  function skinTex(T, infected) {
    var c = canvas(128, 128);
    var g = c.getContext('2d');
    g.fillStyle = infected ? '#e7f3dc' : '#fff4ea';
    g.fillRect(0, 0, 128, 128);
    if (infected) {
      for (var i = 0; i < 28; i++) {
        g.fillStyle = 'rgba(40,70,48,' + (0.18 + Math.random() * 0.25) + ')';
        g.beginPath();
        g.ellipse(Math.random() * 128, Math.random() * 128, 4 + Math.random() * 12, 3 + Math.random() * 8, Math.random(), 0, Math.PI * 2);
        g.fill();
      }
    } else {
      g.fillStyle = 'rgba(180,90,70,0.08)';
      g.beginPath(); g.ellipse(40, 78, 16, 10, 0, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.ellipse(88, 78, 16, 10, 0, 0, Math.PI * 2); g.fill();
    }
    noise(g, 128, 128, 1, infected ? 16 : 10);
    return tex(T, c, 1);
  }

  function paintSky(geo, topHex, midHex, botHex) {
    var pos = geo.attributes.position;
    var col = geo.attributes.color;
    if (!col) {
      col = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
      geo.setAttribute('color', col);
    }
    var top = new THREE.Color(topHex), mid = new THREE.Color(midHex), bot = new THREE.Color(botHex);
    var c = new THREE.Color();
    for (var i = 0; i < pos.count; i++) {
      var h = pos.getY(i) / 420;
      if (h > 0.02) c.copy(mid).lerp(top, Math.min(1, (h - 0.02) / 0.45));
      else c.copy(bot).lerp(mid, Math.min(1, (h + 0.08) / 0.1));
      col.setXYZ(i, c.r, c.g, c.b);
    }
    col.needsUpdate = true;
  }

  function skyDome(T) {
    var geo = new T.SphereGeometry(420, 28, 18);
    paintSky(geo, 0x6a8eaa, 0xb7c2c0, 0xd4c4ae);
    var mat = new T.MeshBasicMaterial({ vertexColors: T.VertexColors, side: T.BackSide, depthWrite: false, fog: false });
    var mesh = new T.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = -10;
    mesh.userData.paintSky = paintSky;
    return mesh;
  }

  function setSkyMood(sky, day, rain) {
    if (!sky || !sky.userData.paintSky) return;
    var key = (day ? 'd' : 'n') + (rain > 0.35 ? 'r' : 'c');
    if (sky.userData.mood === key) return;
    sky.userData.mood = key;
    if (!day) sky.userData.paintSky(sky.geometry, 0x12141c, 0x2a2430, 0x1a1822);
    else if (rain > 0.35) sky.userData.paintSky(sky.geometry, 0x6d7c88, 0xa89888, 0xb8a090);
    else sky.userData.paintSky(sky.geometry, 0x6a8eaa, 0xb7c2c0, 0xd4c4ae);
  }

  A.view = A.view || {};
  A.view.lookKit = {
    grassTex: grassTex, asphaltTex: asphaltTex, walkTex: walkTex, sidingTex: sidingTex,
    barkTex: barkTex, clothTex: clothTex, skinTex: skinTex, skyDome: skyDome, setSkyMood: setSkyMood
  };
})(globalThis);
