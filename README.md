# NEON ABYSS — The Last Light

[![make.fun](https://make.fun/badge/best-pinball-game-20261208-1600.svg)](https://make.fun/bounty/best-pinball-game-20261208-1600)
[![rank](https://make.fun/badge/best-pinball-game-20261208-1600/claymoreth/best-pinball-game-20261208-1600-entry/rank.svg)](https://make.fun/bounty/best-pinball-game-20261208-1600)
[![reward](https://make.fun/badge/best-pinball-game-20261208-1600/claymoreth/best-pinball-game-20261208-1600-entry/reward.svg)](https://make.fun/bounty/best-pinball-game-20261208-1600)

A premium 2.5D neon pinball game for the make.fun Best Pinball Game competition.
Every bounce is a chance. Every second is survival.

## The game

A futuristic energy reactor is collapsing. Keep the plasma ball alive, charge
the reactor, trigger jackpots, and survive five waves: Reactor Awakening,
Energy Surge, Overdrive, Critical Collapse, Final Singularity.

- **Real physics** — gravity, momentum, restitution, friction, 240 Hz fixed
  substeps, swept flipper collision. No scripted ball paths.
- **Two flippers, three energy bumpers, two elevated ramps, slingshots,
  skill-shot launch lane, central reactor, N-E-O-N rollovers → multiball.**
- **Energy Combo** multiplier x1–x10, **Reactor Overdrive** jackpot window,
  **Perfect Launch** bonus, **Last Chance** flipper save (no auto-save).
- **Original synthesized audio** (Web Audio API, no files), M to mute.
- **Fully offline** — no network requests, all assets vendored in `game/`.

## Controls

| Key | Action |
| --- | --- |
| ← → / A D | Left / right flipper |
| SPACE (hold) | Charge launch, release to launch (gold zone = perfect) |
| ↓ | Nudge (3 fast nudges = TILT) |
| P | Pause · R Restart · M Sound |

## Scoring

Base scores follow the brief: bumper 500, side target 750, ramp 2,500,
skill shot 5,000, reactor jackpot 10,000, multiball jackpot 15,000.
Multiplier x1–x10 from chained hits; overdrive doubles all scores for 12 s.

**Spinner note:** the spinner awards **250 points per half-turn**. This is
*not* in the brief's score table — it is a Stage 1 design addition (a bonus
feature, one award per half-turn, see `game/src/physics.js` `spinnerScore`
and `game/src/scoring.js` `BASE_SCORE.spinner`), kept unchanged in Stage 2.

## Run

Open `game/index.html` in a desktop browser (or serve `game/` over
localhost). `node main.ts` copies `game/` + `screenshots/` to the output
directory and writes a byte-identical `dossier.json`.

## Stages

- **Stage 1 (core):** physics, table, ball, flippers, bumpers, ramps,
  scoring — 26/26 physics tests, 23/23 browser tests.
- **Stage 2 (polish):** tighter camera framing, bigger ball + sprite trail,
  flanking energy conduits, shockwaves, reactor pulse rings, ramp flash,
  multiball ball tints, readable score popups, wall tick sound, one-line
  sound button — full regression suite re-run, 26/26 + 23/23.
- **Stage 3 (framing + dark center):** portrait screenshot mode (720×1280,
  table 87.6% of frame width, measured through the real camera matrices),
  responsive layout (side panels become compact HUD strips in portrait,
  desktop landscape play untouched), energy pathways from the bumpers to
  the reactor with travelling pulses, one-line rollover heading, overdrive
  third ball moved off the reactor glow, brighter trail, staged popups held
  frozen so they read in screenshots — 26/26 physics, 23/23 browser,
  15/15 Stage 3 probe (framing at 4 viewports, real-browser wall tick,
  fast-motion trail, portrait sound toggle), dossier byte-identical.

## License

MIT — see [LICENSE](LICENSE).
