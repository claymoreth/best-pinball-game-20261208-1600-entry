// NEON ABYSS — physics.js
// Fixed-step 2D pinball physics. No DOM, no rendering: pure simulation, so the same
// module runs in the browser and in headless Node tests.
// Coordinate system: table units, x right, y DOWN (gravity is +y). Ball radius 11.
// Fixed step 240 Hz: at the 1600 u/s speed cap a ball moves 6.7 units per substep,
// less than the ball radius and less than the thinnest wall, so discrete collision
// at this rate cannot tunnel. Flippers add a swept check on top.

export const SUB_DT = 1 / 240;
export const GRAVITY = 1500;
export const BALL_R = 11;
export const MAX_SPEED = 1600;
export const TABLE_W = 480;
export const TABLE_H = 820;
export const DRAIN_Y = 812;

// ------------------------------------------------------------------ vectors

export function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
export function len(x, y) { return Math.hypot(x, y); }

// Closest point on segment AB to point P. Returns {x, y, t, distSq}.
export function closestOnSegment(px, py, ax, ay, bx, by) {
  const abx = bx - ax, aby = by - ay;
  const ab2 = abx * abx + aby * aby;
  let t = ab2 === 0 ? 0 : ((px - ax) * abx + (py - ay) * aby) / ab2;
  t = clamp(t, 0, 1);
  const x = ax + abx * t, y = ay + aby * t;
  const dx = px - x, dy = py - y;
  return { x, y, t, distSq: dx * dx + dy * dy };
}

// ------------------------------------------------------------------ entities

export function createBall(x, y) {
  return {
    x, y, vx: 0, vy: 0, r: BALL_R,
    state: 'lane', // 'lane' | 'play' | 'ramp' | 'drained'
    ramp: null, // { def, s, speed } while riding a ramp
    saveUsed: false,
    stuckTime: 0,
    prevX: x, prevY: y,
    // Position-based stuck net (see stepBall): anchor + game-time spent
    // within 8 units of it. A ball pinned in a wedge reports HIGH speed
    // while never moving, so speed alone cannot detect it.
    stillX: x, stillY: y, stillTime: 0,
  };
}

// side: 'left' | 'right'. Angles in radians, measured in table coords (y down).
// Left flipper rest points down-right toward the drain; active points up-right.
export function createFlipper(side) {
  const left = side === 'left';
  const px = left ? 166 : 314;
  const py = 738;
  return {
    side, px, py, len: 66, halfW: 10,
    rest: left ? 0.56 : Math.PI - 0.56,
    active: left ? -0.49 : Math.PI + 0.49,
    angle: left ? 0.56 : Math.PI - 0.56,
    prevAngle: left ? 0.56 : Math.PI - 0.56,
    omega: 0, // rad/s, computed from angle change each substep
    pressed: false,
    swingSpeed: 26, // rad/s toward target angle
  };
}

export function flipperTip(f, angle = f.angle) {
  return { x: f.px + Math.cos(angle) * f.len, y: f.py + Math.sin(angle) * f.len };
}

// ------------------------------------------------------------------ world

// world = {
//   balls: Ball[], flippers: [Flipper, Flipper],
//   segments: [{ax,ay,bx,by,rest,kind,id,dead?}],   // kind: wall|target|sling
//   circles: [{x,y,r,rest,kind,id}],               // kind: bumper|reactor
//   sensors: [{ax,ay,bx,by,id,kind,side?}],        // kind: rollover|lane
//   ramps: [{id, mouthX, mouthY, dirX, dirY, pts:[[x,y]...], cum:[...], total}],
//   spinner: {x,y,len,angle,omega} | null,
//   events: [], time: 0,
// }
// Events pushed: {type, ...}. game.js drains world.events every frame.
export function createWorld() {
  return {
    balls: [], flippers: [createFlipper('left'), createFlipper('right')],
    segments: [], circles: [], sensors: [], ramps: [], spinner: null,
    events: [], time: 0,
    bumperBoost: 1, slingBoost: 1, // wave-scaled, set by the game each frame
    rescues: 0, // position-based stuck-net rescues this game (diagnostic)
  };
}

// ------------------------------------------------------------------ ramp paths

export function buildRampPath(pts) {
  const cum = [0];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += len(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    cum.push(total);
  }
  return { pts, cum, total };
}

