/* ANTIDOTE engine: world as DATA. generateChunk -> ChunkSpec (plain JSON, no meshes),
   chunkState persistence, and the multi-player streaming plan. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  function B() { return A.dataApi.balance(); }
  function size() { return B().world.chunkSize; }
  function r2(v) { return Math.round(v * 100) / 100; }

  function chunkOf(x) { return Math.floor(x / size()); }

  function chunkCoordsAt(x, z) { return { cx: chunkOf(x), cz: chunkOf(z) }; }

  function cheb(cx, cz) { return Math.max(Math.abs(cx), Math.abs(cz)); }

  // Distance from the Haven centre (origin) to the nearest point of the chunk.
  function nearestDistToOrigin(cx, cz) {
    var S = size();
    var x0 = cx * S, z0 = cz * S;
    var nx = Math.max(x0, Math.min(0, x0 + S));
    var nz = Math.max(z0, Math.min(0, z0 + S));
    return Math.sqrt(nx * nx + nz * nz);
  }

  function isHomeChunk(cx, cz) {
    var w = B().world;
    return nearestDistToOrigin(cx, cz) <= w.havenRadius + w.gen.nestClearance;
  }

  function nestCap(level, playerCount) {
    var d = B().difficulty;
    var idx = d.levels[level];
    if (idx === undefined) idx = d.levels[d['default']];
    var n = Math.max(1, playerCount || 1);
    var cap = Math.floor((d.nestCapBase + idx * d.nestCapPerLevel) * (1 + d.playerScale * (n - 1)));
    return Math.min(B().world.gen.nestHardCap, cap);
  }

  // Heights live on a global lattice so neighbouring chunks share edge values.
  function latticeHeightRaw(worldSeed, gx, gz) {
    var w = B().world;
    var step = w.chunkSize / w.gen.heightLattice;
    var x = gx * step, z = gz * step;
    if (Math.sqrt(x * x + z * z) <= w.havenRadius + w.gen.havenClearance) return 0;
    var v = A.rng.mulberry32(A.rng.hashSeed('H|' + (worldSeed >>> 0) + '|' + gx + '|' + gz))();
    return r2(v * w.gen.heightAmp);
  }

  // Bounded memo (derived data): movement samples the same few lattice points every tick.
  var hCache = {};
  var hOrder = [];
  var H_CACHE_MAX = 4096;

  function latticeHeight(worldSeed, gx, gz) {
    var k = worldSeed + '|' + gx + '|' + gz;
    var v = hCache[k];
    if (v !== undefined) return v;
    v = latticeHeightRaw(worldSeed, gx, gz);
    hCache[k] = v;
    hOrder.push(k);
    if (hOrder.length > H_CACHE_MAX) delete hCache[hOrder.shift()];
    return v;
  }

  // Terrain height anywhere. Each lattice cell is split along the (ix+1, iz)-(ix, iz+1) diagonal,
  // exactly like the THREE.PlaneGeometry quads the renderer draws, so feet sit on the visible mesh.
  function heightAtWorld(worldSeed, x, z) {
    var w = B().world;
    var step = w.chunkSize / w.gen.heightLattice;
    var fx = x / step, fz = z / step;
    var gx = Math.floor(fx), gz = Math.floor(fz);
    var tx = fx - gx, tz = fz - gz;
    var h00 = latticeHeight(worldSeed, gx, gz);
    var h10 = latticeHeight(worldSeed, gx + 1, gz);
    var h01 = latticeHeight(worldSeed, gx, gz + 1);
    if (tx + tz <= 1) return h00 + (h10 - h00) * tx + (h01 - h00) * tz;
    var h11 = latticeHeight(worldSeed, gx + 1, gz + 1);
    return h11 + (h01 - h11) * (1 - tx) + (h10 - h11) * (1 - tz);
  }

  function outsideHaven(x, z, extra) {
    var w = B().world;
    return Math.sqrt(x * x + z * z) > w.havenRadius + extra;
  }

  function generateChunk(worldSeed, cx, cz, opts) {
    var o = opts || {};
    var w = B().world;
    var g = w.gen;
    var S = w.chunkSize;
    var x0 = cx * S, z0 = cz * S;
    var ids = A.ids;
    var home = isHomeChunk(cx, cz);

    var L = g.heightLattice;
    var heights = [];
    for (var iz = 0; iz <= L; iz++) {
      var row = [];
      for (var ix = 0; ix <= L; ix++) row.push(latticeHeight(worldSeed, cx * L + ix, cz * L + iz));
      heights.push(row);
    }

    // TERRAIN stream: trees then rocks. Draws are consumed even for skipped props
    // so clearing rules never shift later props.
    var terr = A.rng.chunkRng(worldSeed, cx, cz, 'TERRAIN');
    var trees = [];
    var nTrees = terr.int(g.treesMin, g.treesMax);
    for (var t = 0; t < nTrees; t++) {
      var tx = x0 + terr.next() * S, tz = z0 + terr.next() * S;
      var ts = 0.8 + terr.next() * 0.7;
      var kind = terr.next() < 0.7 ? 'pine' : 'oak';
      if (outsideHaven(tx, tz, g.havenClearance)) trees.push({ id: ids.entityId('t', cx, cz, t), x: r2(tx), z: r2(tz), s: r2(ts), kind: kind });
    }
    var rocks = [];
    var nRocks = terr.int(g.rocksMin, g.rocksMax);
    for (var k = 0; k < nRocks; k++) {
      var rx = x0 + terr.next() * S, rz = z0 + terr.next() * S;
      var rs = 0.6 + terr.next() * 1.2;
      if (outsideHaven(rx, rz, g.havenClearance)) rocks.push({ id: ids.entityId('r', cx, cz, k), x: r2(rx), z: r2(rz), s: r2(rs) });
    }

    // NEST stream: one count roll, then a fixed number of candidates, so the nest
    // list for a chunk is a stable prefix whatever the difficulty.
    var nest = A.rng.chunkRng(worldSeed, cx, cz, 'NEST');
    var countRoll = nest.next();
    var candidates = [];
    for (var c = 0; c < g.nestHardCap; c++) {
      candidates.push({ x: x0 + 4 + nest.next() * (S - 8), z: z0 + 4 + nest.next() * (S - 8), tierRoll: nest.next() });
    }
    var cap = nestCap(o.difficulty, o.playerCount);
    var ramp = Math.min(1, 0.35 + 0.15 * cheb(cx, cz));
    var count = home ? 0 : Math.min(cap, Math.floor(countRoll * (cap + 1) * ramp));
    var nests = [];
    for (var n = 0; n < candidates.length && nests.length < count; n++) {
      var cd = candidates[n];
      if (!outsideHaven(cd.x, cd.z, g.nestClearance)) continue;
      nests.push({ id: ids.entityId('n', cx, cz, n), x: r2(cd.x), z: r2(cd.z), tier: cd.tierRoll < 0.2 ? 2 : 1 });
    }

    var lootRng = A.rng.chunkRng(worldSeed, cx, cz, 'LOOT');
    var loot = [];
    var nLoot = lootRng.int(0, g.lootMax);
    for (var l = 0; l < nLoot; l++) {
      var lx = x0 + 2 + lootRng.next() * (S - 4), lz = z0 + 2 + lootRng.next() * (S - 4);
      var table = lootRng.next() < 0.2 ? 'rare' : 'common';
      if (outsideHaven(lx, lz, g.havenClearance)) loot.push({ id: ids.entityId('l', cx, cz, l), x: r2(lx), z: r2(lz), table: table });
    }

    var poiRng = A.rng.chunkRng(worldSeed, cx, cz, 'POI');
    var pois = [];
    var poiRoll = poiRng.next();
    var poiKind = poiRng.pick(['shack', 'watchtower', 'depot']);
    var px = x0 + 8 + poiRng.next() * (S - 16), pz = z0 + 8 + poiRng.next() * (S - 16);
    var prot = r2(poiRng.next() * Math.PI * 2);
    if (!home && poiRoll < g.poiChance) pois.push({ id: ids.entityId('poi', cx, cz, 0), kind: poiKind, x: r2(px), z: r2(pz), rot: prot });

    var zs = g.zoneSizeChunks;
    var zx = Math.floor(cx / zs), zz = Math.floor(cz / zs);
    var zoneRng = A.rng.chunkRng(worldSeed, zx, zz, 'ZONE');
    var zoneTier = (zx === 0 && zz === 0) ? 0 : 1 + Math.floor(zoneRng.next() * 3);

    return {
      key: ids.chunkKey(cx, cz),
      cx: cx,
      cz: cz,
      size: S,
      genVersion: g.version,
      home: home,
      heights: heights,
      trees: trees,
      rocks: rocks,
      nests: nests,
      loot: loot,
      pois: pois,
      zone: { id: 'z:' + zx + ':' + zz, tier: zoneTier }
    };
  }

  function genOpts(state) {
    return { difficulty: state.difficulty, playerCount: Math.max(1, A.session.players.list(state).length) };
  }

  // Memo of regenerable specs (derived data, not state). Bounded.
  var cache = {};
  var cacheOrder = [];
  var CACHE_MAX = 256;

  function getSpec(state, key) {
    var o = genOpts(state);
    var memoKey = state.worldSeed + '|' + key + '|' + o.difficulty + '|' + o.playerCount + '|' + B().world.gen.version;
    if (cache[memoKey]) return cache[memoKey];
    var p = A.ids.parseChunkKey(key);
    var spec = generateChunk(state.worldSeed, p.cx, p.cz, o);
    cache[memoKey] = spec;
    cacheOrder.push(memoKey);
    if (cacheOrder.length > CACHE_MAX) delete cache[cacheOrder.shift()];
    return spec;
  }

  function entry(state, key, create) {
    var cs = state.world.chunkState;
    if (!cs[key] && create) cs[key] = { taken: [], cured: [] };
    return cs[key] || null;
  }

  function markTaken(state, key, id) {
    var e = entry(state, key, true);
    if (e.taken.indexOf(id) >= 0) return false;
    e.taken.push(id);
    return true;
  }

  function markCured(state, key, id) {
    var e = entry(state, key, true);
    if (e.cured.indexOf(id) >= 0) return false;
    e.cured.push(id);
    return true;
  }

  // Merge persistent progress into a fresh spec (returns a new object).
  function applyChunkState(spec, e) {
    var taken = (e && e.taken) || [];
    var cured = (e && e.cured) || [];
    var looted = (e && e.poiLooted) || [];
    var out = {};
    for (var k in spec) if (Object.prototype.hasOwnProperty.call(spec, k)) out[k] = spec[k];
    out.loot = [];
    for (var i = 0; i < spec.loot.length; i++) if (taken.indexOf(spec.loot[i].id) < 0) out.loot.push(spec.loot[i]);
    out.nests = [];
    for (var j = 0; j < spec.nests.length; j++) {
      var n = spec.nests[j];
      out.nests.push({ id: n.id, x: n.x, z: n.z, tier: n.tier, cured: cured.indexOf(n.id) >= 0 });
    }
    out.pois = [];
    for (var q = 0; q < spec.pois.length; q++) {
      var pz = spec.pois[q];
      out.pois.push({ id: pz.id, kind: pz.kind, x: pz.x, z: pz.z, rot: pz.rot, looted: looted.indexOf(pz.id) >= 0 });
    }
    return out;
  }

  function chunkView(state, key) { return applyChunkState(getSpec(state, key), entry(state, key, false)); }

  // M0 placeholder for pickup/cure: nearest loot within 2.5 m, else nest within 3.5 m.
  function interact(state, playerId) {
    var p = A.session.players.byId(state, playerId);
    if (p.mode !== 'field') return { ok: false, reason: 'wrong_mode' };
    var cc = chunkCoordsAt(p.x, p.z);
    var best = null;
    for (var dz = -1; dz <= 1; dz++) {
      for (var dx = -1; dx <= 1; dx++) {
        var key = A.ids.chunkKey(cc.cx + dx, cc.cz + dz);
        var v = chunkView(state, key);
        var lists = [['loot', v.loot, 2.5], ['nest', v.nests, 3.5]];
        for (var li = 0; li < lists.length; li++) {
          var arr = lists[li][1];
          for (var i = 0; i < arr.length; i++) {
            if (arr[i].cured) continue;
            var ddx = arr[i].x - p.x, ddz = arr[i].z - p.z;
            var d = Math.sqrt(ddx * ddx + ddz * ddz);
            if (d > lists[li][2]) continue;
            var rank = (li === 0 ? 0 : 1000) + d;
            if (!best || rank < best.rank) best = { rank: rank, kind: lists[li][0], key: key, id: arr[i].id };
          }
        }
      }
    }
    if (!best) return { ok: false, reason: 'nothing_here' };
    if (best.kind === 'loot') markTaken(state, best.key, best.id);
    else markCured(state, best.key, best.id);
    return { ok: true, events: [{ type: best.kind === 'loot' ? 'loot_taken' : 'nest_cured', playerId: playerId, chunk: best.key, id: best.id }] };
  }

  // Streaming plan for all players: union of radii, hysteresis on unload, smaller
  // radius when players split into many clusters, hard cap on active chunks.
  function planStreaming(points, loadedKeys, cfgOverride) {
    var cfg = cfgOverride || B().streaming;
    var ids = A.ids;
    var pcs = [];
    for (var i = 0; i < points.length; i++) pcs.push(chunkCoordsAt(points[i].x, points[i].z));

    var parent = [];
    for (var a = 0; a < pcs.length; a++) parent.push(a);
    var find = function (x) { while (parent[x] !== x) x = parent[x] = parent[parent[x]]; return x; };
    for (var u = 0; u < pcs.length; u++) {
      for (var v = u + 1; v < pcs.length; v++) {
        if (Math.max(Math.abs(pcs[u].cx - pcs[v].cx), Math.abs(pcs[u].cz - pcs[v].cz)) <= cfg.clusterLinkChunks) {
          parent[find(v)] = find(u);
        }
      }
    }
    var roots = {};
    var clusters = 0;
    for (var q = 0; q < pcs.length; q++) { var rt = find(q); if (!roots[rt]) { roots[rt] = true; clusters++; } }

    var shrink = clusters >= cfg.clusterShrinkAt;
    var r = shrink ? cfg.shrunkLoadRadius : cfg.loadRadius;
    var ur = shrink ? cfg.shrunkUnloadRadius : cfg.unloadRadius;

    var desired = {};
    for (var p = 0; p < pcs.length; p++) {
      for (var dz = -r; dz <= r; dz++) for (var dx = -r; dx <= r; dx++) desired[ids.chunkKey(pcs[p].cx + dx, pcs[p].cz + dz)] = true;
    }
    var loadedSet = {};
    var keep = [];
    for (var j = 0; j < loadedKeys.length; j++) {
      var key = loadedKeys[j];
      loadedSet[key] = true;
      if (desired[key]) continue;
      var kc = ids.parseChunkKey(key);
      var best = Infinity;
      for (var m = 0; m < pcs.length; m++) {
        best = Math.min(best, Math.max(Math.abs(kc.cx - pcs[m].cx), Math.abs(kc.cz - pcs[m].cz)));
      }
      if (best <= ur) keep.push({ key: key, dist: best });
    }
    var desiredKeys = Object.keys(desired).sort(ids.compareChunkKeys);
    var room = Math.max(0, cfg.maxActiveChunks - desiredKeys.length);
    if (keep.length > room) {
      keep.sort(function (x, y) { return x.dist - y.dist || ids.compareChunkKeys(x.key, y.key); });
      keep = keep.slice(0, room);
    }
    var active = desiredKeys.concat(keep.map(function (k) { return k.key; })).sort(ids.compareChunkKeys);
    var activeSet = {};
    for (var s = 0; s < active.length; s++) activeSet[active[s]] = true;
    var load = desiredKeys.filter(function (k) { return !loadedSet[k]; });
    var unload = loadedKeys.filter(function (k) { return !activeSet[k]; }).sort(ids.compareChunkKeys);
    return { radius: r, unloadRadius: ur, clusters: clusters, desired: desiredKeys, active: active, load: load, unload: unload };
  }

  function createWorldState() {
    var w = B().world;
    return { haven: { x: 0, z: 0, radius: w.havenRadius }, loaded: [], chunkState: {}, solids: [], buildings: [], stream: { radius: 0, clusters: 0, sig: '' } };
  }

  function stepStreaming(state) {
    var ps = A.session.players.list(state);
    var pts = [];
    var sigParts = [];
    for (var i = 0; i < ps.length; i++) {
      pts.push({ x: ps[i].x, z: ps[i].z });
      var cc = chunkCoordsAt(ps[i].x, ps[i].z);
      sigParts.push(cc.cx + ',' + cc.cz);
    }
    var sig = sigParts.join(';');
    if (sig === state.world.stream.sig) return [];
    var plan = planStreaming(pts, state.world.loaded);
    state.world.loaded = plan.active;
    state.world.stream = { radius: plan.radius, clusters: plan.clusters, sig: sig };
    if (!plan.load.length && !plan.unload.length) return [];
    return [{ type: 'chunks', load: plan.load, unload: plan.unload, active: plan.active.length }];
  }

  A.world = A.world || {};
  A.world.chunks = {
    chunkOf: chunkOf,
    chunkCoordsAt: chunkCoordsAt,
    isHomeChunk: isHomeChunk,
    nestCap: nestCap,
    heightAtWorld: heightAtWorld,
    generateChunk: generateChunk,
    genOpts: genOpts,
    getSpec: getSpec,
    chunkView: chunkView,
    applyChunkState: applyChunkState,
    markTaken: markTaken,
    markCured: markCured,
    interact: interact,
    planStreaming: planStreaming,
    createWorldState: createWorldState,
    stepStreaming: stepStreaming
  };
})(globalThis);
