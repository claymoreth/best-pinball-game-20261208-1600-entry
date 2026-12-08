// LUMEN DEEP — ?shot= staging for the screenshots.
// Each shot puts the game into one deterministic, readable state using only
// the game's own state (no pixels borrowed, nothing composited): the staged
// state is still the game's own code rendering. The shell freezes the
// simulation after applying a shot so the screenshot catches exactly the
// staged frame. Query: ?shot=title|play|ramp|multiball&seed=N.

import { startGame } from './game.js';
import { createBall } from './physics.js';
import { RAMP_SPLINES, sampleSpline, rampHeight } from './ramps.js';

function placeBall(game, x, y, vx, vy) {
  const ball = game.balls[0];
  if (!ball) return;
  ball.x = x;
  ball.y = y;
  ball.vx = vx;
  ball.vy = vy;
  ball.active = true;
  ball.onRamp = null;
  ball.height = 0;
}

function lightAll(game) {
  game.lit.rollovers = { L: true, U: true, M: true };
  game.lit.targets = { D: true, E1: true, E2: true, P: true };
}

// Returns true when the shell should freeze the simulation after staging
// (the screenshot then shows exactly this frame).
export function applyShot(game, shot) {
  switch (shot) {
    case 'title': {
      // Attract mode, demo ball parked low-left on the table where the
      // title text does not cover it, by the CURRENT ramp mouth.
      const ball = game.balls[0];
      if (ball) {
        ball.x = 32;
        ball.y = 118;
        ball.vx = 0;
        ball.vy = 0;
      }
      game.message = '';
      game.messageUntil = 0;
      return true;
    }
    case 'play': {
      startGame(game);
      // Frozen shots never advance game.time, so the serve banner from
      // startGame would hang forever over the table — clear it here.
      game.message = '';
      game.messageUntil = 0;
      game.state = 'playing';
      game.score = 1250;
      placeBall(game, 50, 72, 140, -280);
      game.lit.rollovers = { L: true, U: true, M: false };
      game.lit.targets = { D: true, E1: false, E2: false, P: false };
      game.bumperFlash['bumper-c'] = game.time;
      game.ballSaveUntil = game.time + 15;
      game.skillArmed = false;
      return true;
    }
    case 'ramp': {
      startGame(game);
      game.message = '';
      game.messageUntil = 0;
      game.state = 'playing';
      game.score = 3400;
      game.combo = 2;
      game.multiplier = 2;
      game.multiplierUntil = game.time + 30;
      game.lit.rollovers = { L: true, U: true, M: true };
      const ball = game.balls[0];
      if (ball) {
        const spline = RAMP_SPLINES['ramp-current'];
        const p = sampleSpline(spline.points, 0.45);
        ball.x = p.x;
        ball.y = p.y;
        ball.vx = 0;
        ball.vy = 0;
        ball.active = true;
        ball.onRamp = { rampId: 'ramp-current', t: 0.45, speed: 420, ox: 0, oy: 0 };
        ball.height = rampHeight(0.45);
      }
      game.ballSaveUntil = game.time + 15;
      game.skillArmed = false;
      return true;
    }
    case 'multiball': {
      startGame(game);
      game.message = '';
      game.messageUntil = 0;
      game.state = 'playing';
      game.multiball = true;
      game.score = 25400;
      lightAll(game);
      game.balls = [
        createBall(42, 66, -160, -240),
        createBall(58, 52, 180, -200),
        createBall(50, 92, 60, 260),
      ];
      game.balls.forEach((b, i) => { b.id = 100 + i; });
      game.bumperFlash['bumper-a'] = game.time;
      game.bumperFlash['bumper-b'] = game.time;
      game.bumperFlash['bumper-c'] = game.time;
      game.rampFlash['ramp-current'] = game.time;
      game.rampFlash['ramp-trench'] = game.time;
      game.ballSaveUntil = game.time + 15;
      game.skillArmed = false;
      return true;
    }
    default:
      return false;
  }
}

export function readShotParams(search) {
  const params = new URLSearchParams(search);
  return {
    shot: params.get('shot') || null,
    seed: Number.parseInt(params.get('seed') || '1', 10) || 1,
  };
}
