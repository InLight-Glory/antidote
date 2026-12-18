/* ANTIDOTE engine: beacon contest (M4). A beacon planted from the Map turns its zone `contested`:
   swarm waves come for it every waveEverySec (bigger at night). With a player within attendDist the
   wave spawns and attacks the beacon body; unattended, the wave's damage is applied directly.
   Beacon hp 0 -> destroyed, zone back to infested (infestation >= revertFloor). Holding it to a dawn
   (at least minHoldSec after planting) with infestation <= restoreAt -> restored; a later dawn with
   infestation <= thrivingAt -> thriving. Full night-raid tower defense is M5. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};
  A.world = A.world || {};

  function BC() { return A.dataApi.balance().beacon; }
  function ZN() { return A.dataApi.balance().zones; }
  function Zs() { return A.world.zones; }

  function zoneOf(state, b) { return b ? Zs().get(state, b.zone) : null; }

  // True while the building is a standing beacon whose zone is still being contested.
  function isLive(state, b) {
    if (!b || b.kind !== 'beacon' || !(b.hp > 0)) return false;
    var z = zoneOf(state, b);
    return !!z && z.state === 'contested' && !!z.beacon && z.beacon.id === b.id;
  }

  function plant(state, z, b, events) {
    var c = BC();
    z.beacon = {
      id: b.id, plantedTick: state.tick,
      nextWaveTick: state.tick + Math.round(c.firstWaveSec * state.hz),
      waves: 0, dawns: 0, lastHitTick: -1, restoredTick: -1
    };
    A.combat.noise.addHeat(state, b.x, b.z, c.plantHeat);
    Zs().setState(state, z, 'contested', 'beacon', events);
    events.push({ type: 'contest_start', key: z.key, buildingId: b.id, x: b.x, z: b.z });
  }

  function damage(state, b, amount, by, events) {
    if (!isLive(state, b) || amount <= 0) return false;
    var before = b.hp;
    b.hp = Math.max(0, Math.round((b.hp - amount) * 100) / 100);
    var z = zoneOf(state, b);
    z.beacon.lastHitTick = state.tick;
    events.push({ type: 'beacon_hit', buildingId: b.id, key: z.key, hp: b.hp, maxHp: b.maxHp, by: by || null });
    var low = BC().lowAt * b.maxHp;
    if (before > low && b.hp <= low && b.hp > 0) events.push({ type: 'beacon_low', buildingId: b.id, key: z.key, hp: b.hp });
    return true;
  }

  function destroy(state, z, b, events) {
    var c = ZN();
    state.world.buildings = state.world.buildings.filter(function (x) { return x.id !== b.id; });
    z.beacon = null;
    if (z.infestation < c.revertFloor) z.infestation = c.revertFloor;
    events.push({ type: 'beacon_destroyed', buildingId: b.id, key: z.key, x: b.x, z: b.z });
    Zs().setState(state, z, 'infested', 'beacon_destroyed', events);
  }

  function attended(state, b) {
    var ps = A.session.players.list(state);
    var r = BC().attendDist;
    for (var i = 0; i < ps.length; i++) {
      if (!(ps[i].hp > 0)) continue;
      var dx = ps[i].x - b.x, dz = ps[i].z - b.z;
      if (dx * dx + dz * dz <= r * r) return true;
    }
    return false;
  }

  function wave(state, z, b, events) {
    var c = BC();
    var night = state.clock.phase === 'night';
    var n = c.swarmPerWave + (night ? c.nightExtra : 0) + Math.floor(A.combat.noise.heatAt(state, b.x, b.z) / c.heatPerExtraSwarm);
    var idx = z.beacon.waves++;
    z.beacon.nextWaveTick = state.tick + Math.round(c.waveEverySec * state.hz);
    A.combat.noise.addHeat(state, b.x, b.z, c.waveHeat);
    if (attended(state, b)) {
      var spawned = A.combat.swarm.spawnBeaconWave(state, b, idx, n, night, events);
      events.push({ type: 'beacon_wave', buildingId: b.id, key: z.key, wave: idx, count: spawned, night: night, attended: true });
      return;
    }
    var dmg = n * c.unattendedDmgPerUnit;
    events.push({ type: 'beacon_wave', buildingId: b.id, key: z.key, wave: idx, count: n, night: night, attended: false, dmg: dmg });
    damage(state, b, dmg, 'unattended', events);
  }

  function onDawn(state, events) {
    var zc = ZN();
    var minHold = Math.round(BC().minHoldSec * state.hz);
    var keys = Object.keys(state.zones.byKey);
    for (var i = 0; i < keys.length; i++) {
      var z = state.zones.byKey[keys[i]];
      if (!z.beacon) continue;
      if (z.state === 'contested') {
        var b = A.world.build.byId(state, z.beacon.id);
        if (!isLive(state, b) || state.tick - z.beacon.plantedTick < minHold) continue;
        z.beacon.dawns++;
        if (z.infestation <= zc.restoreAt) {
          if (A.world.hive && A.world.hive.requiresClear(z)) {
            events.push({ type: 'contest_hold', key: z.key, infestation: z.infestation, need: zc.restoreAt, hive: true });
          } else {
            z.beacon.restoredTick = state.tick;
            Zs().setState(state, z, 'restored', 'held_until_dawn', events);
            events.push({ type: 'zone_restored', key: z.key, buildingId: b.id, infestation: z.infestation });
          }
        } else {
          events.push({ type: 'contest_hold', key: z.key, infestation: z.infestation, need: zc.restoreAt });
        }
      } else if (z.state === 'restored' && z.beacon.restoredTick >= 0 && state.tick - z.beacon.restoredTick >= minHold &&
                 z.infestation <= zc.thrivingAt) {
        Zs().setState(state, z, 'thriving', 'held_until_dawn', events);
      }
    }
  }

  function step(state, dt, prior, events) {
    var i;
    for (i = 0; i < prior.length; i++) if (prior[i].type === 'dawn') onDawn(state, events);
    var keys = Object.keys(state.zones.byKey);
    for (i = 0; i < keys.length; i++) {
      var z = state.zones.byKey[keys[i]];
      if (!z.beacon || z.state !== 'contested') continue;
      var b = A.world.build.byId(state, z.beacon.id);
      if (!b || !(b.hp > 0)) {
        if (b) destroy(state, z, b, events);
        else { z.beacon = null; Zs().setState(state, z, 'infested', 'beacon_destroyed', events); }
        continue;
      }
      if (state.tick >= z.beacon.nextWaveTick) wave(state, z, b, events);
      if (!(b.hp > 0)) destroy(state, z, b, events);
    }
  }

  A.world.beacon = {
    isLive: isLive,
    plant: plant,
    damage: damage,
    destroy: destroy,
    attended: attended,
    onDawn: onDawn,
    step: step
  };
})(globalThis);