export function rampPointAt(def, s) {
  s = clamp(s, 0, def.total);
  let i = 1;
  while (i < def.cum.length - 1 && def.cum[i] < s) i++;
  const s0 = def.cum[i - 1], s1 = def.cum[i];
  const t = s1 === s0 ? 0 : (s - s0) / (s1 - s0);
  const [x0, y0] = def.pts[i - 1];
  const [x1, y1] = def.pts[i];
  return {
    x: x0 + (x1 - x0) * t,
    y: y0 + (y1 - y0) * t,
    tx: (x1 - x0) / (s1 - s0 || 1),
    ty: (y1 - y0) / (s1 - s0 || 1),
  };
}

// ------------------------------------------------------------------ collision

// Resolve a ball against a static segment capsule (segment + radius segR).
// Returns true when a contact happened this substep.
function collideSegment(ball, seg, segR, events, now, slingBoost = 1) {
  const hit = closestOnSegment(ball.x, ball.y, seg.ax, seg.ay, seg.bx, seg.by);
  const minD = ball.r + segR;
  if (hit.distSq >= minD * minD) return false;
  const d = Math.sqrt(hit.distSq) || 0.0001;
  const nx = (ball.x - hit.x) / d, ny = (ball.y - hit.y) / d;
  // Push out of penetration.
  ball.x += nx * (minD - d);
  ball.y += ny * (minD - d);
  const vn = ball.vx * nx + ball.vy * ny;
  if (vn < 0) {
    const e = seg.rest ?? 0.35;
    ball.vx -= (1 + e) * vn * nx;
    ball.vy -= (1 + e) * vn * ny;
    // Light tangential friction on walls only.
    if (seg.kind === 'wall') { ball.vx *= 0.998; ball.vy *= 0.998; }
    // Stage 2: a real wall impact (not a resting slide) emits a 'wall'
    // event so the game can play a soft tick. Threshold -120 u/s keeps
    // slow rolls and resting contacts silent.
    if (seg.kind === 'wall' && vn < -120) {
      events.push({ type: 'wall', x: hit.x, y: hit.y, speed: -vn });
    }
    if (seg.kind === 'target' && !seg.dead) {
      seg.dead = now + 0.45; // brief re-arm so one hit scores once
      events.push({ type: 'target', id: seg.id, x: hit.x, y: hit.y });
    }
    if (seg.kind === 'sling') {
      // Sling face kicks the ball down toward the flipper. The kick vector is
      // explicit in the table data: the face leans, so a normal-based kick
      // would throw the ball the wrong way.
      const kx = (seg.kickX ?? nx * 340) * slingBoost;
      const ky = (seg.kickY ?? (Math.abs(ny) * 340 * 0.4 + 60)) * slingBoost;
      ball.vx += kx;
      ball.vy += ky;
      events.push({ type: 'sling', id: seg.id, x: hit.x, y: hit.y });
    }
  }
  return true;
}

// Resolve a ball against a static circle (bumper / reactor ring).
function collideCircle(ball, c, events, now, bumperBoost = 1) {
  const dx = ball.x - c.x, dy = ball.y - c.y;
  const d = len(dx, dy);
  const minD = ball.r + c.r;
  if (d >= minD || d === 0) return false;
  const nx = dx / d, ny = dy / d;
  ball.x = c.x + nx * minD;
  ball.y = c.y + ny * minD;
  const vn = ball.vx * nx + ball.vy * ny;
  if (vn < 0) {
    const e = c.rest ?? 0.9;
    ball.vx -= (1 + e) * vn * nx;
    ball.vy -= (1 + e) * vn * ny;
    if (c.kind === 'bumper') {
      // A bumper fires the ball away with a minimum exit speed, hotter
      // every wave (world.bumperBoost, set by the game).
      const sp = len(ball.vx, ball.vy);
      const want = 430 * bumperBoost;
      if (sp < want && sp > 0.01) { ball.vx = ball.vx / sp * want; ball.vy = ball.vy / sp * want; }
      events.push({ type: 'bumper', id: c.id, x: c.x, y: c.y, speed: sp });
    } else if (c.kind === 'reactor') {
      events.push({ type: 'reactor', id: c.id, x: ball.x, y: ball.y });
    }
  }
  return true;
}

