/* ANTIDOTE engine: couch co-op layout, Leader Focus, fullscreen Defense (M9).
   Layouts assign players to panes; Leader Focus promotes the leader to pane 0 on Map/Defense;
   fullscreen Defense suspends other locals (frozen + invuln) while the world keeps running. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  function C() { return A.dataApi.balance().couch; }

  var PANE_COUNTS = {
    FULL: 1, H2: 2, V2: 2, TOP1_BOTTOM2: 3, TOP1_BOTTOM3: 4, QUAD: 4
  };

  function paneCount(layout) { return PANE_COUNTS[layout] || 1; }

  function createState(state) {
    var n = A.session.players.list(state).length;
    var layout = (C().defaultByCount && C().defaultByCount[String(Math.max(1, n))]) || 'FULL';
    if (C().layouts.indexOf(layout) < 0) layout = 'FULL';
    return {
      layout: layout,
      leaderFocus: C().leaderFocusDefault !== false,
      topShare: C().topShareDefault,
      panes: [],
      fullscreen: false,
      savedPanes: null,
      focusSaved: null,
      graceUntil: {}
    };
  }

  function migrate(state) {
    if (!state.couch) state.couch = createState(state);
    var c = state.couch;
    if (typeof c.leaderFocus !== 'boolean') c.leaderFocus = true;
    if (!(c.topShare >= C().topShareMin && c.topShare <= C().topShareMax)) c.topShare = C().topShareDefault;
    if (!c.graceUntil) c.graceUntil = {};
    if (!Array.isArray(c.panes)) c.panes = [];
    if (typeof c.fullscreen !== 'boolean') c.fullscreen = false;
    rebuildPanes(state);
    var ps = A.session.players.list(state);
    for (var i = 0; i < ps.length; i++) {
      if (typeof ps[i].suspended !== 'boolean') ps[i].suspended = false;
    }
  }

  function occupiedIds(state) {
    return A.session.players.list(state).map(function (p) { return p.id; });
  }

  // Fill panes with current players (leader first into pane 0), keep existing assignments when valid.
  function rebuildPanes(state) {
    var c = state.couch;
    if (!c) return;
    var count = occupiedIds(state).length;
    if (count > paneCount(c.layout)) {
      var bump = C().defaultByCount && C().defaultByCount[String(count)];
      if (bump && C().layouts.indexOf(bump) >= 0) c.layout = bump;
    }
    var n = paneCount(c.layout);
    var ids = occupiedIds(state);
    var leader = A.session.players.leader(state);
    var next = [];
    var used = {};
    var i;
    for (i = 0; i < n; i++) {
      var prev = c.panes[i];
      if (prev && ids.indexOf(prev) >= 0 && !used[prev]) {
        next.push(prev);
        used[prev] = true;
      } else next.push(null);
    }
    if (leader && !used[leader.id] && next[0] == null) {
      next[0] = leader.id;
      used[leader.id] = true;
    }
    for (i = 0; i < ids.length; i++) {
      if (used[ids[i]]) continue;
      var slot = -1;
      for (var j = 0; j < n; j++) if (next[j] == null) { slot = j; break; }
      if (slot < 0) break;
      next[slot] = ids[i];
      used[ids[i]] = true;
    }
    c.panes = next;
  }

  function setLayout(state, layout) {
    if (C().layouts.indexOf(layout) < 0) return { ok: false, reason: 'bad_layout' };
    var c = state.couch;
    var from = c.layout;
    if (from === layout) { rebuildPanes(state); return { ok: true, events: [] }; }
    c.layout = layout;
    rebuildPanes(state);
    return { ok: true, events: [{ type: 'layout_changed', from: from, layout: layout, panes: c.panes.slice() }] };
  }

  function setLeaderFocus(state, on) {
    var c = state.couch;
    var v = !!on;
    if (c.leaderFocus === v) return { ok: true, events: [] };
    c.leaderFocus = v;
    return { ok: true, events: [{ type: 'leader_focus', on: v }] };
  }

  function setTopShare(state, share) {
    if (!(typeof share === 'number' && share >= C().topShareMin && share <= C().topShareMax)) {
      return { ok: false, reason: 'bad_share' };
    }
    state.couch.topShare = Math.round(share * 100) / 100;
    return { ok: true, events: [{ type: 'top_share', share: state.couch.topShare }] };
  }

  function assignPane(state, pane, playerId) {
    var c = state.couch;
    var n = paneCount(c.layout);
    if (!(pane >= 0 && pane < n)) return { ok: false, reason: 'bad_pane' };
    if (playerId != null && !A.session.players.byId(state, playerId)) return { ok: false, reason: 'no_player' };
    // Clear this player from other panes first.
    if (playerId) {
      for (var i = 0; i < c.panes.length; i++) if (c.panes[i] === playerId) c.panes[i] = null;
    }
    c.panes[pane] = playerId || null;
    return { ok: true, events: [{ type: 'pane_assigned', pane: pane, playerId: playerId || null, panes: c.panes.slice() }] };
  }

  function promoteLeaderTop(state) {
    var c = state.couch;
    if (!c.leaderFocus || c.fullscreen) return [];
    var leader = A.session.players.leader(state);
    if (!leader) return [];
    if (c.panes[0] === leader.id) return [];
    c.focusSaved = c.panes.slice();
    var events = [];
    var res = assignPane(state, 0, leader.id);
    if (res.ok) events = events.concat(res.events || []);
    events.push({ type: 'leader_focus_promote', playerId: leader.id });
    return events;
  }

  function restoreFocusPanes(state) {
    var c = state.couch;
    if (!c.focusSaved) return [];
    c.panes = c.focusSaved.slice();
    c.focusSaved = null;
    rebuildPanes(state);
    return [{ type: 'leader_focus_restore', panes: c.panes.slice() }];
  }

  function onModeChanged(state, playerId, from, mode) {
    var events = [];
    if (!A.session.players.isLeader(state, playerId)) return events;
    if (mode === 'map' || mode === 'defense') events = events.concat(promoteLeaderTop(state));
    else if (from === 'map' || from === 'defense') {
      if (mode === 'field') events = events.concat(restoreFocusPanes(state));
    }
    if (state.couch.fullscreen && mode !== 'defense') {
      events = events.concat(exitFullscreen(state, 'leader_exit'));
    }
    return events;
  }

  function setSuspended(state, p, on, events) {
    var v = !!on;
    if (p.suspended === v) return;
    p.suspended = v;
    if (v) {
      p.intent = A.session.players.emptyIntent(p.intent && p.intent.crouch);
      p.aim = false;
      p.fireReq = false;
      p.sprinting = false;
    }
    events.push({ type: 'player_suspended', playerId: p.id, on: v });
  }

  function enterFullscreen(state) {
    var c = state.couch;
    var leader = A.session.players.leader(state);
    if (!leader) return { ok: false, reason: 'no_leader' };
    if (!A.session.permissions.canFullscreenDefense(state, leader.id)) {
      return { ok: false, reason: 'fullscreen_denied' };
    }
    if (c.fullscreen) return { ok: true, events: [] };
    var events = [];
    c.fullscreen = true;
    c.savedPanes = c.panes.slice();
    // Force leader into Defense if not already.
    if (leader.mode !== 'defense') {
      var sm = A.session.permissions.setMode(state, leader.id, 'defense');
      if (!sm.ok) {
        c.fullscreen = false;
        c.savedPanes = null;
        return sm;
      }
      events = events.concat(sm.events || []);
    }
    var ps = A.session.players.list(state);
    for (var i = 0; i < ps.length; i++) {
      if (ps[i].id === leader.id) continue;
      if (!A.session.players.isLocal(state, ps[i])) continue;
      setSuspended(state, ps[i], true, events);
    }
    events.push({ type: 'fullscreen_defense', on: true, reason: 'enter' });
    return { ok: true, events: events };
  }

  function exitFullscreen(state, reason) {
    var c = state.couch;
    if (!c.fullscreen) return [];
    var events = [];
    c.fullscreen = false;
    if (c.savedPanes) {
      c.panes = c.savedPanes.slice();
      c.savedPanes = null;
      rebuildPanes(state);
    }
    var graceTicks = Math.round(C().graceSec * state.hz);
    var ps = A.session.players.list(state);
    for (var i = 0; i < ps.length; i++) {
      if (ps[i].suspended) setSuspended(state, ps[i], false, events);
      if (A.session.players.isLocal(state, ps[i])) {
        c.graceUntil[ps[i].id] = state.tick + graceTicks;
        events.push({ type: 'grace_started', playerId: ps[i].id, until: c.graceUntil[ps[i].id] });
      }
    }
    events.push({ type: 'fullscreen_defense', on: false, reason: reason || 'exit' });
    return events;
  }

  function setFullscreenDefense(state, on) {
    if (on) return enterFullscreen(state);
    return { ok: true, events: exitFullscreen(state, 'toggle') };
  }

  function inGrace(state, playerId) {
    var c = state.couch;
    if (!c || !c.graceUntil) return false;
    var until = c.graceUntil[playerId];
    return until != null && state.tick < until;
  }

  function step(state, dt, prior) {
    var events = [];
    if (!state.couch) migrate(state);
    var c = state.couch;
    rebuildPanes(state);

    // Drop expired grace entries.
    var gids = Object.keys(c.graceUntil);
    for (var g = 0; g < gids.length; g++) {
      if (state.tick >= c.graceUntil[gids[g]]) delete c.graceUntil[gids[g]];
    }

    if (c.fullscreen) {
      var leader = A.session.players.leader(state);
      var end = false;
      var reason = 'exit';
      if (!leader || leader.mode !== 'defense') { end = true; reason = 'leader_exit'; }
      else if (!A.session.permissions.canFullscreenDefense(state, leader.id)) { end = true; reason = 'unsafe'; }
      if (!end) {
        for (var i = 0; i < (prior || []).length; i++) {
          if (prior[i].type === 'wall_breached') { end = true; reason = 'wall_breached'; break; }
          if (prior[i].type === 'safe_exit') { end = true; reason = 'unsafe'; break; }
        }
      }
      if (end) events = events.concat(exitFullscreen(state, reason));
    }
    return events;
  }

  // Pane rectangles in normalized [0,1] coords (x, y, w, h) from top-left.
  function paneRects(layout, topShare) {
    var share = topShare == null ? C().topShareDefault : topShare;
    share = Math.max(C().topShareMin, Math.min(C().topShareMax, share));
    var bot = 1 - share;
    switch (layout) {
      case 'FULL': return [{ x: 0, y: 0, w: 1, h: 1 }];
      case 'H2': return [{ x: 0, y: 0, w: 1, h: 0.5 }, { x: 0, y: 0.5, w: 1, h: 0.5 }];
      case 'V2': return [{ x: 0, y: 0, w: 0.5, h: 1 }, { x: 0.5, y: 0, w: 0.5, h: 1 }];
      case 'TOP1_BOTTOM2':
        return [
          { x: 0, y: 0, w: 1, h: share },
          { x: 0, y: share, w: 0.5, h: bot },
          { x: 0.5, y: share, w: 0.5, h: bot }
        ];
      case 'TOP1_BOTTOM3':
        return [
          { x: 0, y: 0, w: 1, h: share },
          { x: 0, y: share, w: 1 / 3, h: bot },
          { x: 1 / 3, y: share, w: 1 / 3, h: bot },
          { x: 2 / 3, y: share, w: 1 / 3, h: bot }
        ];
      case 'QUAD':
        return [
          { x: 0, y: 0, w: 0.5, h: 0.5 },
          { x: 0.5, y: 0, w: 0.5, h: 0.5 },
          { x: 0, y: 0.5, w: 0.5, h: 0.5 },
          { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }
        ];
      default: return [{ x: 0, y: 0, w: 1, h: 1 }];
    }
  }

  A.session = A.session || {};
  A.session.couch = {
    PANE_COUNTS: PANE_COUNTS,
    createState: createState,
    migrate: migrate,
    rebuildPanes: rebuildPanes,
    setLayout: setLayout,
    setLeaderFocus: setLeaderFocus,
    setTopShare: setTopShare,
    assignPane: assignPane,
    setFullscreenDefense: setFullscreenDefense,
    enterFullscreen: enterFullscreen,
    exitFullscreen: exitFullscreen,
    onModeChanged: onModeChanged,
    inGrace: inGrace,
    step: step,
    paneRects: paneRects,
    paneCount: paneCount
  };
})(globalThis);
