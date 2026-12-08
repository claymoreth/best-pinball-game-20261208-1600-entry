// LUMEN DEEP — state machine, scoring rules, modes, multiball, combos.
// DOM-free and three-free: the headless test drives this module directly.
// The browser shell (main.js) owns the clock, the input edges and the HUD;
// this module owns what those inputs mean.
//
// States: attract -> serving -> playing -> bonus -> serving ... -> gameover.
// Scoring: bumpers 100, targets 250, spinner 100/spin, rollovers 500,
// ramps 1000 x combo (combo up to 5x, 8 s window), skill shot up to 5000,
// multiball jackpot 25,000 on a lit ramp. L+U+M all lit = 2x scoring 30 s.

import {
  TABLE, PLUNGER, ROLLOVERS, SPINNER, LANE_SENSORS, TARGETS, FLIPPERS,
} from './table.js';
import { createBall, createFlipperRuntime, stepPhysics } from './physics.js';
import { tryEnterRamp, stepRamps } from './ramps.js';

export const BALL_SAVE_SECONDS = 15;
export const BALLS_PER_GAME = 3;
export const SKILL_SHOT_BONUS = 5000;
export const JACKPOT = 25000;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createGame(opts = {}) {
  const rng = mulberry32(opts.seed ?? 1337);
  const game = {
    seed: opts.seed ?? 1337,
    state: 'attract',
    time: 0,
    score: 0,
    hiScore: opts.hiScore ?? 0,
    newHigh: false,
    ballsLeft: BALLS_PER_GAME,
    ballNumber: 1,
    balls: [],
    flippers: FLIPPERS.map(createFlipperRuntime),
    lit: {
      rollovers: { L: false, U: false, M: false },
      targets: { D: false, E1: false, E2: false, P: false },
      lanes: {},
    },
    locks: 0,
    multiball: false,
    multiplier: 1,
    multiplierUntil: 0,
    combo: 0,
    comboUntil: 0,
    rampHits: 0,
    ballSaveUntil: 0,
    plungerCharge: 0,
    plungerHeld: false,
    skillArmed: false,
    skillArmedUntil: 0,
    message: 'LUMEN DEEP',
    messageUntil: 0,
    bonusTally: null,
    bonusTimer: 0,
    spinnerAngle: 0,
    spinnerVel: 0,
    bumperFlash: {},
    rampFlash: {},
    events: [],
    stats: { bumpers: 0, ramps: 0, targets: 0, spins: 0, slings: 0 },
    _rng: rng,
    _sensorTouch: new WeakMap(), // ball -> Set of sensor ids currently inside
    _stillTime: new WeakMap(), // ball -> seconds nearly still
  };
  spawnAttractBall(game);
  return game;
}

function showMessage(game, text, seconds = 2) {
  game.message = text;
  game.messageUntil = game.time + seconds;
}

function addScore(game, base) {
  const gained = base * game.multiplier;
  game.score += gained;
  return gained;
}

function spawnAttractBall(game) {
  // Mid-table, clear of the bumpers above and the spinner below.
  const ball = createBall(50 + (game._rng() - 0.5) * 20, 95, (game._rng() - 0.5) * 200, -160);
  ball.id = 1;
  game.balls = [ball];
}

function serveBall(game) {
  const ball = createBall(PLUNGER.x, PLUNGER.restY, 0, 0);
  ball.id = game.ballNumber;
  game.balls = [ball];
  game.plungerCharge = 0;
  game.plungerHeld = false;
  game.state = 'serving';
}

function startMultiball(game) {
  game.multiball = true;
  game.locks = 0;
  game.balls = [
    createBall(50, 60, -140, -260),
    createBall(38, 82, 120, -220),
    createBall(62, 82, -120, -240),
  ];
  game.balls.forEach((b, i) => { b.id = 100 + i; });
  game.ballSaveUntil = game.time + BALL_SAVE_SECONDS;
  game.state = 'playing';
  showMessage(game, 'MULTIBALL — JACKPOT 25,000 ON THE RAMPS', 3);
  game.events.push({ type: 'fanfare' });
}

