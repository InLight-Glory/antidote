/* ANTIDOTE engine: weapons and gadgets. Hitscan rays from the eye along yaw/pitch.
   Compassion gates: tranq darts only see hosts, purge only sees the swarm, the baton damages the
   swarm and shoves hosts without harm. Fire requests are queued by the `fire` command and resolved
   here after movement, so the shot uses this tick's look. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};
  A.combat = A.combat || {};

  var WEAPONS = ['tranq', 'baton', 'purge'];
  var GADGETS = ['flare', 'stim', 'lure'];
  var MAX_TRACERS = 16;

  function C() { return A.dataApi.balance().combat; }
  function K() { return A.combat.core; }

  // Timers count whole ticks: snap float residue so an N-tick timer ends on tick N.
  function countDown(t, dt) {
    var v = t - dt;
    return v <= 1e-9 ? 0 : v;
  }

  function eyeOf(p) {
    var mv = A.dataApi.balance().movement;
    return { x: p.x, y: p.y + (p.stance === 'crouch' ? mv.crouchEyeHeight : mv.eyeHeight), z: p.z };
  }

  function aimDir(p) {
    var cp = Math.cos(p.pitch);
    return { x: -Math.sin(p.yaw) * cp, y: Math.sin(p.pitch), z: -Math.cos(p.yaw) * cp };
  }

  // Ray vs a vertical cylinder (unit body). Returns {t, y} of the entry point or null.
  function rayCylinder(o, d, ux, uz, y0, h, r) {
    var ex = o.x - ux, ez = o.z - uz;
    var a = d.x * d.x + d.z * d.z;
    var tLo = 0, tHi = Infinity;
    if (a < 1e-12) {
      if (ex * ex + ez * ez > r * r) return null;
    } else {
      var b = 2 * (ex * d.x + ez * d.z);
      var c = ex * ex + ez * ez - r * r;
      var disc = b * b - 4 * a * c;
      if (disc < 0) return null;
      var sq = Math.sqrt(disc);
      tLo = (-b - sq) / (2 * a);
      tHi = (-b + sq) / (2 * a);
    }
    var y1 = y0 + h;
    if (Math.abs(d.y) < 1e-12) {
      if (o.y < y0 || o.y > y1) return null;
    } else {
      var ta = (y0 - o.y) / d.y, tb = (y1 - o.y) / d.y;
      if (ta > tb) { var tmp = ta; ta = tb; tb = tmp; }
      tLo = Math.max(tLo, ta);
      tHi = Math.min(tHi, tb);
    }
    tLo = Math.max(tLo, 0);
    if (tLo > tHi) return null;
    return { t: tLo, y: o.y + d.y * tLo };
  }

  // First distance <= t at which terrain or a static solid stops the ray; t when clear.
  function clearUntil(state, o, d, t) {
    var H = A.world.chunks.heightAtWorld;
    var stop = t;
    for (var s = 1; s < t; s += 1) {
      if (o.y + d.y * s < H(state.worldSeed, o.x + d.x * s, o.z + d.z * s) - 0.05) { stop = s; break; }
    }
    var horiz = Math.sqrt(d.x * d.x + d.z * d.z);
    if (horiz > 1e-6) {
      var hd = stop * horiz;
      var yEnd = o.y + d.y * stop;
      var free = A.world.collision.raycast(A.world.collision.solidsNear(state, o.x, o.z), o.x, o.z, d.x, d.z, hd,
        Math.min(o.y, yEnd), Math.max(o.y, yEnd), 0.05);
      if (free < hd - 1e-6) stop = free / horiz;
    }
    return stop;
  }

  function hostDims(h) { return C().hosts[h.kind]; }
  function swarmDims(u) { return C().swarm[u.kind]; }

  // Nearest unit hit within `range`. cands = [{u, kind: 'host'|'swarm'}].
  // Returns {unit, kind, t, head, impactT} (unit null on a miss; impactT = where the ray stopped).
  function trace(state, o, d, range, cands) {
    var best = null;
    for (var i = 0; i < cands.length; i++) {
      var c = cands[i];
      var dim = c.kind === 'host' ? hostDims(c.u) : swarmDims(c.u);
      var hit = rayCylinder(o, d, c.u.x, c.u.z, c.u.y, dim.height, dim.radius);
      if (!hit || hit.t > range) continue;
      if (!best || hit.t < best.t || (hit.t === best.t && c.u.id < best.unit.id)) {
        best = { unit: c.u, kind: c.kind, t: hit.t, head: hit.y >= c.u.y + C().headFrac * dim.height };
      }
    }
    var limit = best ? best.t : range;
    var stop = clearUntil(state, o, d, limit);
    if (best && stop < best.t - 1e-6) best = null;
    return best ? { unit: best.unit, kind: best.kind, t: best.t, head: best.head, impactT: best.t }
      : { unit: null, kind: null, t: stop, head: false, impactT: stop };
  }

  function hostCands(state) {
    var out = [];
    var hs = state.combat.hosts;
    for (var i = 0; i < hs.length; i++) if (hs[i].fsm !== 'restored' && hs[i].fsm !== 'lost') out.push({ u: hs[i], kind: 'host' });
    return out;
  }

  function swarmCands(state) {
    var out = [];
    var sw = state.combat.swarm;
    for (var i = 0; i < sw.length; i++) if (sw[i].hp > 0) out.push({ u: sw[i], kind: 'swarm' });
    return out;
  }

  // weaponRange(p) or weaponRange(state, p) — state enables RPG rangeMul.
  function weaponRange(a, b) {
    var state = b !== undefined ? a : null;
    var p = b !== undefined ? b : a;
    var w = C().weapons[p.weapon];
    var base = p.weapon === 'baton' ? w.range : (p.aim ? w.range : w.hipRange);
    if (state && A.rpg) return base * A.rpg.bonuses(state, p.id).rangeMul;
    return base;
  }

  // What the reticle is on (HUD only): any host or swarm unit, first along the ray.
  function traceAim(state, p) {
    if (!state.combat || !p || p.mode !== 'field') return null;
    var o = eyeOf(p), d = aimDir(p);
    var r = trace(state, o, d, C().weapons.tranq.range * (A.rpg ? A.rpg.bonuses(state, p.id).rangeMul : 1), hostCands(state).concat(swarmCands(state)));
    if (!r.unit) return null;
    return { kind: r.kind, id: r.unit.id, unitKind: r.unit.kind, fsm: r.unit.fsm, dist: r.t, head: r.head, inRange: r.t <= weaponRange(state, p) };
  }

  function pushTracer(state, kind, from, to, hit, by) {
    var list = state.combat.projectiles;
    list.push({
      kind: kind, hit: !!hit, by: by || null,
      x0: from.x, y0: from.y, z0: from.z,
      x1: to.x, y1: to.y, z1: to.z,
      untilTick: state.tick + Math.round(C().tracerSec * state.hz)
    });
    if (list.length > MAX_TRACERS) list.shift();
  }

  // Engine segment stays on the eye ray. The view moves the drawn start to the weapon.
  function tracer(state, kind, o, d, t, hit, by) {
    pushTracer(state, kind,
      { x: o.x, y: o.y - 0.15, z: o.z },
      { x: o.x + d.x * t, y: o.y + d.y * t, z: o.z + d.z * t },
      hit, by);
  }

  function noteShot(state, kind, from, to, by) {
    pushTracer(state, kind, from, to, true, by);
  }

  function startReload(state, p, events) {
    if (p.weapon === 'baton') return { ok: false, reason: 'no_reload' };
    var w = C().weapons[p.weapon];
    if (p.reloadTimer > 0) return { ok: false, reason: 'reloading' };
    if (p.mag[p.weapon] >= w.mag) return { ok: false, reason: 'full' };
    A.base.inventory.ensureBelt(p, w.ammo, w.mag - p.mag[p.weapon]);
    if (!(p.ammo[w.ammo] > 0)) return { ok: false, reason: 'no_ammo' };
    var mul = A.rpg ? A.rpg.bonuses(state, p.id).reloadMul : 1;
    p.reloadDuration = w.reloadSec * mul;
    p.reloadTimer = p.reloadDuration;
    events.push({ type: 'reload_start', playerId: p.id, weapon: p.weapon });
    return { ok: true };
  }

  function finishReload(p, events) {
    var w = C().weapons[p.weapon];
    var take = Math.min(w.mag - p.mag[p.weapon], p.ammo[w.ammo]);
    p.mag[p.weapon] += take;
    p.ammo[w.ammo] -= take;
    events.push({ type: 'reload_done', playerId: p.id, weapon: p.weapon, mag: p.mag[p.weapon] });
  }

  function fireGun(state, p, events) {
    var w = C().weapons[p.weapon];
    if (p.mag[p.weapon] <= 0) {
      if (A.base.inventory.available(p, w.ammo) > 0) startReload(state, p, events);
      else events.push({ type: 'no_ammo', playerId: p.id, weapon: p.weapon });
      return;
    }
    p.mag[p.weapon]--;
    p.fireCd = w.cooldown;
    var o = eyeOf(p), d = aimDir(p);
    var nz = A.dataApi.balance().noise;
    var range = weaponRange(state, p);
    if (p.weapon === 'tranq') {
      var r = trace(state, o, d, range, hostCands(state));
      tracer(state, 'dart', o, d, r.impactT, !!r.unit, p.id);
      A.combat.noise.emit(state, { x: p.x, z: p.z, r: nz.tranq, kind: 'tranq', by: p.id });
      var effect = r.unit ? A.combat.hosts.tranqHit(state, r.unit, r.head, p, events) : null;
      events.push({ type: 'shot', playerId: p.id, weapon: 'tranq', targetId: r.unit ? r.unit.id : null, head: r.head, effect: effect });
      return;
    }
    // Purge: hosts are invisible to it; direct hit + splash on the swarm only.
    var pr = trace(state, o, d, range, swarmCands(state));
    tracer(state, 'purge', o, d, pr.impactT, !!pr.unit, p.id);
    A.combat.noise.emit(state, { x: p.x, z: p.z, r: nz.purge, kind: 'purge', by: p.id });
    var ix = o.x + d.x * pr.impactT, iz = o.z + d.z * pr.impactT;
    var sw = state.combat.swarm.slice();
    var hits = 0;
    for (var i = 0; i < sw.length; i++) {
      var u = sw[i];
      if (u.hp <= 0) continue;
      if (u === pr.unit) { A.combat.swarm.damage(state, u, w.dmg, p, events); hits++; continue; }
      if (K().dist(ix, iz, u.x, u.z) <= w.splash) { A.combat.swarm.damage(state, u, w.splashDmg, p, events); hits++; }
    }
    events.push({ type: 'shot', playerId: p.id, weapon: 'purge', targetId: pr.unit ? pr.unit.id : null, head: false, effect: hits ? 'hit' : null });
  }

  // Baton: nearest wild host or swarm unit inside the frontal arc.
  function swing(state, p, events) {
    var w = C().weapons.baton;
    p.fireCd = w.cooldown;
    A.combat.noise.emit(state, { x: p.x, z: p.z, r: A.dataApi.bal('noise.baton'), kind: 'baton', by: p.id });
    var fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    var cosArc = Math.cos(w.arcDeg * Math.PI / 360);
    var range = weaponRange(state, p);
    var cands = [];
    var hs = state.combat.hosts;
    for (var i = 0; i < hs.length; i++) if (A.combat.hosts.isWild(hs[i])) cands.push({ u: hs[i], kind: 'host', r: hostDims(hs[i]).radius });
    var sw = state.combat.swarm;
    for (var j = 0; j < sw.length; j++) if (sw[j].hp > 0) cands.push({ u: sw[j], kind: 'swarm', r: swarmDims(sw[j]).radius });
    var best = null, bd = Infinity;
    for (var k = 0; k < cands.length; k++) {
      var c = cands[k];
      var dx = c.u.x - p.x, dz = c.u.z - p.z;
      var d = Math.sqrt(dx * dx + dz * dz);
      if (d - c.r > range) continue;
      if (d > 1e-6 && (fx * dx + fz * dz) / d < cosArc) continue;
      if (d < bd) { bd = d; best = c; }
    }
    var dmg = w.dmg * (A.rpg ? A.rpg.bonuses(state, p.id).batonDmgMul : 1);
    if (best && best.kind === 'swarm') A.combat.swarm.damage(state, best.u, dmg, p, events);
    else if (best) A.combat.hosts.shove(state, best.u, p, events);
    events.push({ type: 'swing', playerId: p.id, targetId: best ? best.u.id : null, kind: best ? best.kind : null });
  }

  function fire(state, p, events) {
    if (p.mode !== 'field' || p.hp <= 0 || p.fireCd > 0 || p.reloadTimer > 0) return;
    if (p.weapon === 'baton') swing(state, p, events);
    else fireGun(state, p, events);
  }

  function setWeapon(p, weapon) {
    if (WEAPONS.indexOf(weapon) < 0) return { ok: false, reason: 'bad_payload' };
    if (p.weapon === weapon) return { ok: true };
    p.weapon = weapon;
    p.reloadTimer = 0;
    return { ok: true, events: [{ type: 'weapon_changed', playerId: p.id, weapon: weapon }] };
  }

  function flareNear(state, x, z) {
    var gs = state.combat.gadgets;
    var r = C().gadgets.flareRadius;
    for (var i = 0; i < gs.length; i++) {
      if (gs[i].kind === 'flare' && K().dist(x, z, gs[i].x, gs[i].z) <= r) return gs[i];
    }
    return null;
  }

  function useGadget(state, p, kind) {
    var g = C().gadgets;
    if (p.mode !== 'field') return { ok: false, reason: 'wrong_mode' };
    if (p.hp <= 0) return { ok: false, reason: 'down' };
    var k = kind || p.gadget;
    if (k !== 'flare' && k !== 'stim') return { ok: false, reason: 'not_available' };
    if (!A.base.inventory.ensureBelt(p, k, 1)) return { ok: false, reason: 'no_gadget' };
    if (k === 'stim') {
      if (p.hp >= p.maxHp) return { ok: false, reason: 'full_hp' };
      p.items.stim--;
      p.hp = Math.min(p.maxHp, p.hp + g.stimHeal);
      return { ok: true, events: [{ type: 'gadget_used', playerId: p.id, gadget: 'stim', hp: p.hp }] };
    }
    var fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    var free = A.world.collision.raycast(A.world.collision.solidsNear(state, p.x, p.z), p.x, p.z, fx, fz, g.throwDist, p.y, p.y + 2, 0.15);
    var reach = Math.max(0.5, free - 0.3);
    var x = p.x + fx * reach, z = p.z + fz * reach;
    p.items.flare--;
    var fl = { id: A.ids.nextId(state, 'gd'), kind: 'flare', x: x, z: z, y: A.world.chunks.heightAtWorld(state.worldSeed, x, z), untilTick: state.tick + Math.round(g.flareSec * state.hz) };
    state.combat.gadgets.push(fl);
    A.combat.noise.emit(state, { x: x, z: z, r: A.dataApi.bal('noise.flare'), kind: 'flare', by: p.id });
    return { ok: true, events: [{ type: 'gadget_used', playerId: p.id, gadget: 'flare', gadgetId: fl.id, x: x, z: z }] };
  }

  function setGadget(p, kind) {
    if (GADGETS.indexOf(kind) < 0) return { ok: false, reason: 'bad_payload' };
    p.gadget = kind;
    return { ok: true };
  }

  // Inside the Haven: heal over time (faster at the HQ infirmary) and top the kit back up to the
  // starter amounts.
  function havenCare(state, p, dt, events) {
    var c = C();
    if (p.hp < p.maxHp) {
      var healMul = A.base.outpost.healMul(state, p) * (A.rpg ? A.rpg.bonuses(state, p.id).havenHealMul : 1);
      p.hp = Math.min(p.maxHp, p.hp + c.havenHealPerSec * healMul * dt);
    }
    var kit = c.starterKit;
    var changed = false;
    var w = c.weapons;
    if (p.ammo.tranq_dart < kit.tranq_dart) { p.ammo.tranq_dart = kit.tranq_dart; changed = true; }
    if (p.ammo.purge_canister < kit.purge_canister) { p.ammo.purge_canister = kit.purge_canister; changed = true; }
    if (p.mag.tranq < w.tranq.mag) { p.mag.tranq = w.tranq.mag; changed = true; }
    if (p.mag.purge < w.purge.mag) { p.mag.purge = w.purge.mag; changed = true; }
    var items = ['flare', 'stim', 'antidote_vial'];
    for (var i = 0; i < items.length; i++) {
      if (p.items[items[i]] < kit[items[i]]) { p.items[items[i]] = kit[items[i]]; changed = true; }
    }
    if (changed) events.push({ type: 'resupplied', playerId: p.id });
  }

  // Per-player combat upkeep: fall damage, grace, cooldowns, reloads, sprint noise, Haven care, fire.
  function stepPlayers(state, dt, prior, events) {
    // Hardcore dead players skip all combat upkeep.
    var c = C();
    var nz = A.dataApi.balance().noise;
    var P = A.session.players;
    for (var e = 0; e < prior.length; e++) {
      if (prior[e].type !== 'hard_landing') continue;
      var lp = P.byId(state, prior[e].playerId);
      var dmg = Math.round((prior[e].height - A.dataApi.bal('movement.fallDamageAbove')) * c.hardLandingDmgPerM);
      if (lp) {
        K().damagePlayer(state, lp, dmg, 'fall', events);
        A.combat.noise.emit(state, { x: lp.x, z: lp.z, r: nz.hardLanding, kind: 'landing', by: lp.id });
      }
    }
    var ps = P.list(state);
    for (var i = 0; i < ps.length; i++) {
      var p = ps[i];
      if (p.dead) continue;
      if (typeof p.hp !== 'number') K().equip(p);
      if (p.graceTimer > 0) {
        p.graceTimer = countDown(p.graceTimer, dt);
        if (p.graceTimer === 0) p.overwhelmed = false;
      }
      p.fireCd = countDown(p.fireCd, dt);
      if (p.mode !== 'field') { p.aim = false; p.fireReq = false; }
      if (p.reloadTimer > 0) {
        p.reloadTimer = countDown(p.reloadTimer, dt);
        if (p.reloadTimer === 0) finishReload(p, events);
      }
      if (p.sprinting) {
        p.noiseCd -= dt;
        if (p.noiseCd <= 0) {
          var sprintR = nz.sprint * A.base.survivors.perkMul(state, 'noise_mult') *
            (A.rpg ? A.rpg.bonuses(state, p.id).sprintNoiseMul : 1);
          A.combat.noise.emit(state, { x: p.x, z: p.z, r: sprintR, kind: 'sprint', by: p.id });
          p.noiseCd = nz.sprintEverySec;
        }
      } else {
        p.noiseCd = 0;
      }
      if (p.safe && p.hp > 0) havenCare(state, p, dt, events);
      if (p.fireReq) {
        p.fireReq = false;
        fire(state, p, events);
      }
    }
  }

  A.combat.weapons = {
    WEAPONS: WEAPONS.slice(),
    GADGETS: GADGETS.slice(),
    eyeOf: eyeOf,
    noteShot: noteShot,
    aimDir: aimDir,
    rayCylinder: rayCylinder,
    trace: trace,
    traceAim: traceAim,
    weaponRange: weaponRange,
    startReload: startReload,
    fire: fire,
    setWeapon: setWeapon,
    flareNear: flareNear,
    useGadget: useGadget,
    setGadget: setGadget,
    stepPlayers: stepPlayers
  };
})(globalThis);
