// LUMEN DEEP — hand-written 2D circle physics on the table plane.
// Pure functions, no DOM, no three.js, no wall clock: given the same table,
// seed and input script, two runs produce the same final state. Node can
// import this file directly for the headless physics test.
//
// Units: table units (see table.js). Fixed step 240 Hz; each step is split
// into substeps so the ball moves at most 1.0 unit per substep — under the
// ball radius, so it cannot tunnel through a wall segment in one move.

import { TABLE, WALLS, BUMPERS, TARGETS, FLIPPERS } from './table.js';

const SUBSTEP_MAX_MOVE = 1.0;
const MAX_SUBSTEPS = 16;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

// Closest point on segment (x1,y1)-(x2,y2) to (px,py); returns {x, y, t}.
function closestOnSegment(px, py, seg) {
  const dx = seg.x2 - seg.x1;
  const dy = seg.y2 - seg.y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? ((px - seg.x1) * dx + (py - seg.y1) * dy) / len2 : 0;
  t = clamp(t, 0, 1);
  return { x: seg.x1 + dx * t, y: seg.y1 + dy * t, t };
}

export function createBall(x, y, vx = 0, vy = 0) {
  return {
    x, y, vx, vy,
    r: TABLE.ballRadius,
    active: true,
    onRamp: null, // { rampId, t, speed } while riding a ramp spline
    touching: new Set(), // wall/bumper/target keys currently in contact
    id: 0,
  };
}

export function createFlipperRuntime(def) {
  return {
    def,
    angle: def.restAngle,
    angularVel: 0,
    pressed: false,
  };
}

// Tip position of a flipper at its current angle.
export function flipperTip(flipper) {
  const { pivotX, pivotY, length } = flipper.def;
  return {
    x: pivotX + length * Math.cos(flipper.angle),
    y: pivotY + length * Math.sin(flipper.angle),
  };
}

// Integrate one flipper toward its target angle. Snaps up fast (the snap is
// the feel), falls back a little slower.
export function stepFlipper(flipper, dt) {
  const { restAngle, activeAngle, upSpeed, downSpeed } = flipper.def;
  const target = flipper.pressed ? activeAngle : restAngle;
  // Signed shortest direction from current angle to target.
  let diff = target - flipper.angle;
  while (diff > Math.PI) diff -= 2 * Math.PI;
  while (diff < -Math.PI) diff += 2 * Math.PI;
  const speed = flipper.pressed ? upSpeed : downSpeed;
  const maxMove = speed * dt;
  const move = clamp(diff, -maxMove, maxMove);
  flipper.angularVel = move / dt;
  flipper.angle += move;
}

// Resolve a ball against one wall segment. Returns 'kick' when a slingshot
// face fires, otherwise null. Mutates the ball.
function collideWall(ball, seg, segIndex, events) {
  const c = closestOnSegment(ball.x, ball.y, seg);
  let nx = ball.x - c.x;
  let ny = ball.y - c.y;
  let d = Math.hypot(nx, ny);
  if (d >= ball.r) return null;
  if (d < 1e-9) {
    // Centre exactly on the segment: fall back to the segment normal.
    nx = -(seg.y2 - seg.y1);
    ny = seg.x2 - seg.x1;
    d = Math.hypot(nx, ny) || 1;
    nx /= d;
    ny /= d;
  } else {
    nx /= d;
    ny /= d;
  }
  // Push out of the wall.
  const depth = ball.r - d;
  ball.x += nx * depth;
  ball.y += ny * depth;
  const vn = ball.vx * nx + ball.vy * ny;
  const rest = seg.rest ?? 0.35;
  if (vn < 0) {
    ball.vx -= (1 + rest) * vn * nx;
    ball.vy -= (1 + rest) * vn * ny;
  }
  const key = `wall:${segIndex}`;
  if (seg.kick && !ball.touching.has(key)) {
    // Slingshot fires once per fresh contact, not every substep.
    ball.vx += seg.kick * nx;
    ball.vy += seg.kick * ny;
    events.push({ type: 'sling', x: c.x, y: c.y });
    ball.touching.add(key);
    return 'kick';
  }
  ball.touching.add(key);
  return null;
}

// Resolve a ball against a circle (bumper or target). Returns the hit object
// on a fresh contact, otherwise null.
function collideCircle(ball, circle, kind, events) {
  const dx = ball.x - circle.x;
  const dy = ball.y - circle.y;
  const d = Math.hypot(dx, dy);
  const minD = ball.r + circle.r;
  if (d >= minD || d < 1e-9) return null;
  const nx = dx / d;
  const ny = dy / d;
  ball.x += nx * (minD - d);
  ball.y += ny * (minD - d);
  const vn = ball.vx * nx + ball.vy * ny;
  const key = `${kind}:${circle.id}`;
  const fresh = !ball.touching.has(key);
  if (kind === 'bumper') {
    if (vn < 0) {
      // Jellyfish kick: send the ball away at the bumper's kick speed,
      // keeping a little of its tangential motion.
      const tx = -ny;
      const ty = nx;
      const vt = ball.vx * tx + ball.vy * ty;
      ball.vx = nx * circle.kick + tx * vt * 0.4;
      ball.vy = ny * circle.kick + ty * vt * 0.4;
    }
    if (fresh) events.push({ type: 'bumper', id: circle.id, x: circle.x, y: circle.y });
  } else {
    // Standup target: a firm bounce, no kick.
    if (vn < 0) {
      ball.vx -= 1.6 * vn * nx;
      ball.vy -= 1.6 * vn * ny;
    }
    if (fresh) events.push({ type: 'target', id: circle.id, x: circle.x, y: circle.y });
  }
  ball.touching.add(key);
  return fresh ? circle : null;
}

