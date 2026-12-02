// Rendering: a pre-baked track layer (grass, asphalt, curbs, start line)
// drawn once to an offscreen canvas, then cars, skid marks and particles
// on top each frame. The camera follows the player without rotating, so the
// circuit's shape stays recognisable at a glance.

import { TRACK_WIDTH, WORLD_W, WORLD_H, sampleAt } from './track.js';
import { CAR_LENGTH, CAR_WIDTH } from './cars.js';

const GRASS_A = '#3d7a33';
const GRASS_B = '#35702d';

export function createRenderer(track) {
  const bg = document.createElement('canvas');
  bg.width = WORLD_W;
  bg.height = WORLD_H;
  const b = bg.getContext('2d');

  // Grass with a mown checker of slightly different greens.
  b.fillStyle = GRASS_A;
  b.fillRect(0, 0, WORLD_W, WORLD_H);
  b.fillStyle = GRASS_B;
  const CELL = 130;
  for (let y = 0; y < WORLD_H / CELL; y++) {
    for (let x = 0; x < WORLD_W / CELL; x++) {
      if ((x + y) % 2 === 0) b.fillRect(x * CELL, y * CELL, CELL, CELL);
    }
  }
  // A few decorative trees away from the road.
  const treeSpots = [
    [180, 300], [700, 900], [1200, 1300], [1900, 1150], [2400, 500],
    [150, 900], [1000, 200], [2150, 300], [600, 1250], [1750, 900],
    [2450, 1400], [950, 1050], [1350, 850], [450, 150], [2050, 1550],
  ];
  for (const [tx, ty] of treeSpots) {
    b.fillStyle = '#2c5c26';
    b.beginPath(); b.arc(tx, ty, 26, 0, Math.PI * 2); b.fill();
    b.fillStyle = '#3f8a35';
    b.beginPath(); b.arc(tx - 6, ty - 6, 18, 0, Math.PI * 2); b.fill();
  }
  // The bay: a blue strip along the bottom edge, outside the track.
  b.fillStyle = '#2e6f9e';
  b.fillRect(0, 1620, WORLD_W, 180);
  b.fillStyle = '#3a86b8';
  for (let x = 0; x < WORLD_W; x += 90) {
    b.fillRect(x + 20, 1660, 46, 5);
    b.fillRect(x + 55, 1710, 30, 4);
  }
  b.fillStyle = '#d9c58a';
  b.fillRect(0, 1600, WORLD_W, 20);

  const pts = track.points;
  const path = (ctx, offset) => {
    ctx.beginPath();
    for (let i = 0; i <= pts.length; i++) {
      const p = pts[i % pts.length];
      const nx = -Math.sin(p.angle) * offset;
      const ny = Math.cos(p.angle) * offset;
      if (i === 0) ctx.moveTo(p.x + nx, p.y + ny);
      else ctx.lineTo(p.x + nx, p.y + ny);
    }
    ctx.closePath();
  };

  // Asphalt: wide dark base, then the road surface.
  b.lineJoin = 'round';
  b.lineCap = 'round';
  b.strokeStyle = '#5a5a60';
  b.lineWidth = TRACK_WIDTH + 16;
  b.beginPath();
  pts.forEach((p, i) => { if (i === 0) b.moveTo(p.x, p.y); else b.lineTo(p.x, p.y); });
  b.closePath();
  b.stroke();
  b.strokeStyle = '#3a3a40';
  b.lineWidth = TRACK_WIDTH;
  b.stroke();
  // Centre dashed line.
  b.strokeStyle = 'rgba(240, 240, 220, 0.55)';
  b.lineWidth = 4;
  b.setLineDash([26, 30]);
  b.stroke();
  b.setLineDash([]);

  // Red-white curbs where the road bends hardest.
  for (let i = 0; i < pts.length; i += 2) {
    const p = pts[i];
    if (Math.abs(p.curvature) < 0.0011) continue;
    const nx = -Math.sin(p.angle);
    const ny = Math.cos(p.angle);
    const side = p.curvature > 0 ? 1 : -1;
    const cx = p.x + nx * side * (TRACK_WIDTH / 2 + 4);
    const cy = p.y + ny * side * (TRACK_WIDTH / 2 + 4);
    b.fillStyle = (Math.floor(i / 4) % 2 === 0) ? '#d23b2e' : '#f2ede0';
    b.save();
    b.translate(cx, cy);
    b.rotate(p.angle);
    b.fillRect(-7, -7, 14, 14);
    b.restore();
  }

  // Edge lines.
  b.strokeStyle = 'rgba(255,255,255,0.85)';
  b.lineWidth = 3;
  for (const off of [-TRACK_WIDTH / 2 + 4, TRACK_WIDTH / 2 - 4]) {
    path(b, off);
    b.stroke();
  }

  // Start/finish line: a checkered band across the road at sample 0.
  const s0 = sampleAt(track, 0);
  b.save();
  b.translate(s0.x, s0.y);
  b.rotate(s0.angle + Math.PI / 2);
  const half = TRACK_WIDTH / 2;
  const sq = 11;
  for (let r = -half; r < half; r += sq) {
    for (let c = -8; c < 8; c += sq) {
      const on = (Math.floor(r / sq) + Math.floor(c / sq)) % 2 === 0;
      b.fillStyle = on ? '#111111' : '#f5f2e8';
      b.fillRect(c, r, sq, sq);
    }
  }
  b.restore();

  return { bg, drawWorld, drawMinimap, drawCar };
}

