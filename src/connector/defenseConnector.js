/* ANTIDOTE connector: isometric Defense view (M5). Owns view-side Defense state (tool, cursor,
   pan, zoom), turns input into defPlace / defCancel, and builds vm.defense for the HUD and camera. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  var TOOLS = ['wall', 'gate', 'dart_turret', 'purge_turret', 'flare_tower', 'repel_plate', 'flare_mine'];
  var ZOOM = { min: 40, max: 120, start: 70 };
  var PICK_RANGE = 3.5;

  function create(session, opts) {
    var o = opts || {};
    var tool = null;
    var cursor = null;
    var pan = { x: 0, z: 0 };
    var height = ZOOM.start;
    var drag = null;
    var wasDef = false;

    function snapState() {
      var s = session.snapshot();
      return s ? s.state : null;
    }

    function activePlayer(state) {
      return state ? A.session.players.byId(state, session.activeId()) : null;
    }

    function inDefense() {
      var p = activePlayer(snapState());
      return !!p && p.mode === 'defense' && !(o.blocked && o.blocked());
    }

    function isLeader(state) {
      return !!state && A.session.players.isLeader(state, session.activeId());
    }

    function setTool(kind) {
      var state = snapState();
      if (kind && !isLeader(state)) {
        o.notify('Only the leader fortifies the outpost', 'warn');
        return false;
      }
      tool = kind && TOOLS.indexOf(kind) >= 0 ? kind : null;
      return true;
    }

    function buildingAt(state, x, z) {
      var bs = state.world.buildings || [];
      var best = null, bd = PICK_RANGE;
      for (var i = 0; i < bs.length; i++) {
        if (!A.world.defense.isDefenseKind(bs[i].kind)) continue;
        var d = Math.sqrt((bs[i].x - x) * (bs[i].x - x) + (bs[i].z - z) * (bs[i].z - z));
        if (d <= bd) { bd = d; best = bs[i]; }
      }
      return best;
    }

    function place() {
      if (!tool || !cursor) return;
      var id = session.activeId();
      if (id) session.send(id, 'defPlace', { kind: tool, x: cursor.x, z: cursor.z });
    }

    function removeHovered() {
      var state = snapState();
      if (!state || !cursor) return false;
      var b = buildingAt(state, cursor.x, cursor.z);
      if (!b) { o.notify('Point at a defense piece to remove it', 'info'); return true; }
      var id = session.activeId();
      if (id) session.send(id, 'defCancel', { id: b.id });
      return true;
    }

    function key(code) {
      if (!inDefense()) return false;
      if (code.indexOf('Digit') === 0) {
        var n = parseInt(code.slice(5), 10);
        if (n >= 1 && n <= TOOLS.length) {
          var k = TOOLS[n - 1];
          setTool(tool === k ? null : k);
          return true;
        }
        if (n === 0) { tool = null; return true; }
      }
      if (code === 'KeyX' || code === 'Delete') return removeHovered();
      if (code === 'Escape' && tool) { tool = null; return true; }
      if (code === 'KeyH') { pan.x = 0; pan.z = 0; height = ZOOM.start; return true; }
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
      if (!inDefense()) return;
      if (drag) {
        var k = height / Math.max(1, o.element.clientHeight) * 1.4;
        pan.x -= (e.clientX - drag.x) * k;
        pan.z -= (e.clientY - drag.y) * k;
        drag.x = e.clientX;
        drag.y = e.clientY;
      }
      updateCursor(e);
    }

    function onDown(e) {
      if (!inDefense()) return;
      updateCursor(e);
      if (e.button === 0) place();
      else if (e.button === 2) drag = { x: e.clientX, y: e.clientY };
    }

    function onUp(e) { if (e.button === 2) drag = null; }

    function onWheel(e) {
      if (!inDefense()) return;
      e.preventDefault();
      height = Math.max(ZOOM.min, Math.min(ZOOM.max, height * (e.deltaY > 0 ? 1.1 : 1 / 1.1)));
      updateCursor(e);
    }

    function onLeave() { cursor = null; drag = null; }

    o.element.addEventListener('mousemove', onMove);
    o.element.addEventListener('mousedown', onDown);
    root.addEventListener('mouseup', onUp);
    o.element.addEventListener('wheel', onWheel, { passive: false });
    o.element.addEventListener('mouseleave', onLeave);

    function costText(kind) {
      var cost = A.world.defense.costOf(kind);
      return Object.keys(cost).sort().map(function (k) { return cost[k] + ' ' + k; }).join(', ');
    }

    function raidVm(state) {
      var r = state.raid;
      if (!r) return null;
      var hq = state.base && state.base.hq;
      return {
        forecast: r.forecast,
        active: r.active,
        lastReport: r.lastReport,
        stats: r.stats,
        hqHp: hq ? hq.hp : 0,
        hqMaxHp: hq ? hq.maxHp : 0
      };
    }

    function build(state) {
      var p = activePlayer(state);
      var on = !!p && p.mode === 'defense';
      if (!on) {
        if (wasDef) { tool = null; cursor = null; drag = null; pan.x = 0; pan.z = 0; }
        wasDef = false;
        return null;
      }
      wasDef = true;
      var leader = isLeader(state);
      if (!leader) tool = null;
      var op = A.base.outpost.nearOutpost(state, p);
      var ghost = null;
      if (tool && cursor) {
        var chk = A.world.defense.check(state, tool, cursor.x, cursor.z, op || A.base.outpost.nearest(state, cursor.x, cursor.z, A.dataApi.balance().defense.buildRadius));
        ghost = {
          kind: tool, x: chk.x, z: chk.z, ok: chk.ok, reason: chk.reason,
          radius: A.world.defense.def(tool).radius,
          y: A.world.chunks.heightAtWorld(state.worldSeed, chk.x, chk.z)
        };
      }
      var hover = null;
      if (cursor) {
        var b = buildingAt(state, cursor.x, cursor.z);
        hover = {
          x: Math.round(cursor.x), z: Math.round(cursor.z),
          building: b ? {
            id: b.id, kind: b.kind,
            name: A.connector.hud.DEFENSE_NAMES[b.kind] || b.kind,
            hp: b.hp, maxHp: b.maxHp
          } : null
        };
      }
      return {
        leader: leader,
        tool: tool,
        outpost: op ? { id: op.id, kind: op.kind, x: op.x, z: op.z } : null,
        camera: { x: p.x + pan.x, z: p.z + pan.z, height: height },
        ghost: ghost,
        hover: hover,
        raid: raidVm(state),
        palette: TOOLS.map(function (k, i) {
          var short = A.world.defense.shortfall(state, k);
          return {
            kind: k, key: i + 1,
            name: A.connector.hud.DEFENSE_NAMES[k] || k,
            cost: costText(k),
            affordable: !Object.keys(short).length,
            on: tool === k
          };
        })
      };
    }

    return {
      TOOLS: TOOLS.slice(),
      key: key,
      setTool: setTool,
      tool: function () { return tool; },
      cursor: function () { return cursor; },
      setCursor: function (x, z) { cursor = { x: x, z: z }; },
      place: place,
      build: build
    };
  }

  A.connector = A.connector || {};
  A.connector.defense = { create: create, TOOLS: TOOLS.slice() };
})(globalThis);
