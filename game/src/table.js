// NEON ABYSS — table.js
// Table geometry: every wall, target, bumper, ramp, sensor and sling, in table
// units (x 0..480, y 0..820, y DOWN). Pure data + a builder that fills a
// physics world. The layout is deliberately DENSE: the mid-table is full of
// bumpers, a reactor, targets, a spinner and two ramps that cross OVER the
// side targets on elevated tubes (the 2.5D layering the references show).
// Lessons from LUMEN DEEP: no empty middle, no stuck pockets — the side
// funnels guide the ball ONTO the flippers, never past them.

import {
  createWorld, createBall, buildRampPath, TABLE_W, TABLE_H,
  launchBall, liveBalls,
} from './physics.js';

// Re-exported so the game imports its whole world API from this module.
export { launchBall, liveBalls };

export const LAUNCH_POS = { x: 446, y: 768 };
export const REACTOR_POS = { x: 240, y: 430 };
export const REACTOR_R = 52;

// --- walls: {ax,ay,bx,by} segments, kind 'wall' ---------------------------
const WALLS = [
  // Top arch (left to right). It ENDS at (420,90): the old final segment
  // [420,90]→[464,180] dived down the right side and, together with the
  // divider, trapped a rising lane ball in a pocket (arch → divider →
  // arch, losing speed each bounce until it fell back). The lane's ceiling
  // is the deflector below, not the arch.
  [16, 180, 60, 90], [60, 90, 140, 52], [140, 52, 240, 38],
  [240, 38, 340, 52], [340, 52, 420, 90],
  // Left outer wall down to the funnel.
  [16, 180, 16, 600],
  // Left funnel: guides the ball straight onto the left flipper.
  [16, 600, 150, 730],
  // Right outer wall (launch lane's outer wall) all the way down, so the
  // lane stays enclosed below y=600 too.
  [464, 100, 464, 180],
  [464, 180, 464, 760],
  // Right funnel onto the right flipper. It starts AT the divider (428,635)
  // — never across the launch lane: the old start (464,600) cut straight
  // through the lane and a rising ball smashed into it and fell back.
  [428, 635, 330, 730],
  // Launch lane divider (the main table's right wall below the arch).
  [428, 140, 428, 760],
  // Lane top deflector: a launched ball hits this and is thrown LEFT over
  // the divider into the main table. Without it the ball would bounce off
  // the arch and fall straight back down the lane.
  [464, 100, 380, 64],
];

// --- slingshots ------------------------------------------------------------
// Face segment (kind 'sling', explicit kick vector) ONLY — there is
// deliberately NO base segment under the face. The old base
// (128,706)->(188,706) met the face at (188,706) in a 57-degree corner,
// and the sling kick re-fired the ball down-right INTO that corner on
// every face contact, so a ball at ~(159,689) bounced in place forever
// (speed 150-300, position frozen) and the speed-based unstick never
// fired. The face ALSO must not reach down near the flipper: the first
// attempt ran it to (196,724), and a ball then wedged UNDER the face tip
// against the flipper — the tip and the flipper are 25 units apart there,
// close enough for the ball to touch both, and the kick sustained the
// bounce. The face now ends at (182,692): its tip is ~49 units from the
// flipper and ~50 from the funnel wall end, so a ball can never touch the
// tip and the flipper (or the funnel) at the same time, and anything under
// the tip simply falls onto the flipper. Left sling kicks down-right
// toward the flipper; right sling mirrors it.
const SLINGS = [
  { ax: 150, ay: 648, bx: 182, by: 692, kind: 'sling', id: 'slingL', kickX: 170, kickY: 280 },
  { ax: 330, ay: 648, bx: 298, by: 692, kind: 'sling', id: 'slingR', kickX: -170, kickY: 280 },
];

// --- standup targets -------------------------------------------------------
const TARGETS = [];
for (let i = 0; i < 3; i++) {
  const y = 380 + i * 50;
  TARGETS.push({ ax: 72, ay: y, bx: 72, by: y + 34, kind: 'target', id: `targetL${i + 1}` });
  TARGETS.push({ ax: 376, ay: y, bx: 376, by: y + 34, kind: 'target', id: `targetR${i + 1}` });
}
// Bonus target (right mid): worth more once the wave lights it (wave >= 2).
TARGETS.push({ ax: 376, ay: 540, bx: 376, by: 574, kind: 'target', id: 'bonusR' });