// Flipper: a moving capsule. Surface velocity at the contact point comes from
// the flipper's angular velocity, so a rising flipper genuinely throws the ball.
function collideFlipper(ball, f, events) {
  // Check the segment at the current angle and at the previous angle (swept
  // guard: the tip moves ~7.5 units per substep, well under the ball diameter,
  // but the double check costs nothing and kills edge tunnelling).
  let best = null;
  for (const ang of [f.angle, f.prevAngle]) {
    const tip = flipperTip(f, ang);
    const hit = closestOnSegment(ball.x, ball.y, f.px, f.py, tip.x, tip.y);
    const minD = ball.r + f.halfW;
    if (hit.distSq < minD * minD) {
      const d = Math.sqrt(hit.distSq) || 0.0001;
      if (!best || d < best.d) best = { hit, d, minD, ang };
    }
  }
  if (!best) return false;
  const { hit, d, minD } = best;
  const nx = (ball.x - hit.x) / d, ny = (ball.y - hit.y) / d;
  ball.x += nx * (minD - d);
  ball.y += ny * (minD - d);
  // Surface velocity of the flipper at the contact point: omega x r.
  const rx = hit.x - f.px, ry = hit.y - f.py;
  const svx = -f.omega * ry, svy = f.omega * rx;
  const rvx = ball.vx - svx, rvy = ball.vy - svy;
  const vn = rvx * nx + rvy * ny;
  if (vn < 0) {
    const e = 0.25;
    ball.vx -= (1 + e) * vn * nx;
    ball.vy -= (1 + e) * vn * ny;
    // The flipper's motion adds its own impulse along the normal.
    const boost = Math.max(0, svx * nx + svy * ny);
    ball.vx += nx * boost * 0.9;
    ball.vy += ny * boost * 0.9;
    events.push({ type: 'flipper', side: f.side, x: hit.x, y: hit.y });
  }
  return true;
}

// Ball vs ball (multiball): equal-mass elastic collision.
function collideBalls(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const d = len(dx, dy);
  const minD = a.r + b.r;
  if (d >= minD || d === 0) return;
  const nx = dx / d, ny = dy / d;
  const overlap = (minD - d) / 2;
  a.x -= nx * overlap; a.y -= ny * overlap;
  b.x += nx * overlap; b.y += ny * overlap;
  const rvx = b.vx - a.vx, rvy = b.vy - a.vy;
  const vn = rvx * nx + rvy * ny;
  if (vn < 0) {
    const imp = -vn; // equal mass, restitution ~0.9
    a.vx -= imp * 0.9 * nx; a.vy -= imp * 0.9 * ny;
    b.vx += imp * 0.9 * nx; b.vy += imp * 0.9 * ny;
  }
}

// Rollover / lane sensor: fires when the ball crosses the sensor line.
function checkSensor(ball, s, events) {
  const px = ball.prevX, py = ball.prevY;
  const cross = (s.bx - s.ax) * (py - s.ay) - (s.by - s.ay) * (px - s.ax);
  const crossNow = (s.bx - s.ax) * (ball.y - s.ay) - (s.by - s.ay) * (ball.x - s.ax);
  if (cross === 0 || crossNow === 0) return;
  if ((cross < 0) !== (crossNow < 0)) {
    // The ball crossed the line; make sure it crossed within the segment.
    const t = closestOnSegment(ball.x, ball.y, s.ax, s.ay, s.bx, s.by).t;
    if (t > 0 && t < 1) events.push({ type: 'sensor', id: s.id, kind: s.kind, x: ball.x, y: ball.y });
  }
}

// ------------------------------------------------------------------ ramps

function tryRampEnter(ball, world) {
  if (ball.state !== 'play') return;
  for (const ramp of world.ramps) {
    const dx = ball.x - ramp.mouthX, dy = ball.y - ramp.mouthY;
    if (dx * dx + dy * dy > 26 * 26) continue;
    const speed = len(ball.vx, ball.vy);
    if (speed < 420) continue;
    // The ball must be travelling roughly toward the ramp's entry direction.
    const dot = (ball.vx * ramp.dirX + ball.vy * ramp.dirY) / (speed || 1);
    if (dot < 0.35) continue;
    ball.state = 'ramp';
    ball.ramp = { def: ramp.path, s: 0, speed };
    ball.vx = 0; ball.vy = 0;
    world.events.push({ type: 'rampEnter', id: ramp.id });
    return;
  }
}

function stepRamp(ball, world, dt) {
  const r = ball.ramp;
  // Gravity along the path: climbing (tangent y < 0, table y is DOWN)
  // costs speed, descending gains it; friction bleeds a little more.
  const pt = rampPointAt(r.def, r.s);
  const along = pt.ty * GRAVITY * 0.55;
  r.speed += (along - 55) * dt;
  r.s += r.speed * dt;
  if (r.speed < 70) {
    // Ran out of steam: drop off the ramp where it is.
    const p = rampPointAt(r.def, r.s);
    ball.x = p.x; ball.y = p.y;
    ball.vx = p.tx * 60; ball.vy = 120;
    ball.state = 'play';
    ball.ramp = null;
    world.events.push({ type: 'rampDrop', id: 'ramp' });
    return;
  }
  if (r.s >= r.def.total) {
    const p = rampPointAt(r.def, r.def.total);
    ball.x = p.x; ball.y = p.y;
    ball.vx = p.tx * r.speed;
    ball.vy = Math.abs(p.ty) * r.speed * 0.6 + 80;
    ball.state = 'play';
    ball.ramp = null;
    world.events.push({ type: 'rampExit', id: 'ramp' });
    return;
  }
  const p = rampPointAt(r.def, r.s);
  ball.x = p.x; ball.y = p.y;
}

