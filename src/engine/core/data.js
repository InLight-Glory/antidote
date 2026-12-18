/* ANTIDOTE engine: read-only accessors for ANTIDOTE.data (filled by data/*.json.js mirrors). */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  function raw(name) {
    var d = A.data && A.data[name];
    if (!d) throw new Error('[Engine:data] missing data file ' + name + ' (load data/' + name + '.json.js first)');
    return d;
  }

  function get(obj, path, fallback) {
    var parts = String(path).split('.');
    var cur = obj;
    for (var i = 0; i < parts.length; i++) {
      if (cur == null || !Object.prototype.hasOwnProperty.call(cur, parts[i])) {
        if (fallback !== undefined) return fallback;
        throw new Error('[Engine:data] missing key ' + path);
      }
      cur = cur[parts[i]];
    }
    return cur;
  }

  A.dataApi = {
    balance: function () { return raw('balance'); },
    items: function () { return raw('items'); },
    perks: function () { return raw('perks'); },
    rpg: function () { return raw('rpg'); },
    tutorial: function () { return raw('tutorial'); },
    bal: function (path, fallback) { return get(raw('balance'), path, fallback); },
    item: function (id) { return raw('items').items[id] || null; },
    lootTable: function (id) { return raw('items').lootTables[id] || null; },
    perk: function (id) { return raw('perks').perks[id] || null; },
    recipes: function () { return raw('recipes'); },
    recipe: function (id) {
      var r = raw('recipes').recipes;
      return Object.prototype.hasOwnProperty.call(r, id) ? r[id] : null;
    },
    hash: function () { return (A.data && A.data._hash) || null; }
  };
})(globalThis);
