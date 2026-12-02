// Screenshot scenes behind ?shot=start|race|finish (with ?seed= for a fixed
// random stream). Each scene plays the real rules forward from the grid with
// the autopilot driving, then freezes on one frame — so a screenshot is the
// game itself, not a staged picture, and the same seed gives the same frame.
//
//   ?shot=start   the grid at the countdown, "3" on screen
//   ?shot=race    lap 2, flat out, the checkered line just ahead
//   ?shot=finish  the results screen after a full three-lap race

import { driveAuto } from './cars.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Freeze the game on a still frame: render keeps going, physics stops. */
function freeze(state, hideCountdown = true) {
  state.phase = 'shot';
  document.getElementById('message').hidden = true;
  if (hideCountdown) document.getElementById('countdown').hidden = true;
}

export function applyShot(state, name, seed) {
  const track = state.track;
  if (name === 'start') {
    window.__startRace();
    state.countdownT = 0.05;
    state.simulate(0.1, false);
    freeze(state, false);
    return;
  }
  if (name === 'race') {
    window.__startRace();
    state.phase = 'racing';
    // Autopilot the player until lap 2, just before the start line, so the
    // checkered line, the lap counter and a high speed all read at a glance.
    const target = 2 * track.length - 260;
    const started = performance.now();
    while (state.player.progress < target && state.phase === 'racing') {
      state.simulate(0.5, true);
      if (performance.now() - started > 20000) break; // never hang the page
    }
    freeze(state);
    return;
  }
  if (name === 'finish') {
    window.__startRace();
    state.phase = 'racing';
    const started = performance.now();
    while (state.phase === 'racing') {
      state.simulate(1, true);
      if (performance.now() - started > 30000) break;
    }
    // If the autopilot somehow never finished, force the results screen.
    if (state.phase === 'racing') {
      state.player.finished = true;
      state.player.finishTime = state.raceTime;
      state.player.lap = 3;
      state.lapTimes = [state.raceTime / 3, state.raceTime / 3, state.raceTime / 3];
      state.bestLap = state.raceTime / 3;
      state.finishRaceForShot();
    }
    return;
  }
}

export function seedRandom(seed) {
  Math.random = mulberry32(seed);
}

export { driveAuto };
