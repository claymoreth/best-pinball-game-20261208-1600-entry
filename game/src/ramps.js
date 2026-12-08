// LUMEN DEEP — ramp splines and the ball-on-ramp ride.
// Pure 2D maths (no three.js): Node can import this for the headless test.
// A ramp is a raised lane the ball locks onto: while riding, normal physics
// is suspended, the ball follows the spline, and at the exit it is released
// with the spline's tangent velocity. Too slow at the mouth = rolls back
// out (the entry check in tryEnterRamp refuses it).

import { RAMP_MOUTHS } from './table.js';

// Spline control points in table units (x, y). The tube climbs as it goes:
// height is a render concern (ramps.js reports t; render.js lifts the ball).
export const RAMP_SPLINES = {
  'ramp-current': {
    name: 'CURRENT',
    points: [
      [26, 116], [16, 88], [14, 58], [20, 34], [38, 22], [56, 26],
    ],
  },
  'ramp-trench': {
    name: 'TRENCH',
    points: [
      [74, 116], [84, 88], [86, 58], [80, 34], [62, 22], [44, 26],
    ],
  },
};

// Catmull-Rom sample of a point list. t in [0, 1] walks the whole spline.
// Returns { x, y, tx, ty } — position plus a unit tangent.
export function sampleSpline(points, t) {
  const n = points.length;
  if (n < 2) return { x: points[0][0], y: points[0][1], tx: 1, ty: 0 };
  const clamped = Math.max(0, Math.min(1, t));
  const segFloat = clamped * (n - 1);
  const seg = Math.min(Math.floor(segFloat), n - 2);
  const u = segFloat - seg;
  const p0 = points[Math.max(0, seg - 1)];
  const p1 = points[seg];
  const p2 = points[seg + 1];
  const p3 = points[Math.min(n - 1, seg + 2)];
  const u2 = u * u;
  const u3 = u2 * u;
  const x =
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * u +
      (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * u2 +
      (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * u3);
  const y =
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * u +
      (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * u2 +
      (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * u3);
  // Tangent by a central difference (a forward difference degenerates
  // to zero at the spline's end, which would release the ball with no
  // velocity at all).
  const ahead = samplePointOnly(points, Math.min(1, clamped + 0.01));
  const behind = samplePointOnly(points, Math.max(0, clamped - 0.01));
  let tx = ahead.x - behind.x;
  let ty = ahead.y - behind.y;
  const len = Math.hypot(tx, ty) || 1;
  tx /= len;
  ty /= len;
  return { x, y, tx, ty };
}

function samplePointOnly(points, t) {
  const n = points.length;
  const clamped = Math.max(0, Math.min(1, t));
  const segFloat = clamped * (n - 1);
  const seg = Math.min(Math.floor(segFloat), n - 2);
  const u = segFloat - seg;
  const p0 = points[Math.max(0, seg - 1)];
  const p1 = points[seg];
  const p2 = points[seg + 1];
  const p3 = points[Math.min(n - 1, seg + 2)];
  const u2 = u * u;
  const u3 = u2 * u;
  return {
    x:
      0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * u +
        (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * u2 +
        (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * u3),
    y:
      0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * u +
        (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * u2 +
        (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * u3),
  };
}

// Height of a ball riding a ramp, in table units: the ball sits ON TOP of
// the tube (tube centre 0.25 + sin(t*pi)*1.45 world, radius 0.26, plus the
// ball radius), eased in over the first 12% of the ride and back down over
// the last 12%, so it glides on and off instead of popping.
export function rampHeight(t) {
  const s = (a, b, x) => {
    const u = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return u * u * (3 - 2 * u);
  };
  const onTube = (0.51 + Math.sin(t * Math.PI) * 1.45) / 0.09;
  const f = s(0, 0.12, t) * (1 - s(0.88, 1, t));
  return onTube * f;
}
export function splineLength(points, samples = 64) {
  let len = 0;
  let prev = samplePointOnly(points, 0);
  for (let i = 1; i <= samples; i++) {
    const p = samplePointOnly(points, i / samples);
    len += Math.hypot(p.x - prev.x, p.y - prev.y);
    prev = p;
  }
  return len;
}

// The spline parameter t whose sample is closest to (x, y): the ride
// starts where the ball actually is, not at the spline's first point.
export function closestSplineT(points, x, y, samples = 48) {
  let bestT = 0;
  let bestD = Infinity;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const p = samplePointOnly(points, t);
    const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
    if (d < bestD) {
      bestD = d;
      bestT = t;
    }
  }
  return bestT;
}

// Try to lock a ball onto a ramp: it must be inside a mouth, moving up, and
// fast enough. Returns the ramp id entered, or null. The ride remembers the
// ball's entry offset from the spline and decays it over the first 15% of
// the ride, so the ball glides onto the ramp instead of snapping to it.
export function tryEnterRamp(ball) {
  if (ball.onRamp) return null;
  const speed = Math.hypot(ball.vx, ball.vy);
  for (const mouth of RAMP_MOUTHS) {
    const d = Math.hypot(ball.x - mouth.x, ball.y - mouth.y);
    if (d < mouth.r && speed > mouth.minSpeed && ball.vy < -30) {
      const spline = RAMP_SPLINES[mouth.id];
      const t = closestSplineT(spline.points, ball.x, ball.y);
      const p = sampleSpline(spline.points, t);
      ball.onRamp = { rampId: mouth.id, t, speed, ox: ball.x - p.x, oy: ball.y - p.y };
      ball.vx = 0;
      ball.vy = 0;
      return mouth.id;
    }
  }
  return null;
}

// Advance every ball riding a ramp by dt. On exit, release the ball with the
// spline tangent velocity and push a ramp-exit event.
export function stepRamps(balls, dt, events) {
  for (const ball of balls) {
    if (!ball.active || !ball.onRamp) continue;
    const spline = RAMP_SPLINES[ball.onRamp.rampId];
    if (!spline) {
      ball.onRamp = null;
      continue;
    }
    const len = splineLength(spline.points);
    // The ride bleeds a little speed climbing; it never stalls mid-ramp.
    ball.onRamp.speed = Math.max(180, ball.onRamp.speed * (1 - 0.12 * dt));
    ball.onRamp.t += (ball.onRamp.speed * dt) / len;
    if (ball.onRamp.t >= 1) {
      const end = sampleSpline(spline.points, 1);
      const exitSpeed = Math.max(200, ball.onRamp.speed * 0.8);
      ball.x = end.x;
      ball.y = end.y;
      ball.vx = end.tx * exitSpeed;
      ball.vy = end.ty * exitSpeed;
      ball.height = 0;
      const rampId = ball.onRamp.rampId;
      ball.onRamp = null;
      events.push({ type: 'ramp-exit', id: rampId, x: end.x, y: end.y });
    } else {
      const p = sampleSpline(spline.points, ball.onRamp.t);
      // The entry offset decays over the first 15% of the ride, so the
      // ball glides onto the spline instead of snapping to it.
      const decay = Math.max(0, 1 - ball.onRamp.t / 0.15);
      ball.x = p.x + (ball.onRamp.ox || 0) * decay;
      ball.y = p.y + (ball.onRamp.oy || 0) * decay;
      // Height arc: the ball rides on top of the tube (see rampHeight).
      ball.height = rampHeight(ball.onRamp.t);
    }
  }
}