// Resolve a ball against a flipper capsule (pivot-to-tip segment + radius).
function collideFlipper(ball, flipper, events) {
  const tip = flipperTip(flipper);
  const seg = {
    x1: flipper.def.pivotX, y1: flipper.def.pivotY,
    x2: tip.x, y2: tip.y,
  };
  const c = closestOnSegment(ball.x, ball.y, seg);
  let nx = ball.x - c.x;
  let ny = ball.y - c.y;
  let d = Math.hypot(nx, ny);
  const minD = ball.r + flipper.def.radius;
  if (d >= minD) return;
  if (d < 1e-9) {
    nx = 0; ny = -1; d = 1;
  } else {
    nx /= d; ny /= d;
  }
  ball.x += nx * (minD - d);
  ball.y += ny * (minD - d);
  // Surface velocity of the rotating flipper at the contact point.
  const rx = c.x - flipper.def.pivotX;
  const ry = c.y - flipper.def.pivotY;
  const w = flipper.angularVel;
  const svx = -w * ry;
  const svy = w * rx;
  // Reflect the ball's velocity relative to the moving surface.
  const rvx = ball.vx - svx;
  const rvy = ball.vy - svy;
  const vn = rvx * nx + rvy * ny;
  if (vn < 0) {
    const rest = 0.3;
    ball.vx = svx + rvx - (1 + rest) * vn * nx;
    ball.vy = svy + rvy - (1 + rest) * vn * ny;
    // A snapping flipper adds a little extra punch along the normal.
    if (flipper.pressed && Math.abs(w) > 8) {
      ball.vx += nx * 60;
      ball.vy += ny * 60;
    }
  }
}

// One fixed physics step (dt = 1/240) for every active ball.
// input: { leftFlipper, rightFlipper } pressed states.
// events: array the step appends {type, ...} to.
export function stepPhysics(state, dt, input, events) {
  for (const flipper of state.flippers) {
    flipper.pressed = flipper.def.side === 'left' ? !!input.leftFlipper : !!input.rightFlipper;
    stepFlipper(flipper, dt);
  }

  for (const ball of state.balls) {
    if (!ball.active || ball.onRamp) continue;
    const speed = Math.hypot(ball.vx, ball.vy);
    let n = Math.max(1, Math.ceil((speed * dt) / SUBSTEP_MAX_MOVE));
    n = Math.min(n, MAX_SUBSTEPS);
    const sdt = dt / n;
    for (let s = 0; s < n; s++) {
      // Gravity down the table, light rolling drag.
      ball.vy += TABLE.gravity * sdt;
      const drag = Math.max(0, 1 - 0.08 * sdt);
      ball.vx *= drag;
      ball.vy *= drag;
      ball.x += ball.vx * sdt;
      ball.y += ball.vy * sdt;

      // Hard speed cap (keeps the substep bound honest). Collisions in
      // this substep may push the ball past it again (a slingshot kick, a
      // snapping flipper), so re-cap after the collisions too: with the
      // speed capped at the end of every substep, no substep can move the
      // ball more than maxBallSpeed * sdt, and the substep count chosen
      // from the capped speed keeps that under one unit.
      const sp0 = Math.hypot(ball.vx, ball.vy);
      if (sp0 > TABLE.maxBallSpeed) {
        ball.vx = (ball.vx / sp0) * TABLE.maxBallSpeed;
        ball.vy = (ball.vy / sp0) * TABLE.maxBallSpeed;
      }

      // Contacts seen this substep; anything not re-touched is forgotten so
      // the next fresh contact fires again.
      const seen = new Set();
      for (let i = 0; i < WALLS.length; i++) {
        const before = ball.touching.size;
        collideWall(ball, WALLS[i], i, events);
        if (ball.touching.has(`wall:${i}`)) seen.add(`wall:${i}`);
        void before;
      }
      for (const bumper of BUMPERS) {
        collideCircle(ball, bumper, 'bumper', events);
        if (ball.touching.has(`bumper:${bumper.id}`)) seen.add(`bumper:${bumper.id}`);
      }
      for (const target of TARGETS) {
        collideCircle(ball, target, 'target', events);
        if (ball.touching.has(`target:${target.id}`)) seen.add(`target:${target.id}`);
      }
      for (const flipper of state.flippers) collideFlipper(ball, flipper, events);
      ball.touching = seen;

      // Re-cap after the collisions (see above).
      const sp1 = Math.hypot(ball.vx, ball.vy);
      if (sp1 > TABLE.maxBallSpeed) {
        ball.vx = (ball.vx / sp1) * TABLE.maxBallSpeed;
        ball.vy = (ball.vy / sp1) * TABLE.maxBallSpeed;
      }

      // Out of bounds is impossible by construction, but never trust it:
      // clamp hard so a bug shows up as a stuck ball, not a lost one.
      if (ball.x < -20 || ball.x > TABLE.width + 20 || ball.y < -20 || ball.y > TABLE.height + 20) {
        events.push({ type: 'out-of-bounds', x: ball.x, y: ball.y });
        ball.x = clamp(ball.x, 0, TABLE.width);
        ball.y = clamp(ball.y, 0, TABLE.height);
        ball.vx = 0;
        ball.vy = 0;
      }
    }
    if (ball.y > TABLE.drainY) {
      ball.active = false;
      events.push({ type: 'drain', ball });
    }
  }
}

export { FLIPPERS };
