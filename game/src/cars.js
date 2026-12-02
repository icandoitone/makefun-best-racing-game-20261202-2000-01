// Cars: arcade physics shared by the player and the AI, plus the AI driver.
// A car has a heading and a velocity vector. Grip pulls the velocity toward
// the heading; at high speed with hard steering the grip loosens and the car
// drifts, laying skid marks. Off the asphalt the car drags and rattles.
// Track edges are a wall: the car is pushed back inside and loses speed.

import { TRACK_WIDTH, nearestSample, sampleAt } from './track.js';

export const CAR_LENGTH = 34;
export const CAR_WIDTH = 18;

// Six distinct silhouettes: the player is a long-nosed open-wheeler, the
// rivals are a mix of GT coupe, hatchback, touring car and prototype.
export const CAR_DEFS = [
  { name: 'YOU',        color: '#ff7a1a', dark: '#c24e00', shape: 'openwheel', topSpeed: 430, accel: 300, grip: 1.0 },
  { name: 'MARA',      color: '#19c2c2', dark: '#0d7a7a', shape: 'gt',        topSpeed: 424, accel: 292, grip: 0.99 },
  { name: 'JUNO',      color: '#8a5cff', dark: '#5a30c2', shape: 'hatch',     topSpeed: 420, accel: 296, grip: 1.0 },
  { name: 'KIP',       color: '#ffd21f', dark: '#c79a00', shape: 'touring',  topSpeed: 426, accel: 290, grip: 0.98 },
  { name: 'SOL',       color: '#ff4d6d', dark: '#c22a47', shape: 'proto',     topSpeed: 418, accel: 298, grip: 1.0 },
  { name: 'BEX',       color: '#7ee081', dark: '#3f9e46', shape: 'gt',        topSpeed: 422, accel: 294, grip: 0.99 },
];

export function createCar(def, x, y, heading) {
  return {
    def,
    x, y,
    heading,
    vx: 0, vy: 0,
    speed: 0,
    steer: 0,
    throttle: 0,
    brake: false,
    drifting: false,
    offTrack: false,
    scraping: false,
    sampleIndex: 0,
    progress: 0,
    lap: 0,
    finished: false,
    finishTime: null,
    // AI state
    aiOffset: 0,
    aiOffsetTarget: 0,
    aiSkill: 0.94 + Math.random() * 0.06,
    lastScrapeAt: 0,
  };
}

function wrapAngle(a) {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

/** One physics step. `drive` is { up, down, left, right } (0..1). */
export function stepCar(car, drive, dt, track, marks) {
  const def = car.def;
  const speed = Math.hypot(car.vx, car.vy);
  car.speed = speed;

  // --- steering: strong at low speed (so a slow car can still turn out of
  // trouble), calmer flat-out ---
  const steerInput = (drive.right ? 1 : 0) - (drive.left ? 1 : 0);
  const speedFactor = Math.min(0.35 + speed / 160, 1) * (1 - Math.min(speed / def.topSpeed, 1) * 0.35);
  const targetSteer = steerInput * 2.5 * speedFactor;
  car.steer += (targetSteer - car.steer) * Math.min(1, dt * 9);
  const drifting = Math.abs(steerInput) > 0.6 && speed > 250;
  car.drifting = drifting;
  car.heading += car.steer * dt * (speed > 8 ? 1 : 0) * (drive.down && speed < 30 ? -1 : 1);

  // --- longitudinal forces along the heading ---
  const fx = Math.cos(car.heading);
  const fy = Math.sin(car.heading);
  let forwardSpeed = car.vx * fx + car.vy * fy;
  if (drive.up) {
    const a = def.accel * (1 - Math.max(forwardSpeed, 0) / def.topSpeed);
    car.vx += fx * Math.max(a, 0) * dt;
    car.vy += fy * Math.max(a, 0) * dt;
  }
  if (drive.down) {
    if (forwardSpeed > 12) {
      car.vx -= fx * 560 * dt;
      car.vy -= fy * 560 * dt;
    } else {
      // Reverse, capped and sluggish.
      car.vx -= fx * 190 * dt;
      car.vy -= fy * 190 * dt;
      const rs = Math.hypot(car.vx, car.vy);
      if (rs > 130) { car.vx *= 130 / rs; car.vy *= 130 / rs; }
    }
  }
  // Rolling drag + braking drag.
  const drag = 0.35 + (car.offTrack ? 1.7 : 0);
  car.vx -= car.vx * drag * dt * 0.55;
  car.vy -= car.vy * drag * dt * 0.55;

  // --- grip: pull velocity toward the heading, using the speed AFTER the
  // forces above (measuring it before them would eat most of the accel) ---
  forwardSpeed = car.vx * fx + car.vy * fy;
  const gripRate = (car.offTrack ? 2.2 : drifting ? 3.4 : 8.5) * def.grip;
  const k = Math.min(1, gripRate * dt);
  const targetVx = fx * forwardSpeed;
  const targetVy = fy * forwardSpeed;
  car.vx += (targetVx - car.vx) * k;
  car.vy += (targetVy - car.vy) * k;

  car.x += car.vx * dt;
  car.y += car.vy * dt;

  // --- skid marks while drifting or braking hard at speed ---
  if ((drifting || (drive.down && speed > 300)) && marks && speed > 60) {
    const bx = Math.cos(car.heading + Math.PI / 2);
    const by = Math.sin(car.heading + Math.PI / 2);
    for (const side of [-1, 1]) {
      marks.push({
        x1: car.x - fx * 14 + bx * 7 * side,
        y1: car.y - fy * 14 + by * 7 * side,
        x2: car.x - fx * 16 + bx * 7 * side - car.vx * dt,
        y2: car.y - fy * 16 + by * 7 * side - car.vy * dt,
        alpha: 0.55,
      });
    }
    if (marks.length > 500) marks.splice(0, marks.length - 500);
  }

  // --- track edges: nearest centreline point, push back inside ---
  const near = nearestSample(track, car.x, car.y, car.sampleIndex);
  car.sampleIndex = near.index;
  const half = TRACK_WIDTH / 2 - 12;
  car.offTrack = near.dist > TRACK_WIDTH / 2 - 16;
  car.scraping = false;
  if (near.dist > half) {
    const push = near.dist - half;
    const nx = near.dx / near.dist;
    const ny = near.dy / near.dist;
    car.x -= nx * push;
    car.y -= ny * push;
    // Kill most of the outward velocity component, keep the rest: the car
    // scrapes along the wall instead of stalling against it.
    const outward = car.vx * nx + car.vy * ny;
    if (outward > 0) {
      car.vx -= nx * outward * 0.9;
      car.vy -= ny * outward * 0.9;
      car.scraping = true;
    }
  }

  // --- progress along the loop (unwrapped, so laps just count up). The
  // arc distance comes from the cumulative table: sample spacing varies
  // (wide on straights, tight in corners), so index/count * length is wrong.
  const prev = car.progress;
  const s = track.cum[near.index];
  const prevS = ((prev % track.length) + track.length) % track.length;
  let d = s - prevS;
  if (d < -track.length / 2) d += track.length;
  if (d > track.length / 2) d -= track.length;
  car.progress = prev + d;
  car.lap = Math.floor(car.progress / track.length);
  return car;
}

/** Simple circle push-apart so cars cannot drive through each other. */
export function collideCars(cars) {
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const min = 30;
      if (d > 0.01 && d < min) {
        const push = (min - d) / 2;
        const nx = dx / d;
        const ny = dy / d;
        a.x -= nx * push; a.y -= ny * push;
        b.x += nx * push; b.y += ny * push;
        // Exchange a little speed along the impact line.
        const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (rel < 0) {
          const imp = -rel * 0.4;
          a.vx -= nx * imp; a.vy -= ny * imp;
          b.vx += nx * imp; b.vy += ny * imp;
        }
      }
    }
  }
}

