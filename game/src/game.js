// NEON ABYSS — game.js
// Game state machine + wiring: physics events -> scoring -> audio -> render
// -> HUD. Owns the flow: title -> launch -> playing -> paused / game over,
// multiball, last-chance saves, tilt, wave banners and the high score.
// The renderer's meshes are a view; this module owns the rules.

import { buildWorld, refillWorld, launchBall, liveBalls, LAUNCH_POS } from './table.js';
import { stepWorld } from './physics.js';
import {
  createScoring, award, chainHit, tickScoring, reactorHit, collectJackpot,
  lightRollover, laneLitForWave, waveBumperBoost, waveSlingBoost,
  BASE_SCORE, WAVE_NAMES,
} from './scoring.js';
import { createAudio } from './audio.js';
import { createInput } from './input.js';
import { createRenderer } from './render.js';

const BEST_KEY = 'neonAbyssBest';
const PERFECT_MIN = 0.82;
const PERFECT_MAX = 0.95;

export function createGame(container) {
  const world = buildWorld();
  const scoring = createScoring();
  const audio = createAudio();
  audio.loadMuted();
  const renderer = createRenderer(container, world);

  // ---- HUD handles (defined in index.html) ----
  const $ = (id) => document.getElementById(id);
  const hud = {
    score: $('hud-score'), best: $('hud-best'), wave: $('hud-wave'),
    mult: $('hud-mult'), balls: $('hud-balls'), reactorFill: $('hud-reactor-fill'),
    reactorLabel: $('hud-reactor-label'), banner: $('hud-banner'),
    bannerTitle: $('hud-banner-title'), bannerSub: $('hud-banner-sub'),
    combo: $('hud-combo'), nudge: $('hud-nudge'),
    launchMeter: $('launch-meter'), launchFill: $('launch-fill'),
    title: $('overlay-title'), gameover: $('overlay-gameover'), pause: $('overlay-pause'),
    titleBest: $('title-best'), goScore: $('go-score'), goBest: $('go-best'),
    goWave: $('go-wave'), goJackpots: $('go-jackpots'), goCombo: $('go-combo'),
    btnStart: $('btn-start'), btnAgain: $('btn-again'), btnSound: $('btn-sound'),
    btnSoundTitle: $('btn-sound-title'),
  };
  try { scoring.best = parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0; } catch { /* ignore */ }

  const game = {
    mode: 'title', // 'title' | 'launch' | 'playing' | 'paused' | 'gameover'
    modeBeforePause: 'playing',
    ballsLeft: 3,
    time: 0,
    frozen: false, // screenshot staging: render but do not simulate
    hitStopUntil: 0,
    lastFlipperGameAt: -1, // GAME-time seconds of the last flipper press;
    // the Last Chance window is measured in game time (see lastChanceCheck).
    lastFlipperSide: 'left',
    lastFlipperSoundAt: 0,
    lastReactorAt: -1,
    lastWallSoundAt: 0,
    perfectLaunchAt: -1,
    bannerUntil: 0,
    lastHud: {},
  };

  // ---- banners & HUD ----
  let bannerTimer = 0;
  function showBanner(title, sub, color = '#00ffee') {
    hud.bannerTitle.textContent = title;
    hud.bannerSub.textContent = sub || '';
    hud.banner.style.borderColor = color;
    hud.bannerTitle.style.color = color;
    hud.banner.classList.remove('hidden');
    bannerTimer = 1.7;
  }
  function hideBanner() { hud.banner.classList.add('hidden'); }

  function setHudText(el, key, value) {
    if (!el || game.lastHud[key] === value) return;
    game.lastHud[key] = value;
    el.textContent = value;
  }
  function updateHud() {
    setHudText(hud.score, 'score', scoring.score.toLocaleString('en-US'));
    setHudText(hud.best, 'best', `BEST ${scoring.best.toLocaleString('en-US')}`);
    // Title screen BEST (BUG-2): hud.titleBest was declared but never
    // assigned, so the title always showed BEST 0. It is refreshed here
    // every frame, so boot (localStorage best) and a new best after game
    // over both show up.
    setHudText(hud.titleBest, 'titleBest', `BEST ${scoring.best.toLocaleString('en-US')}`);
    setHudText(hud.wave, 'wave', `WAVE ${scoring.wave} — ${WAVE_NAMES[scoring.wave - 1]}`);
    setHudText(hud.mult, 'mult', `x${scoring.multiplier}`);
    hud.mult.classList.toggle('hot', scoring.multiplier >= 3);
    const balls = '●'.repeat(Math.max(0, game.ballsLeft)) + '○'.repeat(Math.max(0, 3 - game.ballsLeft));
    setHudText(hud.balls, 'balls', balls);
    if (hud.reactorFill) hud.reactorFill.style.width = `${scoring.reactorCharge}%`;
    setHudText(
      hud.reactorLabel, 'reactor',
      scoring.overdriveActive ? 'OVERDRIVE!' : `REACTOR ${Math.floor(scoring.reactorCharge)}%`,
    );
    hud.reactorLabel.classList.toggle('hot', scoring.overdriveActive);
    setHudText(hud.combo, 'combo', scoring.multiplier > 1 ? `COMBO x${scoring.multiplier}` : '');
    hud.combo.classList.toggle('hidden', scoring.multiplier <= 1);
    const dots = '▮'.repeat(input.state.nudgeCharges) + '▯'.repeat(3 - input.state.nudgeCharges);
    setHudText(hud.nudge, 'nudge', `NUDGE ${dots}`);
    if (hud.launchFill) {
      hud.launchFill.style.width = `${Math.round(input.state.launchPower * 100)}%`;
      hud.launchFill.classList.toggle('perfect', input.state.launchPower >= PERFECT_MIN && input.state.launchPower <= PERFECT_MAX);
    }
    hud.launchMeter.classList.toggle('hidden', game.mode !== 'launch');
  }

  // ---- flow ----
  function newBallInLane() {
    world.balls.length = 0;
    // Fresh ball: buildWorld's ball is gone with the old world; make one here.
    world.balls.push({
      x: LAUNCH_POS.x, y: LAUNCH_POS.y, vx: 0, vy: 0, r: 11,
      state: 'lane', ramp: null, saveUsed: false, stuckTime: 0,
      prevX: LAUNCH_POS.x, prevY: LAUNCH_POS.y,
      stillX: LAUNCH_POS.x, stillY: LAUNCH_POS.y, stillTime: 0,
    });
  }

  function startGame() {
    // One mutable world object, shared with the renderer from creation:
    // refill it in place so every reference (renderer, tests, multiball)
    // keeps seeing the same balls array.
    refillWorld(world);
    Object.assign(scoring, createScoring(), { best: scoring.best });
    game.ballsLeft = 3;
    game.time = 0;
    game.frozen = false;
    game.perfectLaunchAt = -1;
    game.hitStopUntil = 0;
    game.mode = 'launch';
    hud.title.classList.add('hidden');
    hud.gameover.classList.add('hidden');
    hud.pause.classList.add('hidden');
    updateHud();
  }

  function gameOver() {
    game.mode = 'gameover';
    if (scoring.score > scoring.best) {
      scoring.best = scoring.score;
      try { localStorage.setItem(BEST_KEY, String(scoring.best)); } catch { /* ignore */ }
    }
    hud.goScore.textContent = scoring.score.toLocaleString('en-US');
    hud.goBest.textContent = scoring.best.toLocaleString('en-US');
    hud.goWave.textContent = `${scoring.highestWave} — ${WAVE_NAMES[scoring.highestWave - 1]}`;
    hud.goJackpots.textContent = String(scoring.jackpots);
    hud.goCombo.textContent = `x${Math.max(1, multiplierOfBestCombo())}`;
    hud.gameover.classList.remove('hidden');
    audio.gameOver();
    updateHud();
  }
  function multiplierOfBestCombo() {
    return Math.min(10, 1 + Math.floor(scoring.bestCombo / 2));
  }

  function nextBallOrGameOver() {
    game.ballsLeft -= 1;
    if (game.ballsLeft <= 0) { gameOver(); return; }
    newBallInLane();
    game.mode = 'launch';
    updateHud();
  }

  function startMultiball() {
    if (scoring.multiball) return;
    scoring.multiball = true;
    scoring.multiballJackpotTaken = false;
    // Drop drained balls first: the renderer has exactly three ball meshes.
    world.balls = world.balls.filter((b) => b.state !== 'drained');
    const spots = [{ x: 200, y: 130, vx: -90 }, { x: 280, y: 130, vx: 90 }];
    for (const s of spots) {
      world.balls.push({
        x: s.x, y: s.y, vx: s.vx, vy: 60, r: 11, state: 'play',
        ramp: null, saveUsed: false, stuckTime: 0, prevX: s.x, prevY: s.y,
        stillX: s.x, stillY: s.y, stillTime: 0,
      });
    }
    audio.multiball();
    showBanner('MULTIBALL!', 'Three balls — reactor pays 15,000', '#ffc94d');
    renderer.addTrauma(0.5);
    renderer.spawnBurst(240, 430, 0xffc94d, 48, 420);
    renderer.spawnShockwave(240, 430, 0xffc94d, 260);
  }

  // ---- input handlers ----
  const input = createInput({
    onFlipper(side) {
      game.lastFlipperGameAt = game.time;
      game.lastFlipperSide = side;
      if (game.mode === 'title' || game.mode === 'gameover') return;
      if (performance.now() / 1000 - game.lastFlipperSoundAt > 0.06) {
        game.lastFlipperSoundAt = performance.now() / 1000;
        audio.flipper();
      }
    },
    onSpaceDown() {
      audio.ensure();
      if (game.mode === 'title') { startGame(); return; }
      if (game.mode === 'gameover') { startGame(); return; }
    },
    onSpaceUp(power) {
      if (game.mode !== 'launch') return;
      const ball = world.balls.find((b) => b.state === 'lane');
      if (!ball) return;
      const perfect = power >= PERFECT_MIN && power <= PERFECT_MAX;
      launchBall(ball, power);
      audio.launch(power);
      game.mode = 'playing';
      if (perfect) {
        game.perfectLaunchAt = game.time;
        showBanner('PERFECT LAUNCH', 'Reach the top for +5,000', '#ffc94d');
      }
    },
    onNudge() {
      if (game.mode !== 'playing') return;
      for (const b of liveBalls(world)) {
        b.vx += (b.x < 240 ? 150 : -150);
        b.vy -= 40;
      }
      renderer.addTrauma(0.35);
      audio.wall();
    },
    onTilt() {
      audio.tilt();
      showBanner('TILT!', 'Flippers dead — play clean', '#ff4d6a');
      renderer.addTrauma(0.7);
    },
    onPause() {
      if (game.mode === 'playing' || game.mode === 'launch') {
        game.modeBeforePause = game.mode;
        game.mode = 'paused';
        hud.pause.classList.remove('hidden');
      } else if (game.mode === 'paused') {
        game.mode = game.modeBeforePause;
        hud.pause.classList.add('hidden');
      }
    },
    onRestart() {
      if (game.mode !== 'title') startGame();
    },
    onMute() {
      audio.setMuted(!audio.muted);
      syncSoundButtons();
    },
    onConfirm() {
      if (game.mode === 'title' || game.mode === 'gameover') startGame();
    },
  });

  function syncSoundButtons() {
    // Short label (no colon) so it fits one line in the 182px panel (Stage 2).
    const label = audio.muted ? 'SOUND OFF (M)' : 'SOUND ON (M)';
    if (hud.btnSound) hud.btnSound.textContent = label;
    if (hud.btnSoundTitle) hud.btnSoundTitle.textContent = label;
  }
  syncSoundButtons();

  // Buttons (mouse).
  hud.btnStart?.addEventListener('click', () => { audio.ensure(); startGame(); });
  hud.btnAgain?.addEventListener('click', () => { audio.ensure(); startGame(); });
  hud.btnSound?.addEventListener('click', () => { audio.ensure(); audio.setMuted(!audio.muted); syncSoundButtons(); });
  hud.btnSoundTitle?.addEventListener('click', () => { audio.ensure(); audio.setMuted(!audio.muted); syncSoundButtons(); });

  input.attach(renderer.renderer.domElement);

  // ---- physics events -> rules ----
  function handleEvents() {
    const evs = world.events.splice(0, world.events.length);
    for (const ev of evs) {
      switch (ev.type) {
        case 'wall': {
          // Soft tick, throttled (Stage 2): a fast ball rattles along walls
          // at 240 Hz, so one tick per 70 ms of game time is the cap.
          if (game.time - game.lastWallSoundAt < 0.07) break;
          game.lastWallSoundAt = game.time;
          audio.wall();
          break;
        }
        case 'bumper': {
          // Anti-spam: only fast impacts feed the combo chain.
          if (ev.speed > 300) chainHit(scoring, game.time);
          const total = award(scoring, BASE_SCORE.bumper, 'BUMPER', ev.x, ev.y);
          renderer.flashBumper(ev.id);
          renderer.spawnBurst(ev.x, ev.y, 0x00ffee, 18, 300);
          renderer.spawnShockwave(ev.x, ev.y, 0x00ffee, 200);
          renderer.popup(`+${total.toLocaleString('en-US')}`, ev.x, ev.y - 20, '#7dffce');
          renderer.addTrauma(0.22);
          audio.bumper();
          break;
        }
        case 'target': {
          chainHit(scoring, game.time);
          const bonus = ev.id === 'bonusR';
          const base = bonus ? (scoring.wave >= 2 ? BASE_SCORE.bonusTarget : BASE_SCORE.target) : BASE_SCORE.target;
          const total = award(scoring, base, bonus ? 'BONUS TARGET' : 'TARGET', ev.x, ev.y);
          renderer.spawnBurst(ev.x, ev.y, 0xff2fd6, 14, 240);
          renderer.popup(`+${total.toLocaleString('en-US')}`, ev.x, ev.y - 16, '#ff7ae2');
          audio.target();
          break;
        }
        case 'spinnerScore': {
          const total = award(scoring, BASE_SCORE.spinner, 'SPINNER', ev.x, ev.y);
          renderer.popup(`+${total}`, ev.x, ev.y - 16, '#ffc94d');
          audio.spinner();
          break;
        }
        case 'sensor': {
          if (ev.kind === 'rollover') {
            const key = { rollN1: 'N1', rollE: 'E', rollO: 'O', rollN2: 'N2' }[ev.id];
            const done = lightRollover(scoring, ev.id);
            if (done) {
              // Celebrate the full set, then clear the letters: the scoring
              // map already reset for the next set.
              for (const k of ['rollN1', 'rollE', 'rollO', 'rollN2']) renderer.setRollover(k, true);
              setTimeout(() => {
                for (const k of ['rollN1', 'rollE', 'rollO', 'rollN2']) renderer.setRollover(k, false);
              }, 700);
              audio.rollover();
              startMultiball();
            } else {
              renderer.setRollover(ev.id, scoring.rollovers[key]);
              audio.rollover();
            }
          } else if (ev.kind === 'lane') {
            if (laneLitForWave(scoring, ev.id)) {
              chainHit(scoring, game.time);
              const total = award(scoring, BASE_SCORE.lane, 'BONUS LANE', ev.x, ev.y);
              renderer.popup(`+${total.toLocaleString('en-US')}`, ev.x, ev.y - 16, '#ffc94d');
            }
            audio.rollover();
          }
          break;
        }
        case 'reactor': {
          // Rate-limit charge hits: one per 150 ms of game time.
          if (game.time - game.lastReactorAt < 0.15) break;
          game.lastReactorAt = game.time;
          const res = reactorHit(scoring, game.time);
          if (res === 'overdrive') {
            audio.overdrive();
            showBanner('REACTOR OVERDRIVE!', 'All scores x2 for 12 seconds', '#ffc94d');
            renderer.addTrauma(0.6);
            renderer.spawnBurst(240, 430, 0xffc94d, 60, 480);
            renderer.spawnShockwave(240, 430, 0xffc94d, 320);
            // Micro-fix: (240,350) put the popup's right edge onto a ball
            // staged at (330,340); (210,360) clears all three staged balls
            // and stays clear of the jackpot popup at (240,510).
            renderer.popup('OVERDRIVE!', 210, 360, '#ffc94d');
          } else if (res === 'jackpot') {
            chainHit(scoring, game.time);
            const isMulti = scoring.multiball && !scoring.multiballJackpotTaken;
            const base = isMulti ? BASE_SCORE.multiballJackpot : BASE_SCORE.reactorJackpot;
            if (isMulti) scoring.multiballJackpotTaken = true;
            const total = award(scoring, base, isMulti ? 'MULTIBALL JACKPOT' : 'REACTOR JACKPOT', 240, 380);
            const wave = collectJackpot(scoring);
            audio.jackpot();
            showBanner(
              isMulti ? 'MULTIBALL JACKPOT!' : 'REACTOR JACKPOT!',
              `+${total.toLocaleString('en-US')} — Wave ${wave}: ${WAVE_NAMES[wave - 1]}`,
              '#ffc94d',
            );
            renderer.addTrauma(0.85);
            renderer.spawnBurst(240, 430, 0xffc94d, 80, 560);
            renderer.spawnShockwave(240, 430, 0xffc94d, 380);
            // Jackpot popup sits BELOW the reactor (240,510), not next to
            // the OVERDRIVE! popup at (210,360): a jackpot collected
            // <1 s after overdrive used to spawn both popups on top of
            // each other in the middle of the table (BUG-3).
            renderer.popup(`+${total.toLocaleString('en-US')}`, 240, 510, '#ffc94d');
            game.hitStopUntil = performance.now() + 90;
            audio.wave();
          } else {
            audio.reactor();
            renderer.spawnBurst(ev.x, ev.y, 0xff2fd6, 8, 200);
          }
          break;
        }
        case 'rampEnter':
          audio.ramp();
          renderer.flashRamp(ev.id);
          break;
        case 'rampExit': {
          chainHit(scoring, game.time);
          const total = award(scoring, BASE_SCORE.ramp, 'RAMP', 240, 160);
          renderer.popup(`RAMP +${total.toLocaleString('en-US')}`, 240, 160, '#7dffce');
          renderer.spawnBurst(240, 140, 0x19c8ff, 18, 320);
          renderer.addTrauma(0.2);
          break;
        }
        case 'sling':
          audio.wall();
          renderer.spawnBurst(ev.x, ev.y, 0x8b5cf6, 6, 180);
          break;
        case 'drain': {
          audio.drain();
          const live = liveBalls(world);
          if (live.length > 0) {
            if (scoring.multiball && live.length <= 1) scoring.multiball = false;
            break; // multiball continues with the remaining balls
          }
          if (scoring.multiball) scoring.multiball = false;
          nextBallOrGameOver();
          break;
        }
        default: break;
      }
    }
  }

  // ---- last chance: a well-timed flipper flick near the drain gap -------
  // BUG-4 fixes: (a) the window is measured in GAME time, not real time —
  // the loop is frame-bound, so at headless ~4 fps one real frame lasts
  // ~250 ms and a 0.14 s real-time window could expire before the next
  // update ever ran; game time advances only with the simulation, so the
  // window is frame-rate independent. (b) The check runs BEFORE stepWorld
  // in update() (see below): the flipper collision inside stepWorld flips
  // vy negative, which voided the vy > 0 condition, so a save could only
  // trigger in a sliver near the tip that the flipper did not touch.
  function lastChanceCheck() {
    if (game.mode !== 'playing') return;
    if (game.time - game.lastFlipperGameAt > 0.14) return;
    for (const b of liveBalls(world)) {
      if (b.state !== 'play' || b.saveUsed) continue;
      if (b.y < 745 || b.y > 800 || b.vy <= 0) continue;
      if (Math.abs(b.x - 240) > 78) continue;
      const f = world.flippers[game.lastFlipperSide === 'left' ? 0 : 1];
      const tipX = f.px + Math.cos(f.angle) * f.len;
      const tipY = f.py + Math.sin(f.angle) * f.len;
      const d = Math.hypot(b.x - tipX, b.y - tipY);
      if (d > 72) continue;
      b.saveUsed = true;
      b.vy = -780;
      b.vx = (240 - b.x) * 6;
      renderer.popup('LAST CHANCE!', b.x, b.y - 30, '#ffc94d');
      renderer.spawnBurst(b.x, b.y, 0xffc94d, 16, 300);
      audio.save();
      showBanner('LAST CHANCE!', 'Saved by the flipper', '#ffc94d');
      break;
    }
  }

  // ---- lane recapture: a lone ball that falls back into the shooter lane --
  function laneRecaptureCheck() {
    const live = liveBalls(world);
    if (live.length !== 1) return;
    const b = live[0];
    // Only a ball FALLING back down the lane is recaptured (vy > 0). A
    // freshly launched ball climbs through this same zone with vy < 0 and
    // must never be grabbed on its first frames out of the plunger.
    if (b.state === 'play' && b.vy > 0 && b.x > 432 && b.y > 740) {
      b.state = 'lane';
      b.x = LAUNCH_POS.x; b.y = LAUNCH_POS.y;
      b.vx = 0; b.vy = 0;
      game.mode = 'launch';
    }
  }

  // ---- perfect launch window ----
  function perfectLaunchCheck() {
    if (game.perfectLaunchAt < 0) return;
    if (game.time - game.perfectLaunchAt > 1.5) { game.perfectLaunchAt = -1; return; }
    const b = world.balls.find((x) => x.state === 'play');
    if (b && b.y < 100) {
      game.perfectLaunchAt = -1;
      chainHit(scoring, game.time);
      const total = award(scoring, BASE_SCORE.skillShot, 'SKILL SHOT', 240, 90);
      renderer.popup(`SKILL SHOT +${total.toLocaleString('en-US')}`, 240, 90, '#ffc94d');
      renderer.spawnBurst(240, 90, 0xffc94d, 24, 360);
      audio.jackpot();
    }
  }

  // ---- per-frame update (called by main.js with a clamped real dt) -------
  function update(dt) {
    input.update(dt);
    // Flipper targets follow held keys (tilt kills them briefly).
    const tilted = input.isTilted();
    world.flippers[0].pressed = input.state.left && !tilted;
    world.flippers[1].pressed = input.state.right && !tilted;

    if (game.mode === 'playing' || game.mode === 'launch') {
      // Frozen (screenshot staging) still renders, but nothing simulates:
      // the staged score, wave, balls and banner stay exactly as set.
      if (!game.frozen) {
        game.time += dt;
        // Wave-scaled physics: bumpers and slings get hotter each wave.
        world.bumperBoost = waveBumperBoost(scoring);
        world.slingBoost = waveSlingBoost(scoring);
        // Last Chance runs BEFORE stepWorld on pre-collision ball state
        // (BUG-4b): a flipper hit inside stepWorld flips vy negative and
        // would void the save's vy > 0 condition.
        lastChanceCheck();
        stepWorld(world, dt);
        handleEvents();
        tickScoring(scoring, dt, game.time);
        laneRecaptureCheck();
        perfectLaunchCheck();
        if (bannerTimer > 0) {
          bannerTimer -= dt;
          if (bannerTimer <= 0) hideBanner();
        }
        // A live ball sitting in the lane while playing means launch state.
        if (game.mode === 'playing' && world.balls.some((b) => b.state === 'lane')) {
          game.mode = 'launch';
        }
      }
    }

    updateHud();
    renderer.update(
      { balls: world.balls, wave: scoring.wave, reactorCharge: scoring.reactorCharge, overdrive: scoring.overdriveActive },
      dt, game.time, game.frozen,
    );
  }

  function timeScale() {
    return performance.now() < game.hitStopUntil ? 0.15 : 1;
  }

  // ---- screenshot staging (?shot=) ----------------------------------------
  function stageShot(shot) {
    startGame();
    if (shot === 'cover') {
      const b = world.balls[0];
      b.state = 'play'; b.x = 240; b.y = 520; b.vx = -160; b.vy = -420;
      scoring.score = 12500;
      scoring.wave = 2;
      scoring.multiplier = 3;
      scoring.combo = 5;
      scoring.reactorCharge = 64;
      game.mode = 'playing';
      renderer.setTrail(b.x, b.y, b.vx, b.vy);
      renderer.spawnBurst(150, 290, 0x00ffee, 18, 320);
      renderer.spawnBurst(240, 430, 0xff2fd6, 14, 260);
    } else if (shot === 'gameplay') {
      const b = world.balls[0];
      b.state = 'play'; b.x = 178; b.y = 330; b.vx = 220; b.vy = -260;
      scoring.score = 3400;
      scoring.multiplier = 2;
      scoring.combo = 3;
      game.mode = 'playing';
      renderer.setTrail(b.x, b.y, b.vx, b.vy);
      renderer.flashBumper('bumperL');
      renderer.spawnBurst(150, 290, 0x00ffee, 22, 340);
      renderer.popup('+1,000', 150, 260, '#7dffce');
    } else if (shot === 'overdrive') {
      scoring.score = 25400;
      scoring.wave = 3;
      scoring.multiplier = 5;
      scoring.combo = 9;
      scoring.reactorCharge = 100;
      scoring.overdriveActive = true;
      scoring.overdriveUntil = game.time + 12;
      scoring.multiball = true;
      const b = world.balls[0];
      b.state = 'play'; b.x = 200; b.y = 480; b.vx = 140; b.vy = -300;
      world.balls.push({
        x: 290, y: 420, vx: -180, vy: -240, r: 11, state: 'play',
        ramp: null, saveUsed: false, stuckTime: 0, prevX: 290, prevY: 420,
        stillX: 290, stillY: 420, stillTime: 0,
      });
      // Stage 3: moved off the reactor's centre line — the old spot
      // (240,300) sat inside the reactor halo and the glow swallowed it.
      world.balls.push({
        x: 330, y: 340, vx: -180, vy: -140, r: 11, state: 'play',
        ramp: null, saveUsed: false, stuckTime: 0, prevX: 330, prevY: 340,
        stillX: 330, stillY: 340, stillTime: 0,
      });
      game.mode = 'playing';
      renderer.spawnBurst(240, 430, 0xffc94d, 50, 500);
      renderer.spawnBurst(150, 290, 0x00ffee, 16, 300);
      renderer.popup('OVERDRIVE!', 210, 360, '#ffc94d');
      showBanner('REACTOR OVERDRIVE!', 'All scores x2 — Multiball live', '#ffc94d');
    } else if (shot === 'gameover') {
      scoring.score = 42150;
      scoring.best = Math.max(scoring.best, 42150);
      scoring.wave = 3; // top bar matches the panel's highest wave
      scoring.multiplier = 7; // best combo 12 hits -> x7
      scoring.highestWave = 3;
      scoring.jackpots = 2;
      scoring.bestCombo = 12;
      game.ballsLeft = 0; // all three balls lost
      gameOver();
    }
    game.frozen = true; // hold the staged state exactly for the screenshot
    updateHud();
  }

  return {
    game, world, scoring, audio, input, renderer,
    startGame, update, timeScale, stageShot, showBanner,
    get mode() { return game.mode; },
  };
}
