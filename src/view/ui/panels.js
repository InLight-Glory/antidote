/* ANTIDOTE view: interactive panels. Inventory (I): kit, 6x4 backpack, HQ stash and stockpile, and the
   workshop recipe list. Menu (Esc): resume, save, load, quit. Reads the HUD view-model only; every
   change goes out through the `actions` callbacks handed in by app.js (which send commands). */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  function el(tag, cls, parent) {
    var e = root.document.createElement(tag);
    if (cls) e.className = cls;
    if (parent) parent.appendChild(e);
    return e;
  }

  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  // Two-letter cell label from the item name ("Tranq Dart" -> "TD", "Scrap" -> "SC").
  function abbr(name) {
    var w = String(name).split(/\s+/);
    return (w.length > 1 ? w[0][0] + w[1][0] : name.slice(0, 2)).toUpperCase();
  }

  function create(parent, actions) {
    var inv = el('div', 'panel inv-panel', parent);
    var menu = el('div', 'panel menu-panel', parent);
    var char = el('div', 'panel char-panel', parent);
    inv.style.display = 'none';
    menu.style.display = 'none';
    char.style.display = 'none';
    var open = { inv: false, menu: false, char: false };
    var selected = null;
    var lastInv = '';
    var lastMenu = '';
    var lastChar = '';
    var menuStatus = '';
    var vmCache = null;

    function gridHtml(name, g, enabled) {
      var html = '<div class="grid' + (enabled ? '' : ' off') + '" style="grid-template-columns: repeat(' + g.w + ', 44px)">';
      for (var i = 0; i < g.cells.length; i++) {
        var c = g.cells[i];
        var sel = selected && selected.c === name && selected.i === i;
        html += '<div class="cell' + (c ? ' k-' + c.kind : '') + (sel ? ' sel' : '') + '" data-c="' + name + '" data-i="' + i + '"' +
          (c ? ' title="' + esc(c.name) + ' x' + c.qty + '"' : '') + '>' +
          (c ? '<span class="ab">' + esc(abbr(c.name)) + '</span><span class="q">' + c.qty + '</span>' : '') + '</div>';
      }
      return html + '</div>';
    }

    function renderInv(b) {
      var near = b.near;
      var html = '<div class="panel-head"><b>INVENTORY</b> <span class="dim">I closes &middot; click a stack, then click a slot (merge / swap) &middot; ' +
        'Shift+click sends it across</span></div><div class="inv-cols">';
      html += '<div class="inv-col"><div class="h">Kit (in hand)</div>' + b.belt.map(function (it) {
        return '<div class="belt-row"><span>' + esc(it.name) + '</span><b>' + it.qty + '</b>' + (it.pack ? ' <span class="dim">+' + it.pack + ' in pack</span>' : '') + '</div>';
      }).join('') + '<div class="dim small">Reloads, gadgets and the antidote draw from the backpack when the kit runs dry.</div></div>';
      html += '<div class="inv-col"><div class="h">Backpack ' + b.inv.w + 'x' + b.inv.h + '</div>' + gridHtml('inv', b.inv, true) + '</div>';
      html += '<div class="inv-col"><div class="h">HQ stash ' + b.stash.w + 'x' + b.stash.h +
        (near.stash ? ' <span class="tag ok">AT STASH</span>' : ' <span class="dim">(stand at the stash to use)</span>') + '</div>' +
        gridHtml('stash', b.stash, near.stash) +
        '<div class="stock">Stockpile: ' + b.stockpile.map(function (s) { return esc(s.name) + ' ' + s.qty; }).join(' &middot; ') + '</div></div>';
      html += '</div><div class="craft"><div class="h">Workshop recipes ' + (near.workshop ? '<span class="tag ok">AT WORKSHOP</span>' : '<span class="dim">(stand at the workshop to craft)</span>') +
        ' <span class="dim">ingredients: backpack, then stash, then stockpile</span></div>';
      html += b.recipes.map(function (r) {
        return '<div class="recipe' + (r.hasAll ? '' : ' missing') + '"><span class="rn">' + esc(r.name) + '</span><span class="ri">' +
          r.ins.map(function (x) { return '<span class="' + (x.have >= x.need ? 'yes' : 'no') + '">' + x.need + ' ' + esc(x.name) + ' (' + x.have + ')</span>'; }).join(' + ') +
          ' &rarr; <b>' + r.out.qty + ' ' + esc(r.out.name) + '</b></span><button data-recipe="' + r.id + '"' + (r.ok ? '' : ' disabled') + '>Craft</button></div>';
      }).join('') + '</div>';
      return html;
    }

    function renderMenu(m) {
      var couch = m.couch;
      var html = '<div class="panel-head"><b>MENU</b> <span class="dim">Esc closes</span></div>' +
        '<div class="menu-note">' + (m.paused ? 'Paused (everyone is safe in the Haven).' : 'The world keeps running (pause needs solo/couch with everyone in the Haven).') + '</div>' +
        '<button data-act="resume">Resume</button>' +
        '<button data-act="save">Save game</button>' +
        '<button data-act="load"' + (m.save ? '' : ' disabled') + '>Load save' + (m.save ? ' <span class="dim">(' + esc(m.save) + ')</span>' : '') + '</button>' +
        '<button data-act="quit">Quit to title</button>';
      if (couch && m.leader) {
        html += '<div class="menu-section"><div class="h">Couch layout (leader)</div>';
        html += '<div class="menu-layouts">';
        (couch.layouts || []).forEach(function (L) {
          html += '<button data-layout="' + L + '"' + (couch.layout === L ? ' class="on"' : '') + '>' + L + '</button>';
        });
        html += '</div>';
        html += '<label class="check"><input type="checkbox" data-act="leaderFocus"' + (couch.leaderFocus ? ' checked' : '') + '> Leader Focus</label>';
        html += '<button data-act="fullscreenDef"' + (couch.canFullscreen || couch.fullscreen ? '' : ' disabled') + '>' +
          (couch.fullscreen ? 'Exit fullscreen Defense' : 'Fullscreen Defense') + '</button>';
        html += '<div class="dim small">Pads: press A to claim a free seat (P2+). Tab cycles KB seat.</div>';
        html += '</div>';
      }
      html += '<div class="menu-status">' + esc(menuStatus) + '</div>';
      return html;
    }

    function renderChar(r) {
      if (!r) return '<div class="panel-head"><b>CHARACTER</b></div><div class="dim">No RPG data</div>';
      var html = '<div class="panel-head"><b>CHARACTER</b> <span class="dim">K closes</span></div>';
      html += '<div class="char-sum"><b>Lv ' + r.level + '</b> ' + esc(r.originName) +
        ' &middot; XP ' + r.xp + '/' + r.xpToNext + ' &middot; <b>' + r.points + '</b> point' + (r.points === 1 ? '' : 's') +
        '</div><div class="dim small">' + esc(r.originDesc) + '</div>';
      html += '<div class="char-cols">';
      html += '<div class="char-col"><div class="h">Skill trees</div>';
      r.trees.forEach(function (t) {
        html += '<div class="tree"><div class="h">' + esc(t.name) + '</div>';
        t.nodes.forEach(function (n) {
          var cls = n.unlocked ? 'node on' : (n.canUnlock ? 'node can' : 'node');
          html += '<div class="' + cls + '"><span class="nn">' + esc(n.name) + '</span><span class="nd">' + esc(n.desc) + '</span>' +
            (n.unlocked ? '<span class="tag ok">OWNED</span>' :
              '<button data-unlock="' + t.id + ':' + n.id + '"' + (n.canUnlock ? '' : ' disabled') + '>Unlock</button>') +
            '</div>';
        });
        html += '</div>';
      });
      html += '</div><div class="char-col"><div class="h">Gear</div>';
      r.gear.forEach(function (g) {
        html += '<div class="gear-row"><span class="gs">' + esc(g.slot) + '</span>' +
          (g.itemId
            ? '<b>' + esc(g.name) + '</b> <button data-unequip="' + g.slot + '">Unequip</button>'
            : '<span class="dim">empty</span> <button data-equip-slot="' + g.slot + '">Equip from pack</button>') +
          '</div>';
      });
      html += '<div class="dim small">Craft gear at the workshop, then Equip from pack here.</div>';
      html += '<div class="h">Quests</div>';
      var m = r.quests.main;
      html += '<div class="quest"><b>' + esc(m.name) + '</b> <span class="dim">' + m.progress + '/' + m.need + ' &middot; ' + m.status + '</span>' +
        '<div class="dim small">' + esc(m.desc) + '</div></div>';
      r.quests.active.forEach(function (q) {
        html += '<div class="quest"><b>' + esc(q.name) + '</b> <span class="dim">' + q.progress + '/' + q.need + '</span>' +
          '<div class="dim small">' + esc(q.desc) + '</div></div>';
      });
      html += '</div></div>';
      return html;
    }

    function update(vm, menuVm) {
      vmCache = vm;
      var b = vm && vm.base;
      inv.style.display = open.inv && b ? '' : 'none';
      if (open.inv && b) {
        if (selected && !b.near.stash && selected.c === 'stash') selected = null;
        var html = renderInv(b);
        if (html !== lastInv) { inv.innerHTML = html; lastInv = html; }
      }
      menu.style.display = open.menu ? '' : 'none';
      if (open.menu) {
        var mv = menuVm || {};
        if (vm && vm.couch) {
          mv.couch = vm.couch;
          mv.leader = !!(vm.active && vm.players.some(function (p) { return p.id === vm.active.id && p.leader; }));
        }
        var mh = renderMenu(mv);
        if (mh !== lastMenu) { menu.innerHTML = mh; lastMenu = mh; }
      }
      char.style.display = open.char ? '' : 'none';
      if (open.char) {
        var ch = renderChar(vm && vm.rpg);
        if (ch !== lastChar) { char.innerHTML = ch; lastChar = ch; }
      }
    }

    inv.addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-recipe]');
      if (btn) { if (!btn.disabled) actions.craft(btn.getAttribute('data-recipe')); return; }
      var cell = e.target.closest('.cell');
      if (!cell || !vmCache || !vmCache.base) return;
      var c = cell.getAttribute('data-c');
      var i = parseInt(cell.getAttribute('data-i'), 10);
      var b = vmCache.base;
      var grid = c === 'inv' ? b.inv : b.stash;
      if (c === 'stash' && !b.near.stash) { actions.notify('Stand at the HQ stash to use it', 'warn'); return; }
      if (!selected) {
        if (!grid.cells[i]) return;
        if (e.shiftKey) {
          if (!b.near.stash) { actions.notify('Stand at the HQ stash to move items across', 'warn'); return; }
          actions.invMove({ from: c, indexFrom: i, to: c === 'inv' ? 'stash' : 'inv', indexTo: -1 });
          return;
        }
        selected = { c: c, i: i };
      } else {
        if (!(selected.c === c && selected.i === i)) actions.invMove({ from: selected.c, indexFrom: selected.i, to: c, indexTo: i });
        selected = null;
      }
      lastInv = '';
    });

    menu.addEventListener('change', function (e) {
      var t = e.target;
      if (t && t.getAttribute('data-act') === 'leaderFocus' && actions.setLeaderFocus) {
        actions.setLeaderFocus(!!t.checked);
      }
    });

    menu.addEventListener('click', function (e) {
      var lay = e.target.closest('button[data-layout]');
      if (lay && actions.setLayout) { actions.setLayout(lay.getAttribute('data-layout')); return; }
      var btn = e.target.closest('button[data-act]');
      if (!btn || btn.disabled) return;
      var act = btn.getAttribute('data-act');
      if (act === 'resume') toggle('menu', false);
      else if (act === 'save') { var r = actions.save(); menuStatus = r.ok ? 'Saved (' + Math.round(r.bytes / 1024) + ' KB) to antidote2.m3.save' : 'Save failed: ' + r.reason; lastMenu = ''; }
      else if (act === 'load') actions.load();
      else if (act === 'quit') actions.quit();
      else if (act === 'fullscreenDef' && actions.toggleFullscreenDefense) actions.toggleFullscreenDefense();
    });

    char.addEventListener('click', function (e) {
      var unlock = e.target.closest('button[data-unlock]');
      if (unlock && !unlock.disabled) {
        var parts = unlock.getAttribute('data-unlock').split(':');
        actions.unlockSkill(parts[0], parts[1]);
        lastChar = '';
        return;
      }
      var unequip = e.target.closest('button[data-unequip]');
      if (unequip) {
        actions.unequipGear(unequip.getAttribute('data-unequip'));
        lastChar = '';
        return;
      }
      var equip = e.target.closest('button[data-equip-slot]');
      if (equip) {
        var slot = equip.getAttribute('data-equip-slot');
        var b = vmCache && vmCache.base;
        var idx = -1;
        if (b && b.inv) {
          for (var i = 0; i < b.inv.cells.length; i++) {
            var c = b.inv.cells[i];
            if (!c) continue;
            var def = A.dataApi.item(c.id);
            if (def && def.slot === slot) { idx = i; break; }
          }
        }
        if (idx < 0) { actions.notify('No ' + slot + ' gear in backpack', 'warn'); return; }
        actions.equipGear(slot, idx);
        lastChar = '';
      }
    });

    function toggle(name, on) {
      open[name] = on === undefined ? !open[name] : !!on;
      if (name === 'inv' && !open.inv) selected = null;
      if (name === 'menu') menuStatus = '';
      // One interactive panel at a time.
      if (open[name]) {
        ['inv', 'menu', 'char'].forEach(function (k) { if (k !== name) open[k] = false; });
      }
      lastInv = '';
      lastMenu = '';
      lastChar = '';
      return open[name];
    }

    return {
      update: update,
      toggle: toggle,
      isOpen: function (name) { return name ? !!open[name] : open.inv || open.menu || open.char; }
    };
  }

  A.view = A.view || {};
  A.view.panels = { create: create };
})(globalThis);
