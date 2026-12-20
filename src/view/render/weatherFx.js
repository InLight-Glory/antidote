/* ANTIDOTE view: rain streaks in a box that follows the camera. Purely cosmetic, so it may use
   Math.random; the engine decides whether it rains. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  var COUNT = 1600;
  var SPAN = 40;
  var HEIGHT = 26;
  var FALL = 22;
  var WIND = 2.5;
  var STREAK = 0.7;

  function create(T, scene) {
    var drops = new Float32Array(COUNT * 3);
    var pos = new Float32Array(COUNT * 6);
    var geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    var mat = new T.LineBasicMaterial({ color: 0xc4d4e2, transparent: true, opacity: 0, depthWrite: false });
    var lines = new T.LineSegments(geo, mat);
    lines.frustumCulled = false;
    lines.visible = false;
    scene.add(lines);
    var seeded = false;

    function seed(cx, cy, cz) {
      for (var i = 0; i < COUNT; i++) {
        drops[i * 3] = cx + (Math.random() - 0.5) * SPAN;
        drops[i * 3 + 1] = cy + (Math.random() - 0.3) * HEIGHT;
        drops[i * 3 + 2] = cz + (Math.random() - 0.5) * SPAN;
      }
      seeded = true;
    }

    function wrap(v, c) {
      var half = SPAN / 2;
      if (v - c > half) return v - SPAN;
      if (c - v > half) return v + SPAN;
      return v;
    }

    // intensity 0..1 from state.weather; show only where the sky is visible (Field).
    function update(dt, cam, intensity, show) {
      var on = show && intensity > 0.01;
      lines.visible = on;
      if (!on) return;
      if (!seeded) seed(cam.x, cam.y, cam.z);
      var n = Math.max(1, Math.floor(COUNT * intensity));
      var sx = WIND / FALL * STREAK, sy = STREAK;
      for (var i = 0; i < n; i++) {
        var k = i * 3;
        var x = drops[k] + WIND * dt, y = drops[k + 1] - FALL * dt, z = drops[k + 2];
        if (y < cam.y - 6) {
          y += HEIGHT;
          x = cam.x + (Math.random() - 0.5) * SPAN;
          z = cam.z + (Math.random() - 0.5) * SPAN;
        }
        x = wrap(x, cam.x);
        z = wrap(z, cam.z);
        drops[k] = x; drops[k + 1] = y; drops[k + 2] = z;
        var o = i * 6;
        pos[o] = x; pos[o + 1] = y; pos[o + 2] = z;
        pos[o + 3] = x - sx; pos[o + 4] = y + sy; pos[o + 5] = z;
      }
      geo.setDrawRange(0, n * 2);
      geo.attributes.position.needsUpdate = true;
      mat.opacity = 0.25 + 0.35 * intensity;
    }

    return { update: update };
  }

  A.view = A.view || {};
  A.view.weatherFx = { create: create };
})(globalThis);