// ------------------------------------------------------------------ step

function stepBall(ball, world, dt) {
  ball.prevX = ball.x; ball.prevY = ball.y;

  if (ball.state === 'lane') {
    // Held at the plunger: no gravity, no movement until launched.
    ball.vx = 0; ball.vy = 0;
    return;
  }
  if (ball.state === 'ramp') { stepRamp(ball, world, dt); return; }
  if (ball.state === 'drained') return;

  // Gravity + mild air drag.
  ball.vy += GRAVITY * dt;
  ball.vx *= (1 - 0.02 * dt);
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;

  // Speed cap.
  const sp = len(ball.vx, ball.vy);
  if (sp > MAX_SPEED) { ball.vx = ball.vx / sp * MAX_SPEED; ball.vy = ball.vy / sp * MAX_SPEED; }

  // Walls / targets / slings.
  for (const seg of world.segments) {
    if (seg.kind === 'target' && seg.dead && world.time < seg.dead) continue;
    collideSegment(ball, seg, seg.kind === 'wall' ? 6 : 4, world.events, world.time, world.slingBoost ?? 1);
  }
  for (const c of world.circles) collideCircle(ball, c, world.events, world.time, world.bumperBoost ?? 1);
  let flipperContact = false;
  for (const f of world.flippers) {
    if (collideFlipper(ball, f, world.events)) flipperContact = true;
  }
  if (world.spinner) collideSpinner(ball, world.spinner, world.events);

  // Sensors (rollovers, lanes).
  for (const s of world.sensors) checkSensor(ball, s, world.events);

  // Ramp entry.
  tryRampEnter(ball, world);

  // Drain.
  if (ball.y > DRAIN_Y) {
    ball.state = 'drained';
    world.events.push({ type: 'drain', x: ball.x, y: ball.y });
    return;
  }
  // Hard safety net: a ball must never leave the table box.
  if (ball.x < -40 || ball.x > TABLE_W + 40 || ball.y < -60 || ball.y > TABLE_H + 60) {
    ball.state = 'drained';
    world.events.push({ type: 'drain', x: ball.x, y: ball.y, escaped: true });
    return;
  }

  // Position-based stuck net (BUG-1 safety net): a ball pinned in a wedge
  // can report a HIGH speed while never moving — the solver bounces it in
  // place, so the speed-based nudge below never fires. Track displacement
  // instead: if the ball has not moved >8 units in 2 s of GAME time, and
  // it is not resting on a flipper (a cradled ball is legitimate play),
  // rescue it to open table above the reactor. Balls built outside
  // createBall (game.js literals) get their anchor lazily on first sight.
  // The flipper guard is speed-gated: a ball pinned UNDER a sling tip can
  // rest against the flipper while the sling kick sustains a 700 u/s
  // bounce in place — flipper contact alone must not clear the timer.
  // Only a SLOW ball on a flipper (a genuine cradle) clears it.
  if (ball.stillX === undefined || ball.stillY === undefined || ball.stillTime === undefined) {
    ball.stillX = ball.x; ball.stillY = ball.y; ball.stillTime = 0;
  }
  // EXCEPT inside the drain gap: a ball can balance in exact equilibrium
  // on BOTH flipper tips at (240,762.4) forever and never drain — the gap
  // is never a legitimate resting place (Last Chance exists precisely for
  // balls there), so the guard does not apply there.
  const inDrainGap = ball.y > 745 && Math.abs(ball.x - TABLE_W / 2) < 40;
  if (flipperContact && !inDrainGap && len(ball.vx, ball.vy) < 150) {
    ball.stillX = ball.x; ball.stillY = ball.y; ball.stillTime = 0;
  } else if (Math.hypot(ball.x - ball.stillX, ball.y - ball.stillY) > 8) {
    ball.stillX = ball.x; ball.stillY = ball.y; ball.stillTime = 0;
  } else {
    ball.stillTime += dt;
    if (ball.stillTime > 2) {
      // A ball stuck in the DRAIN GAP is a lost ball: it sat there for 2
      // full game-seconds (10x the Last Chance window) without draining,
      // so it drains — teleporting it back to the top would make the ball
      // effectively immortal (51 rescues in one 600 s round). Anywhere
      // else on the table a stuck ball is teleported to open table.
      if (inDrainGap) {
        ball.state = 'drained';
        ball.vx = 0; ball.vy = 0;
        world.events.push({ type: 'drain', x: ball.x, y: ball.y, stuck: true });
      } else {
        const dirX = ball.x < TABLE_W / 2 ? 120 : -120;
        ball.x = 240; ball.y = 300;
        ball.vx = dirX; ball.vy = 120;
      }
      ball.stillX = ball.x; ball.stillY = ball.y; ball.stillTime = 0;
      world.rescues = (world.rescues ?? 0) + 1;
      world.events.push({ type: 'unstick', x: ball.x, y: ball.y, teleported: !inDrainGap });
    }
  }

  // Stuck detection: a ball crawling slower than 8 u/s for 3 s gets a nudge.
  if (sp < 8) {
    ball.stuckTime += dt;
    if (ball.stuckTime > 3) {
      ball.vx += (ball.x < TABLE_W / 2 ? 120 : -120);
      ball.vy -= 160;
      ball.stuckTime = 0;
      world.events.push({ type: 'unstick', x: ball.x, y: ball.y });
    }
  } else ball.stuckTime = 0;
}