export function startGame(game) {
  game.score = 0;
  game.ballsLeft = BALLS_PER_GAME;
  game.ballNumber = 1;
  game.locks = 0;
  game.multiball = false;
  game.multiplier = 1;
  game.combo = 0;
  game.rampHits = 0;
  game.newHigh = false;
  game.lit.rollovers = { L: false, U: false, M: false };
  game.lit.targets = { D: false, E1: false, E2: false, P: false };
  game.lit.lanes = {};
  game.bonusTally = null;
  serveBall(game);
  showMessage(game, 'BALL 1 — HOLD SPACE, RELEASE TO LAUNCH', 3);
  game.events.push({ type: 'start' });
}

function lightTarget(game, id) {
  const key = { 'target-d': 'D', 'target-e1': 'E1', 'target-e2': 'E2', 'target-p': 'P' }[id];
  if (!key) return;
  const already = game.lit.targets[key];
  game.lit.targets[key] = true;
  game.stats.targets++;
  addScore(game, already ? 100 : 250);
  const litCount = Object.values(game.lit.targets).filter(Boolean).length;
  if (litCount === 4) {
    game.lit.targets = { D: false, E1: false, E2: false, P: false };
    game.locks++;
    game.events.push({ type: 'lock', locks: game.locks });
    if (game.locks >= 3) {
      startMultiball(game);
    } else {
      showMessage(game, `BALL LOCKED — ${game.locks} OF 3`, 2.5);
    }
  }
}

function lightRollover(game, id) {
  const key = { 'roll-l': 'L', 'roll-u': 'U', 'roll-m': 'M' }[id];
  if (!key || game.lit.rollovers[key]) return;
  game.lit.rollovers[key] = true;
  addScore(game, 500);
  const litCount = Object.values(game.lit.rollovers).filter(Boolean).length;
  if (litCount === 3) {
    game.multiplier = 2;
    game.multiplierUntil = game.time + 30;
    if (game.skillArmed && game.time <= game.skillArmedUntil) {
      addScore(game, SKILL_SHOT_BONUS);
      showMessage(game, `SKILL SHOT — ${SKILL_SHOT_BONUS.toLocaleString('en-US')} BONUS`, 3);
      game.events.push({ type: 'skill' });
    } else {
      showMessage(game, 'L-U-M LIT — 2X SCORING FOR 30 SECONDS', 3);
    }
  }
}

// Fresh-enter sensor checks (rollovers, spinner, lane lights).
function checkSensors(game) {
  for (const ball of game.balls) {
    if (!ball.active) continue;
    let touch = game._sensorTouch.get(ball);
    if (!touch) {
      touch = new Set();
      game._sensorTouch.set(ball, touch);
    }
    const seen = new Set();
    const check = (id, x, y, r, onEnter) => {
      const inside = Math.hypot(ball.x - x, ball.y - y) < r + ball.r;
      if (inside) {
        seen.add(id);
        if (!touch.has(id)) onEnter();
      }
    };
    for (const roll of ROLLOVERS) {
      check(roll.id, roll.x, roll.y, roll.r, () => lightRollover(game, roll.id));
    }
    check(SPINNER.id, SPINNER.x, SPINNER.y, SPINNER.r, () => {
      game.stats.spins++;
      addScore(game, SPINNER.points);
      game.spinnerVel += 14;
      game.events.push({ type: 'spin' });
    });
    for (const lane of LANE_SENSORS) {
      check(lane.id, lane.x, lane.y, lane.r, () => {
        game.lit.lanes[lane.id] = game.time;
        addScore(game, lane.points);
      });
    }
    game._sensorTouch.set(ball, seen);
  }
}

