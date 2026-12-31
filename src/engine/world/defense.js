/* ANTIDOTE engine: Defense-view fortifications (M5). Walls, gates, turrets and traps share
   state.world.buildings with Map pieces. Walls/gates rebuild state.world.solids (defense solids
   only — chunk solids stay derived). Turrets/traps step each tick and only affect the swarm. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};
  A.world = A.world || {};

  var KINDS = ['wall', 'gate', 'dart_turret', 'purge_turret', 'flare_tower', 'repel_plate', 'flare_mine'];
  var WALLS = { wall: true, gate: true };
  var TURRETS = { dart_turret: true, purge_turret: true };
  var SOLID_PREFIX = 'def:';

  function D() { return A.dataApi.balance().defense; }
  function def(kind) { return D().kinds[kind] || null; }
  function I() { return A.base.inventory; }

  function isDefenseKind(kind) { return KINDS.indexOf(kind) >= 0; }
  function isWall(kind) { return !!WALLS[kind]; }

  function byId(state, id) {
    var list = state.world.buildings || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function snap(v) { return Math.round(v / D().snap) * D().snap; }

  function available(state, itemId) {
    var b = state.base;
    if (!b) return 0;
    return (b.stockpile[itemId] || 0) + I().count(b.stash, itemId);
  }

  function costOf(kind) { var d = def(kind); return d ? d.cost : {}; }

  function shortfall(state, kind) {
    var cost = costOf(kind);
    var out = {};
    for (var k in cost) {
      var s = cost[k] - available(state, k);
      if (s > 0) out[k] = s;
    }
    return out;
  }

  function pay(state, kind) {
    var cost = costOf(kind);
    var keys = Object.keys(cost).sort();
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var need = cost[k];
      var fromPile = Math.min(need, state.base.stockpile[k] || 0);
      if (fromPile > 0) state.base.stockpile[k] -= fromPile;
      need -= fromPile;
      if (need > 0) I().remove(state.base.stash, k, need);
    }
  }

  function defenseCount(state) {
    var n = 0, bs = state.world.buildings || [];
    for (var i = 0; i < bs.length; i++) if (isDefenseKind(bs[i].kind)) n++;
    return n;
  }

  // Drop previous defense solids, keep any non-defense extras (tests), then add wall/gate solids.
  function syncSolids(state) {
    var keep = [];
    var solids = state.world.solids || [];
    for (var i = 0; i < solids.length; i++) {
      if (String(solids[i].id).indexOf(SOLID_PREFIX) !== 0) keep.push(solids[i]);
    }
    var bs = state.world.buildings || [];
    for (var j = 0; j < bs.length; j++) {
      var b = bs[j];
      var d = def(b.kind);
      if (!d || !d.solid || !(b.hp > 0)) continue;
      var y0 = typeof b.y === 'number' ? b.y : A.world.chunks.heightAtWorld(state.worldSeed, b.x, b.z);
      keep.push({
        id: SOLID_PREFIX + b.id, shape: 'box',
        x: b.x, z: b.z, hx: d.hx || d.radius, hz: d.hz || d.radius, rot: 0,
        y0: y0, y1: y0 + (d.height || 2)
      });
    }
    state.world.solids = keep;
  }

  function check(state, kind, x, z, outpost) {
    var d = def(kind);
    var sx = snap(x), sz = snap(z);
    var out = { ok: false, reason: null, x: sx, z: sz, kind: kind, outpostId: outpost ? outpost.id : null };
    if (!d) { out.reason = 'bad_kind'; return out; }
    var lim = A.dataApi.bal('world.limit');
    if (Math.abs(sx) > lim || Math.abs(sz) > lim) { out.reason = 'out_of_bounds'; return out; }
    if (!outpost) { out.reason = 'not_near_outpost'; return out; }
    var dx = sx - outpost.x, dz = sz - outpost.z;
    if (dx * dx + dz * dz > D().buildRadius * D().buildRadius) { out.reason = 'too_far'; return out; }
    if (defenseCount(state) >= D().maxPieces) { out.reason = 'too_many'; return out; }
    if ((state.world.buildings || []).length >= A.dataApi.balance().buildings.maxBuildings) {
      out.reason = 'too_many'; return out;
    }
    var solids = A.world.collision.solidsNear(state, sx, sz);
    for (var i = 0; i < solids.length; i++) {
      if (A.world.collision.penetration(solids[i], sx, sz, d.radius)) { out.reason = 'blocked'; return out; }
    }
    if (state.base && state.base.hq) {
      var mods = A.dataApi.balance().base.modules;
      for (var m in mods) {
        var mx = state.base.hq.x + mods[m].x, mz = state.base.hq.z + mods[m].z;
        if ((sx - mx) * (sx - mx) + (sz - mz) * (sz - mz) < (d.radius + 1.2) * (d.radius + 1.2)) {
          out.reason = 'blocked'; return out;
        }
      }
    }
    var bs = state.world.buildings || [];
    for (var j = 0; j < bs.length; j++) {
      var other = def(bs[j].kind) || A.world.build.def(bs[j].kind);
      var rr = d.radius + (other ? other.radius : 0.5) + 0.35;
      if ((sx - bs[j].x) * (sx - bs[j].x) + (sz - bs[j].z) * (sz - bs[j].z) < rr * rr) {
        out.reason = 'blocked'; return out;
      }
    }
    var short = shortfall(state, kind);
    if (Object.keys(short).length) { out.reason = 'cant_afford'; out.short = short; return out; }
    out.ok = true;
    return out;
  }

  function place(state, p, payload) {
    if (p.mode !== 'defense') return { ok: false, reason: 'wrong_mode' };
    var op = A.base.outpost.nearest(state, payload.x, payload.z, D().buildRadius);
    var chk = check(state, payload.kind, payload.x, payload.z, op);
    if (!chk.ok) return { ok: false, reason: chk.reason };
    var d = def(payload.kind);
    pay(state, payload.kind);
    var b = {
      id: A.ids.nextId(state, 'df'), kind: payload.kind, x: chk.x, z: chk.z,
      y: A.world.chunks.heightAtWorld(state.worldSeed, chk.x, chk.z),
      zone: A.world.zones.keyAt(chk.x, chk.z), by: p.id, tick: state.tick,
      outpostId: chk.outpostId, cd: 0, pulseAt: 0
    };
    if (d.hp) {
      var hpMul = (A.rpg && isWall(payload.kind)) ? A.rpg.bonuses(state, p.id).wallHpMul : 1;
      var hp = Math.round(d.hp * hpMul);
      b.hp = hp; b.maxHp = hp;
    }
    state.world.buildings.push(b);
    if (d.solid) syncSolids(state);
    return {
      ok: true,
      events: [{ type: 'defense_placed', buildingId: b.id, kind: b.kind, x: b.x, z: b.z, outpostId: b.outpostId, playerId: p.id, cost: costOf(b.kind) }]
    };
  }

  function cancel(state, p, id) {
    if (p.mode !== 'defense') return { ok: false, reason: 'wrong_mode' };
    var b = byId(state, id);
    if (!b) return { ok: false, reason: 'no_building' };
    if (!isDefenseKind(b.kind)) return { ok: false, reason: 'bad_kind' };
    var wasSolid = !!(def(b.kind) && def(b.kind).solid);
    state.world.buildings = state.world.buildings.filter(function (x) { return x.id !== id; });
    if (wasSolid) syncSolids(state);
    return { ok: true, events: [{ type: 'defense_removed', buildingId: id, kind: b.kind, playerId: p.id }] };
  }

  function damage(state, b, amount, by, events) {
    if (!b || !isDefenseKind(b.kind) || !(b.hp > 0) || amount <= 0) return false;
    var before = b.hp;
    b.hp = Math.max(0, Math.round((b.hp - amount) * 100) / 100);
    events.push({ type: 'wall_hit', buildingId: b.id, kind: b.kind, hp: b.hp, maxHp: b.maxHp, by: by || null });
    if (b.hp <= 0) {
      events.push({ type: 'wall_breached', buildingId: b.id, kind: b.kind, x: b.x, z: b.z, by: by || null });
      state.world.buildings = state.world.buildings.filter(function (x) { return x.id !== b.id; });
      if (def(b.kind) && def(b.kind).solid) syncSolids(state);
      if (state.raid && state.raid.active) state.raid.active.wallsBroken = (state.raid.active.wallsBroken || 0) + 1;
    } else if (before === b.maxHp && isWall(b.kind)) {
      // first chip is enough signal for HUD; wall_hit already emitted
    }
    return true;
  }

  function wallsInWedge(state, ox, oz, side) {
    var out = [];
    var bs = state.world.buildings || [];
    for (var i = 0; i < bs.length; i++) {
      if (!isWall(bs[i].kind) || !(bs[i].hp > 0)) continue;
      if (sideOf(ox, oz, bs[i].x, bs[i].z) === side) out.push(bs[i]);
    }
    return out;
  }

  function sideOf(ox, oz, x, z) {
    var dx = x - ox, dz = z - oz;
    if (Math.abs(dx) >= Math.abs(dz)) return dx >= 0 ? 'E' : 'W';
    return dz >= 0 ? 'S' : 'N';
  }

  function wallHpOnSide(state, ox, oz, side) {
    var walls = wallsInWedge(state, ox, oz, side);
    var hp = 0;
    for (var i = 0; i < walls.length; i++) hp += walls[i].hp;
    return hp;
  }

  function nearestWall(state, x, z, side, ox, oz) {
    var bs = state.world.buildings || [];
    var best = null, bd = Infinity;
    for (var i = 0; i < bs.length; i++) {
      var b = bs[i];
      if (!isWall(b.kind) || !(b.hp > 0)) continue;
      if (side && ox != null && sideOf(ox, oz, b.x, b.z) !== side) continue;
      var d = (b.x - x) * (b.x - x) + (b.z - z) * (b.z - z);
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }

  function nearestSwarm(state, x, z, range) {
    var sw = state.combat.swarm || [];
    var best = null, bd = range * range;
    for (var i = 0; i < sw.length; i++) {
      var u = sw[i];
      if (!(u.hp > 0)) continue;
      var d = (u.x - x) * (u.x - x) + (u.z - z) * (u.z - z);
      if (d <= bd) { bd = d; best = u; }
    }
    return best;
  }

  // Reuses the combat gadget flare list so swarm.flee / flareNear see tower and trap pulses.
  function pushFlare(state, x, z, _radius, durationSec) {
    state.combat.gadgets = state.combat.gadgets || [];
    state.combat.gadgets.push({
      id: A.ids.nextId(state, 'gd'), kind: 'flare',
      x: x, z: z, y: A.world.chunks.heightAtWorld(state.worldSeed, x, z),
      untilTick: state.tick + Math.round(durationSec * state.hz)
    });
  }

  function stepTurrets(state, dt, events) {
    var bs = state.world.buildings || [];
    for (var i = 0; i < bs.length; i++) {
      var b = bs[i];
      var d = def(b.kind);
      if (!d || !(b.hp > 0)) continue;
      b.cd = Math.max(0, (b.cd || 0) - dt);
      if (TURRETS[b.kind]) {
        if (b.cd > 0) continue;
        var u = nearestSwarm(state, b.x, b.z, d.range);
        if (!u) continue;
        b.cd = d.cd;
        var yb = (typeof b.y === 'number' ? b.y : 0) + 1.15;
        var uy = (typeof u.y === 'number' ? u.y : 0) + (u.kind === 'broodmother' ? 1.2 : 0.4);
        if (A.combat.weapons.noteShot) {
          A.combat.weapons.noteShot(state, b.kind === 'purge_turret' ? 'purge' : 'dart',
            { x: b.x, y: yb, z: b.z }, { x: u.x, y: uy, z: u.z }, b.id);
        }
        A.combat.swarm.damage(state, u, d.dmg, null, events);
        events.push({ type: 'turret_shot', buildingId: b.id, kind: b.kind, targetId: u.id, dmg: d.dmg });
        continue;
      }
      if (b.kind === 'flare_tower') {
        b.pulseAt = (b.pulseAt || 0) + dt;
        if (b.pulseAt >= d.pulseEvery) {
          b.pulseAt = 0;
          pushFlare(state, b.x, b.z, d.flareRadius, d.flareDuration);
          events.push({ type: 'turret_shot', buildingId: b.id, kind: b.kind, targetId: null, dmg: 0 });
        }
        continue;
      }
      if (b.kind === 'repel_plate' || b.kind === 'flare_mine') {
        var hit = nearestSwarm(state, b.x, b.z, d.triggerRange);
        if (!hit) continue;
        if (b.kind === 'flare_mine') {
          pushFlare(state, b.x, b.z, d.flareRadius, d.flareDuration);
          events.push({ type: 'trap_trigger', buildingId: b.id, kind: b.kind, targetId: hit.id });
          state.world.buildings = state.world.buildings.filter(function (x) { return x.id !== b.id; });
          continue;
        }
        // Repel: shove the unit outward and mark distracted via a short flare pulse.
        pushFlare(state, b.x, b.z, d.triggerRange + 0.5, 0.4);
        events.push({ type: 'trap_trigger', buildingId: b.id, kind: b.kind, targetId: hit.id });
      }
    }
  }

  function step(state, dt, events) {
    if (!state.world || !state.combat) return events || [];
    var out = events || [];
    stepTurrets(state, dt, out);
    return out;
  }

  // After load / migrate: ensure solids match wall buildings.
  function migrate(state) {
    if (!state.world) return;
    syncSolids(state);
  }

  A.world.defense = {
    KINDS: KINDS.slice(),
    WALLS: WALLS,
    def: def,
    byId: byId,
    isDefenseKind: isDefenseKind,
    isWall: isWall,
    costOf: costOf,
    available: available,
    shortfall: shortfall,
    check: check,
    place: place,
    cancel: cancel,
    damage: damage,
    syncSolids: syncSolids,
    sideOf: sideOf,
    wallsInWedge: wallsInWedge,
    wallHpOnSide: wallHpOnSide,
    nearestWall: nearestWall,
    step: step,
    migrate: migrate
  };
})(globalThis);
