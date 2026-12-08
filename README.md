# LUMEN DEEP — Bioluminescent Abyss Pinball

[![make.fun](https://make.fun/badge/best-pinball-game-20261208-1600.svg)](https://make.fun/bounty/best-pinball-game-20261208-1600)
[![rank](https://make.fun/badge/best-pinball-game-20261208-1600/claymoreth/best-pinball-game-20261208-1600-entry/rank.svg)](https://make.fun/bounty/best-pinball-game-20261208-1600)
[![reward](https://make.fun/badge/best-pinball-game-20261208-1600/claymoreth/best-pinball-game-20261208-1600-entry/reward.svg)](https://make.fun/bounty/best-pinball-game-20261208-1600)

A 2.5D pinball game set in the deep sea, built for the [make.fun best pinball game bounty](https://make.fun/bounty/best-pinball-game-20261208-1600). The ball is a pearl of light, the bumpers are glowing jellyfish, the ramps are ocean currents, and the drain is the abyss.

## How to play

Open `game/index.html` in a desktop browser (or serve `game/` with any static server). No network needed — everything loads from inside `game/`.

- **Z** / **Left arrow** — left flipper; **/** / **Right arrow** — right flipper
- **Space (hold)** — charge the plunger, **release** to launch
- **Enter** — start / restart; **P** — pause; **M** — mute
- Mouse: click the left/right half for flippers; hold the far-right strip to charge the plunger. Touch works the same way.

## The table

- **Plunger lane + skill shot**: launch up the right lane and light the L-U-M rollovers at the top — all three lit means 2X scoring for 30 seconds, and lighting all three off the launch pays a skill-shot bonus up to 5,000.
- **3 jellyfish pop bumpers** (100 pts each), **spinner** (100 pts per spin).
- **2 ramps**: CURRENT (left) and TRENCH (right) — genuinely elevated lanes the ball rides on a spline, 1,000 pts times a combo multiplier up to 5X for consecutive ramp shots within 8 seconds.
- **D-E-E-P standup targets** (left bank): completing all four locks a ball; three locks start **MULTIBALL** with three balls and a **25,000 jackpot** on the ramps.
- Slingshots, inlane/outlane lights, **ball save** for the first 15 seconds of each ball, 3 balls per game, bonus tally at the drain, and a persistent high score.

## Tech

- Custom hand-written 2D circle physics: fixed 240 Hz timestep, substepped against tunnelling, deterministic for a fixed seed and input script.
- 2.5D rendering with Three.js (vendored as `game/vendor/three.module.min.js`), camera tilted ~50° down the table.
- Sound is synthesized live with WebAudio — no audio files.
- Layout: `game/src/table.js` (layout data), `physics.js` (collisions, flippers), `ramps.js` (ramp splines), `game.js` (rules, scoring, modes), `render.js` (Three.js scene), `audio.js` (synth SFX + pad), `input.js` (keyboard/mouse/touch), `shots.js` (`?shot=` staging for screenshots), `main.js` (boot + fixed-step loop).

## Screenshots

Real renders of the game's own code in Chromium: `1-cover.jpg` (title/attract), `2-play.jpg` (ball at the bumpers), `3-ramp.jpg` (ball riding the CURRENT ramp), `4-multiball.jpg` (three balls, table fully lit).

## License

MIT — see [LICENSE](LICENSE).
