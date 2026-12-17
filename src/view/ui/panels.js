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
    inv.style.display = 'none';
    menu.style.display = 'none';
    var open = { inv: false, menu: false };
    var selected = null;
    var lastInv = '';
    var lastMenu = '';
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
      return '<div class="panel-head"><b>MENU</b> <span class="dim">Esc closes</span></div>' +
        '<div class="menu-note">' + (m.paused ? 'Paused (everyone is safe in the Haven).' : 'The world keeps running (pause needs solo/couch with everyone in the Haven).') + '</div>' +
        '<button data-act="resume">Resume</button>' +
        '<button data-act="save">Save game</button>' +
        '<button data-act="load"' + (m.save ? '' : ' disabled') + '>Load save' + (m.save ? ' <span class="dim">(' + esc(m.save) + ')</span>' : '') + '</button>' +
        '<button data-act="quit">Quit to title</button>' +
        '<div class="menu-status">' + esc(menuStatus) + '</div>';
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
        var mh = renderMenu(menuVm || {});
        if (mh !== lastMenu) { menu.innerHTML = mh; lastMenu = mh; }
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

    menu.addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-act]');
      if (!btn || btn.disabled) return;
      var act = btn.getAttribute('data-act');
      if (act === 'resume') toggle('menu', false);
      else if (act === 'save') { var r = actions.save(); menuStatus = r.ok ? 'Saved (' + Math.round(r.bytes / 1024) + ' KB) to antidote2.m3.save' : 'Save failed: ' + r.reason; lastMenu = ''; }
      else if (act === 'load') actions.load();
      else if (act === 'quit') actions.quit();
    });

    function toggle(name, on) {
      open[name] = on === undefined ? !open[name] : !!on;
      if (name === 'inv' && !open.inv) selected = null;
      if (name === 'menu') menuStatus = '';
      lastInv = '';
      lastMenu = '';
      return open[name];
    }

    return {
      update: update,
      toggle: toggle,
      isOpen: function (name) { return name ? !!open[name] : open.inv || open.menu; }
    };
  }

  A.view = A.view || {};
  A.view.panels = { create: create };
})(globalThis);