function handlePhysicsEvents(game, events) {
  for (const ev of events) {
    if (ev.type === 'bumper') {
      game.stats.bumpers++;
      addScore(game, 100);
      game.bumperFlash[ev.id] = game.time;
      game.events.push({ type: 'bumper', id: ev.id });
    } else if (ev.type === 'target') {
      lightTarget(game, ev.id);
      game.events.push({ type: 'target', id: ev.id });
    } else if (ev.type === 'sling') {
      game.stats.slings++;
      addScore(game, 100);
      game.events.push({ type: 'sling' });
    } else if (ev.type === 'ramp-exit') {
      game.stats.ramps++;
      game.rampHits++;
      game.rampFlash[ev.id] = game.time;
      if (game.multiball) {
        addScore(game, JACKPOT);
        showMessage(game, `JACKPOT — ${JACKPOT.toLocaleString('en-US')}`, 2.5);
        game.events.push({ type: 'jackpot', id: ev.id });
      } else {
        game.combo = game.time <= game.comboUntil ? Math.min(5, game.combo + 1) : 1;
        game.comboUntil = game.time + 8;
        const gained = addScore(game, 1000 * game.combo);
        if (game.combo > 1) showMessage(game, `RAMP COMBO x${game.combo} — ${gained.toLocaleString('en-US')}`, 1.5);
        game.events.push({ type: 'ramp', id: ev.id });
      }
    } else if (ev.type === 'out-of-bounds') {
      // A physics bug surfaced as a lost ball: count it, never hide it.
      game.events.push({ type: 'out-of-bounds', x: ev.x, y: ev.y });
    }
  }
}

function allBallsInactive(game) {
  return game.balls.length > 0 && game.balls.every((b) => !b.active);
}

function computeBonus(game) {
  const lum = Object.values(game.lit.rollovers).filter(Boolean).length;
  const deep = Object.values(game.lit.targets).filter(Boolean).length;
  return {
    lum: lum * 500,
    deep: deep * 250,
    ramps: game.rampHits * 100,
    total: lum * 500 + deep * 250 + game.rampHits * 100,
  };
}

function onBallDrained(game) {
  if (game.multiball) {
    // Multiball ends when only one ball is left in play.
    const alive = game.balls.filter((b) => b.active).length;
    if (alive > 0) return; // still balls in play; the drained one is gone
    game.multiball = false;
  }
  if (game.time <= game.ballSaveUntil) {
    showMessage(game, 'BALL SAVED', 2);
    game.events.push({ type: 'ballsave' });
    serveBall(game);
    return;
  }
  game.bonusTally = computeBonus(game);
  game.score += game.bonusTally.total;
  game.bonusTimer = 2.5;
  game.state = 'bonus';
  game.events.push({ type: 'drain' });
}

function endBonus(game) {
  game.bonusTally = null;
  game.ballsLeft--;
  game.lit.rollovers = { L: false, U: false, M: false };
  game.rampHits = 0;
  game.combo = 0;
  if (game.ballsLeft > 0) {
    game.ballNumber++;
    serveBall(game);
    showMessage(game, `BALL ${game.ballNumber} — HOLD SPACE, RELEASE TO LAUNCH`, 3);
  } else {
    game.state = 'gameover';
    if (game.score > game.hiScore) {
      game.hiScore = game.score;
      game.newHigh = true;
    }
    game.events.push({ type: 'gameover', score: game.score, newHigh: game.newHigh });
  }
}

// The plunger lane is a safe pocket: a ball that falls back in and settles
// is served again instead of draining through the lane floor.
function checkLaneRest(game) {
  for (const ball of game.balls) {
    if (!ball.active || ball.onRamp) continue;
    const speed = Math.hypot(ball.vx, ball.vy);
    if (ball.x > 88.5 && ball.y > 120 && speed < 30) {
      ball.x = PLUNGER.x;
      ball.y = PLUNGER.restY;
      ball.vx = 0;
      ball.vy = 0;
      game.state = 'serving';
      game.plungerCharge = 0;
      return;
    }
    // Unstick: a ball nearly still outside the lane gets a nudge down.
    if (speed < 5 && ball.y < 170) {
      const still = (game._stillTime.get(ball) ?? 0) + 0.0041667;
      game._stillTime.set(ball, still);
      if (still > 4) {
        ball.vy = 60;
        game._stillTime.set(ball, 0);
      }
    } else {
      game._stillTime.set(ball, 0);
    }
  }
}