// Spinner: a free-spinning bar. The ball spins it; every half turn scores.
function collideSpinner(ball, sp, events) {
  const tipX = sp.x + Math.cos(sp.angle) * sp.len / 2;
  const tipY = sp.y + Math.sin(sp.angle) * sp.len / 2;
  const hit = closestOnSegment(ball.x, ball.y, sp.x - (tipX - sp.x), sp.y - (tipY - sp.y), tipX, tipY);
  const minD = ball.r + 5;
  if (hit.distSq >= minD * minD) return;
  const d = Math.sqrt(hit.distSq) || 0.0001;
  const nx = (ball.x - hit.x) / d, ny = (ball.y - hit.y) / d;
  ball.x += nx * (minD - d);
  ball.y += ny * (minD - d);
  const vn = ball.vx * nx + ball.vy * ny;
  if (vn < 0) {
    ball.vx -= 1.4 * vn * nx;
    ball.vy -= 1.4 * vn * ny;
    // The impact spins the bar; the bar's motion feeds back a little.
    const rx = hit.x - sp.x, ry = hit.y - sp.y;
    sp.omega += (rx * ball.vy - ry * ball.vx) / 9000;
    events.push({ type: 'spinner', x: hit.x, y: hit.y });
  }
}

// One fixed substep for the whole world.
export function substep(world) {
  const dt = SUB_DT;
  world.time += dt;
  // Flippers move toward their target angle first.
  for (const f of world.flippers) {
    f.prevAngle = f.angle;
    const target = f.pressed ? f.active : f.rest;
    const diff = target - f.angle;
    const step = f.swingSpeed * dt;
    const next = Math.abs(diff) <= step ? target : f.angle + Math.sign(diff) * step;
    f.omega = (next - f.angle) / dt;
    f.angle = next;
  }
  // Spinner friction.
  if (world.spinner) {
    const sp = world.spinner;
    sp.angle += sp.omega * dt;
    sp.omega *= (1 - 0.6 * dt);
    const halfTurns = Math.floor(Math.abs(sp.angle) / Math.PI);
    if (halfTurns > (sp.countedTurns || 0)) {
      sp.countedTurns = halfTurns;
      world.events.push({ type: 'spinnerScore', x: sp.x, y: sp.y });
    }
  }
  for (const ball of world.balls) stepBall(ball, world, dt);
  // Ball vs ball (multiball).
  const live = world.balls.filter((b) => b.state === 'play' || b.state === 'ramp');
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) collideBalls(live[i], live[j]);
  }
}

// Advance the world by dt seconds of game time (fixed 240 Hz substeps).
export function stepWorld(world, dt) {
  const steps = Math.min(12, Math.max(1, Math.round(dt / SUB_DT)));
  for (let i = 0; i < steps; i++) substep(world);
}

// ------------------------------------------------------------------ helpers

// Launch a lane ball upward with the given power (0..1). Returns the launch
// speed used, so the game can judge a perfect launch. The lane is 668 units
// tall against gravity 1500, so the ball needs ~1416 u/s just to reach the
// top deflector: the range 950..1600 clears it from the perfect band up,
// while a weak plunge falls back into the lane (and is recaptured).
export function launchBall(ball, power) {
  const speed = 950 + power * 650; // 950..1600 u/s
  ball.state = 'play';
  ball.vy = -speed;
  ball.vx = 0;
  return speed;
}

export function liveBalls(world) {
  return world.balls.filter((b) => b.state !== 'drained');
}
