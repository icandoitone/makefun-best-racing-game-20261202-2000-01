// Game: the state machine (menu -> countdown -> racing -> paused -> finished),
// lap timing, positions, HUD updates and the main loop. The player and the
// five AI cars all race the same circuit for three laps.

import { buildTrack, gridSlot, sampleAt } from './track.js';
import { CAR_DEFS, createCar, stepCar, collideCars, driveAI, driveAuto } from './cars.js';
import { createRenderer } from './render.js';
import { createAudio } from './audio.js';

export const TOTAL_LAPS = 3;
export const KMH_PER_PX = 0.55;

const $ = (id) => document.getElementById(id);

export function formatTime(t) {
  if (t == null || !Number.isFinite(t)) return '--:--.--';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
}

function ordinal(n) {
  if (n === 1) return '1st';
  if (n === 2) return '2nd';
  if (n === 3) return '3rd';
  return `${n}th`;
}

export function createGame(input) {
  const canvas = $('game');
  const ctx = canvas.getContext('2d');
  const track = buildTrack();
  const renderer = createRenderer(track);
  const audio = createAudio();
  const minimap = $('minimap');

  const state = {
    phase: 'menu', // menu | countdown | racing | paused | finished
    track,
    renderer,
    cars: [],
    player: null,
    marks: [],
    particles: [],
    raceTime: 0,
    countdownT: 0,
    lastCount: 4,
    lapTimes: [],
    lapStart: 0,
    bestLap: null,
    lastLapSeen: 0,
    finishOrder: [],
    chosenCar: 0,
    camera: { x: 0, y: 0, w: 1280, h: 720, scale: 1 },
    time: 0,
    pausedFrom: null,
  };

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(window.innerWidth * dpr);
    canvas.height = Math.floor(window.innerHeight * dpr);
    state.camera.scale = Math.max(0.62, Math.min(1.05, canvas.width / 1500));
  }
  window.addEventListener('resize', resize);
  resize();

  function placeCarsOnGrid() {
    state.cars = [];
    state.marks = [];
    state.particles = [];
    state.finishOrder = [];
    state.lapTimes = [];
    state.bestLap = null;
    state.raceTime = 0;
    state.lastLapSeen = 0;
    const defs = [...CAR_DEFS];
    const playerDef = defs.splice(state.chosenCar, 1)[0];
    const order = [playerDef, ...defs];
    order.forEach((def, i) => {
      const row = Math.floor(i / 2);
      const col = i % 2;
      const slot = gridSlot(track, row, col);
      const car = createCar(def, slot.x, slot.y, slot.heading);
      car.sampleIndex = 0;
      car.progress = -46 - row * 62;
      state.cars.push(car);
      if (def === playerDef) state.player = car;
    });
  }

  function startRace() {
    audio.unlock();
    placeCarsOnGrid();
    state.phase = 'countdown';
    state.countdownT = 0;
    state.lastCount = 4;
    state.lapStart = 0;
    $('menu').hidden = true;
    $('results').hidden = true;
    $('hud').hidden = false;
    $('countdown').hidden = false;
    $('message').hidden = true;
    updateHud();
  }

  function positionOf(car) {
    const sorted = [...state.cars].sort((a, b) => b.progress - a.progress);
    return sorted.indexOf(car) + 1;
  }

  function finishRace() {
    state.phase = 'finished';
    audio.engineOff();
    audio.fanfare();
    // Any AI still racing gets a projected finish time.
    const results = state.cars.map((car) => {
      let t = car.finishTime;
      let projected = false;
      if (t == null) {
        const remaining = TOTAL_LAPS * track.length - car.progress;
        t = state.raceTime + Math.max(0, remaining) / Math.max(car.speed, 120);
        projected = true;
      }
      return { car, time: t, projected };
    }).sort((a, b) => a.time - b.time);
    const playerPos = results.findIndex((r) => r.car === state.player) + 1;
    $('results-title').textContent = playerPos === 1 ? 'YOU WIN!' : 'RACE COMPLETE';
    $('results-sub').textContent = `You finished ${ordinal(playerPos)} of ${state.cars.length} at Sunset Bay in ${formatTime(state.player.finishTime)}.`;
    $('results-table').innerHTML = results.map((r, i) => {
      const me = r.car === state.player ? ' class="me"' : '';
      return `<tr${me}><td class="pos">${ordinal(i + 1)}</td><td>${r.car.def.name}${me ? ' (YOU)' : ''}</td><td class="time">${formatTime(r.time)}${r.projected ? ' ~' : ''}</td></tr>`;
    }).join('');
    $('results-best').textContent = state.bestLap != null
      ? `Your best lap: ${formatTime(state.bestLap)} — press R to race again.`
      : 'Press R to race again.';
    $('results').hidden = false;
    $('countdown').hidden = true;
    updateHud();
    $('status').textContent = `Race complete. You finished ${ordinal(playerPos)}. Best lap ${formatTime(state.bestLap)}.`;
  }

  function updateHud() {
    const p = state.player;
    if (!p) return;
    $('position').textContent = ordinal(positionOf(p));
    $('lap').textContent = `LAP ${Math.min(Math.max(p.lap, 0) + 1, TOTAL_LAPS)}/${TOTAL_LAPS}`;
    $('race-time').textContent = formatTime(state.raceTime);
    $('speed').textContent = String(Math.round(Math.abs(p.speed) * KMH_PER_PX));
    $('lap-times').innerHTML = state.lapTimes.map((t, i) =>
      `<div class="${t === state.bestLap ? 'best' : ''}">Lap ${i + 1} &mdash; ${formatTime(t)}</div>`).join('')
      || '<div>Lap 1 in progress&hellip;</div>';
    $('best-lap').textContent = state.bestLap != null ? `BEST ${formatTime(state.bestLap)}` : '';
  }

  function updateCamera() {
    const p = state.player;
    const scale = state.camera.scale;
    const vw = canvas.width / scale;
    const vh = canvas.height / scale;
    let cx = p.x - vw / 2;
    let cy = p.y - vh / 2;
    // Keep the view inside the world so no black strip ever shows.
    cx = Math.max(0, Math.min(Math.max(0, 2600 - vw), cx));
    cy = Math.max(0, Math.min(Math.max(0, 1800 - vh), cy));
    // Ease toward the target so the view glides instead of snapping.
    state.camera.x += (cx - state.camera.x) * 0.18;
    state.camera.y += (cy - state.camera.y) * 0.18;
    state.camera.w = vw;
    state.camera.h = vh;
  }

  function step(dt) {
    state.time += dt;
    if (state.phase === 'countdown') {
      state.countdownT += dt;
      const n = 3 - Math.floor(state.countdownT);
      const label = n > 0 ? String(n) : 'GO!';
      const el = $('countdown');
      if (el.textContent !== label) {
        el.textContent = label;
        el.classList.toggle('go', n <= 0);
        audio.countBeep(n <= 0);
      }
      if (state.countdownT >= 3.6) {
        state.phase = 'racing';
        el.hidden = true;
        state.lapStart = 0;
      }
      // Cars sit on the grid, engines idling.
      audio.engine(0.02, 0.1, false);
      return;
    }
    if (state.phase !== 'racing') return;

    state.raceTime += dt;
    const player = state.player;

    // Player drive.
    const drive = {
      up: input.held.up ? 1 : 0,
      down: input.held.down ? 1 : 0,
      left: input.held.left ? 1 : 0,
      right: input.held.right ? 1 : 0,
    };
    stepCar(player, drive, dt, track, state.marks);
    for (const car of state.cars) {
      if (car === player) continue;
      if (car.finished) continue;
      stepCar(car, driveAI(car, dt, track, player.progress, state.time), dt, track, state.marks);
    }
    collideCars(state.cars);

    // Lap bookkeeping for the player.
    if (player.lap > state.lastLapSeen) {
      const t = state.raceTime - state.lapStart;
      state.lapTimes.push(t);
      if (state.bestLap == null || t < state.bestLap) state.bestLap = t;
      state.lapStart = state.raceTime;
      state.lastLapSeen = player.lap;
      audio.lapBeep();
      const msg = $('message');
      if (player.lap >= TOTAL_LAPS) {
        player.finished = true;
        player.finishTime = state.raceTime;
        finishRace();
        return;
      }
      msg.textContent = player.lap === TOTAL_LAPS - 1 ? 'FINAL LAP!' : `LAP ${player.lap + 1}`;
      msg.hidden = false;
      setTimeout(() => { msg.hidden = true; }, 1800);
    }
    // AI finishers.
    for (const car of state.cars) {
      if (car !== player && !car.finished && car.lap >= TOTAL_LAPS) {
        car.finished = true;
        car.finishTime = state.raceTime;
      }
    }

    // Scrape feedback: dust puffs and a sound when grinding the wall.
    for (const car of state.cars) {
      if (car.scraping && state.time - car.lastScrapeAt > 0.12) {
        car.lastScrapeAt = state.time;
        state.particles.push({ x: car.x, y: car.y, r: 5 + Math.random() * 5, alpha: 0.7 });
        if (car === player) audio.scrape();
      }
    }
    for (const p of state.particles) { p.alpha -= dt * 1.4; p.r += dt * 14; }
    state.particles = state.particles.filter((p) => p.alpha > 0);
    for (const m of state.marks) m.alpha -= dt * 0.05;
    state.marks = state.marks.filter((m) => m.alpha > 0.05);

    audio.engine(
      Math.min(Math.abs(player.speed) / 430, 1),
      input.held.up ? 1 : 0,
      player.drifting,
    );
    updateHud();
  }

  function render() {
    const cam = state.camera;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0c1a12';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    // drawWorld works in device pixels (it multiplies by camera.scale itself).
    renderer.drawWorld(ctx, state, cam, state.marks, state.particles);
    if (state.phase === 'racing' || state.phase === 'countdown' || state.phase === 'paused' || state.phase === 'shot' || state.phase === 'finished') {
      renderer.drawMinimap(minimap, track, state.cars, state.player);
    }
  }

  // Deterministic fast-forward for screenshot scenes: run fixed physics steps
  // with the autopilot driving the player, then stop. Exposed on the state.
  state.simulate = (seconds, autopilot) => {
    const h = 1 / 120;
    const steps = Math.max(0, Math.round(seconds / h));
    for (let i = 0; i < steps; i++) {
      if (state.phase === 'finished') break;
      if (autopilot) {
        const d = driveAuto(state.player, h, track, state.time);
        input.held.up = !!d.up;
        input.held.down = !!d.down;
        input.held.left = !!d.left;
        input.held.right = !!d.right;
      }
      step(h);
    }
    input.held.up = input.held.down = input.held.left = input.held.right = false;
  };
  state.finishRaceForShot = () => finishRace();

  let last = performance.now();
  let acc = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    let dt = (now - last) / 1000;
    last = now;
    if (dt > 0.1) dt = 0.1;
    if (state.phase === 'racing' || state.phase === 'countdown') {
      // Fixed-step physics so the race plays the same at any frame rate.
      acc += dt;
      const h = 1 / 120;
      let guard = 0;
      while (acc >= h && guard < 24) {
        step(h);
        acc -= h;
        guard++;
      }
    }
    if (state.phase !== 'menu') updateCamera();
    render();
    input.endFrame();
  }

  // --- menu wiring ---
  const pick = $('car-pick');
  CAR_DEFS.forEach((def, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'car-swatch' + (i === 0 ? ' selected' : '');
    b.style.background = def.color;
    b.innerHTML = `<span>${def.name}</span>`;
    b.title = `${def.name} — ${def.shape}`;
    b.addEventListener('click', () => {
      state.chosenCar = i;
      pick.querySelectorAll('.car-swatch').forEach((el, j) => el.classList.toggle('selected', j === i));
      audio.unlock();
    });
    pick.appendChild(b);
  });
  $('start-btn').addEventListener('click', startRace);
  $('again-btn').addEventListener('click', startRace);
  $('mute-btn').addEventListener('click', () => {
    audio.unlock();
    $('mute-btn').textContent = audio.toggleMute() ? 'SOUND OFF' : 'SOUND ON';
  });
  $('pause-btn').addEventListener('click', togglePause);
  input.onKeyDown = (code) => {
    audio.unlock();
    if (code === 'Enter' && (state.phase === 'menu' || state.phase === 'finished')) startRace();
    else if (code === 'KeyR' && state.phase !== 'menu') startRace();
    else if (code === 'KeyP' || code === 'Escape') togglePause();
    else if (code === 'KeyM') $('mute-btn').click();
  };

  function togglePause() {
    if (state.phase === 'racing') {
      state.phase = 'paused';
      state.pausedFrom = 'racing';
      audio.engineOff();
      const msg = $('message');
      msg.textContent = 'PAUSED — press P to resume';
      msg.hidden = false;
    } else if (state.phase === 'paused') {
      state.phase = 'racing';
      $('message').hidden = true;
    }
  }

  // Expose a little for debugging and for the screenshot scenes.
  window.__game = state;
  window.__startRace = startRace;

  placeCarsOnGrid();
  updateCamera();
  requestAnimationFrame(frame);
  return state;
}
