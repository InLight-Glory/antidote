/* ANTIDOTE engine: crafting at the HQ workshop. Recipes come from data/recipes.json.
   Ingredients are taken from the backpack, then the stash, then the HQ stockpile; the output goes to
   the backpack and overflows into the stash. All-or-nothing: work on copies, commit on success. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};
  A.base = A.base || {};

  function I() { return A.base.inventory; }

  function ids() { return Object.keys(A.dataApi.recipes().recipes).sort(); }

  // What each source can contribute for a recipe; used by the HUD too.
  function have(state, p, itemId) {
    var b = state.base;
    return I().count(p.inv, itemId) + (b ? I().count(b.stash, itemId) + (b.stockpile[itemId] || 0) : 0);
  }

  function needOf(state, p, recipe, itemId) {
    return A.rpg ? A.rpg.craftNeed(state, p, itemId, recipe.in[itemId]) : recipe.in[itemId];
  }

  function missing(state, p, recipe) {
    var out = {};
    var any = false;
    for (var k in recipe.in) {
      var short = needOf(state, p, recipe, k) - have(state, p, k);
      if (short > 0) { out[k] = short; any = true; }
    }
    return any ? out : null;
  }

  function craft(state, p, recipeId) {
    var recipe = A.dataApi.recipe(recipeId);
    if (!recipe) return { ok: false, reason: 'unknown_recipe' };
    if (!A.base.outpost.near(state, p, recipe.module || 'workshop')) return { ok: false, reason: 'not_near_workshop' };
    if (missing(state, p, recipe)) return { ok: false, reason: 'missing_ingredients' };
    var pack = JSON.parse(JSON.stringify(p.inv));
    var stash = JSON.parse(JSON.stringify(state.base.stash));
    var pile = JSON.parse(JSON.stringify(state.base.stockpile));
    var keys = Object.keys(recipe.in).sort();
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var need = needOf(state, p, recipe, k);
      need -= I().remove(pack, k, need);
      need -= I().remove(stash, k, need);
      var fromPile = Math.min(need, pile[k] || 0);
      if (fromPile > 0) pile[k] -= fromPile;
      need -= fromPile;
      if (need > 0) return { ok: false, reason: 'missing_ingredients' };
    }
    var left = I().add(pack, recipe.out.item, recipe.out.qty);
    var toStash = left;
    left = I().add(stash, recipe.out.item, left);
    if (left > 0) return { ok: false, reason: 'no_space' };
    p.inv = pack;
    state.base.stash = stash;
    state.base.stockpile = pile;
    return {
      ok: true,
      events: [{ type: 'crafted', playerId: p.id, recipeId: recipeId, itemId: recipe.out.item, qty: recipe.out.qty, toStash: toStash }]
    };
  }

  A.base.craft = { ids: ids, have: have, missing: missing, craft: craft };
})(globalThis);
