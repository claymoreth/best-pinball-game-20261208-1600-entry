# FINAL LANDSCAPE PRESENTATION AUDIT — NEON ABYSS

Date: 9 December 2026, ~10:31–12:00 WIB. Auditor: landscape-audit coordinator.
Instruction: Mana, 9 Dec 10:30 WIB (BRIEF-NEON-ABYSS.md §15). Portrait is the
submit presentation and must be preserved exactly; landscape desktop must
read as intentional design, not a small table drowning in empty darkness.

## 1. Measured baseline (before any change)

Table footprint measured by projecting the table-face corners (±240 × ±410
world units) through the real camera matrices in a live Chromium run
(`tools/landscape-audit.mjs`, `tools/landscape-shots.mjs`):

| Viewport | Container | Table px | % of frame width | % of container height |
|---|---|---|---|---|
| 1280×720 landscape | 916×668 | 379×593 | **29.6%** | 88.7% |
| 1920×1080 landscape | 1556×1028 | 583×912 | **30.4%** | 88.7% |
| 1024×768 landscape | 660×716 | 406×635 | **39.7%** | 88.7% |
| 720×1280 portrait | 720×1112 | 631×987 | **87.6%** | 88.7% |

The table is **height-bound** in every landscape aspect: it already fills
88.7% of the container height (top margin 58 px, bottom margin 17 px in
container coordinates at 1280×720). Its on-screen width is therefore fixed
by geometry: width ≈ 0.528 × container height.

## 2. The geometric ceiling (why 65–75% is impossible in landscape)

For a 480×820 table in a 16:9 frame, the width fraction is capped by the
height fit: (480/820) × (frame height / frame width) × fill ≈ 0.585 × 0.5625
× 0.887 ≈ **29–30%**. Reaching 65–75% of a landscape frame width would
require cropping the table vertically (forbidden — complete geometry must
stay visible) or a HUD redesign (moving the COMBO label / overdrive banner
out of the container's top band, which currently caps any camera zoom: the
banner sits at top:6px and COMBO at top:44px, and the table top is already
at 58px). A steeper camera tilt would buy only ~+2% width while flattening
the 2.5D relief Mana explicitly wants. None of those trade-offs is worth
it. **Conclusion, per Mana's own instruction: landscape is kept as the
intended composition, and the side space is made intentional instead of
empty** — documented here rather than forcing an unsuitable layout.

## 3. What changed (render.js only — no physics, no HUD, no camera)

File: `game/src/render.js` (only file changed). A `sideWalls` group, visible
only when the container aspect is landscape (`w > h * 1.01`), containing
per side (cyan left / magenta right):

- A slim second energy rail at scene x=±380 (8-unit post + 2.6-unit neon
  strip + 2 travelling pulses), in the same visual language as the Stage 2
  conduits at ±272 — so each gutter now has twin rails instead of one thin
  line in a void.
- A soft glow sprite (scale 320, opacity 0.13) centred on the rail.
- A gradient tint plane at z=-40, sized in `resize()` from the visible
  half-width at the table plane (tan(20°) × ~1193 × aspect) so it spans
  from the conduits (x=±300) to just past the frame edge at ANY landscape
  aspect: opaque dark blue (#0d2036) near the table, fading to transparent
  at the frame edge.

In portrait the whole group is hidden (`sideWalls.visible = false`), so the
Stage 3 portrait composition is untouched. Camera position, FOV, physics,
scoring, HUD, and game progression are all unchanged.

**One failed attempt, caught by my own screenshot review:** the first
version used solid 90-wide wall boxes (MeshStandardMaterial, metalness 0.6,
no env map). They rendered as opaque black monoliths flanking the table —
worse than the empty gutters. Replaced with the slim rails above; the black
slabs never shipped.

## 4. Measured result (after)

Table footprint is **bit-identical** at every viewport (the change is
compositional only):

| Viewport | Table px | % of frame width |
|---|---|---|
| 1280×720 | 379×593 | 29.6% (unchanged) |
| 1920×1080 | 583×912 | 30.4% (unchanged) |
| 1024×768 | 406×635 | 39.7% (unchanged) |
| 720×1280 portrait | 631×987 | 87.6% (unchanged) |

Visually (all four landscape states viewed in person): the gutters now
read as lit cabinet sides — twin neon rails with travelling pulses plus a
soft blue-grey wash — framing the table instead of flat navy void. Ball,
flippers, ramps, targets, reactor, and score remain fully readable in all
four states (cover / gameplay / overdrive / game over).

## 5. Regression (all on the final build)

- `tools/physics-test.mjs`: **26 passed, 0 failed**
- `tools/play-shots.mjs`: **23 passed, 0 failed** (includes the 4
  regenerated portrait screenshots, all within the 256 KiB gate)
- `tools/stuck-net-test.mjs`: **22 passed, 0 failed**
- `tools/stage3-probe.mjs`: **15 passed, 0 failed**
- `tools/final-playtest.mjs checks`: **5 passed, 0 failed** (exit 0) —
  title BEST shows stored best "BEST 16,250" (BUG-2 fix holds), Last
  Chance 5/5 scenarios saved + 1 real-keyboard save + negative control
  correct (BUG-4 fix holds).
- `tools/final-playtest.mjs rounds`: **7 passed, 0 failed**, zero console
  errors — 3 full organic rounds with the keyboard bot, all reaching game
  over: round 1 score 13,250 (58 s), round 2 score 11,750 (53 s), round 3
  score 13,000 (47 s); maxFrozen 1.9–2.0 s each; rescues 3 each.
  (Log: `tools/shots-tmp/final-playtest-rounds.log`.)
- Console errors: **0**. Page errors: **0**. External requests: **0**
  (verified in every browser run above).
- `node main.ts` run twice: dossier **byte-identical**, sha256
  `7169940d48de61d247b3c96a42b2e14374114503332e01aa16ababc04619448d`,
  743,327 bytes (was 738,234 — grew with render.js). Game 11 files,
  873,874 bytes; screenshots 4 files, 460,124 bytes.

## 6. Evidence

- Portrait (submit, unchanged composition): `screenshots/01-cover.jpg`,
  `02-gameplay.jpg`, `03-overdrive.jpg`, `04-gameover.jpg`
  (Stage 3 originals kept at `tools/shots-tmp/stage3-portrait/`).
- Landscape (same final build): `tools/shots-tmp/landscape-cover-after2.png`,
  `landscape-gameplay-after2.png`, `landscape-overdrive-after2.png`,
  `landscape-gameover-after2.png`.
- Measurement scripts: `tools/landscape-audit.mjs`, `tools/landscape-shots.mjs`.

## 7. Submission status

Files changed vs Stage 3 commit `942cad65`: `game/src/render.js`
(landscape-only side walls), `screenshots/*.jpg` (regenerated from the
final build — same portrait composition), this note, and the audit scripts
under `tools/` (local verification only, not part of the entry). No bundle /
kit-check / submit / fee until Mana says GAS SUBMIT and pays the $1 fee
manually.
