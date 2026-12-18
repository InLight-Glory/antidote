/* ANTIDOTE engine: zones (M4). The world is a grid of zones (zoneSizeChunks x zoneSizeChunks chunks,
   key "zx,zz", same key as combat.noise heat). Each zone tracks infestation (0-100), heat (synced from
   combat.noise once per second), whether it was scouted, and its capture state:
   infested -> contested (beacon planted) -> restored (held until dawn) -> thriving.
   Zones are created lazily from the seed when a player streams near them; the home zone (the Haven)
   starts restored. Runs from host.tick after base.step. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};
  A.world = A.world || {};

  var STATES = ['infested', 'contested', 'restored', 'thriving'];
  var HOME_KEY = '0,0';

  function Z() { return A.dataApi.balance().zones; }
  function zoneMetres() { return A.dataApi.bal('world.chunkSize') * A.dataApi.bal('world.gen.zoneSizeChunks'); }
  function r3(v) { return Math.round(v * 1000) / 1000; }

  function keyOf(zx, zz) { return zx + ',' + zz; }

  function parseKey(key) {
    var p = String(key).split(',');
    return { zx: parseInt(p[0], 10), zz: parseInt(p[1], 10) };
  }

  function coordsAt(x, z) {
    var S = zoneMetres();
    return { zx: Math.floor(x / S), zz: Math.floor(z / S) };
  }

  function keyAt(x, z) {
    var c = coordsAt(x, z);
    return keyOf(c.zx, c.zz);
  }

  function zoneOfChunk(cx, cz) {
    var zs = A.dataApi.bal('world.gen.zoneSizeChunks');
    return { zx: Math.floor(cx / zs), zz: Math.floor(cz / zs) };
  }

  // World-space bounds of a zone (for the Map view).
  function bounds(zx, zz) {
    var S = zoneMetres();
    return { x0: zx * S, z0: zz * S, x1: (zx + 1) * S, z1: (zz + 1) * S, size: S };
  }

  // Seeded start values. The ZONE stream's first draw is the tier, exactly as generateChunk draws it;
  // the second draw is new in M4 and does not change any chunk content.
  function seedZone(worldSeed, zx, zz) {
    var c = Z();
    var home = zx === 0 && zz === 0;
    var rng = A.rng.chunkRng(worldSeed, zx, zz, 'ZONE');
    var tier = home ? 0 : 1 + Math.floor(rng.next() * 3);
    if (home) rng.next();
    var roll = rng.next();
    var inf = home ? 0 : Math.min(100, Math.round(c.startInfestation + c.perTier * tier + roll * c.rollMax));
    return { tier: tier, infestation: inf };
  }

  function createZone(state, zx, zz) {
    var s = seedZone(state.worldSeed, zx, zz);
    var home = keyOf(zx, zz) === HOME_KEY;
    return {
      key: keyOf(zx, zz), zx: zx, zz: zz, tier: s.tier,
      state: home ? 'restored' : 'infested',
      infestation: s.infestation, heat: 0, revealed: home,
      beacon: null, hive: null,
      hostsRestored: 0, nestsCleared: 0, swarmKilled: 0,
      changedTick: 0
    };
  }

  function createState(state) {
    var st = { homeKey: HOME_KEY, byKey: {} };
    var home = parseKey(HOME_KEY);
    st.byKey[HOME_KEY] = createZone(state, home.zx, home.zz);
    return st;
  }

  // Saves from before M4 gain the zone grid and the building registry.
  function migrate(state) {
    if (!state.zones) state.zones = createState(state);
    if (!state.world.buildings) state.world.buildings = [];
  }

  function get(state, key) { return state.zones && state.zones.byKey[key] ? state.zones.byKey[key] : null; }

  function ensure(state, zx, zz) {
    var key = keyOf(zx, zz);
    var z = state.zones.byKey[key];
    if (!z) z = state.zones.byKey[key] = createZone(state, zx, zz);
    return z;
  }

  function ensureAt(state, x, z) {
    var c = coordsAt(x, z);
    return ensure(state, c.zx, c.zz);
  }

  function setState(state, z, to, reason, events) {
    if (z.state === to) return;
    var from = z.state;
    z.state = to;
    z.changedTick = state.tick;
    events.push({ type: 'zone_changed', key: z.key, from: from, to: to, reason: reason });
  }

  function reveal(state, z, by, events) {
    if (z.revealed) return false;
    z.revealed = true;
    events.push({ type: 'zone_revealed', key: z.key, tier: z.tier, infestation: Math.round(z.infestation), playerId: by || null });
    return true;
  }

  function adjustInfestation(z, delta) {
    z.infestation = r3(Math.max(0, Math.min(100, z.infestation + delta)));
    return z.infestation;
  }

  // A Map ping (markPoi) scouts the marked zone when it borders a zone already revealed.
  function scoutMark(state, x, z, playerId, events) {
    var c = coordsAt(x, z);
    var target = ensure(state, c.zx, c.zz);
    if (target.revealed) return false;
    var n = Z().scoutAdjacent;
    for (var dz = -n; dz <= n; dz++) {
      for (var dx = -n; dx <= n; dx++) {
        if (!dx && !dz) continue;
        var nb = get(state, keyOf(c.zx + dx, c.zz + dz));
        if (nb && nb.revealed) return reveal(state, target, playerId, events);
      }
    }
    return false;
  }

  function nestPos(state, chunkKey, nestId) {
    var spec = A.world.chunks.getSpec(state, chunkKey);
    for (var i = 0; i < spec.nests.length; i++) if (spec.nests[i].id === nestId) return spec.nests[i];
    return null;
  }

  // This tick's events: restored hosts, cured nests and swarm kills lower the zone's infestation.
  function onEvents(state, prior, events) {
    var c = Z();
    for (var i = 0; i < prior.length; i++) {
      var e = prior[i];
      var z = null, delta = 0;
      if (e.type === 'host_restored') {
        var h = A.combat.core.byId(state.combat.hosts, e.hostId);
        if (!h) continue;
        z = ensureAt(state, h.x, h.z);
        z.hostsRestored++;
        delta = -c.cureHost;
      } else if (e.type === 'nest_cured') {
        var n = nestPos(state, e.chunk, e.id);
        if (!n) continue;
        z = ensureAt(state, n.x, n.z);
        z.nestsCleared++;
        delta = -c.cureNest;
      } else if (e.type === 'swarm_killed') {
        z = ensureAt(state, e.x, e.z);
        z.swarmKilled++;
        delta = -c.swarmKill;
      } else {
        continue;
      }
      if (z.key === state.zones.homeKey) continue;
      var before = z.infestation;
      adjustInfestation(z, delta);
      if (z.infestation !== before) {
        events.push({ type: 'zone_infestation', key: z.key, infestation: z.infestation, delta: r3(z.infestation - before), cause: e.type });
      }
    }
  }

  // Once per second: zones for every loaded chunk, heat synced from combat.noise, slow drift of
  // infestation (beacon / restored zones clean up, hot zones without a beacon get worse), home thriving.
  function stepSecond(state, events) {
    var c = Z();
    var loaded = state.world.loaded;
    var i;
    for (i = 0; i < loaded.length; i++) {
      var pc = A.ids.parseChunkKey(loaded[i]);
      var zc = zoneOfChunk(pc.cx, pc.cz);
      ensure(state, zc.zx, zc.zz);
    }
    var heat = state.combat ? state.combat.heatByZone : {};
    var keys = Object.keys(state.zones.byKey);
    for (i = 0; i < keys.length; i++) {
      var z = state.zones.byKey[keys[i]];
      z.heat = Math.round(heat[z.key] || 0);
      if (z.key === state.zones.homeKey) continue;
      if (z.state === 'contested') adjustInfestation(z, -c.contestDecayPerSec);
      else if (z.state === 'restored' || z.state === 'thriving') adjustInfestation(z, -c.restoredDecayPerSec);
      else if (z.heat >= c.hotAt) adjustInfestation(z, c.hotRisePerSec);
    }
    var home = state.zones.byKey[state.zones.homeKey];
    var sv = state.base ? state.base.survivors.length : 0;
    if (home) setState(state, home, sv >= c.thrivingSurvivors ? 'thriving' : 'restored', 'survivors', events);
  }

  function step(state, dt, prior) {
    if (!state.zones || !state.world.buildings) migrate(state);
    var ev = [];
    var ps = A.session.players.list(state);
    for (var i = 0; i < ps.length; i++) reveal(state, ensureAt(state, ps[i].x, ps[i].z), ps[i].id, ev);
    onEvents(state, prior || [], ev);
    A.world.beacon.step(state, dt, prior || [], ev);
    if (state.tick % state.hz === 0) stepSecond(state, ev);
    return ev;
  }

  // Read helper for the HUD/Map: the zone a point is in (null when not generated yet).
  function zoneAt(state, x, z) { return get(state, keyAt(x, z)); }

  A.world.zones = {
    STATES: STATES.slice(),
    HOME_KEY: HOME_KEY,
    keyOf: keyOf,
    parseKey: parseKey,
    keyAt: keyAt,
    coordsAt: coordsAt,
    zoneOfChunk: zoneOfChunk,
    bounds: bounds,
    seedZone: seedZone,
    createState: createState,
    migrate: migrate,
    get: get,
    ensure: ensure,
    ensureAt: ensureAt,
    zoneAt: zoneAt,
    setState: setState,
    reveal: reveal,
    scoutMark: scoutMark,
    adjustInfestation: adjustInfestation,
    step: step
  };
})(globalThis);
