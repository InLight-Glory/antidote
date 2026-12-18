/* ANTIDOTE engine: combat core. Owns state.combat, the starter kit, shared unit helpers and the
   per-tick glue called from host.tick (after weather, before streaming). Compassion rule: weapons that
   can kill only hit the swarm; hosts only take darts and shoves. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};
  A.combat = A.combat || {};

  function cfg() { return A.dataApi.balance().combat; }

  function createState() {
    return {
      hosts: [],
      swarm: [],
      projectiles: [],
      gadgets: [],
      noise: [],
      heatByZone: {},
      waves: [],
      spentNests: {},
      stats: { restored: 0, lost: 0, swarmKilled: 0, overwhelmed: 0 }
    };
  }

  // Starter kit: tranq pistol (loaded) + reserve darts, baton, purge launcher, flares, a stim, antidote.
  function equip(p) {
    var c = cfg();
    var kit = c.starterKit;
    p.hp = c.playerMaxHp;
    p.maxHp = c.playerMaxHp;
    p.weapon = 'tranq';
    p.mag = { tranq: c.weapons.tranq.mag, purge: c.weapons.purge.mag };
    p.ammo = { tranq_dart: kit.tranq_dart, purge_canister: kit.purge_canister };
    p.items = { flare: kit.flare, stim: kit.stim, antidote_vial: kit.antidote_vial };
    p.gadget = 'flare';
    p.reloadTimer = 0;
    p.aim = false;
    p.fireCd = 0;
    p.fireReq = false;
    p.administerHeld = false;
    p.administering = null;
    p.overwhelmed = false;
    p.graceTimer = 0;
    p.noiseCd = 0;
    p.lastNoiseTick = -1;
    p.lastNoiseR = 0;
    p.hurtTick = -1;
    return p;
  }

  // Saves from before M2 get combat state and kits.
  function migrate(state) {
    if (!state.combat) state.combat = createState();
    var ps = A.session.players.list(state);
    for (var i = 0; i < ps.length; i++) if (typeof ps[i].hp !== 'number') equip(ps[i]);
  }

  // ---- shared helpers -------------------------------------------------------------------------

  function idNum(id) {
    var i = String(id).lastIndexOf('_');
    return parseInt(String(id).slice(i + 1), 10) || 0;
  }

  // Deterministic roll in [0, 1) from a key string (no RNG state kept).
  function roll(key) { return A.rng.mulberry32(A.rng.hashSeed(key))(); }

  function dist(ax, az, bx, bz) {
    var dx = bx - ax, dz = bz - az;
    return Math.sqrt(dx * dx + dz * dz);
  }

  // yaw 0 faces -Z (same convention as players).
  function yawTo(dx, dz) { return Math.atan2(-dx, -dz); }

  function byId(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  // Players the AI may notice or hurt: alive, not in the post-overwhelm grace, not invulnerable.
  function targetable(p) { return !!p && p.hp > 0 && !p.dead && !(p.graceTimer > 0) && !p.invulnerable; }

  function nearestPlayer(state, x, z, filter) {
    var ps = A.session.players.list(state);
    var best = null, bd = Infinity;
    for (var i = 0; i < ps.length; i++) {
      if (filter && !filter(ps[i])) continue;
      var d = dist(x, z, ps[i].x, ps[i].z);
      if (d < bd) { bd = d; best = ps[i]; }
    }
    return { p: best, d: bd };
  }

  // Horizontal move with slide against static solids; feet follow the terrain.
  function moveUnit(state, u, dx, dz, r, h) {
    var C = A.world.collision;
    var m = C.moveCapsule(C.solidsNear(state, u.x, u.z), u, dx, dz, { r: r, h: h, stepUp: 0.5 });
    var lim = A.dataApi.bal('world.limit');
    u.x = Math.max(-lim, Math.min(lim, m.x));
    u.z = Math.max(-lim, Math.min(lim, m.z));
    u.y = A.world.chunks.heightAtWorld(state.worldSeed, u.x, u.z);
    return m.blocked;
  }

  // Walk toward (tx, tz), stopping `stop` metres short. Returns true when already there.
  function seek(state, u, tx, tz, speed, dt, stop, r, h) {
    var dx = tx - u.x, dz = tz - u.z;
    var d = Math.sqrt(dx * dx + dz * dz);
    if (d <= stop + 1e-6) {
      if (d > 1e-6) u.yaw = yawTo(dx, dz);
      return true;
    }
    var stepLen = Math.min(speed * dt, d - stop);
    u.yaw = yawTo(dx, dz);
    moveUnit(state, u, dx / d * stepLen, dz / d * stepLen, r, h);
    return false;
  }

  // Move directly away from (fx, fz).
  function flee(state, u, fx, fz, speed, dt, r, h) {
    var dx = u.x - fx, dz = u.z - fz;
    var d = Math.sqrt(dx * dx + dz * dz);
    if (d < 1e-6) { dx = 1; dz = 0; d = 1; }
    u.yaw = yawTo(dx, dz);
    moveUnit(state, u, dx / d * speed * dt, dz / d * speed * dt, r, h);
  }

  // Wild hosts and the swarm never step inside the Haven.
  function keepOutOfHaven(state, u, margin) {
    var hv = state.world.haven;
    var dx = u.x - hv.x, dz = u.z - hv.z;
    var d = Math.sqrt(dx * dx + dz * dz);
    var min = hv.radius + margin;
    if (d >= min) return;
    if (d < 1e-6) { dx = 1; dz = 0; d = 1; }
    u.x = hv.x + dx / d * min;
    u.z = hv.z + dz / d * min;
    u.y = A.world.chunks.heightAtWorld(state.worldSeed, u.x, u.z);
  }

  // LOD: units near a player move every tick and think every `thinkTicks`; far units move every
  // `farMoveTicks` (with a longer dt) and think every `farThinkTicks`. Phases are staggered by id.
  function lodFor(state, u) {
    var L = cfg().lod;
    var np = nearestPlayer(state, u.x, u.z, null);
    var near = np.d < L.nearDist;
    var n = idNum(u.id);
    var thinkEvery = near ? L.thinkTicks : L.farThinkTicks;
    var moveEvery = near ? 1 : L.farMoveTicks;
    return {
      near: near,
      nearestDist: np.d,
      think: (state.tick + n) % thinkEvery === 0,
      thinkDt: thinkEvery / state.hz,
      move: (state.tick + n) % moveEvery === 0,
      moveTicks: moveEvery
    };
  }

  function damagePlayer(state, p, amount, source, events) {
    if (!p || amount <= 0 || p.hp <= 0 || p.invulnerable || p.graceTimer > 0) return false;
    p.hp = Math.max(0, Math.round((p.hp - amount) * 100) / 100);
    p.hurtTick = state.tick;
    events.push({ type: 'player_hurt', playerId: p.id, amount: amount, source: source, hp: p.hp });
    return true;
  }

  // Nearest host that still needs restoring (compass target).
  function compassTarget(state, playerId) {
    var p = A.session.players.byId(state, playerId);
    if (!p || !state.combat) return null;
    var hs = state.combat.hosts;
    var best = null, bd = Infinity;
    for (var i = 0; i < hs.length; i++) {
      var h = hs[i];
      if (h.fsm === 'restored' || h.fsm === 'lost') continue;
      var d = dist(p.x, p.z, h.x, h.z);
      if (d < bd || (d === bd && best && h.id < best.id)) { bd = d; best = h; }
    }
    if (!best) return null;
    var bearing = yawTo(best.x - p.x, best.z - p.z);
    var rel = bearing - p.yaw;
    while (rel > Math.PI) rel -= 2 * Math.PI;
    while (rel < -Math.PI) rel += 2 * Math.PI;
    return { hostId: best.id, kind: best.kind, fsm: best.fsm, x: best.x, z: best.z, dist: bd, bearing: bearing, relYaw: rel };
  }

  function expire(list, tick) {
    var out = [];
    for (var i = 0; i < list.length; i++) if (list[i].untilTick >= tick) out.push(list[i]);
    return out;
  }

  // Tick glue. `prior` = events emitted earlier this tick (hard landings become damage).
  function step(state, dt, prior) {
    if (!state.combat) migrate(state);
    var C = A.combat;
    var ev = [];
    var cs = state.combat;
    C.noise.decay(state, dt);
    cs.projectiles = expire(cs.projectiles, state.tick);
    cs.gadgets = expire(cs.gadgets, state.tick);
    C.weapons.stepPlayers(state, dt, prior || [], ev);
    C.restore.step(state, dt, ev);
    C.hosts.step(state, dt, ev);
    C.swarm.step(state, dt, ev);
    var ps = A.session.players.list(state);
    for (var i = 0; i < ps.length; i++) {
      if (ps[i].hp <= 0 && !ps[i].dead) C.restore.overwhelm(state, ps[i], ev);
    }
    return ev;
  }

  A.combat.core = {
    createState: createState,
    equip: equip,
    migrate: migrate,
    idNum: idNum,
    roll: roll,
    dist: dist,
    yawTo: yawTo,
    byId: byId,
    targetable: targetable,
    nearestPlayer: nearestPlayer,
    moveUnit: moveUnit,
    seek: seek,
    flee: flee,
    keepOutOfHaven: keepOutOfHaven,
    lodFor: lodFor,
    damagePlayer: damagePlayer,
    compassTarget: compassTarget,
    step: step
  };
})(globalThis);