// --- bumpers / reactor ------------------------------------------------------
const BUMPERS = [
  { x: 150, y: 290, r: 26, rest: 1.15, kind: 'bumper', id: 'bumperL' },
  { x: 330, y: 290, r: 26, rest: 1.15, kind: 'bumper', id: 'bumperR' },
  { x: 240, y: 190, r: 26, rest: 1.15, kind: 'bumper', id: 'bumperT' },
];
const REACTOR = {
  x: REACTOR_POS.x, y: REACTOR_POS.y, r: REACTOR_R, rest: 0.6, kind: 'reactor', id: 'reactor',
};

// --- rollover sensors -------------------------------------------------------
// N-E-O-N letters under the arch; lane sensors on the funnels.
const SENSORS = [
  { ax: 120, ay: 100, bx: 158, by: 100, id: 'rollN1', kind: 'rollover' },
  { ax: 185, ay: 100, bx: 215, by: 100, id: 'rollE', kind: 'rollover' },
  { ax: 265, ay: 100, bx: 295, by: 100, id: 'rollO', kind: 'rollover' },
  { ax: 322, ay: 100, bx: 360, by: 100, id: 'rollN2', kind: 'rollover' },
  { ax: 24, ay: 648, bx: 84, by: 706, id: 'laneL', kind: 'lane' },
  { ax: 456, ay: 648, bx: 396, by: 706, id: 'laneR', kind: 'lane' },
];

// --- ramps ------------------------------------------------------------------
// Elevated tubes: the ball rides the path (constrained dynamics, keeps its
// own momentum minus climb/friction) and exits at the top with score.
// Mouth direction is the first path segment's direction.
const RAMP_DEFS = [
  {
    id: 'rampL',
    mouthX: 70, mouthY: 540,
    pts: [[70, 540], [52, 440], [48, 320], [60, 200], [90, 130], [150, 105]],
  },
  {
    id: 'rampR',
    mouthX: 390, mouthY: 540,
    pts: [[390, 540], [412, 440], [416, 320], [404, 200], [370, 130], [310, 105]],
  },
];

// --- spinner ----------------------------------------------------------------
const SPINNER = { x: 108, y: 560, len: 52, angle: 0, omega: 0, countedTurns: 0 };

// ------------------------------------------------------------------ builder

// Fill (or re-fill) a world object IN PLACE with the table. The renderer
// holds this same object from creation, so a restart must never replace
// it — it resets the arrays, flippers, spinner, clock and boosts instead.
export function fillWorld(world) {
  world.balls.length = 0;
  world.segments.length = 0;
  world.circles.length = 0;
  world.sensors.length = 0;
  world.ramps.length = 0;
  world.events.length = 0;
  world.time = 0;
  world.bumperBoost = 1;
  world.slingBoost = 1;
  world.rescues = 0;
  for (const f of world.flippers) {
    f.angle = f.rest; f.prevAngle = f.rest; f.omega = 0; f.pressed = false;
  }
  for (const [ax, ay, bx, by] of WALLS) {
    world.segments.push({ ax, ay, bx, by, rest: 0.35, kind: 'wall' });
  }
  for (const s of SLINGS) {
    world.segments.push({ ...s, rest: 0.4, dead: 0 });
  }
  for (const t of TARGETS) {
    world.segments.push({ ...t, rest: 0.4, dead: 0 });
  }
  for (const b of BUMPERS) world.circles.push({ ...b });
  world.circles.push({ ...REACTOR });
  for (const s of SENSORS) world.sensors.push({ ...s });
  for (const r of RAMP_DEFS) {
    const path = buildRampPath(r.pts);
    const dx = r.pts[1][0] - r.pts[0][0];
    const dy = r.pts[1][1] - r.pts[0][1];
    const d = Math.hypot(dx, dy) || 1;
    world.ramps.push({
      id: r.id, mouthX: r.mouthX, mouthY: r.mouthY,
      dirX: dx / d, dirY: dy / d, path,
    });
  }
  world.spinner = { ...SPINNER };
  world.balls.push(createBall(LAUNCH_POS.x, LAUNCH_POS.y));
  return world;
}

export function buildWorld() {
  return fillWorld(createWorld());
}

// Restart entry point: same object, fresh table.
export const refillWorld = fillWorld;

export { TABLE_W, TABLE_H };
