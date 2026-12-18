/* ANTIDOTE connector: the live Map view (M4). Owns view-side Map state (selected building tool,
   cursor, pan offset, zoom), turns viewport mouse input into `mapPlace` / `mapCancel` commands and
   builds vm.map: camera, palette with costs, and the placement ghost. Ghost validity comes from the
   engine's pure world.build.check on the latest snapshot; the engine re-checks on apply. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  var TOOLS = ['beacon', 'stockpile', 'outpost_marker'];
  var ZOOM = { min: 60, max: 450, start: 170 };
  var PICK_RANGE = 4;

  // opts.element: viewport DOM element; opts.screenToWorld(px, py) -> {x, z} | null;
  // opts.notify(text, kind); opts.blocked() -> true while a panel is open.
  function create(session, opts) {
    var o = opts || {};
    var tool = null;
    var cursor = null;
    var pan = { x: 0, z: 0 };
    var height = ZOOM.start;
    var drag = null;
    var wasMap = false;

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
      tool = kind && TOOLS.indexOf(kind) >= 0 ? kind : null;
      return true;
    }

    function buildingAt(state, x, z) {
      var bs = state.world.buildings || [];
      var best = null, bd = PICK_RANGE;
      for (var i = 0; i < bs.length; i++) {
        var d = Math.sqrt((bs[i].x - x) * (bs[i].x - x) + (bs[i].z - z) * (bs[i].z - z));
        if (d <= bd) { bd = d; best = bs[i]; }
      }
      return best;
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

    // Keys while the active player is in Map mode. Returns true when consumed. P pings at the cursor
  // (scouts an unrevealed zone next to a revealed one) instead of at the player.
    function key(code) {
      if (!inMap()) return false;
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
        var id = session.activeId();
        if (id) session.send(id, 'markPoi', { x: cursor.x, z: cursor.z });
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
      updateCursor(e);
      if (e.button === 0) place();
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

    // vm.map for the active player (null outside Map mode).
    function build(state) {
      var p = activePlayer(state);
      var on = !!p && p.mode === 'map';
      if (!on) {
        if (wasMap) { tool = null; cursor = null; drag = null; pan.x = 0; pan.z = 0; }
        wasMap = false;
        return null;
      }
      wasMap = true;
      var leader = isLeader(state);
      if (!leader) tool = null;
      var ghost = null;
      if (tool && cursor) {
        var chk = A.world.build.check(state, tool, cursor.x, cursor.z);
        ghost = {
          kind: tool, x: chk.x, z: chk.z, ok: chk.ok, reason: chk.reason, key: chk.key,
          radius: A.world.build.def(tool).radius,
          y: A.world.chunks.heightAtWorld(state.worldSeed, chk.x, chk.z)
        };
      }
      var hover = null;
      if (cursor) {
        var zone = A.world.zones.zoneAt(state, cursor.x, cursor.z);
        var b = buildingAt(state, cursor.x, cursor.z);
        hover = {
          x: Math.round(cursor.x), z: Math.round(cursor.z), key: A.world.zones.keyAt(cursor.x, cursor.z),
          zone: zone ? { name: A.connector.hud.zoneName(state, zone.key), state: zone.state, revealed: zone.revealed, infestation: Math.round(zone.infestation), tier: zone.tier } : null,
          building: b ? { id: b.id, kind: b.kind, name: A.connector.hud.BUILDING_NAMES[b.kind] || b.kind } : null
        };
      }
      return {
        leader: leader,
        tool: tool,
        camera: { x: p.x + pan.x, z: p.z + pan.z, height: height },
        ghost: ghost,
        hover: hover,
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
      tool: function () { return tool; },
      cursor: function () { return cursor; },
      // Debug / test handle: point the cursor at world coordinates.
      setCursor: function (x, z) { cursor = { x: x, z: z }; },
      place: place,
      build: build
    };
  }

  A.connector = A.connector || {};
  A.connector.map = { create: create, TOOLS: TOOLS.slice() };
})(globalThis);
