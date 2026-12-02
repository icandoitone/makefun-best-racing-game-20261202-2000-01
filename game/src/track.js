// Sunset Bay Circuit: the track itself. A closed Catmull-Rom spline through
// hand-placed control points, sampled into a dense centreline. Every point
// knows its heading and curvature, so the AI can brake for corners and the
// renderer can paint red-white curbs where the road bends hardest.
//
// The circuit: a long start/finish straight along the bay, a tight hairpin
// at the far end, a fast downhill sweeper, and a twisty S-section back home.
// World units are pixels on a 2600 x 1800 map.

export const TRACK_WIDTH = 116;
export const WORLD_W = 2600;
export const WORLD_H = 1800;

// Control points, clockwise from the start/finish straight.
const CONTROL_POINTS = [
  { x: 420, y: 1420 },
  { x: 950, y: 1460 },
  { x: 1520, y: 1420 },
  { x: 2050, y: 1330 },
  { x: 2320, y: 1080 }, // hairpin approach
  { x: 2280, y: 760 },  // hairpin exit
  { x: 1980, y: 600 },  // fast sweeper
  { x: 1520, y: 520 },
  { x: 1120, y: 560 },  // S-curves begin
  { x: 820, y: 420 },
  { x: 520, y: 460 },
  { x: 330, y: 720 },
  { x: 280, y: 1060 },
];

const SAMPLES_PER_SEGMENT = 48;

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
  };
}

/** Build the sampled centreline. Returns { points, count, length, cum }. */
export function buildTrack() {
  const pts = [];
  const n = CONTROL_POINTS.length;
  for (let i = 0; i < n; i++) {
    const p0 = CONTROL_POINTS[(i - 1 + n) % n];
    const p1 = CONTROL_POINTS[i];
    const p2 = CONTROL_POINTS[(i + 1) % n];
    const p3 = CONTROL_POINTS[(i + 2) % n];
    for (let s = 0; s < SAMPLES_PER_SEGMENT; s++) {
      pts.push(catmullRom(p0, p1, p2, p3, s / SAMPLES_PER_SEGMENT));
    }
  }
  const count = pts.length;
  const cum = new Float64Array(count + 1);
  for (let i = 0; i < count; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % count];
    cum[i + 1] = cum[i] + Math.hypot(b.x - a.x, b.y - a.y);
  }
  const length = cum[count];
  // Heading and curvature per sample.
  for (let i = 0; i < count; i++) {
    const a = pts[(i - 1 + count) % count];
    const b = pts[(i + 1) % count];
    pts[i].angle = Math.atan2(b.y - a.y, b.x - a.x);
  }
  for (let i = 0; i < count; i++) {
    const prev = pts[(i - 1 + count) % count].angle;
    const next = pts[(i + 1) % count].angle;
    let d = next - prev;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    const seg = (cum[i + 1] - cum[i]) + (cum[Math.min(i + 1, count)] - cum[Math.max(i - 1, 0)]);
    pts[i].curvature = d / Math.max(seg, 1);
  }
  return { points: pts, count, length, cum };
}

/** Centreline point at arc distance s (wraps around the loop). */
export function sampleAt(track, s) {
  const { points, count, length, cum } = track;
  let d = ((s % length) + length) % length;
  // Binary search the cumulative table.
  let lo = 0;
  let hi = count;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid + 1] < d) lo = mid + 1;
    else hi = mid;
  }
  const i = Math.min(lo, count - 1);
  const segLen = cum[i + 1] - cum[i];
  const t = segLen > 0 ? (d - cum[i]) / segLen : 0;
  const a = points[i];
  const b = points[(i + 1) % count];
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    angle: a.angle,
    curvature: a.curvature,
    index: i,
    dist: d,
  };
}

/**
 * Nearest centreline sample to (x, y), searching a window around hintIndex.
 * Returns { index, dist, nx, ny, dx, dy } where (nx, ny) is the closest
 * centreline point and (dx, dy) the offset from it to the query point.
 */
export function nearestSample(track, x, y, hintIndex) {
  const { points, count } = track;
  const WINDOW = 48;
  let best = -1;
  let bestD2 = Infinity;
  const search = (i) => {
    const p = points[i];
    const dx = x - p.x;
    const dy = y - p.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) { bestD2 = d2; best = i; }
  };
  if (Number.isFinite(hintIndex)) {
    for (let k = -WINDOW; k <= WINDOW; k++) {
      search(((hintIndex + k) % count + count) % count);
    }
    // If the window found nothing close (teleport / reset), scan everything.
    if (bestD2 > TRACK_WIDTH * TRACK_WIDTH * 4) {
      bestD2 = Infinity;
      for (let i = 0; i < count; i++) search(i);
    }
  } else {
    for (let i = 0; i < count; i++) search(i);
  }
  const p = points[best];
  return { index: best, dist: Math.sqrt(bestD2), nx: p.x, ny: p.y, dx: x - p.x, dy: y - p.y };
}

/** Grid slot for a car on the start line: behind the line, offset sideways. */
export function gridSlot(track, row, col) {
  const base = sampleAt(track, -46 - row * 62);
  const nx = -Math.sin(base.angle);
  const ny = Math.cos(base.angle);
  const side = (col === 0 ? -1 : 1) * 26;
  return {
    x: base.x + nx * side,
    y: base.y + ny * side,
    heading: base.angle,
  };
}
