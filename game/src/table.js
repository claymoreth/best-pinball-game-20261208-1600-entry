// LUMEN DEEP — table layout data (original geometry).
// Table plane: x in [0, 100], y in [0, 180]; y grows downward toward the
// flippers and the drain. All values are plain data; physics.js interprets
// them, render.js draws them. Nothing here touches the DOM or three.js.

export const TABLE = {
  width: 100,
  height: 180,
  ballRadius: 2.2,
  gravity: 420, // units / s^2, pulls the ball down the table (+y)
  maxBallSpeed: 900, // units / s; substeps keep the step below the ball radius
  drainY: 176, // ball centre past this line is drained
};

// Wall segments: { x1, y1, x2, y2, rest?, kick? }.
// rest = restitution (default 0.35). kick = slingshot face: on hit the ball
// gets an extra impulse along the wall normal plus points.
export const WALLS = [
  // Outer boundary, clockwise from the top-left.
  { x1: 4, y1: 22, x2: 4, y2: 118 }, // left wall
  { x1: 4, y1: 22, x2: 12, y2: 14 }, // top-left corner
  { x1: 12, y1: 14, x2: 88, y2: 14 }, // top wall
  { x1: 88, y1: 14, x2: 96, y2: 22 }, // top-right corner
  { x1: 96, y1: 22, x2: 96, y2: 172 }, // plunger lane, right wall
  { x1: 88, y1: 172, x2: 96, y2: 172 }, // plunger lane floor
  // Plunger lane divider: the lane is x 88..96; the gap y 14..30 at the top
  // lets a launched ball cross left into the playfield.
  { x1: 88, y1: 30, x2: 88, y2: 172 }, // lane divider
  // Lower-left funnel. The outer wall curves in (a diagonal guide) so a
  // ball falling down the left side is carried right, OVER the short
  // outlane divider's top, into the inlane and onto the flipper. Only a
  // ball that drops off the guide early falls into the outlane and drains.
  // The inlane diagonal meets the left flipper pivot: no gap, no pocket
  // for the ball to wedge in.
  { x1: 4, y1: 118, x2: 30, y2: 140 }, // left diagonal guide
  { x1: 26, y1: 140, x2: 26, y2: 152 }, // left outlane divider (short)
  { x1: 26, y1: 152, x2: 32, y2: 155.5 }, // left inlane diagonal (meets the flipper pivot)
  // Lower-right funnel, mirrored around the plunger lane: the guide runs
  // from the lane divider in to the inlane.
  { x1: 88, y1: 118, x2: 62, y2: 140 }, // right diagonal guide
  { x1: 66, y1: 140, x2: 66, y2: 152 }, // right outlane divider (short)
  { x1: 66, y1: 152, x2: 68, y2: 155.5 }, // right inlane diagonal (meets the flipper pivot)
  // Slingshot faces (kick on hit). Their lower ends are 12 units apart —
  // far wider than the ball — so a ball can never wedge between them.
  { x1: 28, y1: 122, x2: 40, y2: 138, kick: 260, rest: 0.6 },
  { x1: 64, y1: 122, x2: 52, y2: 138, kick: 260, rest: 0.6 },
];

// Pop bumpers (jellyfish): { x, y, r, kick, points }.
export const BUMPERS = [
  { x: 35, y: 58, r: 6, kick: 380, points: 100, id: 'bumper-a' },
  { x: 65, y: 58, r: 6, kick: 380, points: 100, id: 'bumper-b' },
  { x: 50, y: 40, r: 6, kick: 380, points: 100, id: 'bumper-c' },
];

// Standup targets spelling D-E-E-P (left bank): circles the ball bounces off.
export const TARGETS = [
  { x: 14, y: 64, r: 2.8, letter: 'D', points: 250, id: 'target-d' },
  { x: 14, y: 74, r: 2.8, letter: 'E', points: 250, id: 'target-e1' },
  { x: 14, y: 84, r: 2.8, letter: 'E', points: 250, id: 'target-e2' },
  { x: 14, y: 94, r: 2.8, letter: 'P', points: 250, id: 'target-p' },
];

// Top rollover lanes spelling L-U-M: sensors, no collision.
export const ROLLOVERS = [
  { x: 30, y: 24, r: 4, letter: 'L', points: 500, id: 'roll-l' },
  { x: 50, y: 22, r: 4, letter: 'U', points: 500, id: 'roll-u' },
  { x: 70, y: 24, r: 4, letter: 'M', points: 500, id: 'roll-m' },
];

// Spinner: a sensor the ball passes through; each pass is a spin (+100).
export const SPINNER = { x: 50, y: 106, r: 4.5, points: 100, id: 'spinner' };

// Lane sensors (inlane / outlane lights): { x, y, r, points, id }.
export const LANE_SENSORS = [
  { x: 12, y: 138, r: 4, points: 250, id: 'outlane-l' },
  { x: 30, y: 148, r: 4, points: 250, id: 'inlane-l' },
  { x: 78, y: 138, r: 4, points: 250, id: 'outlane-r' },
  { x: 62, y: 148, r: 4, points: 250, id: 'inlane-r' },
];

// Flippers: pivot, length, rest/active angles (radians, y-down plane, 0 = +x).
// Left flipper rests pointing down-right toward the drain gap and snaps up.
export const FLIPPERS = [
  {
    side: 'left',
    pivotX: 33, pivotY: 156,
    length: 15, radius: 2.0,
    restAngle: 0.49, // ~28 deg down
    activeAngle: -0.52, // ~30 deg up
    upSpeed: 20, // rad/s snapping up
    downSpeed: 12, // rad/s falling back
  },
  {
    side: 'right',
    pivotX: 67, pivotY: 156,
    length: 15, radius: 2.0,
    restAngle: Math.PI - 0.49,
    activeAngle: Math.PI + 0.52,
    upSpeed: 20,
    downSpeed: 12,
  },
];

// Plunger: ball rests here; Space (hold) charges, release launches.
export const PLUNGER = {
  x: 92, restY: 166,
  minPower: 320, // weakest launch: falls back down the lane
  maxPower: 980, // full charge: reaches the top and crosses into the field
};

// Ramp mouths: sensor circles; a fast ball moving up through one locks onto
// the ramp spline (see ramps.js). minSpeed is the entry bar.
export const RAMP_MOUTHS = [
  { x: 26, y: 116, r: 7, id: 'ramp-current', minSpeed: 300 },
  { x: 74, y: 116, r: 7, id: 'ramp-trench', minSpeed: 300 },
];
