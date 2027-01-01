/* ANTIDOTE view: DOM HUD. Reads only the view-model from hudConnector. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  var MODE_LABEL = { field: 'FIELD', map: 'MAP', defense: 'DEFENSE' };

  function el(tag, cls, parent) {
    var e = root.document.createElement(tag);
    if (cls) e.className = cls;
    if (parent) parent.appendChild(e);
    return e;
  }

  var GADGET_LABEL = { flare: 'Flare', stim: 'Stim', lure: 'Lure' };
  var FSM_LABEL = { idle: 'unaware', patrol: 'wandering', investigate: 'searching', chase: 'HOSTILE', stunned: 'subdued', administering: 'antidote', stabilizing: 'stabilizing' };
  var HALF_FOV = Math.PI / 2;

  function wrap(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  function bar(parent, cls) {
    var b = el('div', 'hud-bar ' + (cls || ''), parent);
    var f = el('div', 'hud-bar-fill', b);
    return { el: b, set: function (frac) { f.style.width = Math.max(0, Math.min(1, frac)) * 100 + '%'; } };
  }

  function show(e, on) { e.style.display = on ? '' : 'none'; }

  // Combat HUD: health, weapon/ammo, compass to the nearest host, HOLD E prompt, stabilize vitals.
  function createCombat(rootEl) {
    var hpBox = el('div', 'hud-hp', rootEl);
    var hpLabel = el('div', 'hud-hp-label', hpBox);
    var hpBar = bar(hpBox, 'hp');
    var wBox = el('div', 'hud-weapon', rootEl);
    var wSlots = el('div', 'hud-weapon-slots', wBox);
    var wAmmo = el('div', 'hud-weapon-ammo', wBox);
    var wReload = bar(wBox, 'reload');
    var wGadget = el('div', 'hud-weapon-gadget', wBox);
    var compass = el('div', 'hud-compass', rootEl);
    var strip = el('div', 'hud-compass-strip', compass);
    var cards = ['N', 'E', 'S', 'W'].map(function (n) { var c = el('div', 'hud-compass-card', strip); c.textContent = n; return c; });
    var pip = el('div', 'hud-compass-pip', strip);
    el('div', 'hud-compass-notch', strip);
    var compassLabel = el('div', 'hud-compass-label', compass);
    var prompt = el('div', 'hud-prompt', rootEl);
    var promptText = el('div', 'hud-prompt-text', prompt);
    var promptBar = bar(prompt, 'admin');
    var stab = el('div', 'hud-stab', rootEl);
    var stabTitle = el('div', 'hud-stab-title', stab);
    var stabBar = bar(stab, 'stab');
    var vitalsLabel = el('div', 'hud-stab-vitals', stab);
    var vitalsBar = bar(stab, 'vitals');
    var noise = el('div', 'hud-noise', rootEl);
    var hurt = el('div', 'hud-hurt', rootEl);
    var down = el('div', 'hud-down', rootEl);
    down.innerHTML = '<div class="big">OVERWHELMED</div><div>Dragged back to the Haven with half health.</div>';
    var CARD_YAW = [0, -Math.PI / 2, Math.PI, Math.PI / 2];
    var lastSlots = '';

    function update(c, field, crosshair) {
      var on = !!c && field;
      [hpBox, wBox, compass].forEach(function (e) { show(e, on); });
      if (!c) { [prompt, stab, noise, down].forEach(function (e) { show(e, false); }); hurt.style.opacity = 0; return; }
      hpLabel.textContent = 'HEALTH ' + Math.ceil(c.hp) + ' / ' + c.maxHp + (c.threats ? '   \u2022 swarm nearby: ' + c.threats : '');
      hpBar.set(c.hp / c.maxHp);
      hpBox.className = 'hud-hp' + (c.hp / c.maxHp < 0.3 ? ' low' : '');
      var w = c.weapon;
      var slots = ['tranq', 'baton', 'purge'].map(function (id, i) {
        return '<span class="slot' + (id === w.id ? ' on' : '') + '">' + (i + 1) + ' ' + id.toUpperCase() + '</span>';
      }).join('');
      if (slots !== lastSlots) { wSlots.innerHTML = slots; lastSlots = slots; }
      wAmmo.innerHTML = '<span class="wname">' + w.name + (c.aim ? ' <span class="tag act">AIM</span>' : '') + '</span>' +
        (w.mag === null ? '<span class="mag">melee</span>' : '<span class="mag' + (w.mag === 0 ? ' empty' : '') + '">' + w.mag + '</span><span class="res"> / ' + w.reserve + '</span>');
      show(wReload.el, w.reload !== null);
      if (w.reload !== null) wReload.set(w.reload);
      wGadget.innerHTML = '<b>Q</b> ' + GADGET_LABEL[c.gadget.id] + ' x' + c.gadget.count + ' <span class="dim">(G)</span> &middot; ' +
        'Flare ' + c.items.flare + ' &middot; Stim ' + c.items.stim + ' &middot; <span class="vial">Antidote ' + c.items.antidote + '</span>';

      // Compass strip spans +-90 degrees around the view direction; relYaw < 0 is to the right.
      for (var i = 0; i < 4; i++) {
        var rel = wrap(CARD_YAW[i] - c.yaw);
        show(cards[i], Math.abs(rel) < HALF_FOV);
        cards[i].style.left = (50 - rel / HALF_FOV * 50) + '%';
      }
      var t = c.compass;
      show(pip, !!t);
      if (t) {
        var x = 50 - t.relYaw / HALF_FOV * 50;
        var edge = x < 3 ? 'left' : (x > 97 ? 'right' : '');
        pip.style.left = Math.max(3, Math.min(97, x)) + '%';
        pip.className = 'hud-compass-pip ' + t.fsm + (edge ? ' edge-' + edge : '');
        compassLabel.textContent = t.kind.toUpperCase() + ' \u00b7 ' + Math.round(t.dist) + ' m \u00b7 ' + (FSM_LABEL[t.fsm] || t.fsm);
      } else {
        compassLabel.textContent = 'no infected host nearby';
      }

      show(prompt, field && !!c.prompt);
      if (c.prompt) {
        promptText.textContent = c.prompt.text;
        prompt.className = 'hud-prompt ' + c.prompt.kind;
        show(promptBar.el, c.prompt.progress !== null);
        if (c.prompt.progress !== null) promptBar.set(c.prompt.progress);
      }
      show(stab, field && !!c.stabilize);
      if (c.stabilize) {
        stabTitle.textContent = 'STABILIZING ' + Math.round(c.stabilize.progress * 100) + '%  \u00b7  protect the patient (' + Math.round(c.stabilize.dist) + ' m)';
        stabBar.set(c.stabilize.progress);
        vitalsLabel.textContent = 'Patient vitals ' + Math.round(c.stabilize.vitals * 100) + '%';
        vitalsBar.set(c.stabilize.vitals);
        vitalsBar.el.className = 'hud-bar vitals' + (c.stabilize.vitals < 0.35 ? ' low' : '');
      }

      var tg = c.target;
      var cls = 'hud-crosshair';
      if (c.aim) cls += ' aim';
      if (tg && tg.inRange) cls += tg.kind === 'host' ? (tg.fsm === 'stunned' || tg.fsm === 'restored' ? ' friendly' : ' host') : ' swarm';
      else if (tg) cls += ' far';
      crosshair.className = cls;

      show(noise, field && !!c.noise);
      if (c.noise) {
        var size = 40 + Math.min(1, c.noise.r / 50) * 220;
        noise.style.width = noise.style.height = size + 'px';
        noise.style.marginLeft = noise.style.marginTop = (-size / 2) + 'px';
        noise.style.opacity = c.noise.fade * (c.noise.loud ? 0.9 : 0.5);
        noise.className = 'hud-noise' + (c.noise.loud ? ' loud' : '');
      }
      hurt.style.opacity = c.hurt * 0.85;
      show(down, c.overwhelmed || c.grace > 0);
    }

    return { update: update };
  }

  var ESCORT_TEXT = {
    escorting: function (e) { return e.hqDist > 0 ? 'following ' + (e.mine ? 'you' : 'a teammate') + ' - HQ ' + Math.round(e.hqDist) + ' m' : 'entering the HQ'; },
    waiting: function (e) { return 'WAITING where its rescuer fell - go back for it (' + Math.round(e.dist) + ' m)'; },
    appealing: function (e) { return 'deciding whether to stay - stay close'; },
    leaving: function () { return 'decided to leave'; }
  };

  // Outpost HUD: escort/appeal cards, HQ module prompts.
  function createBase(rootEl) {
    var box = el('div', 'hud-escort', rootEl);
    var prompt = el('div', 'hud-baseprompt', rootEl);
    var lastBox = '';

    function update(b, field, invOpen) {
      var list = b ? b.escorts : [];
      show(box, !!list.length);
      var html = list.slice(0, 3).map(function (e) {
        var appeal = e.fsm === 'appealing';
        return '<div class="esc ' + e.fsm + '"><div><b>' + (appeal ? 'APPEAL' : e.fsm === 'leaving' ? 'LEAVING' : 'ESCORT') + '</b> &middot; ' + e.kind + ' &middot; ' +
          ESCORT_TEXT[e.fsm](e) + (appeal ? ' ' + Math.round(e.progress * 100) + '%' : '') + '</div>' +
          (appeal ? '<div class="hud-bar appeal"><div class="hud-bar-fill" style="width:' + Math.round(e.progress * 100) + '%"></div></div>' : '') + '</div>';
      }).join('');
      if (html !== lastBox) { box.innerHTML = html; lastBox = html; }
      var text = '';
      if (b && field && !invOpen) {
        if (b.near.workshop) text = 'WORKSHOP - press I to craft';
        else if (b.near.stash) text = 'STASH - press I to store or take items';
        else if (b.near.infirmary) text = 'INFIRMARY - healing x3 while you stand here';
      }
      show(prompt, !!text);
      prompt.textContent = text;
    }

    return { update: update };
  }

  var ZONE_COLORS = { infested: '#c49bff', contested: '#ffc46b', restored: '#ffe28a', thriving: '#7cf0b0' };
  var GHOST_TEXT = {
    not_revealed: 'zone not scouted', home_zone: 'HQ zone - no beacon needed', in_haven: 'too close to the HQ',
    zone_has_beacon: 'zone already has a beacon', zone_restored: 'zone already restored', blocked: 'blocked',
    cant_afford: 'not enough resources', too_many: 'building limit', out_of_bounds: 'out of bounds',
    not_near_outpost: 'too far from outpost', too_far: 'outside build radius', wrong_mode: 'wrong view', bad_kind: 'cannot place that'
  };

  // Zones (M4): current zone card, Map building palette, POI / stockpile prompt.
  function createZones(rootEl) {
    var card = el('div', 'hud-zone', rootEl);
    var palette = el('div', 'hud-palette', rootEl);
    var prompt = el('div', 'hud-poiprompt', rootEl);
    var lastCard = '', lastPal = '';

    function cardHtml(zs) {
      var c = zs.current;
      if (!c) return '';
      var col = ZONE_COLORS[c.state];
      var html = '<div class="zh"><b>' + (c.home ? 'Haven (HQ)' : c.name) + '</b> <span class="dim">' + c.key + (c.home ? '' : ' &middot; tier ' + c.tier) + '</span>' +
        ' <span class="ztag" style="background:' + col + '">' + c.label + '</span></div>';
      if (!c.home) {
        html += '<div class="zrow">Infestation <b>' + c.infestation + '%</b>' + (c.heat ? ' &middot; heat ' + c.heat : '') +
          '</div><div class="hud-bar inf"><div class="hud-bar-fill" style="width:' + c.infestation + '%"></div><div class="mark" style="left:' + zs.restoreAt + '%"></div></div>';
      }
      var b = c.beacon;
      if (b && c.state === 'contested') {
        html += '<div class="zrow' + (b.underAttack ? ' alert' : '') + '">BEACON ' + Math.round(b.hp) + '/' + b.maxHp + (b.underAttack ? ' &middot; UNDER ATTACK' : '') +
          ' &middot; next wave ' + b.nextWaveSec + ' s</div><div class="hud-bar beacon"><div class="hud-bar-fill" style="width:' + (100 * b.hp / b.maxHp) + '%"></div></div>' +
          '<div class="zrow dim">Hold until dawn with infestation &le; ' + zs.restoreAt + '% to restore</div>';
      } else if (c.state === 'infested' && !c.home) {
        html += '<div class="zrow dim">Cure hosts / nests here, then the leader plants a Beacon (M)</div>';
      } else if (c.state === 'restored' && !c.home) {
        html += '<div class="zrow dim">Restored - thrives at a later dawn under ' + zs.thrivingAt + '%</div>';
      }
      html += '<div class="zrow dim">Zones restored ' + zs.counts.restored + ' &middot; contested ' + zs.counts.contested + ' &middot; scouted ' + zs.counts.scouted + '</div>';
      return html;
    }

    function paletteHtml(map) {
      var html = '';
      if (map.orderMode) {
        html += '<div class="ph">MAP &middot; ORDERS' + (map.leader ? '' : ' <span class="tag">leader only</span>') +
          ' <span class="tag">O build</span></div>';
        html += map.orderPalette.map(function (it) {
          return '<div class="pi' + (it.on ? ' on' : '') + (map.leader ? '' : ' off') + '"><b>' + it.key + '</b> ' + it.name + '</div>';
        }).join('');
        html += '<div class="hv dim">Selected ' + (map.selected ? map.selected.length : 0) +
          ' &middot; click survivor to select (Shift multi) &middot; click ground to issue &middot; F follow &middot; R retreat</div>';
      } else {
        html += '<div class="ph">MAP &middot; BUILD' + (map.leader ? '' : ' <span class="tag">leader only</span>') +
          ' <span class="tag">O orders</span></div>';
        html += map.palette.map(function (it) {
          return '<div class="pi' + (it.on ? ' on' : '') + (it.affordable ? '' : ' poor') + (map.leader ? '' : ' off') + '"><b>' + it.key + '</b> ' + it.name +
            ' <span class="dim">' + it.cost + '</span></div>';
        }).join('');
      }
      var g = map.ghost;
      if (g) html += '<div class="gs ' + (g.ok ? 'ok' : 'bad') + '">' + (g.ok ? 'Valid - click to place' : 'Invalid: ' + (GHOST_TEXT[g.reason] || g.reason)) + '</div>';
      var hv = map.hover;
      if (hv) {
        var zt = hv.zone ? (hv.zone.revealed ? hv.zone.name + ' &middot; ' + hv.zone.state + ' ' + hv.zone.infestation + '%' : 'unscouted zone') : 'unknown zone';
        html += '<div class="hv dim">' + hv.x + ', ' + hv.z + ' &middot; ' + zt +
          (hv.building ? ' &middot; <b>' + hv.building.name + '</b>' + (map.leader ? ' (X removes)' : '') : '') +
          (hv.survivor ? ' &middot; <b>' + hv.survivor.name + '</b> (' + hv.survivor.role + ')' : '') + '</div>';
      }
      html += '<div class="hv dim">' + (map.orderMode ? '' : (map.leader ? '1-3 pick &middot; click place &middot; Esc/0 clear &middot; ' : '')) +
        'RMB drag pan &middot; wheel zoom &middot; H recentre &middot; P ping &middot; Space pause (safe)</div>';
      return html;
    }

    function defenseHtml(def) {
      var html = '<div class="ph">DEFENSE &middot; FORTIFY' + (def.leader ? '' : ' <span class="tag">leader only</span>') + '</div>';
      var r = def.raid;
      if (r) {
        html += '<div class="zrow">HQ CORE ' + Math.round(r.hqHp) + '/' + r.hqMaxHp + '</div>' +
          '<div class="hud-bar beacon"><div class="hud-bar-fill" style="width:' + (100 * r.hqHp / Math.max(1, r.hqMaxHp)) + '%"></div></div>';
        if (r.active) {
          html += '<div class="zrow alert">RAID ' + r.active.side + ' &middot; strength ' + r.active.strength +
            ' &middot; walls broken ' + (r.active.wallsBroken || 0) + '</div>';
        } else if (r.forecast) {
          html += '<div class="zrow">Tonight: ' + r.forecast.side + ' raid &middot; strength ' + r.forecast.strength +
            ' (' + r.forecast.size + ' swarm)</div>';
        } else if (r.lastReport) {
          html += '<div class="zrow dim">Last raid: ' + (r.lastReport.survived ? 'held' : 'heavy losses') +
            ' &middot; walls ' + r.lastReport.wallsBroken + '</div>';
        }
      }
      html += def.palette.map(function (it) {
        return '<div class="pi' + (it.on ? ' on' : '') + (it.affordable ? '' : ' poor') + (def.leader ? '' : ' off') + '"><b>' + it.key + '</b> ' + it.name +
          ' <span class="dim">' + it.cost + '</span></div>';
      }).join('');
      var g = def.ghost;
      if (g) html += '<div class="gs ' + (g.ok ? 'ok' : 'bad') + '">' + (g.ok ? 'Valid - click to place' : 'Invalid: ' + (GHOST_TEXT[g.reason] || g.reason)) + '</div>';
      var hv = def.hover;
      if (hv) {
        html += '<div class="hv dim">' + hv.x + ', ' + hv.z +
          (hv.building ? ' &middot; <b>' + hv.building.name + '</b>' + (hv.building.hp != null ? ' ' + Math.round(hv.building.hp) + '/' + hv.building.maxHp : '') + (def.leader ? ' (X removes)' : '') : '') +
          '</div>';
      }
      html += '<div class="hv dim">' + (def.leader ? '1-7 pick &middot; click place &middot; Esc/0 clear &middot; ' : '') +
        'RMB drag pan &middot; wheel zoom &middot; H recentre</div>';
      return html;
    }

    function update(zs, map, defense, field, panelOpen) {
      var ch = zs && !panelOpen && !defense ? cardHtml(zs) : '';
      show(card, !!ch);
      if (ch !== lastCard) { card.innerHTML = ch; lastCard = ch; }
      var ph = defense ? defenseHtml(defense) : (map ? paletteHtml(map) : '');
      show(palette, !!ph);
      if (ph !== lastPal) { palette.innerHTML = ph; lastPal = ph; }
      var pr = zs && field && !panelOpen ? zs.prompt : null;
      show(prompt, !!pr);
      if (pr) { prompt.textContent = pr.text; prompt.className = 'hud-poiprompt ' + pr.kind; }
    }

    return { update: update };
  }

  function create(parent, rendererKind) {
    var rootEl = el('div', 'hud', parent);
    var banner = el('div', 'hud-banner', rootEl);
    var bannerTitle = el('div', 'hud-banner-title', banner);
    var bannerDetail = el('div', 'hud-banner-detail', banner);
    var roster = el('div', 'hud-roster', rootEl);
    var rail = el('div', 'hud-rail', rootEl);
    var info = el('div', 'hud-info', rail);
    var toasts = el('div', 'hud-toasts', rootEl);
    var crosshair = el('div', 'hud-crosshair', rootEl);
    var status = el('div', 'hud-status', rootEl);
    var lockHint = el('div', 'hud-lockhint', rootEl);
    lockHint.textContent = 'Click to look around (Esc releases the mouse)';
    var help = el('div', 'hud-help', rootEl);
      var helpFull = '<b>WASD</b> move &middot; <b>Mouse</b> look &middot; <b>&larr;/&rarr;</b> turn &middot; <b>Space</b> jump / vault &middot; ' +
      '<b>Shift</b> sprint &middot; <b>C</b> crouch &middot; <b>V</b> 1st/3rd person &middot; ' +
      '<b>LMB</b> fire &middot; <b>RMB</b> aim &middot; <b>R</b> reload &middot; <b>1-3</b> weapon &middot; <b>Q</b> gadget &middot; <b>G</b> switch gadget &middot; ' +
      '<b>hold E</b> administer antidote<br>' +
      '<b>Tab</b> next local player &middot; <b>L</b> pass leadership &middot; <b>M</b> Map &middot; <b>B</b> Defense (leader) &middot; ' +
      '<b>F</b> interact: loot / search POI / stockpile &middot; <b>P</b> mark POI &middot; <b>I</b> inventory &middot; <b>K</b> character (skills / gear / quests) &middot; <b>Esc</b> menu<br>' +
      '<b>Map (M)</b>: leader <b>1-3</b> build &middot; <b>O</b> order mode (1-8 orders, select survivors, click ground) &middot; <b>Space</b> tactical pause (safe) &middot; <b>P</b> ping<br>' +
      '<b>Defense (B, leader near HQ)</b>: <b>1-7</b> wall / gate / dart / purge / flare tower / repel / mine &middot; <b>click</b> place &middot; <b>X</b> remove<br>' +
      '<b>Hive (tier 2+)</b>: lower infestation, then <b>F</b> near the hive to challenge the Broodmother · <b>X</b> skips the tutorial tip<br>' +
      '<b>Couch</b>: Esc menu layouts · pads press <b>A</b> to join a free seat · Leader Focus / Fullscreen Defense when everyone is safe' + '<br><b>H</b> hide controls and session details';
      var helpShort = '<b>WASD</b> move &middot; <b>LMB</b> fire &middot; <b>hold E</b> antidote &middot; <b>V</b> view &middot; <b>M</b> Map &middot; <b>H</b> all controls';
      var helpOpen = false, helpShown = null;
      function drawHelp(field) {
        var full = helpOpen || !field;
        if (full === helpShown) return;
        helpShown = full;
        help.innerHTML = full ? helpFull : helpShort;
        rootEl.classList.toggle('help-open', full);
        help.classList.toggle('wide', !field);
      }
      drawHelp(true);
      root.addEventListener('keydown', function (e) {
        if (e.code === 'KeyH' && !e.repeat && !(e.target && e.target.tagName === 'INPUT')) helpOpen = !helpOpen;
      });
    var lastRoster = '';
    var lastStatus = '';
    var combat = createCombat(rootEl);
    var base = createBase(rootEl);
    var zones = createZones(rootEl);
    var alertRail = el('div', 'hud-alerts', rail);
    var lastAlerts = '';
    var xpBox = el('div', 'hud-xp', rootEl);
    var xpLabel = el('div', 'hud-xp-label', xpBox);
    var xpBar = bar(xpBox, 'xp');
    var questBox = el('div', 'hud-quest', rail);
    rail.appendChild(rootEl.querySelector('.hud-escort'));
    var lastQuest = '';
    var bossBox = el('div', 'hud-boss', rootEl);
    var bossLabel = el('div', 'hud-boss-label', bossBox);
    var bossBar = bar(bossBox, 'boss');
    var tipBox = el('div', 'hud-tip', rootEl);
    var tipText = el('div', 'hud-tip-text', tipBox);
    var tipMeta = el('div', 'hud-tip-meta', tipBox);
    tipMeta.innerHTML = '<span class="dim">tutorial</span> · press <b>X</b> to skip';
    var hivePrompt = el('div', 'hud-hiveprompt', rootEl);
    var paneChrome = el('div', 'hud-panes', rootEl);
    var lastPanes = '';

    // view = { pointerLocked, canLock } from app.js (view-side state, not engine state).
    function update(vm, view) {
      var v = view || {};
      var a = vm.active;
      if (a) {
        if (vm.tacticalPause) {
          banner.className = 'hud-banner exposed';
          bannerTitle.textContent = 'PAUSED';
          bannerDetail.textContent = 'Tactical pause - issue Map orders, Space to resume';
        } else {
          banner.className = 'hud-banner ' + (a.banner === 'SAFE' ? 'safe' : 'exposed');
          bannerTitle.textContent = a.banner;
          bannerDetail.textContent = a.detail;
        }
      }
      var field = !!a && a.mode === 'field';
      drawHelp(field);
      crosshair.style.display = field && a.view !== 'third' ? 'block' : 'none';
      combat.update(vm.combat, field, crosshair);
      base.update(vm.base, field, !!v.panelOpen);
      zones.update(vm.zones, vm.map, vm.defense, field, !!v.panelOpen);
      var rpg = vm.rpg;
      show(xpBox, !!rpg);
      if (rpg) {
        xpLabel.textContent = 'LV ' + rpg.level + '  XP ' + rpg.xp + '/' + rpg.xpToNext +
          (rpg.points ? '  ·  ' + rpg.points + ' pt' : '');
        xpBar.set(rpg.xpFrac);
      }
      var qh = '';
      if (rpg && rpg.quests) {
        var mq = rpg.quests.main;
        if (mq && mq.status === 'active') {
          qh = '<div class="qh"><b>MAIN</b> ' + mq.name + ' <span class="dim">' + mq.progress + '/' + mq.need + '</span></div>';
        }
        (rpg.quests.active || []).slice(0, 2).forEach(function (q) {
          qh += '<div class="qh"><b>JOB</b> ' + q.name + ' <span class="dim">' + q.progress + '/' + q.need + '</span></div>';
        });
      }
      show(questBox, !!qh);
      if (qh !== lastQuest) { questBox.innerHTML = qh; lastQuest = qh; }
      var boss = vm.boss;
      show(bossBox, !!boss);
      if (boss) {
        bossLabel.textContent = boss.name.toUpperCase() + '  ·  phase ' + boss.phase + '  ·  ' + Math.ceil(boss.hp) + '/' + boss.maxHp + '  ·  ' + boss.dist + ' m';
        bossBar.set(boss.hp / boss.maxHp);
      }
      var tip = vm.tutorial;
      show(tipBox, !!tip);
      if (tip) tipText.textContent = tip.text;
      var couch = vm.couch;
      var paneHtml = '';
      if (couch && couch.panes && couch.layout !== 'FULL' && !couch.fullscreen) {
        couch.panes.forEach(function (p) {
          if (!p.rect) return;
          var st = 'left:' + (p.rect.x * 100) + '%;top:' + (p.rect.y * 100) + '%;width:' + (p.rect.w * 100) + '%;height:' + (p.rect.h * 100) + '%;';
          if (p.color) st += 'border-color:' + p.color + ';';
          paneHtml += '<div class="hud-pane' + (p.active ? ' active' : '') + (p.suspended ? ' dim' : '') + '" style="' + st + '">' +
            '<span class="hud-pane-label">' + (p.glyph || '') + ' ' + (p.name || 'empty') +
            (p.suspended ? ' SUSPENDED' : '') + '</span></div>';
        });
      }
      if (paneHtml !== lastPanes) { paneChrome.innerHTML = paneHtml; lastPanes = paneHtml; }
      var hp = field && !v.panelOpen ? vm.hivePrompt : null;
      show(hivePrompt, !!hp);
      if (hp) { hivePrompt.textContent = hp.text; hivePrompt.className = 'hud-hiveprompt ' + hp.kind; }
      lockHint.style.display = field && v.canLock && !v.pointerLocked ? 'block' : 'none';
      var ah = (vm.alerts || []).slice(0, 5).map(function (al) {
        var t = al.type.replace(/_/g, ' ');
        if (al.payload && al.payload.side) t += ' ' + al.payload.side;
        if (al.payload && al.payload.name) t += ' ' + al.payload.name;
        return '<div class="al ' + al.severity + '">' + t + '</div>';
      }).join('');
      if (ah !== lastAlerts) { alertRail.innerHTML = ah; lastAlerts = ah; }
      var statusHtml = (a ? '<span class="tag mode-' + a.mode + '">' + MODE_LABEL[a.mode] + '</span>' +
        (vm.hardcore ? ' <span class="tag act">HARDCORE</span>' : '') +
        (vm.tacticalPause ? ' <span class="tag act">PAUSE</span>' : '') +
        (couch && couch.fullscreen ? ' <span class="tag act">FS DEFENSE</span>' : '') +
        (couch && couch.layout && couch.layout !== 'FULL' ? ' <span class="tag view">' + couch.layout + '</span>' : '') +
        (field ? ' <span class="tag view">' + (a.view === 'third' ? '3RD PERSON' : '1ST PERSON') + '</span>' : '') +
        (a.vaulting ? ' <span class="tag act">VAULT</span>' : (field && !a.grounded ? ' <span class="tag act">AIR</span>' : '')) : '') +
        (vm.weather.raining ? ' <span class="tag rain">RAIN</span>' : '');
      if (statusHtml !== lastStatus) { status.innerHTML = statusHtml; lastStatus = statusHtml; }
      var rosterHtml = vm.players.map(function (p) {
        return '<div class="hud-player' + (p.active ? ' active' : '') + (p.suspended ? ' suspended' : '') + '">' +
          '<span class="glyph" style="color:' + p.color + '">' + p.glyph + '</span> ' +
          '<span class="pname">' + p.name + '</span>' +
          (p.leader ? ' <span class="tag leader">LEADER</span>' : '') +
          (p.local ? '' : ' <span class="tag remote">LAN</span>') +
          (p.suspended ? ' <span class="tag act">SUSPENDED</span>' : '') +
          ' <span class="tag mode-' + p.mode + '">' + MODE_LABEL[p.mode] + '</span>' +
          (p.invulnerable ? ' <span class="tag inv">INVULN</span>' : '') +
          '<span class="ppos">' + (p.safe ? 'safe' : 'out') + ' ' + p.x.toFixed(0) + ',' + p.z.toFixed(0) +
          (p.stance === 'crouch' ? ' crouch' : '') + (p.sprinting ? ' sprint' : '') + '</span></div>';
      }).join('');
      if (rosterHtml !== lastRoster) { roster.innerHTML = rosterHtml; lastRoster = rosterHtml; }
      info.innerHTML =
        '<div>Day ' + vm.clock.day + ' &middot; ' + vm.clock.text + ' &middot; ' + vm.clock.phase + '</div>' +
        '<div class="dbg">Seed "' + vm.seedText.replace(/</g, '&lt;') + '" &middot; ' + vm.difficulty + '</div>' +
        '<div class="dbg">Topology: <b>' + vm.topology + '</b></div>' +
        '<div class="dbg">Pause allowed: <b class="' + (vm.canPause ? 'yes' : 'no') + '">' + (vm.canPause ? 'yes' : 'no') + '</b>' +
        ' &middot; Fullscreen Defense: <b class="' + (vm.canFullscreenDefense ? 'yes' : 'no') + '">' + (vm.canFullscreenDefense ? 'yes' : 'no') + '</b></div>' +
        '<div class="dbg">Chunks: ' + vm.chunks.loaded + ' (r=' + vm.chunks.radius + ', clusters=' + vm.chunks.clusters + ')</div>' +
        (vm.combat ? '<div>Restored <b class="yes">' + vm.combat.stats.restored + '</b> &middot; lost <b class="no">' + vm.combat.stats.lost +
          '</b> &middot; swarm killed ' + vm.combat.stats.swarmKilled + '</div>' : '') +
        (vm.base ? '<div>HQ survivors <b class="yes">' + vm.base.survivors.length + '</b>' +
          (vm.base.perks.length ? ' &middot; perks: ' + vm.base.perks.map(function (pk) { return '<span title="' + pk.desc + '">' + pk.name + '</span>'; }).join(', ') : '') + '</div>' : '') +
        '<div class="dbg">Tick ' + vm.tick + ' &middot; renderer ' + rendererKind + '</div>';
    }

    function toast(text, kind) {
      var t = el('div', 'hud-toast ' + (kind || 'info'), toasts);
      t.textContent = text;
      while (toasts.children.length > 5) toasts.removeChild(toasts.firstChild);
      root.setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 3500);
    }

    return { update: update, toast: toast };
  }

  A.view = A.view || {};
  A.view.hud = { create: create };
})(globalThis);
