// NEON ABYSS — scoring.js
// Pure scoring rules: base scores from the brief, the Energy Combo
// multiplier (x1..x10), the five waves, reactor charge / overdrive and
// multiball. No DOM, no physics: game.js feeds it events and reads the
// resulting awards. All numbers are the brief's, except the spinner bonus
// (250 per half-turn — documented at BASE_SCORE.spinner below).

export const BASE_SCORE = {
  bumper: 500,
  target: 750,
  bonusTarget: 1500,
  // Spinner: 250 points per half-turn — NOT in the brief's score table.
  // A Stage 1 design addition (spinner = bonus feature, one award per
  // half-turn, see physics.js spinnerScore); kept unchanged in Stage 2.
  spinner: 250,
  lane: 1000,
  ramp: 2500,
  skillShot: 5000,
  reactorJackpot: 10000,
  multiballJackpot: 15000,
};

export const WAVE_NAMES = [
  'REACTOR AWAKENING',
  'ENERGY SURGE',
  'OVERDRIVE',
  'CRITICAL COLLAPSE',
  'FINAL SINGULARITY',
];

export const REACTOR_CHARGE_PER_HIT = 12; // percent per reactor hit
export const OVERDRIVE_SECONDS = 12;
export const COMBO_WINDOW_SECONDS = 2.5;
export const MAX_MULTIPLIER = 10;

export function createScoring() {
  return {
    score: 0,
    best: 0,
    combo: 0, // consecutive scoring hits inside the window
    comboTimer: 0,
    multiplier: 1,
    bestCombo: 0,
    wave: 1,
    highestWave: 1,
    reactorCharge: 0,
    overdriveUntil: 0, // game-time seconds; 0 = not active
    overdriveActive: false,
    jackpots: 0,
    multiball: false,
    multiballJackpotTaken: false,
    rollovers: { N1: false, E: false, O: false, N2: false },
    laneLit: { laneL: false, laneR: false },
    lastAward: null, // {base, mult, total, label, x, y} for popups
  };
}

// Multiplier from the combo chain: +1 every two chained hits, capped at x10.
export function multiplierFor(combo) {
  return Math.min(MAX_MULTIPLIER, 1 + Math.floor(combo / 2));
}

// Award base points, scaled by the current multiplier (and x2 more during
// overdrive). Returns the points actually added.
export function award(s, base, label, x, y) {
  const mult = s.multiplier * (s.overdriveActive ? 2 : 1);
  const total = base * mult;
  s.score += total;
  s.lastAward = { base, mult, total, label, x, y };
  return total;
}

// A scoring hit happened: extend the combo chain and recompute the multiplier.
// Bumper spam does not count: the caller only passes bumper hits whose impact
// speed cleared the bar, so the chain rewards aimed shots, not random rattling.
export function chainHit(s, now) {
  s.combo += 1;
  s.comboTimer = COMBO_WINDOW_SECONDS;
  s.multiplier = multiplierFor(s.combo);
  if (s.combo > s.bestCombo) s.bestCombo = s.combo;
}

// Called every frame with dt: combo window decay + overdrive expiry.
export function tickScoring(s, dt, now) {
  if (s.comboTimer > 0) {
    s.comboTimer -= dt;
    if (s.comboTimer <= 0) {
      s.combo = 0;
      s.multiplier = 1;
    }
  }
  if (s.overdriveActive && now >= s.overdriveUntil) {
    s.overdriveActive = false;
    s.reactorCharge = 0;
  }
}

// Reactor hit: charge grows; at 100% overdrive starts.
export function reactorHit(s, now) {
  if (s.overdriveActive) return 'jackpot';
  s.reactorCharge = Math.min(100, s.reactorCharge + REACTOR_CHARGE_PER_HIT);
  if (s.reactorCharge >= 100) {
    s.overdriveActive = true;
    s.overdriveUntil = now + OVERDRIVE_SECONDS;
    return 'overdrive';
  }
  return 'charge';
}

// A reactor hit during overdrive collects the jackpot and advances the wave.
export function collectJackpot(s) {
  s.jackpots += 1;
  s.overdriveActive = false;
  s.reactorCharge = 0;
  if (s.wave < WAVE_NAMES.length) {
    s.wave += 1;
    if (s.wave > s.highestWave) s.highestWave = s.wave;
  }
  return s.wave;
}

// Rollover letter lit. Returns true when the set completed (all four).
export function lightRollover(s, id) {
  if (id === 'rollN1') s.rollovers.N1 = true;
  else if (id === 'rollE') s.rollovers.E = true;
  else if (id === 'rollO') s.rollovers.O = true;
  else if (id === 'rollN2') s.rollovers.N2 = true;
  else return false;
  const done = s.rollovers.N1 && s.rollovers.E && s.rollovers.O && s.rollovers.N2;
  if (done) s.rollovers = { N1: false, E: false, O: false, N2: false };
  return done;
}

// Wave intensity: bumper kick and slingshot power grow with the wave, and
// each wave lights one more lane bonus (worth 1000 a roll).
export function waveBumperBoost(s) { return 1 + (s.wave - 1) * 0.08; }
export function waveSlingBoost(s) { return 1 + (s.wave - 1) * 0.08; }
export function laneLitForWave(s, id) {
  const lit = ['laneL'];
  if (s.wave >= 2) lit.push('laneR');
  if (s.wave >= 3) lit.push('laneL');
  if (s.wave >= 4) lit.push('laneR');
  return lit.includes(id);
}
