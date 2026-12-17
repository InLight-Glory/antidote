/* ANTIDOTE connector: snapshot -> HUD view-model, and events -> toast text. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  var REASONS = {
    not_leader: 'leader only',
    rate_limited: 'too many commands this tick',
    nothing_here: 'nothing in reach',
    wrong_mode: 'only in Field view',
    no_target: 'no other player to pass to',
    full: 'magazine full',
    no_ammo: 'no ammo left',
    no_reload: 'nothing to reload',
    reloading: 'already reloading',
    no_gadget: 'none left',
    full_hp: 'already at full health',
    not_available: 'not available yet',
    down: 'you are down',
    not_near_stash: 'stand at the HQ stash',
    not_near_workshop: 'stand at the HQ workshop',
    missing_ingredients: 'missing ingredients',
    no_space: 'no room in backpack or stash',
    empty_slot: 'empty slot',
    stack_full: 'stack is full',
    occupied: 'slot taken by another item',
    bad_slot: 'invalid slot',
    no_container: 'no container'
  };

  var WEAPON_NAMES = { tranq: 'Tranq pistol', baton: 'Baton', purge: 'Purge launcher' };
  var KIND_NAMES = { drifter: 'Drifter', howler: 'Howler', brute: 'Brute', skitter: 'Skitter', guard: 'Guard' };
  var CANCEL_TEXT = { released: 'released E', out_of_range: 'moved away', interrupted: 'interrupted' };
  var FLASH_TICKS = 24;
  var ESCORT_NEAR = 60;
  var BELT = ['tranq_dart', 'purge_canister', 'flare', 'stim', 'antidote_vial'];

  function itemName(id) {
    var d = A.base.inventory.itemDef(id);
    return d ? d.name : id;
  }

  function gridVm(g) {
    if (!g) return null;
    return {
      w: g.w, h: g.h,
      cells: g.grid.map(function (c) {
        if (!c) return null;
        var d = A.base.inventory.itemDef(c.itemId);
        return { id: c.itemId, qty: c.qty, name: d ? d.name : c.itemId, kind: d ? d.kind : 'resource' };
      })
    };
  }

  // HQ, backpack/stash, crafting, escorts and survivors for the active player.
  function baseVm(state, ap) {
    var b = state.base;
    if (!b || !ap) return null;
    var O = A.base.outpost;
    var I = A.base.inventory;
    var S = A.base.survivors;
    var cfg = A.dataApi.balance().base;
    var nearW = O.near(state, ap, 'workshop');
    var recipes = A.base.craft.ids().map(function (id) {
      var r = A.dataApi.recipe(id);
      var ok = true;
      var ins = Object.keys(r.in).sort().map(function (k) {
        var have = A.base.craft.have(state, ap, k);
        if (have < r.in[k]) ok = false;
        return { id: k, name: itemName(k), need: r.in[k], have: have };
      });
      return { id: id, name: r.name, ins: ins, out: { id: r.out.item, name: itemName(r.out.item), qty: r.out.qty }, ok: ok && nearW, hasAll: ok };
    });
    var escorts = [];
    for (var i = 0; i < b.escorts.length; i++) {
      var e = b.escorts[i];
      if (e.fsm === 'stabilizing') continue;
      var h = A.combat.core.byId(state.combat.hosts, e.hostId);
      if (!h) continue;
      var d = Math.sqrt((h.x - ap.x) * (h.x - ap.x) + (h.z - ap.z) * (h.z - ap.z));
      if (e.rescuerId !== ap.id && d > ESCORT_NEAR) continue;
      escorts.push({
        hostId: e.hostId, kind: KIND_NAMES[e.kind] || e.kind, fsm: e.fsm, mine: e.rescuerId === ap.id,
        progress: e.appealProgress, dist: d,
        hqDist: Math.max(0, Math.sqrt((h.x - b.hq.x) * (h.x - b.hq.x) + (h.z - b.hq.z) * (h.z - b.hq.z)) - b.hq.radius)
      });
    }
    var perks = S.activePerks(state).map(function (id) {
      var pk = A.dataApi.perk(id);
      return { id: id, name: pk ? pk.name : id, desc: pk ? pk.desc : '' };
    });
    return {
      hq: { x: b.hq.x, z: b.hq.z, radius: b.hq.radius, tier: b.hq.tier, inside: O.inHq(state, ap.x, ap.z) },
      near: { stash: O.near(state, ap, 'stash'), workshop: nearW, infirmary: O.near(state, ap, 'infirmary') },
      inv: gridVm(ap.inv),
      stash: gridVm(b.stash),
      belt: BELT.map(function (id) { return { id: id, name: itemName(id), qty: I.beltCount(ap, id), pack: I.count(ap.inv, id) }; }),
      stockpile: Object.keys(b.stockpile).sort().map(function (k) { return { id: k, name: itemName(k), qty: b.stockpile[k] }; }),
      recipes: recipes,
      escorts: escorts,
      survivors: b.survivors.map(function (sv) {
        var pk = sv.perkId ? A.dataApi.perk(sv.perkId) : null;
        return { id: sv.id, name: sv.name, kind: KIND_NAMES[sv.kindWas] || sv.kindWas, role: sv.role, trait: sv.trait, perk: pk ? pk.name : null, fsm: sv.fsm };
      }),
      perks: perks,
      stats: b.stats,
      appealSec: cfg.appeal.sec
    };
  }

  function combatVm(state, ap) {
    if (!ap || !state.combat || typeof ap.hp !== 'number') return null;
    var B = A.dataApi.balance();
    var c = B.combat;
    var r = B.restore;
    var w = ap.weapon;
    var wc = c.weapons[w];
    var gun = w !== 'baton';
    var weapon = {
      id: w, name: WEAPON_NAMES[w], slot: A.combat.weapons.WEAPONS.indexOf(w) + 1,
      mag: gun ? ap.mag[w] : null, magSize: gun ? wc.mag : null, reserve: gun ? A.base.inventory.available(ap, wc.ammo) : null,
      reload: ap.reloadTimer > 0 ? 1 - ap.reloadTimer / wc.reloadSec : null,
      range: A.combat.weapons.weaponRange(ap)
    };
    var prompt = null;
    var vials = A.base.inventory.available(ap, 'antidote_vial');
    if (ap.administering) {
      prompt = { text: 'ADMINISTERING ANTIDOTE - keep holding E', progress: Math.min(1, ap.administering.t / A.combat.restore.administerSec(state)), kind: 'busy' };
    } else if (ap.mode === 'field') {
      var near = A.combat.restore.administerTarget(state, ap);
      if (near) {
        prompt = vials > 0
          ? { text: 'HOLD E - administer antidote (' + vials + ' left)', progress: null, kind: 'ready' }
          : { text: 'No antidote - restock in the Haven', progress: null, kind: 'warn' };
      }
    }
    var stab = null;
    var hs = state.combat.hosts;
    for (var i = 0; i < hs.length; i++) {
      var h = hs[i];
      if (h.fsm !== 'stabilizing') continue;
      var d = Math.sqrt((h.x - ap.x) * (h.x - ap.x) + (h.z - ap.z) * (h.z - ap.z));
      if (h.rescuerId !== ap.id && d > 40) continue;
      if (!stab || h.rescuerId === ap.id) stab = { hostId: h.id, progress: Math.min(1, h.phaseTimer / r.stabilizeSec), vitals: h.hp / h.maxHp, dist: d };
    }
    var threats = 0;
    var sw = state.combat.swarm;
    for (var j = 0; j < sw.length; j++) {
      if (Math.abs(sw[j].x - ap.x) < 30 && Math.abs(sw[j].z - ap.z) < 30) threats++;
    }
    var noiseAge = state.tick - ap.lastNoiseTick;
    return {
      hp: ap.hp, maxHp: ap.maxHp, overwhelmed: !!ap.overwhelmed, grace: ap.graceTimer,
      weapon: weapon, aim: !!ap.aim, yaw: ap.yaw,
      gadget: { id: ap.gadget, count: A.base.inventory.available(ap, ap.gadget) },
      items: { flare: A.base.inventory.available(ap, 'flare'), stim: A.base.inventory.available(ap, 'stim'), antidote: vials },
      compass: A.combat.core.compassTarget(state, ap.id),
      target: A.combat.weapons.traceAim(state, ap),
      prompt: prompt,
      stabilize: stab,
      noise: ap.lastNoiseTick >= 0 && noiseAge < FLASH_TICKS ? { r: ap.lastNoiseR, loud: ap.lastNoiseR >= B.noise.loudAt, fade: 1 - noiseAge / FLASH_TICKS } : null,
      hurt: ap.hurtTick >= 0 && state.tick - ap.hurtTick < FLASH_TICKS ? 1 - (state.tick - ap.hurtTick) / FLASH_TICKS : 0,
      threats: threats,
      stats: state.combat.stats
    };
  }

  function clockText(clock) {
    var tod = A.clock.timeOfDay(clock);
    var mins = Math.floor(tod * 24 * 60);
    var hh = Math.floor(mins / 60);
    var mm = mins % 60;
    return (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
  }

  function build(state, session) {
    var P = A.session.players;
    var M = A.session.permissions;
    var activeId = session.activeId();
    var players = P.list(state).map(function (p) {
      return {
        id: p.id, name: p.name, slot: p.slot, color: p.color, glyph: p.glyph,
        leader: P.isLeader(state, p.id), local: P.isLocal(state, p), active: p.id === activeId,
        mode: p.mode, safe: p.safe, invulnerable: p.invulnerable, stance: p.stance, sprinting: p.sprinting,
        x: p.x, z: p.z, hp: p.hp, maxHp: p.maxHp
      };
    });
    var ap = P.byId(state, activeId);
    var active = null;
    if (ap) {
      var s = M.safety(state, ap);
      active = {
        id: ap.id, name: ap.name, color: ap.color, glyph: ap.glyph, mode: ap.mode, view: ap.view,
        grounded: ap.grounded, vaulting: !!ap.vaulting,
        leader: P.isLeader(state, ap.id),
        banner: s.inSafeZone ? 'SAFE' : 'EXPOSED',
        detail: s.inSafeZone
          ? (s.invulnerable ? 'Inside Haven - invulnerable while in ' + ap.mode.toUpperCase() : 'Inside Haven - no immunity in FIELD view')
          : s.distanceToSafety + ' m to safety' + (s.exposed ? ' - VULNERABLE in ' + ap.mode.toUpperCase() : ''),
        safety: s
      };
    }
    return {
      tick: state.tick,
      seedText: state.seedText,
      difficulty: state.difficulty,
      players: players,
      active: active,
      clock: { day: state.clock.day, phase: state.clock.phase, text: clockText(state.clock), tod: A.clock.timeOfDay(state.clock) },
      weather: { raining: state.weather.raining, intensity: state.weather.intensity },
      topology: P.topology(state),
      canPause: M.canPause(state),
      canFullscreenDefense: ap ? M.canFullscreenDefense(state, ap.id) : false,
      chunks: { loaded: state.world.loaded.length, radius: state.world.stream.radius, clusters: state.world.stream.clusters },
      marks: state.marks,
      combat: combatVm(state, ap),
      base: baseVm(state, ap)
    };
  }

  function hostName(state, id) {
    var h = state.combat ? A.combat.core.byId(state.combat.hosts, id) : null;
    return h ? KIND_NAMES[h.kind] : 'Host';
  }

  // Combat toasts; player-specific ones only for this machine's players.
  function formatCombat(e, state, session) {
    var mine = e.playerId && session.isLocal(e.playerId);
    switch (e.type) {
      case 'host_stunned': return { text: KIND_NAMES[e.kind] + ' subdued - get close and HOLD E', kind: 'good' };
      case 'host_hit': return mine ? { text: hostName(state, e.hostId) + ' resists: ' + e.darts + '/' + e.needed + ' darts', kind: 'warn' } : null;
      case 'host_shoved': return mine ? { text: hostName(state, e.hostId) + ' shoved back', kind: 'info' } : null;
      case 'host_woke': return { text: hostName(state, e.hostId) + ' woke up', kind: 'warn' };
      case 'howler_scream': return { text: 'A Howler screams - the swarm is listening', kind: 'warn' };
      case 'administer_start': return mine ? { text: 'Administering antidote... (loud!)', kind: 'info' } : null;
      case 'administer_cancel': return mine ? { text: 'Antidote cancelled (' + (CANCEL_TEXT[e.reason] || e.reason) + ')', kind: 'warn' } : null;
      case 'no_antidote': return mine ? { text: 'No antidote vials - restock in the Haven', kind: 'warn' } : null;
      case 'stabilize_start': return { text: 'Stabilizing - protect the patient!', kind: 'warn' };
      case 'swarm_wave': return { text: 'Swarm wave ' + (e.wave + 1) + ' incoming (' + e.count + ')', kind: 'warn' };
      case 'host_restored': return { text: 'Patient restored!', kind: 'good' };
      case 'greet': return { text: '"' + e.line + '"', kind: 'good' };
      case 'host_lost': return { text: 'Patient lost (' + (e.reason === 'swarm' ? 'the swarm got through' : 'you were overwhelmed') + ')', kind: 'warn' };
      case 'host_departed': return { text: 'A restored host wandered off', kind: 'info' };
      case 'escort_start': return { text: 'Escort them back to the HQ', kind: 'info' };
      case 'escort_waiting': return mine ? { text: 'Your escort is waiting where you fell - go back for them', kind: 'warn' } : null;
      case 'escort_resumed': return { text: nameOf(state, e.playerId) + ' picked up a waiting escort', kind: 'good' };
      case 'appeal_start': return { text: 'At the HQ: the ' + KIND_NAMES[e.kind] + ' is deciding whether to stay...', kind: 'info' };
      case 'survivor_joined': return { text: e.name + ' (' + KIND_NAMES[e.kind] + ') joins the HQ as ' + e.role + (e.perkId ? ' - perk: ' + perkName(e.perkId) : ''), kind: 'good' };
      case 'appeal_failed': return { text: 'The ' + KIND_NAMES[e.kind] + ' decided not to stay', kind: 'warn' };
      case 'crafted': return mine ? { text: 'Crafted ' + e.qty + 'x ' + itemName(e.itemId) + (e.toStash ? ' (' + e.toStash + ' to the stash)' : ''), kind: 'good' } : null;
      case 'overwhelmed': return { text: nameOf(state, e.playerId) + ' was OVERWHELMED - back at the Haven', kind: 'warn' };
      case 'no_ammo': return mine ? { text: 'Out of ammo - restock in the Haven', kind: 'warn' } : null;
      case 'resupplied': return mine ? { text: nameOf(state, e.playerId) + ' restocked at the Haven', kind: 'info' } : null;
      case 'gadget_used': return mine ? { text: e.gadget === 'stim' ? 'Stim: +health' : 'Flare thrown - the swarm keeps away', kind: 'info' } : null;
      case 'weapon_changed': return null;
      default: return null;
    }
  }

  function perkName(id) {
    var pk = A.dataApi.perk(id);
    return pk ? pk.name + ' (' + pk.desc.replace(/\.$/, '').toLowerCase() + ')' : id;
  }

  function lootText(e) {
    if (!e.items || !e.items.length) return 'loot';
    return e.items.map(function (it) { return it.qty + ' ' + itemName(it.itemId); }).join(', ') + (e.lost ? ' (' + e.lost + ' left behind: backpack full)' : '');
  }

  function nameOf(state, id) {
    var p = A.session.players.byId(state, id);
    return p ? p.name : id;
  }

  // Returns {text, kind} or null. Rejections are only shown for this machine's players.
  function formatEvent(e, state, session) {
    switch (e.type) {
      case 'cmd_rejected':
        if (!session.isLocal(e.playerId) || e.cmdType === 'input') return null;
        return { text: nameOf(state, e.playerId) + ': ' + e.cmdType + ' refused (' + (REASONS[e.reason] || e.reason) + ')', kind: 'warn' };
      case 'leader_changed':
        return e.to ? { text: 'Leader is now ' + nameOf(state, e.to), kind: 'info' } : null;
      case 'mode_changed':
        return { text: nameOf(state, e.playerId) + ' -> ' + e.mode.toUpperCase(), kind: 'info' };
      case 'mode_forced':
        return { text: nameOf(state, e.playerId) + ' left Defense (' + e.reason + ')', kind: 'warn' };
      case 'dawn': return { text: 'Dawn - day ' + e.day, kind: 'info' };
      case 'dusk': return { text: 'Dusk falls', kind: 'warn' };
      case 'loot_taken': return { text: nameOf(state, e.playerId) + ' took ' + lootText(e), kind: e.lost ? 'warn' : 'info' };
      case 'nest_cured': return { text: nameOf(state, e.playerId) + ' cured a nest', kind: 'info' };
      case 'difficulty_changed': return { text: 'Difficulty: ' + e.level, kind: 'info' };
      case 'weather_changed': return { text: e.raining ? 'Rain is coming in' : 'The rain clears', kind: 'info' };
      case 'view_changed':
        return session.isLocal(e.playerId) ? { text: nameOf(state, e.playerId) + ': ' + (e.view === 'third' ? 'third' : 'first') + ' person', kind: 'info' } : null;
      case 'hard_landing':
        return session.isLocal(e.playerId) ? { text: nameOf(state, e.playerId) + ': hard landing (' + e.height.toFixed(1) + ' m)', kind: 'warn' } : null;
      default: return formatCombat(e, state, session);
    }
  }

  A.connector = A.connector || {};
  A.connector.hud = { build: build, formatEvent: formatEvent };
})(globalThis);