// input: { left, right, plunger, launch, start } — launch/start are edges
// (true only on the frame they happen). dt is the fixed step (1/240).
export function updateGame(game, dt, input) {
  game.time += dt;
  if (game.multiplier > 1 && game.time > game.multiplierUntil) game.multiplier = 1;
  if (game.time > game.messageUntil) game.message = '';
  game.spinnerAngle += game.spinnerVel * dt;
  game.spinnerVel *= Math.max(0, 1 - 1.5 * dt);

  const events = [];
  switch (game.state) {
    case 'attract': {
      // Demo ball with a simple auto-flipper: flip when a ball drops low.
      for (const flipper of game.flippers) {
        const near = game.balls.some((b) => {
          if (!b.active) return false;
          const nearSide = flipper.def.side === 'left' ? b.x < 50 : b.x >= 50;
          return nearSide && b.y > 120 && b.vy > 0;
        });
        flipper.pressed = near;
      }
      stepPhysics({ balls: game.balls, flippers: game.flippers }, dt, { leftFlipper: game.flippers[0].pressed, rightFlipper: game.flippers[1].pressed }, events);
      for (const ball of game.balls) {
        if (!ball.active) spawnAttractBall(game);
      }
      if (input.start) startGame(game);
      break;
    }
    case 'serving': {
      const ball = game.balls[0];
      if (ball) {
        ball.x = PLUNGER.x;
        ball.y = PLUNGER.restY;
        ball.vx = 0;
        ball.vy = 0;
      }
      if (input.plunger) {
        game.plungerHeld = true;
        game.plungerCharge = Math.min(1, game.plungerCharge + dt * 1.1);
      } else if (input.launch && game.plungerHeld) {
        const power = PLUNGER.minPower + (PLUNGER.maxPower - PLUNGER.minPower) * game.plungerCharge;
        if (ball) {
          ball.vy = -power;
          ball.vx = 0;
        }
        game.plungerHeld = false;
        game.plungerCharge = 0;
        game.ballSaveUntil = game.time + BALL_SAVE_SECONDS;
        game.skillArmed = true;
        game.skillArmedUntil = game.time + 12;
        game.state = 'playing';
        game.events.push({ type: 'launch', power });
      } else if (input.launch && !game.plungerHeld) {
        // A bare tap launches at minimum power (weak, falls back).
        if (ball) ball.vy = -PLUNGER.minPower;
        game.plungerCharge = 0;
        game.ballSaveUntil = game.time + BALL_SAVE_SECONDS;
        game.skillArmed = true;
        game.skillArmedUntil = game.time + 12;
        game.state = 'playing';
        game.events.push({ type: 'launch', power: PLUNGER.minPower });
      }
      break;
    }
    case 'playing': {
      if (input.left || input.right) {
        game.skillArmed = false;
      }
      // Ramp entries first (a ball locked to a spline skips normal physics).
      for (const ball of game.balls) {
        if (ball.active && !ball.onRamp) {
          const entered = tryEnterRamp(ball);
          if (entered) game.events.push({ type: 'ramp-enter', id: entered });
        }
      }
      stepRamps(game.balls, dt, events);
      stepPhysics(
        { balls: game.balls, flippers: game.flippers },
        dt,
        { leftFlipper: input.left, rightFlipper: input.right },
        events,
      );
      handlePhysicsEvents(game, events);
      checkSensors(game);
      checkLaneRest(game);
      if (game.state === 'playing' && allBallsInactive(game)) onBallDrained(game);
      break;
    }
    case 'bonus': {
      game.bonusTimer -= dt;
      if (game.bonusTimer <= 0) endBonus(game);
      break;
    }
    case 'gameover': {
      if (input.start) startGame(game);
      break;
    }
    default:
      break;
  }
  // Drain the event queue into the game's public list for the shell.
  for (const ev of events) game.events.push(ev);
}
