/* ANTIDOTE connector: the live Map view (M4 + M6 orders). Owns view-side Map state (building tool
   or order mode, selection, cursor, pan/zoom), turns input into mapPlace / mapCancel / survivorOrder
   and builds vm.map. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  var TOOLS = ['beacon', 'stockpile', 'outpost_marker'];
  var ORDER_TYPES = ['move', 'hold', 'patrol', 'follow', 'man_post', 'gather', 'retreat', 'assist_cure'];
  var ORDER_LABELS = {
    move: 'Move', hold: 'Hold', patrol: 'Patrol', follow: 'Follow me', man_post: 'Man post',
    gather: 'Gather', retreat: 'Retreat', assist_cure: 'Assist cure'
  };
  var ZOOM = { min: 60, max: 450, start: 170 };
  var PICK_RANGE = 4;
  var SV_PICK = 3.5;

  function create(session, opts) {
    var o = opts || {};
    var tool = null;
    var orderMode = false;
    var orderType = 'move';
    var selected = [];
    var cursor = null;
    var pan = { x: 0, z: 0 };
    var height = ZOOM.start;
    var drag = null;
    var wasMap = false;
    var shift = false;

    function snapState() {
      var s = session.snapshot();
      return s ? s.state : null;
    }

    function activePlayer(state) {
      return state ? A.session.players.byId(state, session.activeId()) : null;
    }

    function inMap() {
      var p = activePlayer(snapState());
      return !!p && p.mode === 'map' && !(o.blocked && o.blocked());
    }

    function isLeader(state) {
      return !!state && A.session.players.isLeader(state, session.activeId());
    }

    function setTool(kind) {
      var state = snapState();
      if (kind && !isLeader(state)) {
        o.notify('Only the leader places buildings', 'warn');
        return false;
      }
      orderMode = false;
      tool = kind && TOOLS.indexOf(kind) >= 0 ? kind : null;
      return true;
    }

    function setOrderMode(on) {
      orderMode = !!on;
      if (orderMode) tool = null;
      return true;
    }

    function buildingAt(state, x, z) {
      var bs = state.world.buildings || [];
      var best = null, bd = PICK_RANGE;
      for (var i = 0; i < bs.length; i++) {
        if (A.world.defense && A.world.defense.isDefenseKind(bs[i].kind)) continue;
        var d = Math.sqrt((bs[i].x - x) * (bs[i].x - x) + (bs[i].z - z) * (bs[i].z - z));
        if (d <= bd) { bd = d; best = bs[i]; }
      }
      return best;
    }

    function survivorAt(state, x, z) {
      var list = state.base ? state.base.survivors : [];
      var best = null, bd = SV_PICK;
      for (var i = 0; i < list.length; i++) {
        var d = Math.sqrt((list[i].x - x) * (list[i].x - x) + (list[i].z - z) * (list[i].z - z));
        if (d <= bd) { bd = d; best = list[i]; }
      }
      return best;
    }

    function toggleSelect(id) {
      var i = selected.indexOf(id);
      if (i >= 0) selected.splice(i, 1);
      else {
        if (!shift) selected = [];
        selected.push(id);
      }
    }

    function issueOrderAtCursor() {
      if (!selected.length || !cursor) return;
      var state = snapState();
      if (!isLeader(state)) { o.notify('Only the leader issues orders', 'warn'); return; }
      var id = session.activeId();
      if (!id) return;
      var payload = { ids: selected.slice(), order: orderType };
      if (orderType === 'move' || orderType === 'patrol' || orderType === 'gather') {
        payload.x = cursor.x;
        payload.z = cursor.z;
      }
      session.send(id, 'survivorOrder', payload);
    }

    function place() {
      if (!tool || !cursor) return;
      var id = session.activeId();
      if (id) session.send(id, 'mapPlace', { kind: tool, x: cursor.x, z: cursor.z });
    }

    function removeHovered() {
      var state = snapState();
      if (!state || !cursor) return false;
      var b = buildingAt(state, cursor.x, cursor.z);
      if (!b) { o.notify('Point at a building to remove it', 'info'); return true; }
      var id = session.activeId();
      if (id) session.send(id, 'mapCancel', { id: b.id });
      return true;
    }

    function onClick() {
      var state = snapState();
      if (!state || !cursor) return;
      if (orderMode) {
        var sv = survivorAt(state, cursor.x, cursor.z);
        if (sv) toggleSelect(sv.id);
        else if (selected.length) issueOrderAtCursor();
        return;
      }
      place();
    }

    function key(code) {
      if (!inMap()) return false;
      if (code === 'KeyO') {
        setOrderMode(!orderMode);
        o.notify(orderMode ? 'Order mode - select survivors, 1-8 pick order, click ground' : 'Build mode', 'info');
        return true;
      }
      if (orderMode) {
        if (code.indexOf('Digit') === 0) {
          var n = parseInt(code.slice(5), 10);
          if (n >= 1 && n <= ORDER_TYPES.length) {
            orderType = ORDER_TYPES[n - 1];
            o.notify('Order: ' + ORDER_LABELS[orderType], 'info');
            return true;
          }
          if (n === 0) { selected = []; return true; }
        }
        if (code === 'Escape') { selected = []; orderMode = false; return true; }
        if (code === 'KeyF' && selected.length) {
          orderType = 'follow';
          issueOrderAtCursor();
          return true;
        }
        if (code === 'KeyR' && selected.length) {
          orderType = 'retreat';
          var id = session.activeId();
          if (id) session.send(id, 'survivorOrder', { ids: selected.slice(), order: 'retreat' });
          return true;
        }
        if (code === 'Backspace') { selected = []; return true; }
      }
      if (code === 'Digit1' || code === 'Digit2' || code === 'Digit3') {
        var k = TOOLS[parseInt(code.slice(5), 10) - 1];
        setTool(tool === k ? null : k);
        return true;
      }
      if (code === 'Digit0') { tool = null; return true; }
      if (code === 'KeyX' || code === 'Delete') return removeHovered();
      if (code === 'Escape' && tool) { tool = null; return true; }
      if (code === 'KeyH') { pan.x = 0; pan.z = 0; height = ZOOM.start; return true; }
      if (code === 'KeyP' && cursor) {
        var pid = session.activeId();
        if (pid) session.send(pid, 'markPoi', { x: cursor.x, z: cursor.z });
        return true;
      }
      return false;
    }

    function pointer(e) {
      var r = o.element.getBoundingClientRect();
      return { px: e.clientX - r.left, py: e.clientY - r.top };
    }

    function updateCursor(e) {
      var pt = pointer(e);
      cursor = o.screenToWorld ? o.screenToWorld(pt.px, pt.py) : null;
    }

    function onMove(e) {
      if (!inMap()) return;
      shift = !!e.shiftKey;
      if (drag) {
        var k = height / Math.max(1, o.element.clientHeight) * 1.15;
        pan.x -= (e.clientX - drag.x) * k;
        pan.z -= (e.clientY - drag.y) * k;
        drag.x = e.clientX;
        drag.y = e.clientY;
      }
      updateCursor(e);
    }

    function onDown(e) {
      if (!inMap()) return;
      shift = !!e.shiftKey;
      updateCursor(e);
      if (e.button === 0) onClick();
      else if (e.button === 2) drag = { x: e.clientX, y: e.clientY };
    }

    function onUp(e) { if (e.button === 2) drag = null; }

    function onWheel(e) {
      if (!inMap()) return;
      e.preventDefault();
      height = Math.max(ZOOM.min, Math.min(ZOOM.max, height * (e.deltaY > 0 ? 1.12 : 1 / 1.12)));
      updateCursor(e);
    }

    function onLeave() { cursor = null; drag = null; }

    o.element.addEventListener('mousemove', onMove);
    o.element.addEventListener('mousedown', onDown);
    root.addEventListener('mouseup', onUp);
    o.element.addEventListener('wheel', onWheel, { passive: false });
    o.element.addEventListener('mouseleave', onLeave);

    function costText(kind) {
      var cost = A.world.build.costOf(kind);
      return Object.keys(cost).sort().map(function (k) { return cost[k] + ' ' + k; }).join(', ');
    }

    function build(state) {
      var p = activePlayer(state);
      var on = !!p && p.mode === 'map';
      if (!on) {
        if (wasMap) {
          tool = null; cursor = null; drag = null; pan.x = 0; pan.z = 0;
          orderMode = false; selected = [];
        }
        wasMap = false;
        return null;
      }
      wasMap = true;
      var leader = isLeader(state);
      if (!leader) tool = null;
      var ghost = null;
      if (!orderMode && tool && cursor) {
        var chk = A.world.build.check(state, tool, cursor.x, cursor.z);
        ghost = {
          kind: tool, x: chk.x, z: chk.z, ok: chk.ok, reason: chk.reason, key: chk.key,
          radius: A.world.build.def(tool).radius,
          y: A.world.chunks.heightAtWorld(state.worldSeed, chk.x, chk.z)
        };
      }
      var orderGhost = null;
      if (orderMode && selected.length && cursor && (orderType === 'move' || orderType === 'patrol' || orderType === 'gather')) {
        orderGhost = { order: orderType, x: cursor.x, z: cursor.z, y: A.world.chunks.heightAtWorld(state.worldSeed, cursor.x, cursor.z) };
      }
      var hover = null;
      if (cursor) {
        var zone = A.world.zones.zoneAt(state, cursor.x, cursor.z);
        var b = buildingAt(state, cursor.x, cursor.z);
        var sv = survivorAt(state, cursor.x, cursor.z);
        hover = {
          x: Math.round(cursor.x), z: Math.round(cursor.z), key: A.world.zones.keyAt(cursor.x, cursor.z),
          zone: zone ? { name: A.connector.hud.zoneName(state, zone.key), state: zone.state, revealed: zone.revealed, infestation: Math.round(zone.infestation), tier: zone.tier } : null,
          building: b ? { id: b.id, kind: b.kind, name: A.connector.hud.BUILDING_NAMES[b.kind] || b.kind } : null,
          survivor: sv ? { id: sv.id, name: sv.name, role: sv.role, order: sv.order ? sv.order.type : null } : null
        };
      }
      var survivors = (state.base ? state.base.survivors : []).map(function (sv) {
        return {
          id: sv.id, name: sv.name, role: sv.role, stance: sv.stance, fsm: sv.fsm,
          x: sv.x, y: sv.y, z: sv.z, morale: sv.morale, hp: sv.hp, maxHp: sv.maxHp,
          order: sv.order ? sv.order.type : null,
          selected: selected.indexOf(sv.id) >= 0,
          tx: sv.order && (sv.order.type === 'move' || sv.order.type === 'patrol' || sv.order.type === 'gather') ? sv.order.x : null,
          tz: sv.order && (sv.order.type === 'move' || sv.order.type === 'patrol' || sv.order.type === 'gather') ? sv.order.z : null
        };
      });
      var hives = [];
      if (state.zones) {
        var zk = Object.keys(state.zones.byKey);
        for (var hi = 0; hi < zk.length; hi++) {
          var hz = state.zones.byKey[zk[hi]];
          if (!hz.revealed || !hz.hive) continue;
          hives.push({
            key: hz.key, x: hz.hive.x, z: hz.hive.z,
            cleared: !!hz.hive.cleared, active: !!hz.hive.activeId, tier: hz.tier
          });
        }
      }
      return {
        leader: leader,
        tool: tool,
        orderMode: orderMode,
        orderType: orderType,
        selected: selected.slice(),
        camera: { x: p.x + pan.x, z: p.z + pan.z, height: height },
        ghost: ghost,
        orderGhost: orderGhost,
        hover: hover,
        survivors: survivors,
        hives: hives,
        orderPalette: ORDER_TYPES.map(function (k, i) {
          return { kind: k, key: i + 1, name: ORDER_LABELS[k], on: orderType === k };
        }),
        palette: TOOLS.map(function (k, i) {
          var short = A.world.build.shortfall(state, k);
          return { kind: k, key: i + 1, name: A.connector.hud.BUILDING_NAMES[k] || k, cost: costText(k), affordable: !Object.keys(short).length, on: tool === k };
        })
      };
    }

    return {
      TOOLS: TOOLS.slice(),
      key: key,
      setTool: setTool,
      setOrderMode: setOrderMode,
      tool: function () { return tool; },
      cursor: function () { return cursor; },
      setCursor: function (x, z) { cursor = { x: x, z: z }; },
      place: place,
      build: build
    };
  }

  A.connector = A.connector || {};
  A.connector.map = { create: create, TOOLS: TOOLS.slice(), ORDER_TYPES: ORDER_TYPES.slice() };
})(globalThis);
