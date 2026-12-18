/* ANTIDOTE engine: static collision. Solids are derived from ChunkSpecs (never stored per chunk):
   trees/rocks/nests are vertical cylinders, POIs are oriented boxes. The player is a vertical
   capsule, tested as a circle in XZ; a solid blocks only when its top is above feet + stepUp. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  var EPS = 1e-9;
  var PROBE = 0.05;

  function B() { return A.dataApi.balance(); }

  function capsule() {
    var mv = B().movement;
    return { r: mv.capsuleRadius, h: mv.capsuleHeight, stepUp: mv.stepUp };
  }

  function cyl(id, x, z, r, y0, height) {
    return { id: id, shape: 'cyl', x: x, z: z, r: r, y0: y0, y1: y0 + height };
  }

  function solidsForSpec(spec, worldSeed) {
    var c = B().collision;
    var H = A.world.chunks.heightAtWorld;
    var out = [];
    var i;
    for (i = 0; i < spec.trees.length; i++) {
      var t = spec.trees[i];
      out.push(cyl(t.id, t.x, t.z, c.treeRadius * t.s, H(worldSeed, t.x, t.z), c.treeHeight * t.s));
    }
    for (i = 0; i < spec.rocks.length; i++) {
      var r = spec.rocks[i];
      out.push(cyl(r.id, r.x, r.z, c.rockRadius * r.s, H(worldSeed, r.x, r.z), c.rockHeight * r.s));
    }
    for (i = 0; i < spec.nests.length; i++) {
      var n = spec.nests[i];
      var k = n.tier === 2 ? 1.4 : 1;
      out.push(cyl(n.id, n.x, n.z, c.nestRadius * k, H(worldSeed, n.x, n.z), c.nestHeight * k));
    }
    for (i = 0; i < spec.pois.length; i++) {
      var p = spec.pois[i];
      var dim = c.poi[p.kind];
      var y0 = H(worldSeed, p.x, p.z);
      out.push({ id: p.id, shape: 'box', x: p.x, z: p.z, hx: dim.w / 2, hz: dim.d / 2, rot: p.rot, y0: y0, y1: y0 + dim.h });
    }
    return out;
  }

  // Memo of derived solids per chunk (not state). Bounded like chunks.getSpec.
  var cache = {};
  var cacheOrder = [];
  var CACHE_MAX = 256;

  function chunkSolids(state, key) {
    var o = A.world.chunks.genOpts(state);
    var memoKey = state.worldSeed + '|' + key + '|' + o.difficulty + '|' + o.playerCount + '|' + B().world.gen.version;
    if (cache[memoKey]) return cache[memoKey];
    var list = solidsForSpec(A.world.chunks.getSpec(state, key), state.worldSeed);
    cache[memoKey] = list;
    cacheOrder.push(memoKey);
    if (cacheOrder.length > CACHE_MAX) delete cache[cacheOrder.shift()];
    return list;
  }

  var nearCache = {};
  var nearOrder = [];
  var NEAR_MAX = 32;

  // Solids of the 3x3 chunks around (x, z) plus state.world.solids. Callers must not mutate.
  function solidsNear(state, x, z) {
    var cc = A.world.chunks.chunkCoordsAt(x, z);
    var o = A.world.chunks.genOpts(state);
    var key = state.worldSeed + '|' + cc.cx + ',' + cc.cz + '|' + o.difficulty + '|' + o.playerCount;
    var list = nearCache[key];
    if (!list) {
      list = [];
      for (var dz = -1; dz <= 1; dz++) {
        for (var dx = -1; dx <= 1; dx++) list = list.concat(chunkSolids(state, A.ids.chunkKey(cc.cx + dx, cc.cz + dz)));
      }
      nearCache[key] = list;
      nearOrder.push(key);
      if (nearOrder.length > NEAR_MAX) delete nearCache[nearOrder.shift()];
    }
    var extra = state.world.solids;
    return extra && extra.length ? list.concat(extra) : list;
  }

  function reach(s) { return s.shape === 'cyl' ? s.r : Math.sqrt(s.hx * s.hx + s.hz * s.hz); }

  // Circle (x, z, r) vs solid footprint: null when apart, else the push-out {nx, nz, depth}.
  function penetration(s, x, z, r) {
    var dx = x - s.x, dz = z - s.z;
    var bound = r + (s.shape === 'cyl' ? s.r : s.hx + s.hz);
    if (dx > bound || dx < -bound || dz > bound || dz < -bound) return null;
    if (s.shape === 'cyl') {
      var min = r + s.r;
      var d2 = dx * dx + dz * dz;
      if (d2 >= min * min) return null;
      var d = Math.sqrt(d2);
      if (d < EPS) return { nx: 1, nz: 0, depth: min };
      return { nx: dx / d, nz: dz / d, depth: min - d };
    }
    var c = Math.cos(s.rot), sn = Math.sin(s.rot);
    var lx = dx * c - dz * sn;
    var lz = dx * sn + dz * c;
    var qx = Math.max(-s.hx, Math.min(s.hx, lx));
    var qz = Math.max(-s.hz, Math.min(s.hz, lz));
    var ex = lx - qx, ez = lz - qz;
    var e2 = ex * ex + ez * ez;
    var nlx, nlz, depth;
    if (e2 > 0) {
      if (e2 >= r * r) return null;
      var e = Math.sqrt(e2);
      nlx = ex / e; nlz = ez / e; depth = r - e;
    } else {
      var px = s.hx - Math.abs(lx), pz = s.hz - Math.abs(lz);
      if (px < pz) { nlx = lx < 0 ? -1 : 1; nlz = 0; depth = px + r; }
      else { nlx = 0; nlz = lz < 0 ? -1 : 1; depth = pz + r; }
    }
    return { nx: nlx * c + nlz * sn, nz: -nlx * sn + nlz * c, depth: depth };
  }

  function blocks(s, y, o) { return s.y1 > y + o.stepUp && s.y0 < y + o.h; }

  // Highest thing to stand on under the capsule: terrain at the centre, or the top of any
  // overlapping solid low enough to step onto.
  function supportHeight(solids, groundFn, x, z, y, opts) {
    var o = opts || capsule();
    var g = groundFn(x, z);
    for (var i = 0; i < solids.length; i++) {
      var s = solids[i];
      if (s.y1 <= g || s.y1 > y + o.stepUp) continue;
      if (penetration(s, x, z, o.r)) g = s.y1;
    }
    return g;
  }

  // Horizontal move with slide: sub-steps of at most r/2, then push out of blocking solids.
  function moveCapsule(solids, pos, dx, dz, opts) {
    var o = opts || capsule();
    var x = pos.x, z = pos.z, y = pos.y;
    var dist = Math.sqrt(dx * dx + dz * dz);
    var n = Math.max(1, Math.ceil(dist / (o.r * 0.5)));
    var minX = Math.min(x, x + dx) - o.r, maxX = Math.max(x, x + dx) + o.r;
    var minZ = Math.min(z, z + dz) - o.r, maxZ = Math.max(z, z + dz) + o.r;
    var near = [];
    for (var i = 0; i < solids.length; i++) {
      var s = solids[i];
      var rr = reach(s);
      if (!blocks(s, y, o) || s.x + rr < minX || s.x - rr > maxX || s.z + rr < minZ || s.z - rr > maxZ) continue;
      near.push(s);
    }
    var blocked = false;
    for (var k = 0; k < n; k++) {
      x += dx / n;
      z += dz / n;
      for (var iter = 0; iter < 4; iter++) {
        var moved = false;
        for (var j = 0; j < near.length; j++) {
          var p = penetration(near[j], x, z, o.r);
          if (!p || p.depth <= EPS) continue;
          x += p.nx * p.depth;
          z += p.nz * p.depth;
          moved = blocked = true;
        }
        if (!moved) break;
      }
    }
    return { x: x, z: z, blocked: blocked };
  }

  function terrainFn(state) {
    return function (x, z) { return A.world.chunks.heightAtWorld(state.worldSeed, x, z); };
  }

  function supportAt(state, x, z, y) {
    return supportHeight(solidsNear(state, x, z), terrainFn(state), x, z, y, capsule());
  }

  // Moves a player's capsule by (dx, dz) with slide and returns the result without mutating:
  // {x, z, y: feet + dy, support, blocked}. Support is measured from the pre-move feet height.
  function resolveCapsuleMove(state, player, dx, dz, dy) {
    var o = capsule();
    var solids = solidsNear(state, player.x, player.z);
    var m = moveCapsule(solids, player, dx, dz, o);
    return {
      x: m.x,
      z: m.z,
      y: player.y + (dy || 0),
      support: supportHeight(solids, terrainFn(state), m.x, m.z, player.y, o),
      blocked: m.blocked
    };
  }

  function overlapsBlocking(solids, x, z, y, o) {
    var top = -Infinity;
    for (var i = 0; i < solids.length; i++) {
      var s = solids[i];
      if (blocks(s, y, o) && penetration(s, x, z, o.r)) top = Math.max(top, s.y1);
    }
    return top;
  }

  // An obstacle within vaultReach ahead whose top is in (feet + stepUp, feet + vaultMax] and with a
  // free landing spot within vaultLandMax. Returns {endX, endZ, endY, peakY, top} or null.
  function findVaultTarget(state, player) {
    var mv = B().movement;
    var o = capsule();
    var fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
    var solids = solidsNear(state, player.x, player.z);
    var y = player.y;
    var hitAt = -1;
    var reachSteps = Math.round(mv.vaultReach / PROBE);
    for (var i = 1; i <= reachSteps; i++) {
      if (overlapsBlocking(solids, player.x + fx * i * PROBE, player.z + fz * i * PROBE, y, o) > -Infinity) { hitAt = i; break; }
    }
    if (hitAt < 0) return null;
    var ground = terrainFn(state);
    var top = -Infinity;
    var landSteps = Math.round(mv.vaultLandMax / PROBE);
    for (var k = hitAt; k <= landSteps; k++) {
      var x = player.x + fx * k * PROBE, z = player.z + fz * k * PROBE;
      var t = overlapsBlocking(solids, x, z, y, o);
      if (t > -Infinity) {
        top = Math.max(top, t);
        if (top > y + mv.vaultMax) return null;
        continue;
      }
      // One probe of margin past the obstacle so the landing capsule is clearly free.
      var ex = x + fx * PROBE, ez = z + fz * PROBE;
      var gy = ground(ex, ez);
      if (overlapsBlocking(solids, ex, ez, gy, o) > -Infinity) return null;
      var endY = supportHeight(solids, ground, ex, ez, gy, o);
      if (endY > top) return null;
      return { endX: ex, endZ: ez, endY: endY, peakY: Math.max(top, y, endY) + 0.25, top: top };
    }
    return null;
  }

  // Distance along a horizontal ray until a circle of radius `radius` touches a solid whose vertical
  // span meets [yLo, yHi]; maxDist when clear. Used by the third-person camera.
  function raycast(solids, ox, oz, dx, dz, maxDist, yLo, yHi, radius) {
    var len = Math.sqrt(dx * dx + dz * dz) || 1;
    var ux = dx / len, uz = dz / len;
    var near = [];
    for (var i = 0; i < solids.length; i++) {
      var s = solids[i];
      if (s.y1 < yLo || s.y0 > yHi) continue;
      var ddx = s.x - ox, ddz = s.z - oz;
      if (Math.sqrt(ddx * ddx + ddz * ddz) > maxDist + reach(s) + radius) continue;
      near.push(s);
    }
    var steps = Math.ceil(maxDist / PROBE);
    for (var k = 1; k <= steps; k++) {
      var d = Math.min(maxDist, k * PROBE);
      for (var j = 0; j < near.length; j++) {
        if (penetration(near[j], ox + ux * d, oz + uz * d, radius)) return Math.max(0, d - PROBE);
      }
    }
    return maxDist;
  }

  A.world = A.world || {};
  A.world.collision = {
    capsule: capsule,
    solidsForSpec: solidsForSpec,
    solidsNear: solidsNear,
    penetration: penetration,
    supportHeight: supportHeight,
    supportAt: supportAt,
    moveCapsule: moveCapsule,
    resolveCapsuleMove: resolveCapsuleMove,
    findVaultTarget: findVaultTarget,
    raycast: raycast
  };
})(globalThis);
