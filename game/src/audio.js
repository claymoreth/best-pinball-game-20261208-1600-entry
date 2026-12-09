// NEON ABYSS — audio.js
// Original synthesized sound effects, Web Audio API only, no audio files.
// Every event gets its own frequency and envelope so the player can tell a
// bumper from a ramp from a jackpot by ear. The context is created lazily
// on the first user gesture (browsers block audio before interaction) and
// the game stays fully playable with sound off.

export function createAudio() {
  return {
    ctx: null,
    master: null,
    muted: false,
    // M toggles this; persisted so a returning player keeps their choice.
    loadMuted() {
      try { this.muted = localStorage.getItem('neonAbyssMuted') === '1'; } catch { /* ignore */ }
    },
    saveMuted() {
      try { localStorage.setItem('neonAbyssMuted', this.muted ? '1' : '0'); } catch { /* ignore */ }
    },
    // Must be called from a user gesture at least once.
    ensure() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
        return;
      }
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 0.5;
        this.master.connect(this.ctx.destination);
      } catch { /* audio unavailable: the game plays on silently */ }
    },
    setMuted(m) {
      this.muted = m;
      this.saveMuted();
      if (this.master) this.master.gain.value = m ? 0 : 0.5;
    },
    // One oscillator blip: freq slides from f0 to f1 over `dur` seconds.
    tone(f0, f1, dur, type = 'sine', vol = 0.5, delay = 0) {
      if (!this.ctx || !this.master || this.muted) return;
      try {
        const t0 = this.ctx.currentTime + delay;
        const o = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        o.type = type;
        o.frequency.setValueAtTime(Math.max(20, f0), t0);
        if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
        g.gain.setValueAtTime(vol, t0);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
        o.connect(g); g.connect(this.master);
        o.start(t0); o.stop(t0 + dur + 0.02);
      } catch { /* ignore */ }
    },
    // Short filtered noise burst (impacts, drains).
    noise(dur, vol = 0.4, freq = 1200, delay = 0) {
      if (!this.ctx || !this.master || this.muted) return;
      try {
        const t0 = this.ctx.currentTime + delay;
        const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
        const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        const flt = this.ctx.createBiquadFilter();
        flt.type = 'bandpass'; flt.frequency.value = freq; flt.Q.value = 0.8;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(vol, t0);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
        src.connect(flt); flt.connect(g); g.connect(this.master);
        src.start(t0);
      } catch { /* ignore */ }
    },
    // ---- the game's sound vocabulary (one distinct voice per event) ----
    flipper() { this.tone(300, 180, 0.05, 'square', 0.16); },
    launch(power) { this.tone(180 + power * 120, 720 + power * 500, 0.28, 'sawtooth', 0.28); },
    wall() { this.tone(170, 120, 0.04, 'triangle', 0.10); },
    bumper() { this.tone(240, 110, 0.09, 'square', 0.4); this.noise(0.06, 0.25, 900); },
    target() { this.tone(660, 660, 0.07, 'sine', 0.35); },
    spinner() { this.tone(520, 700, 0.05, 'sine', 0.22); },
    ramp() { this.tone(300, 980, 0.32, 'sawtooth', 0.3); this.tone(600, 1200, 0.3, 'sine', 0.18, 0.05); },
    rollover() { this.tone(880, 880, 0.06, 'sine', 0.3); },
    reactor() { this.tone(440, 660, 0.1, 'sine', 0.3); },
    combo(level) { const f = 500 + Math.min(level, 10) * 70; this.tone(f, f * 1.5, 0.09, 'triangle', 0.3); },
    overdrive() {
      [523, 659, 784, 1046].forEach((f, i) => this.tone(f, f, 0.16, 'sawtooth', 0.3, i * 0.07));
      this.noise(0.4, 0.2, 2400);
    },
    jackpot() {
      [784, 988, 1175, 1568].forEach((f, i) => this.tone(f, f, 0.2, 'square', 0.25, i * 0.08));
    },
    multiball() {
      [392, 523, 659].forEach((f, i) => this.tone(f, f * 1.25, 0.18, 'sawtooth', 0.28, i * 0.06));
    },
    drain() { this.tone(420, 70, 0.5, 'sawtooth', 0.35); this.noise(0.3, 0.15, 500, 0.05); },
    wave() { this.tone(330, 330, 0.12, 'triangle', 0.3); this.tone(495, 495, 0.18, 'triangle', 0.3, 0.12); },
    gameOver() { [392, 330, 262, 196].forEach((f, i) => this.tone(f, f * 0.94, 0.3, 'sawtooth', 0.25, i * 0.16)); },
    save() { this.tone(700, 1400, 0.14, 'sine', 0.35); },
    tilt() { this.tone(140, 90, 0.4, 'square', 0.3); },
  };
}
