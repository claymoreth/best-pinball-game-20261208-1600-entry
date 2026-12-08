// LUMEN DEEP — boot, fixed-step loop, HUD wiring.
// The simulation runs at a fixed 240 Hz regardless of frame rate; the
// renderer only draws. HUD is a DOM overlay updated from game state.

import { createGame, updateGame } from './game.js';
import { createRenderer } from './render.js';
import { createInput, attachInput, clearEdges } from './input.js';
import { unlock, playSound, setMuted, isMuted } from './audio.js';
import { applyShot, readShotParams } from './shots.js';

const STEP = 1 / 240;

function loadHiScore() {
  try {
    const v = window.localStorage.getItem('lumendeep_highscore');
    const n = v === null ? 0 : Number.parseInt(v, 10);
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

function saveHiScore(value) {
  try {
    window.localStorage.setItem('lumendeep_highscore', String(value));
  } catch {
    // Private mode / no storage: the high score just does not persist.
  }
}

const $ = (id) => document.getElementById(id);
const els = {
  score: $('score'),
  hiscore: $('hiscore'),
  ball: $('ball'),
  ballsLeft: $('balls-left'),
  multiplier: $('multiplier'),
  ballsave: $('ballsave'),
  banner: $('banner'),
  plunger: $('plunger'),
  plungerFill: $('plunger-fill'),
  attract: $('overlay-attract'),
  bonus: $('overlay-bonus'),
  bonusLines: $('bonus-lines'),
  gameover: $('overlay-gameover'),
  finalScore: $('final-score'),
  finalHigh: $('final-high'),
  pause: $('overlay-pause'),
  mute: $('mute-state'),
  hint: $('hint'),
};

function fmt(n) {
  return n.toLocaleString('en-US');
}

export function boot() {
  const canvas = document.getElementById('game');
  const { shot, seed } = readShotParams(window.location.search);
  const game = createGame({ seed, hiScore: loadHiScore() });
  const view = createRenderer(canvas);
  const input = createInput();

  let paused = false;
  let frozen = false;
  if (shot) frozen = applyShot(game, shot);

  attachInput(canvas, input, {
    onGesture: () => unlock(),
    onFlipper: () => playSound('flipper'),
  });

  // Exposed for debugging and for the Playwright playtest.
  window.__lumen = { game, input, view };

  const soundFor = {
    bumper: 'bumper', target: 'target', sling: 'sling', spin: 'spin',
    'ramp-enter': 'ramp-enter', ramp: 'ramp', launch: 'launch',
    skill: 'skill', lock: 'lock', fanfare: 'fanfare', jackpot: 'jackpot',
    ballsave: 'ballsave', drain: 'drain', start: 'start', gameover: 'gameover',
  };

  function drainEvents() {
    for (const ev of game.events) {
      const sound = soundFor[ev.type];
      if (sound) playSound(sound);
      if (ev.type === 'bumper') view.addTrauma(0.22);
      if (ev.type === 'jackpot') view.addTrauma(0.5);
      if (ev.type === 'gameover' && ev.newHigh) saveHiScore(ev.score);
    }
    game.events.length = 0;
  }

  function syncHud() {
    els.score.textContent = fmt(game.score);
    els.hiscore.textContent = fmt(Math.max(game.hiScore, game.score));
    els.ball.textContent = `BALL ${game.ballNumber}`;
    els.ballsLeft.textContent = '●'.repeat(Math.max(0, game.ballsLeft)) + '○'.repeat(Math.max(0, 3 - game.ballsLeft));
    const mult = game.multiplier > 1;
    els.multiplier.style.display = mult ? 'inline-block' : 'none';
    if (mult) els.multiplier.textContent = `${game.multiplier}X SCORING`;
    const saving = game.state === 'playing' && game.time <= game.ballSaveUntil;
    els.ballsave.style.display = saving ? 'inline-block' : 'none';
    if (saving) els.ballsave.textContent = `BALL SAVE ${Math.max(0, Math.ceil(game.ballSaveUntil - game.time))}s`;

    const banner = game.message && game.time <= game.messageUntil ? game.message : '';
    els.banner.textContent = banner;
    els.banner.style.display = banner ? 'block' : 'none';

    const serving = game.state === 'serving';
    els.plunger.style.display = serving ? 'block' : 'none';
    if (serving) els.plungerFill.style.height = `${Math.round(game.plungerCharge * 100)}%`;

    els.attract.style.display = game.state === 'attract' ? 'flex' : 'none';
    els.pause.style.display = paused ? 'flex' : 'none';

    if (game.state === 'bonus' && game.bonusTally) {
      els.bonus.style.display = 'flex';
      const t = game.bonusTally;
      els.bonusLines.innerHTML =
        `<div>LANES &amp; TARGETS <span>${fmt(t.lum + t.deep)}</span></div>` +
        `<div>RAMPS <span>${fmt(t.ramps)}</span></div>` +
        `<div class="total">BONUS <span>${fmt(t.total)}</span></div>`;
    } else {
      els.bonus.style.display = 'none';
    }

    if (game.state === 'gameover') {
      els.gameover.style.display = 'flex';
      els.finalScore.textContent = fmt(game.score);
      els.finalHigh.textContent = game.newHigh ? 'NEW HIGH SCORE!' : `HIGH SCORE ${fmt(game.hiScore)}`;
    } else {
      els.gameover.style.display = 'none';
    }

    els.mute.textContent = isMuted() ? 'MUTED (M)' : 'SOUND ON (M)';
  }

  let last = performance.now();
  let acc = 0;
  let frames = 0;

  function frame(now) {
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    frames++;

    if (input.pause) {
      paused = !paused;
      input.pause = false;
    }
    if (input.mute) {
      setMuted(!isMuted());
      input.mute = false;
    }

    if (!paused && !frozen) {
      acc += dt;
      let edgesCleared = false;
      let steps = 0;
      while (acc >= STEP && steps < 40) {
        updateGame(game, STEP, input);
        acc -= STEP;
        steps++;
        if (!edgesCleared) {
          clearEdges(input);
          edgesCleared = true;
        }
      }
      if (steps >= 40) acc = 0; // a long stall drops time rather than spiralling
      if (!edgesCleared) clearEdges(input);
    } else {
      clearEdges(input);
      acc = 0;
    }

    drainEvents();
    syncHud();
    view.update(game, dt);
    requestAnimationFrame(frame);
  }

  syncHud();
  requestAnimationFrame(frame);
}

boot();
