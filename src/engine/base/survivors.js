/* ANTIDOTE engine: escort -> appeal -> survivor. A patient gets an escort record when it starts
   stabilizing (tracks its lowest vitals and stim help). Once restored it follows its rescuer
   (escorting); inside the HQ it appeals (progress while a player stands nearby); then it either joins
   state.base.survivors with a perk, or walks off (leaving) and is removed. A rescuer who is
   overwhelmed leaves the candidate waiting where it stood until any player comes back for it.
   The host body stays in state.combat.hosts (fsm 'restored') until it joins or leaves. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};
  A.base = A.base || {};

  function B() { return A.dataApi.balance().base; }
  function K() { return A.combat.core; }
  function O() { return A.base.outpost; }

  function hostById(state, id) { return K().byId(state.combat.hosts, id); }

  function escortOf(state, hostId) {
    var es = state.base ? state.base.escorts : [];
    for (var i = 0; i < es.length; i++) if (es[i].hostId === hostId) return es[i];
    return null;
  }

  function createEscort(h, rescuerId, fsm) {
    return {
      hostId: h.id, kind: h.kind, rescuerId: rescuerId || null, fsm: fsm,
      minVitals: Math.round(h.hp / h.maxHp * 1000) / 1000,
      stimAssist: false, interrupted: false, appealProgress: 0, t: 0, score: null
    };
  }

  // ---- perks (team-wide while a survivor with the perk lives at the HQ) ---------------------------

  function activePerks(state) {
    var out = [];
    var sv = state.base ? state.base.survivors : [];
    for (var i = 0; i < sv.length; i++) if (sv[i].perkId && out.indexOf(sv[i].perkId) < 0) out.push(sv[i].perkId);
    return out.sort();
  }

  function perkValues(state, behavior) {
    var out = [];
    var ids = activePerks(state);
    for (var i = 0; i < ids.length; i++) {
      var pk = A.dataApi.perk(ids[i]);
      if (pk && pk.behavior === behavior) out.push(pk.value);
    }
    return out;
  }

  function perkMul(state, behavior) {
    var v = perkValues(state, behavior);
    var m = 1;
    for (var i = 0; i < v.length; i++) m *= v[i];
    return m;
  }

  function perkBonus(state, behavior) {
    var v = perkValues(state, behavior);
    var s = 0;
    for (var i = 0; i < v.length; i++) s += v[i];
    return s;
  }

  // Prefers a perk the HQ does not have yet, starting at a hashed index into the kind's list.
  function pickPerk(state, h) {
    var lists = A.dataApi.perks().byKind || {};
    var list = lists[h.kind] || [];
    if (!list.length) return null;
    var have = activePerks(state);
    var start = Math.floor(K().roll(state.worldSeed + '|' + h.id + '|perk') * list.length);
    for (var k = 0; k < list.length; k++) {
      var id = list[(start + k) % list.length];
      if (have.indexOf(id) < 0) return id;
    }
    return list[start];
  }

  function pickFrom(state, h, list, salt) {
    return list[Math.floor(K().roll(state.worldSeed + '|' + h.id + '|' + salt) * list.length)];
  }

  // ---- events of this tick -> escort records ----------------------------------------------------

  function onEvents(state, prior, out) {
    var es = state.base.escorts;
    var P = A.session.players;
    for (var i = 0; i < prior.length; i++) {
      var e = prior[i];
      var esc, h, k;
      switch (e.type) {
        case 'stabilize_start':
          h = hostById(state, e.hostId);
          if (h && !escortOf(state, h.id)) es.push(createEscort(h, e.playerId, 'stabilizing'));
          break;
        case 'host_restored':
          esc = escortOf(state, e.hostId);
          h = hostById(state, e.hostId);
          if (!esc && h) { esc = createEscort(h, e.playerId, 'escorting'); es.push(esc); }
          if (esc) {
            esc.fsm = 'escorting';
            esc.rescuerId = e.playerId || esc.rescuerId;
            out.push({ type: 'escort_start', hostId: e.hostId, playerId: esc.rescuerId });
          }
          break;
        case 'host_lost':
          state.base.escorts = es = es.filter(function (x) { return x.hostId !== e.hostId; });
          break;
        case 'gadget_used':
          if (e.gadget !== 'stim') break;
          var sp = P.byId(state, e.playerId);
          for (k = 0; k < es.length; k++) {
            if (es[k].fsm !== 'stabilizing') continue;
            h = hostById(state, es[k].hostId);
            if (!h || !sp) continue;
            if (es[k].rescuerId === sp.id || K().dist(sp.x, sp.z, h.x, h.z) <= B().appeal.stimAssistDist) es[k].stimAssist = true;
          }
          break;
        case 'overwhelmed':
          for (k = 0; k < es.length; k++) {
            if (es[k].rescuerId !== e.playerId || es[k].fsm !== 'escorting') continue;
            h = hostById(state, es[k].hostId);
            if (h && O().inHq(state, h.x, h.z)) continue;
            es[k].fsm = 'waiting';
            es[k].interrupted = true;
            out.push({ type: 'escort_waiting', hostId: es[k].hostId, playerId: e.playerId });
          }
          break;
        default:
          break;
      }
    }
  }

  // ---- movement of restored hosts (called from combat.hosts for fsm 'restored') -------------------

  function moveRestored(state, h, dt) {
    var esc = escortOf(state, h.id);
    var dm = A.dataApi.balance().combat.hosts[h.kind];
    var hq = state.base ? state.base.hq : null;
    if (!esc || esc.fsm === 'escorting' || !hq) {
      if (esc && esc.rescuerId) h.rescuerId = esc.rescuerId;
      A.combat.hosts.follow(state, h, dt);
      return;
    }
    if (esc.fsm === 'appealing') {
      K().seek(state, h, hq.x, hq.z, dm.walk * 1.5, dt, B().escort.appealStopDist, dm.radius, dm.height);
      return;
    }
    if (esc.fsm === 'leaving') {
      K().flee(state, h, hq.x, hq.z, dm.walk * 1.5, dt, dm.radius, dm.height);
      return;
    }
    var np = K().nearestPlayer(state, h.x, h.z, null).p;
    if (np) h.yaw = K().yawTo(np.x - h.x, np.z - h.z);
  }

  // ---- escort / appeal state machine --------------------------------------------------------------

  function playerNear(state, h, dist, needInHq) {
    var ps = A.session.players.list(state);
    var best = null, bd = Infinity;
    for (var i = 0; i < ps.length; i++) {
      var p = ps[i];
      if (!(p.hp > 0)) continue;
      if (needInHq && !O().inHq(state, p.x, p.z)) continue;
      var d = K().dist(p.x, p.z, h.x, h.z);
      if (d <= dist && (d < bd || (d === bd && best && p.id < best.id))) { bd = d; best = p; }
    }
    return best;
  }

  function nextPost(state) {
    var hq = state.base.hq;
    var n = state.base.stats.joined;
    var a = 0.35 + n * 2.39996;
    var r = B().survivors.postRadius;
    return { x: Math.round((hq.x + Math.cos(a) * r) * 1000) / 1000, z: Math.round((hq.z + Math.sin(a) * r) * 1000) / 1000 };
  }

  function join(state, esc, h, res, out) {
    var sb = B().survivors;
    var role = sb.roles[h.kind] || { role: 'helper', yield: 'scrap' };
    var post = nextPost(state);
    var sv = {
      id: A.ids.nextId(state, 'sv'), hostId: h.id,
      name: pickFrom(state, h, sb.names, 'name'), kindWas: h.kind,
      trait: pickFrom(state, h, sb.traits, 'trait'), role: role.role,
      morale: Math.round(Math.max(0, Math.min(1, res.score)) * 100) / 100, loyalty: 0.5,
      perkId: pickPerk(state, h),
      x: h.x, y: h.y, z: h.z, yaw: h.yaw, fsm: 'idle', postX: post.x, postZ: post.z,
      joinedTick: state.tick, yieldTimer: 0
    };
    state.base.survivors.push(sv);
    state.base.stats.joined++;
    state.combat.hosts = state.combat.hosts.filter(function (x) { return x.id !== h.id; });
    out.push({
      type: 'survivor_joined', survivorId: sv.id, hostId: h.id, name: sv.name, kind: h.kind, role: sv.role,
      perkId: sv.perkId, score: res.score, playerId: esc.rescuerId
    });
  }

  function stepEscorts(state, dt, out) {
    var b = state.base;
    var cfg = B();
    var hs = state.combat ? state.combat.hosts : [];
    var i;
    for (i = 0; i < hs.length; i++) {
      if (hs[i].fsm === 'restored' && !escortOf(state, hs[i].id)) b.escorts.push(createEscort(hs[i], hs[i].rescuerId, 'escorting'));
    }
    var keep = [];
    for (i = 0; i < b.escorts.length; i++) {
      var esc = b.escorts[i];
      var h = hostById(state, esc.hostId);
      if (!h || h.fsm === 'lost') continue;
      if (esc.fsm === 'stabilizing') {
        if (h.fsm === 'stabilizing') esc.minVitals = Math.min(esc.minVitals, Math.round(h.hp / h.maxHp * 1000) / 1000);
        else if (h.fsm === 'restored') esc.fsm = 'escorting';
        keep.push(esc);
        continue;
      }
      if (esc.fsm === 'escorting' || esc.fsm === 'waiting') {
        if (O().inHq(state, h.x, h.z)) {
          esc.fsm = 'appealing';
          esc.appealProgress = 0;
          out.push({ type: 'appeal_start', hostId: h.id, kind: h.kind, playerId: esc.rescuerId });
        } else if (esc.fsm === 'waiting') {
          var back = playerNear(state, h, cfg.escort.waitResumeDist, false);
          if (back) {
            esc.fsm = 'escorting';
            esc.rescuerId = back.id;
            h.rescuerId = back.id;
            out.push({ type: 'escort_resumed', hostId: h.id, playerId: back.id });
          }
        }
        keep.push(esc);
        continue;
      }
      if (esc.fsm === 'appealing') {
        if (playerNear(state, h, cfg.appeal.playerDist, true)) {
          esc.appealProgress = Math.min(1, esc.appealProgress + dt / cfg.appeal.sec);
          if (esc.appealProgress >= 1 - 1e-9) {
            esc.appealProgress = 1;
            var res = A.base.appeal.score(state, esc);
            esc.score = res.score;
            if (res.stay) { join(state, esc, h, res, out); continue; }
            esc.fsm = 'leaving';
            esc.t = 0;
            b.stats.left++;
            out.push({ type: 'appeal_failed', hostId: h.id, kind: h.kind, score: res.score, playerId: esc.rescuerId });
          }
        }
        keep.push(esc);
        continue;
      }
      if (esc.fsm === 'leaving') {
        esc.t += dt;
        if (esc.t >= cfg.escort.leaveSec - 1e-9) {
          state.combat.hosts = state.combat.hosts.filter(function (x) { return x.id !== h.id; });
          out.push({ type: 'survivor_left', hostId: h.id, kind: h.kind });
          continue;
        }
        keep.push(esc);
      }
    }
    b.escorts = keep;
  }

  // Survivors walk to their post around the HQ, then work: one unit of their role's resource into
  // the stockpile every yieldSec.
  function stepSurvivors(state, dt, out) {
    var sb = B().survivors;
    var hq = state.base.hq;
    var sv = state.base.survivors;
    for (var i = 0; i < sv.length; i++) {
      var s = sv[i];
      var dm = A.dataApi.balance().combat.hosts[s.kindWas] || A.dataApi.balance().combat.hosts.drifter;
      if (s.fsm !== 'working') {
        if (K().seek(state, s, s.postX, s.postZ, dm.walk * 1.5, dt, 0.2, dm.radius, dm.height)) {
          s.fsm = 'working';
          s.yaw = K().yawTo(hq.x - s.x, hq.z - s.z);
        }
        continue;
      }
      s.yieldTimer += dt;
      if (s.yieldTimer >= sb.yieldSec - 1e-9) {
        s.yieldTimer = 0;
        var role = sb.roles[s.kindWas];
        var item = role ? role.yield : 'scrap';
        state.base.stockpile[item] = (state.base.stockpile[item] || 0) + 1;
        out.push({ type: 'survivor_yield', survivorId: s.id, itemId: item, qty: 1 });
      }
    }
  }

  A.base.survivors = {
    escortOf: escortOf,
    activePerks: activePerks,
    perkMul: perkMul,
    perkBonus: perkBonus,
    pickPerk: pickPerk,
    onEvents: onEvents,
    moveRestored: moveRestored,
    stepEscorts: stepEscorts,
    stepSurvivors: stepSurvivors
  };
})(globalThis);