function drawWorld(ctx, state, camera, marks, particles) {
  const { track } = state;
  ctx.drawImage(state.renderer.bg, camera.x, camera.y, camera.w, camera.h,
    0, 0, ctx.canvas.width, ctx.canvas.height);

  // Skid marks, fading.
  ctx.lineCap = 'round';
  for (const m of marks) {
    ctx.strokeStyle = `rgba(20, 20, 22, ${m.alpha * 0.5})`;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo((m.x1 - camera.x) * camera.scale, (m.y1 - camera.y) * camera.scale);
    ctx.lineTo((m.x2 - camera.x) * camera.scale, (m.y2 - camera.y) * camera.scale);
    ctx.stroke();
  }

  // Cars, furthest first so the player draws on top when bunched.
  const sorted = [...state.cars].sort((a, b) => b.progress - a.progress);
  for (const car of sorted) drawCar(ctx, car, camera, car === state.player);

  // Dust / scrape particles.
  for (const p of particles) {
    ctx.fillStyle = `rgba(214, 200, 160, ${p.alpha})`;
    ctx.beginPath();
    ctx.arc((p.x - camera.x) * camera.scale, (p.y - camera.y) * camera.scale, p.r * camera.scale, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawCar(ctx, car, camera, isPlayer) {
  const scale = camera.scale;
  const x = (car.x - camera.x) * scale;
  const y = (car.y - camera.y) * scale;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(car.heading);
  const L = CAR_LENGTH * scale;
  const W = CAR_WIDTH * scale;
  const def = car.def;

  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(2, 3, L * 0.52, W * 0.55, 0, 0, Math.PI * 2);
  ctx.fill();

  // Wheels.
  ctx.fillStyle = '#141414';
  const ww = 7 * scale;
  const wl = 9 * scale;
  for (const [wx, wy] of [[-L * 0.32, -W / 2], [-L * 0.32, W / 2], [L * 0.32, -W / 2], [L * 0.32, W / 2]]) {
    ctx.fillRect(wx - wl / 2, wy - ww / 2, wl, ww);
  }

  // Body, by silhouette.
  ctx.fillStyle = def.color;
  ctx.strokeStyle = def.dark;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  if (def.shape === 'openwheel') {
    // Long nose, wide rear wing, slim middle.
    ctx.moveTo(L * 0.5, 0);
    ctx.lineTo(L * 0.34, -W * 0.22);
    ctx.lineTo(-L * 0.28, -W * 0.32);
    ctx.lineTo(-L * 0.48, -W * 0.42);
    ctx.lineTo(-L * 0.5, W * 0.42);
    ctx.lineTo(-L * 0.28, W * 0.32);
    ctx.lineTo(L * 0.34, W * 0.22);
    ctx.closePath();
  } else if (def.shape === 'hatch') {
    ctx.moveTo(L * 0.42, -W * 0.3);
    ctx.quadraticCurveTo(L * 0.5, 0, L * 0.42, W * 0.3);
    ctx.lineTo(-L * 0.4, W * 0.42);
    ctx.quadraticCurveTo(-L * 0.5, 0, -L * 0.4, -W * 0.42);
    ctx.closePath();
  } else if (def.shape === 'proto') {
    ctx.moveTo(L * 0.5, 0);
    ctx.quadraticCurveTo(L * 0.3, -W * 0.48, -L * 0.1, -W * 0.46);
    ctx.lineTo(-L * 0.48, -W * 0.4);
    ctx.lineTo(-L * 0.48, W * 0.4);
    ctx.lineTo(-L * 0.1, W * 0.46);
    ctx.quadraticCurveTo(L * 0.3, W * 0.48, L * 0.5, 0);
    ctx.closePath();
  } else {
    // GT / touring: rounded rectangle with a tapered nose.
    ctx.moveTo(L * 0.5, -W * 0.28);
    ctx.lineTo(L * 0.28, -W * 0.46);
    ctx.lineTo(-L * 0.44, -W * 0.46);
    ctx.lineTo(-L * 0.5, -W * 0.3);
    ctx.lineTo(-L * 0.5, W * 0.3);
    ctx.lineTo(-L * 0.44, W * 0.46);
    ctx.lineTo(L * 0.28, W * 0.46);
    ctx.lineTo(L * 0.5, W * 0.28);
    ctx.closePath();
  }
  ctx.fill();
  ctx.stroke();

  // Cockpit / windshield.
  ctx.fillStyle = 'rgba(20, 28, 34, 0.9)';
  ctx.beginPath();
  ctx.ellipse(-L * 0.02, 0, L * 0.16, W * 0.26, 0, 0, Math.PI * 2);
  ctx.fill();
  // Nose stripe for the player.
  if (isPlayer) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(L * 0.18, -W * 0.1, L * 0.28, W * 0.2);
  }
  // Rear wing.
  ctx.fillStyle = def.dark;
  ctx.fillRect(-L * 0.52, -W * 0.5, 4 * scale, W);
  ctx.restore();

  // Name tag above the car.
  ctx.font = `800 ${12 * scale}px "Trebuchet MS", sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(0,0,0,0.65)';
  ctx.fillText(def.name, x + 1, y - (W / 2 + 12 * scale) + 1);
  ctx.fillStyle = isPlayer ? '#ffffff' : '#ffe9b0';
  ctx.fillText(def.name, x, y - (W / 2 + 12 * scale));
  // Player marker arrow.
  if (isPlayer) {
    ctx.fillStyle = '#ffb02e';
    ctx.beginPath();
    ctx.moveTo(x, y - (W / 2 + 26 * scale));
    ctx.lineTo(x - 7 * scale, y - (W / 2 + 16 * scale));
    ctx.lineTo(x + 7 * scale, y - (W / 2 + 16 * scale));
    ctx.closePath();
    ctx.fill();
  }
}

function drawMinimap(canvas, track, cars, player) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  const sx = w / (WORLD_W + 120);
  const sy = h / (WORLD_H + 120);
  const s = Math.min(sx, sy);
  const ox = (w - WORLD_W * s) / 2;
  const oy = (h - WORLD_H * s) / 2;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#8a8a92';
  ctx.lineWidth = 7;
  ctx.beginPath();
  track.points.forEach((p, i) => {
    const x = ox + p.x * s;
    const y = oy + p.y * s;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.stroke();
  ctx.strokeStyle = '#e8e8e0';
  ctx.lineWidth = 2;
  ctx.stroke();
  // Start line tick.
  const s0 = sampleAt(track, 0);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(ox + s0.x * s - 5, oy + s0.y * s);
  ctx.lineTo(ox + s0.x * s + 5, oy + s0.y * s);
  ctx.stroke();
  // Car dots.
  for (const car of cars) {
    ctx.fillStyle = car.def.color;
    ctx.beginPath();
    ctx.arc(ox + car.x * s, oy + car.y * s, car === player ? 5 : 3.5, 0, Math.PI * 2);
    ctx.fill();
    if (car === player) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }
}
