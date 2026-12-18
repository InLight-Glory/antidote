/* ANTIDOTE view: zones and buildings in the THREE scene (M4). Map mode: translucent zone tints
   (infested cold / contested amber / restored warm), zone borders and labels, the placement ghost
   (cyan valid / red invalid). All modes: beacon (with a light column), stockpile and outpost marker
   meshes. Reads vm.zones and vm.map only. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  var TINT = { infested: 0x7a3fb0, contested: 0xf2a33a, restored: 0xd8c25a, thriving: 0x3ddc84 };
  var TINT_CSS = { infested: '#c49bff', contested: '#ffc46b', restored: '#ffe28a', thriving: '#7cf0b0' };
  var UNSCOUTED = 0x1a1f24;
  var TINT_Y = 12;
  var MAP_SCALE = 3;

  function create(T, scene, opts) {
    var ground = opts.ground;
    var zoneGroup = new T.Group();
    var buildGroup = new T.Group();
    scene.add(zoneGroup, buildGroup);
    var tiles = {};
    var builds = {};
    var unit = new T.PlaneGeometry(1, 1);
    unit.rotateX(-Math.PI / 2);

    function flat(color) { return new T.MeshPhongMaterial({ color: color, flatShading: true, shininess: 1, specular: 0x000000 }); }
    var mats = {
      metal: flat(0x7d8a94), dark: flat(0x3a3f44), wood: flat(0x8b6b4a), woodDark: flat(0x5a4632), tarp: flat(0x3f6b4a),
      flag: flat(0x56a8f5)
    };
    var geo = {
      box: new T.BoxGeometry(1, 1, 1),
      cyl: new T.CylinderGeometry(1, 1, 1, 10),
      orb: new T.OctahedronGeometry(0.55, 0),
      beam: new T.CylinderGeometry(0.25, 0.25, 1, 8, 1, true),
      ring: new T.RingGeometry(0.85, 1, 40)
    };
    geo.ring.rotateX(-Math.PI / 2);

    function part(g, geom, mat, x, y, z, sx, sy, sz) {
      var m = new T.Mesh(geom, mat);
      m.position.set(x, y, z);
      m.scale.set(sx, sy, sz);
      g.add(m);
      return m;
    }

    function textSprite(lines, color) {
      var c = root.document.createElement('canvas');
      c.width = 512;
      c.height = 160;
      var g = c.getContext('2d');
      g.fillStyle = 'rgba(8,12,10,0.72)';
      g.fillRect(0, 10, 512, 140);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = color;
      g.font = 'bold 44px system-ui, sans-serif';
      g.fillText(lines[0], 256, 52, 490);
      g.fillStyle = '#e8e8e8';
      g.font = '32px system-ui, sans-serif';
      g.fillText(lines[1] || '', 256, 108, 490);
      var sp = new T.Sprite(new T.SpriteMaterial({ map: new T.CanvasTexture(c), transparent: true, depthWrite: false, depthTest: false }));
      sp.renderOrder = 10;
      return sp;
    }

    function disposeSprite(sp) {
      if (!sp) return;
      sp.material.map.dispose();
      sp.material.dispose();
    }

    // ---- zone tiles ---------------------------------------------------------------------------
    function tile(z) {
      var t = tiles[z.key];
      if (t) return t;
      var g = new T.Group();
      var mat = new T.MeshBasicMaterial({ color: UNSCOUTED, transparent: true, opacity: 0.3, depthWrite: false, side: T.DoubleSide });
      var plane = new T.Mesh(unit, mat);
      plane.scale.set(z.size - 1, 1, z.size - 1);
      plane.position.set(z.x0 + z.size / 2, TINT_Y, z.z0 + z.size / 2);
      plane.renderOrder = 2;
      var pts = [z.x0, z.z0, z.x0 + z.size, z.z0, z.x0 + z.size, z.z0 + z.size, z.x0, z.z0 + z.size];
      var verts = [];
      for (var i = 0; i < 4; i++) {
        var j = (i + 1) % 4;
        verts.push(pts[i * 2], TINT_Y + 0.1, pts[i * 2 + 1], pts[j * 2], TINT_Y + 0.1, pts[j * 2 + 1]);
      }
      var lg = new T.BufferGeometry();
      lg.setAttribute('position', new T.Float32BufferAttribute(verts, 3));
      var lineMat = new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 });
      var border = new T.LineSegments(lg, lineMat);
      g.add(plane, border);
      zoneGroup.add(g);
      t = tiles[z.key] = { g: g, plane: plane, mat: mat, border: border, lineMat: lineMat, label: null, text: '' };
      return t;
    }

    function zoneText(z) {
      if (!z.revealed) return ['UNSCOUTED', 'walk in, or point here + P'];
      if (z.home) return ['HAVEN - HQ', z.label];
      var second = z.label + ' ' + z.infestation + '%' + (z.heat ? '  heat ' + z.heat : '');
      if (z.beacon && z.state === 'contested') second = 'CONTESTED ' + z.infestation + '%  beacon ' + Math.round(z.beacon.hp) + '/' + z.beacon.maxHp;
      if (z.hive) second += z.hive.cleared ? '  hive cleared' : (z.hive.active ? '  HIVE ACTIVE' : '  hive');
      return [z.name + '  T' + z.tier, second];
    }

    function updateZones(zones, show, camH) {
      zoneGroup.visible = show;
      if (!zones) return;
      var seen = {};
      for (var i = 0; i < zones.list.length; i++) {
        var z = zones.list[i];
        seen[z.key] = true;
        var t = tile(z);
        if (!show) continue;
        t.mat.color.setHex(z.revealed ? TINT[z.state] : UNSCOUTED);
        t.mat.opacity = z.revealed ? (z.state === 'infested' ? 0.12 + 0.3 * z.infestation / 100 : 0.26) : 0.55;
        t.lineMat.color.setHex(z.state === 'contested' ? 0xffc46b : 0xffffff);
        var lines = zoneText(z);
        var text = lines.join('|');
        if (text !== t.text) {
          if (t.label) { t.g.remove(t.label); disposeSprite(t.label); }
          t.label = textSprite(lines, z.revealed ? TINT_CSS[z.state] : '#9aa3ab');
          t.label.position.set(z.x0 + z.size / 2, TINT_Y + 2, z.z0 + z.size / 2);
          t.g.add(t.label);
          t.text = text;
        }
        var w = Math.max(30, camH * 0.36);
        t.label.scale.set(w, w * 160 / 512, 1);
      }
      for (var k in tiles) {
        if (seen[k]) continue;
        zoneGroup.remove(tiles[k].g);
        disposeSprite(tiles[k].label);
        tiles[k].mat.dispose();
        tiles[k].lineMat.dispose();
        delete tiles[k];
      }
    }

    // ---- buildings ------------------------------------------------------------------------------
    function makeBuilding(b) {
      var g = new T.Group();
      var body = new T.Group();
      g.add(body);
      var rec = { g: g, body: body, kind: b.kind, top: null, beam: null, ring: null, ringMat: null, label: null, labelText: '' };
      if (b.kind === 'beacon') {
        part(body, geo.cyl, mats.dark, 0, 0.2, 0, 0.8, 0.4, 0.8);
        part(body, geo.cyl, mats.metal, 0, 1.6, 0, 0.12, 2.8, 0.12);
        for (var i = 0; i < 3; i++) {
          var a = i * Math.PI * 2 / 3;
          part(body, geo.box, mats.metal, Math.cos(a) * 0.45, 0.7, Math.sin(a) * 0.45, 0.08, 1.4, 0.08).rotation.set(Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35);
        }
        var topMat = new T.MeshBasicMaterial({ color: 0xffc46b });
        rec.top = part(body, geo.orb, topMat, 0, 3.3, 0, 1, 1.3, 1);
        var beamMat = new T.MeshBasicMaterial({ color: 0xffc46b, transparent: true, opacity: 0.22, depthWrite: false, side: T.DoubleSide });
        rec.beam = part(g, geo.beam, beamMat, 0, 3.3 + 20, 0, 1, 40, 1);
      } else if (b.kind === 'stockpile') {
        part(body, geo.box, mats.tarp, 0, 0.03, 0, 2.6, 0.06, 2.6);
        part(body, geo.box, mats.wood, -0.5, 0.4, -0.4, 0.9, 0.8, 0.9);
        part(body, geo.box, mats.woodDark, 0.55, 0.35, -0.3, 0.8, 0.7, 0.8);
        part(body, geo.box, mats.wood, 0.1, 0.35, 0.6, 0.8, 0.7, 0.7);
        part(body, geo.box, mats.woodDark, -0.2, 1.05, -0.2, 0.75, 0.6, 0.75);
      } else if (b.kind === 'wall' || b.kind === 'gate') {
        part(body, geo.box, mats.woodDark, 0, 1.1, 0, 1.1, 2.2, 1.1);
        if (b.kind === 'gate') part(body, geo.box, mats.metal, 0, 1.0, 0.55, 0.9, 1.6, 0.08);
      } else if (b.kind === 'dart_turret' || b.kind === 'purge_turret') {
        part(body, geo.cyl, mats.metal, 0, 0.45, 0, 0.55, 0.9, 0.55);
        part(body, geo.box, b.kind === 'purge_turret' ? mats.tarp : mats.dark, 0, 1.15, 0.35, 0.35, 0.35, 0.9);
        part(body, geo.orb, mats.flag, 0, 1.55, 0, 0.45, 0.45, 0.45);
      } else if (b.kind === 'flare_tower') {
        part(body, geo.cyl, mats.wood, 0, 1.4, 0, 0.12, 2.8, 0.12);
        part(body, geo.orb, mats.flag, 0, 2.9, 0, 0.7, 0.7, 0.7);
      } else if (b.kind === 'repel_plate') {
        part(body, geo.box, mats.metal, 0, 0.06, 0, 1.6, 0.12, 1.6);
        part(body, geo.cyl, mats.flag, 0, 0.2, 0, 0.35, 0.2, 0.35);
      } else if (b.kind === 'flare_mine') {
        part(body, geo.cyl, mats.dark, 0, 0.12, 0, 0.4, 0.24, 0.4);
        part(body, geo.orb, mats.flag, 0, 0.35, 0, 0.35, 0.35, 0.35);
      } else {
        part(body, geo.cyl, mats.wood, 0, 1.5, 0, 0.07, 3, 0.07);
        part(body, geo.box, mats.flag, 0.45, 2.65, 0, 0.9, 0.55, 0.03);
      }
      rec.ringMat = new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, side: T.DoubleSide, depthWrite: false });
      rec.ring = new T.Mesh(geo.ring, rec.ringMat);
      rec.ring.position.y = 0.15;
      g.add(rec.ring);
      buildGroup.add(g);
      return rec;
    }

    var BEACON_COL = { contested: 0xffc46b, restored: 0xffe28a, thriving: 0x7cf0b0 };

    function updateBuildings(list, mapMode, defMode, camH, t) {
      var seen = {};
      for (var i = 0; i < list.length; i++) {
        var b = list[i];
        seen[b.id] = true;
        var r = builds[b.id] || (builds[b.id] = makeBuilding(b));
        r.g.position.set(b.x, ground(b.x, b.z), b.z);
        var s = mapMode ? MAP_SCALE : 1;
        r.body.scale.set(s, s, s);
        r.ring.visible = mapMode || defMode || b.kind === 'beacon' || !!b.defense;
        r.ring.scale.set(mapMode ? 6 : (defMode ? 3.2 : 2.2), 1, mapMode ? 6 : (defMode ? 3.2 : 2.2));
        if (b.kind === 'beacon') {
          var col = b.underAttack && Math.floor(t * 6) % 2 ? 0xff4d4d : (BEACON_COL[b.zoneState] || 0xffc46b);
          r.top.material.color.setHex(col);
          r.beam.material.color.setHex(col);
          r.beam.visible = !mapMode;
          r.top.rotation.y = t * 1.5;
          r.ringMat.color.setHex(col);
          r.ringMat.opacity = b.live && b.hp !== null ? 0.35 + 0.55 * b.hp / b.maxHp : 0.8;
        } else if (b.defense) {
          var hpFrac = b.maxHp ? b.hp / b.maxHp : 1;
          r.ringMat.color.setHex(hpFrac < 0.35 ? 0xff4d4d : (b.wall ? 0x8b6b4a : 0x56a8f5));
          r.ringMat.opacity = 0.35 + 0.5 * hpFrac;
        } else {
          r.ringMat.color.setHex(b.kind === 'stockpile' ? 0xf2c94c : 0x56a8f5);
        }
        var text = (mapMode || defMode)
          ? b.name + (b.hp !== null && b.maxHp ? ' ' + Math.round(b.hp) + '/' + b.maxHp : '')
          : '';
        if (text !== r.labelText) {
          if (r.label) { r.g.remove(r.label); disposeSprite(r.label); r.label = null; }
          if (text) {
            r.label = textSprite([text, ''], b.kind === 'beacon' ? '#ffc46b' : '#f2e6c4');
            r.g.add(r.label);
          }
          r.labelText = text;
        }
        if (r.label) {
          var w = Math.max(10, camH * 0.16);
          r.label.scale.set(w, w * 160 / 512, 1);
          r.label.position.set(0, 14, -w * 0.12);
        }
      }
      for (var k in builds) {
        if (seen[k]) continue;
        buildGroup.remove(builds[k].g);
        disposeSprite(builds[k].label);
        delete builds[k];
      }
    }

    // ---- placement ghost -------------------------------------------------------------------------
    var ghostMat = new T.MeshBasicMaterial({ color: 0x4fe3e3, transparent: true, opacity: 0.45, depthWrite: false });
    var ghostRingMat = new T.MeshBasicMaterial({ color: 0x4fe3e3, transparent: true, opacity: 0.9, side: T.DoubleSide, depthWrite: false });
    var ghost = new T.Group();
    var ghostBody = new T.Mesh(geo.cyl, ghostMat);
    var ghostRing = new T.Mesh(geo.ring, ghostRingMat);
    ghost.add(ghostBody, ghostRing);
    ghost.visible = false;
    scene.add(ghost);

    function updateGhost(g) {
      ghost.visible = !!g;
      if (!g) return;
      var col = g.ok ? 0x4fe3e3 : 0xff4d4d;
      ghostMat.color.setHex(col);
      ghostRingMat.color.setHex(col);
      var r = g.radius * MAP_SCALE;
      ghost.position.set(g.x, g.y, g.z);
      var h = g.kind === 'beacon' ? 3.6 * MAP_SCALE : 1.6 * MAP_SCALE;
      ghostBody.scale.set(r, h, r);
      ghostBody.position.y = h / 2;
      ghostRing.scale.set(r + 4, 1, r + 4);
      ghostRing.position.y = 0.3;
    }

    // ---- survivors (M6) --------------------------------------------------------------------------
    var svGroup = new T.Group();
    scene.add(svGroup);
    var svs = {};
    var svMat = flat(0x6fe3a0);
    var svSelMat = new T.MeshBasicMaterial({ color: 0xffe28a, transparent: true, opacity: 0.85, side: T.DoubleSide, depthWrite: false });

    function updateSurvivors(list, mapMode, camH) {
      var seen = {};
      var arr = list || [];
      for (var i = 0; i < arr.length; i++) {
        var s = arr[i];
        seen[s.id] = true;
        var r = svs[s.id];
        if (!r) {
          r = svs[s.id] = { g: new T.Group() };
          r.body = part(r.g, geo.cyl, svMat, 0, 0.7, 0, 0.45, 1.4, 0.45);
          r.ring = new T.Mesh(geo.ring, svSelMat.clone());
          r.ring.position.y = 0.12;
          r.g.add(r.ring);
          svGroup.add(r.g);
        }
        r.g.position.set(s.x, ground(s.x, s.z), s.z);
        var sc = mapMode ? MAP_SCALE : 1;
        r.body.scale.set(sc, sc, sc);
        r.ring.visible = !!s.selected || mapMode;
        r.ring.scale.set(s.selected ? 4.5 : 2.8, 1, s.selected ? 4.5 : 2.8);
        r.ring.material.color.setHex(s.selected ? 0xffe28a : 0x6fe3a0);
        var label = mapMode ? (s.name + ' · ' + s.role + (s.order ? ' · ' + s.order : '')) : '';
        if (label !== r.labelText) {
          if (r.label) { r.g.remove(r.label); disposeSprite(r.label); r.label = null; }
          if (label) {
            r.label = textSprite([s.name, s.role + (s.order ? ' · ' + s.order : '')], s.selected ? '#ffe28a' : '#b8f0c8');
            r.g.add(r.label);
          }
          r.labelText = label;
        }
        if (r.label) {
          var w = Math.max(8, camH * 0.12);
          r.label.scale.set(w, w * 160 / 512, 1);
          r.label.position.set(0, 10, -w * 0.1);
        }
      }
      for (var k in svs) {
        if (seen[k]) continue;
        svGroup.remove(svs[k].g);
        disposeSprite(svs[k].label);
        delete svs[k];
      }
    }

    function update(vm, cameraKind, camH, t) {
      var mapMode = cameraKind === 'map';
      var defMode = cameraKind === 'defense';
      updateZones(vm.zones, mapMode, camH);
      updateBuildings(vm.zones ? vm.zones.buildings : [], mapMode, defMode, camH, t);
      updateSurvivors(mapMode && vm.map ? vm.map.survivors : [], mapMode, camH);
      var ghostSrc = mapMode && vm.map ? vm.map.ghost : (defMode && vm.defense ? vm.defense.ghost : null);
      updateGhost(ghostSrc);
      if (mapMode && vm.map && vm.map.orderGhost) {
        updateGhost({
          kind: 'outpost_marker', x: vm.map.orderGhost.x, z: vm.map.orderGhost.z,
          y: vm.map.orderGhost.y, ok: true, radius: 0.6
        });
      }
    }

    return { update: update };
  }

  A.view = A.view || {};
  A.view.mapLayer = { create: create, TINT_CSS: TINT_CSS };
})(globalThis);