/**
 * The AI driver: steer toward a point ahead on the centreline, brake for
 * corners by their curvature, and rubber-band gently toward the player so
 * the field stays close for the whole race without ever catching up by magic.
 */
export function driveAI(car, dt, track, playerProgress, time) {
  const def = car.def;
  // Wandering racing line: drift across the road slowly.
  if (Math.abs(car.aiOffset - car.aiOffsetTarget) < 4) {
    car.aiOffsetTarget = (Math.random() * 2 - 1) * 26;
  }
  car.aiOffset += (car.aiOffsetTarget - car.aiOffset) * Math.min(1, dt * 0.5);

  const speed = Math.hypot(car.vx, car.vy);
  const lookAhead = 60 + speed * 0.55;
  const s = track.cum[car.sampleIndex];
  const target = sampleAt(track, s + lookAhead);
  const nx = -Math.sin(target.angle);
  const ny = Math.cos(target.angle);
  const tx = target.x + nx * car.aiOffset;
  const ty = target.y + ny * car.aiOffset;
  const desired = Math.atan2(ty - car.y, tx - car.x);
  const err = wrapAngle(desired - car.heading);

  // Corner speed: scan the curvature ahead and cap speed by the worst bend.
  // Lateral-accel budget 450 px/s^2: the hairpin (radius ~180 px) is taken
  // near 280 px/s, the sweepers stay flat-out. A 0.92 margin keeps the AI
  // inside the walls instead of kissing them every corner.
  const LAT_ACCEL = 450;
  let maxCurv = 0;
  for (let d = 150; d <= 600; d += 75) {
    const p = sampleAt(track, s + d);
    maxCurv = Math.max(maxCurv, Math.abs(p.curvature));
  }
  let cornerSpeed = def.topSpeed;
  if (maxCurv > 0.0004) cornerSpeed = Math.min(cornerSpeed, Math.sqrt(LAT_ACCEL / maxCurv)) * 0.92;
  // Rubber band: up to +/-6% around the player's progress.
  const gap = playerProgress - car.progress;
  const band = Math.max(-0.06, Math.min(0.06, gap / 9000));
  let targetSpeed = Math.min(def.topSpeed * car.aiSkill, cornerSpeed) * (1 + band);
  if (car.offTrack) targetSpeed *= 0.7;

  const drive = { up: false, down: false, left: false, right: false };
  if (speed < targetSpeed) drive.up = true;
  else if (speed > targetSpeed + 25) drive.down = true;
  if (err > 0.06) drive.right = true;
  else if (err < -0.06) drive.left = true;
  // Stuck against a wall: reverse out briefly.
  if (speed < 25 && car.scraping) {
    drive.up = false;
    drive.down = true;
    drive.left = err > 0;
    drive.right = err <= 0;
  }
  return drive;
}

/** A simple autopilot (used for the attract mode and screenshot scenes). */
export function driveAuto(car, dt, track, time) {
  return driveAI(car, dt, track, car.progress, time);
}
