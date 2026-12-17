/* ANTIDOTE engine: day/night clock. Integer tick math so long sessions never drift. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  function create(opts) {
    var o = opts || {};
    var D = A.dataApi;
    var hz = o.hz || D.bal('session.hz', 60);
    var dayLengthSec = o.dayLengthSec || D.bal('clock.dayLengthSec');
    var dayTicks = Math.round(dayLengthSec * hz);
    var clock = {
      tick: 0,
      hz: hz,
      dayLengthSec: dayLengthSec,
      dayTicks: dayTicks,
      startTick: Math.round((o.startFrac != null ? o.startFrac : D.bal('clock.startFrac')) * dayTicks),
      dawnTick: Math.round((o.dawnFrac != null ? o.dawnFrac : D.bal('clock.dawnFrac')) * dayTicks),
      duskTick: Math.round((o.duskFrac != null ? o.duskFrac : D.bal('clock.duskFrac')) * dayTicks),
      day: 1,
      phase: 'day'
    };
    refresh(clock);
    return clock;
  }

  function absTick(clock) { return clock.startTick + clock.tick; }

  function refresh(clock) {
    var t = absTick(clock);
    var inDay = t % clock.dayTicks;
    clock.day = Math.floor(t / clock.dayTicks) + 1;
    clock.phase = (inDay >= clock.dawnTick && inDay < clock.duskTick) ? 'day' : 'night';
  }

  function timeOfDay(clock) { return (absTick(clock) % clock.dayTicks) / clock.dayTicks; }

  function timeSec(clock) { return clock.tick / clock.hz; }

  // Advances n ticks; returns [{type:'dawn'|'dusk', day}] in order of occurrence.
  function stepTicks(clock, n) {
    var events = [];
    for (var i = 0; i < n; i++) {
      var prev = clock.phase;
      clock.tick++;
      refresh(clock);
      if (clock.phase !== prev) {
        events.push({ type: clock.phase === 'day' ? 'dawn' : 'dusk', day: clock.day, tick: clock.tick });
      }
    }
    return events;
  }

  A.clock = { create: create, stepTicks: stepTicks, timeOfDay: timeOfDay, timeSec: timeSec };
})(globalThis);
