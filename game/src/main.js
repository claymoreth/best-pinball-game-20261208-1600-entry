// NEON ABYSS — The Last Light. Entry point (Stage 1: core).
// Boots the renderer + game, runs a fixed-step accumulator on top of
// THREE.Timer (r183+), resizes with the container, and supports the
// ?shot=cover|gameplay|overdrive|gameover staging states used by the
// screenshot harness (game.stageShot). No network, no build step.

import * as THREE from 'three';
import { createGame } from './game.js';

const container = document.getElementById('game-container');
const app = createGame(container);
const { renderer, scene, camera } = app.renderer;

// Fixed-step accumulator: physics runs at a stable 120 Hz while the
// physics module substeps at 240 Hz internally.
let acc = 0;
let frames = 0;
const STEP = 1 / 120;
const timer = new THREE.Timer();

renderer.setAnimationLoop(() => {
  timer.update();
  const rawDt = Math.min(Math.max(timer.getDelta(), 0), 0.1);
  const dt = rawDt * app.timeScale();
  acc = Math.min(acc + dt, 0.25);
  while (acc >= STEP) {
    app.update(STEP);
    acc -= STEP;
  }
  renderer.render(scene, camera);
  frames += 1;
  if (frames === 3) window.__shotReady = true;
});

function resize() {
  const w = container.clientWidth;
  const h = container.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  app.renderer.resize(w, h);
}
new ResizeObserver(resize).observe(container);
window.addEventListener('resize', resize);
resize();

// ?shot= staging (screenshots only — never used by normal play).
const shot = new URLSearchParams(window.location.search).get('shot');
if (shot) app.stageShot(shot);

window.__neon = {
  app,
  version: 'neon-abyss-stage2',
  shot: shot ?? null,
};
