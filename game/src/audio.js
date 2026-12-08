// LUMEN DEEP — synthesized WebAudio sound: zero audio files.
// Every sound is built from oscillators and filtered noise at play time.
// The module is safe to import where no AudioContext exists (Node tests):
// it simply stays silent until the browser shell calls unlock() from a
// user gesture.

let ctx = null;
let master = null;
let musicGain = null;
let sfxGain = null;
let muted = false;
let padTimer = null;
let padStep = 0;

// Slow deep-sea arpeggio: A minor-ish pad, one note every 1.4 s.
const PAD_NOTES = [110.0, 130.81, 164.81, 196.0, 164.81, 130.81];

export function audioAvailable() {
  return typeof window !== 'undefined' && !!(window.AudioContext || window.webkitAudioContext);
}

export function unlock() {
  if (ctx || !audioAvailable()) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.9;
  master.connect(ctx.destination);
  sfxGain = ctx.createGain();
  sfxGain.gain.value = 0.5;
  sfxGain.connect(master);
  musicGain = ctx.createGain();
  musicGain.gain.value = 0.16;
  musicGain.connect(master);
  startPad();
}

export function setMuted(value) {
  muted = !!value;
  if (master && ctx) master.gain.setTargetAtTime(muted ? 0 : 0.9, ctx.currentTime, 0.05);
  return muted;
}

export function isMuted() {
  return muted;
}

function tone({ freq = 440, endFreq = null, dur = 0.15, type = 'sine', gain = 0.3, when = 0, bus = null }) {
  if (!ctx) return;
  const t0 = ctx.currentTime + when;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (endFreq !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(1, endFreq), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g);
  g.connect(bus || sfxGain);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

function noiseBurst({ dur = 0.3, gain = 0.25, from = 4000, to = 400, when = 0 }) {
  if (!ctx) return;
  const t0 = ctx.currentTime + when;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = 1.2;
  filter.frequency.setValueAtTime(from, t0);
  filter.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(filter);
  filter.connect(g);
  g.connect(sfxGain);
  src.start(t0);
}

// Ambient pad: a slow arpeggio that ducks itself under nothing — it just is.
function startPad() {
  if (padTimer !== null || !ctx) return;
  const playNote = () => {
    if (!ctx) return;
    const freq = PAD_NOTES[padStep % PAD_NOTES.length];
    padStep++;
    tone({ freq, dur: 1.6, type: 'triangle', gain: 0.5, bus: musicGain });
    tone({ freq: freq / 2, dur: 1.8, type: 'sine', gain: 0.35, bus: musicGain });
  };
  playNote();
  padTimer = window.setInterval(playNote, 1400);
}

// One entry point for the game shell: map a game event to its sound.
export function playSound(name) {
  if (!ctx) return;
  switch (name) {
    case 'flipper':
      tone({ freq: 180, endFreq: 90, dur: 0.07, type: 'square', gain: 0.18 });
      break;
    case 'bumper':
      // Jellyfish boing: a quick pitch dive.
      tone({ freq: 620, endFreq: 140, dur: 0.22, type: 'sine', gain: 0.4 });
      tone({ freq: 930, endFreq: 210, dur: 0.18, type: 'triangle', gain: 0.15 });
      break;
    case 'target':
      tone({ freq: 880, dur: 0.09, type: 'sine', gain: 0.3 });
      tone({ freq: 1320, dur: 0.12, type: 'sine', gain: 0.2, when: 0.05 });
      break;
    case 'spin':
      tone({ freq: 500, endFreq: 900, dur: 0.12, type: 'triangle', gain: 0.2 });
      break;
    case 'sling':
      tone({ freq: 240, endFreq: 120, dur: 0.08, type: 'square', gain: 0.22 });
      noiseBurst({ dur: 0.06, gain: 0.12, from: 2000, to: 800 });
      break;
    case 'ramp-enter':
      noiseBurst({ dur: 0.35, gain: 0.2, from: 600, to: 3600 });
      break;
    case 'ramp':
      tone({ freq: 523, dur: 0.1, type: 'sine', gain: 0.28 });
      tone({ freq: 784, dur: 0.14, type: 'sine', gain: 0.28, when: 0.08 });
      break;
    case 'launch':
      noiseBurst({ dur: 0.25, gain: 0.22, from: 300, to: 2400 });
      tone({ freq: 220, endFreq: 660, dur: 0.25, type: 'triangle', gain: 0.2 });
      break;
    case 'skill':
      [523, 659, 784, 1047].forEach((f, i) => tone({ freq: f, dur: 0.25, type: 'sine', gain: 0.3, when: i * 0.09 }));
      break;
    case 'lock':
      tone({ freq: 392, dur: 0.12, type: 'sine', gain: 0.3 });
      tone({ freq: 587, dur: 0.2, type: 'sine', gain: 0.3, when: 0.1 });
      break;
    case 'fanfare':
      [523, 659, 784, 1047, 1319].forEach((f, i) => tone({ freq: f, dur: 0.3, type: 'triangle', gain: 0.3, when: i * 0.1 }));
      break;
    case 'jackpot':
      [784, 988, 1175, 1568].forEach((f, i) => tone({ freq: f, dur: 0.35, type: 'sine', gain: 0.32, when: i * 0.07 }));
      break;
    case 'ballsave':
      tone({ freq: 660, endFreq: 990, dur: 0.2, type: 'sine', gain: 0.3 });
      break;
    case 'drain':
      tone({ freq: 392, endFreq: 98, dur: 0.7, type: 'sine', gain: 0.3 });
      tone({ freq: 196, endFreq: 65, dur: 0.8, type: 'triangle', gain: 0.2, when: 0.1 });
      break;
    case 'start':
      tone({ freq: 440, dur: 0.12, type: 'sine', gain: 0.28 });
      tone({ freq: 660, dur: 0.18, type: 'sine', gain: 0.28, when: 0.1 });
      break;
    case 'gameover':
      [392, 330, 262, 196].forEach((f, i) => tone({ freq: f, dur: 0.35, type: 'triangle', gain: 0.28, when: i * 0.22 }));
      break;
    default:
      break;
  }
}
