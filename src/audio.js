/**
 * Procedural Web Audio synthesizer for ttn.brk sketchbook platformer.
 * Zero external audio assets; generates soft marimba/kalimba, brush, and paper sounds.
 */
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.ambientTimer = null;
    this.ambientStep = 0;
    this.noiseBuffer = null;
  }

  _ensureContext() {
    if (this.ctx) return this.ctx;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.72;
      this.master.connect(this.ctx.destination);
      this.noiseBuffer = this._createNoiseBuffer(this.ctx);
    } catch {
      this.ctx = null;
    }
    return this.ctx;
  }

  _createNoiseBuffer(ctx) {
    const length = Math.floor(ctx.sampleRate * 0.6);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  unlock() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }

  setMuted(bool) {
    this.muted = Boolean(bool);
    if (this.master && this.ctx) {
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.72, now, 0.02);
    }
  }

  isMuted() {
    return this.muted;
  }

  _canPlay() {
    if (this.muted) return false;
    const ctx = this._ensureContext();
    return Boolean(ctx && ctx.state === 'running');
  }

  _tone(freq, duration, {
    type = 'sine',
    gain = 0.14,
    endFreq = null,
    delay = 0,
    attack = 0.008,
  } = {}) {
    if (!this._canPlay()) return;
    const ctx = this.ctx;
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + duration);
    }

    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.linearRampToValueAtTime(gain, start + attack);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    osc.connect(amp);
    amp.connect(this.master);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  _noise(duration, {
    filterType = 'bandpass',
    freq = 900,
    endFreq = 450,
    q = 1.4,
    gain = 0.08,
    delay = 0,
  } = {}) {
    if (!this._canPlay() || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const start = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, start);
    filter.frequency.exponentialRampToValueAtTime(Math.max(60, endFreq), start + duration);
    filter.Q.value = q;

    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.linearRampToValueAtTime(gain, start + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    src.connect(filter);
    filter.connect(amp);
    amp.connect(this.master);
    src.start(start);
    src.stop(start + duration + 0.02);
  }

  playJump() {
    this._tone(260, 0.13, { type: 'triangle', gain: 0.13, endFreq: 460 });
    this._tone(520, 0.09, { type: 'sine', gain: 0.05, endFreq: 690, delay: 0.02 });
  }

  playBounce(kind = 'daisy') {
    const base = kind === 'sheep' ? 230 : kind === 'scooter' ? 310 : 280;
    this._tone(base, 0.18, { type: 'sine', gain: 0.16, endFreq: base * 1.9 });
    this._tone(base * 1.5, 0.14, { type: 'triangle', gain: 0.07, endFreq: base * 2.2, delay: 0.02 });
  }

  playDash() {
    this._noise(0.16, { filterType: 'bandpass', freq: 1450, endFreq: 380, q: 1.2, gain: 0.14 });
    this._tone(190, 0.12, { type: 'triangle', gain: 0.09, endFreq: 95 });
  }

  playPigment(index = 0) {
    // Ascending C-major pentatonic scale (warm harp / marimba bell)
    const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const root = scale[Math.max(0, Math.min(scale.length - 1, index))];
    this._tone(root, 0.42, { type: 'sine', gain: 0.15 });
    this._tone(root * 2, 0.28, { type: 'triangle', gain: 0.05, delay: 0.015 });
    this._tone(root * 1.5, 0.34, { type: 'sine', gain: 0.06, delay: 0.055 });
  }

  playCheckpoint() {
    this._tone(659.25, 0.24, { type: 'sine', gain: 0.11 });
    this._tone(987.77, 0.34, { type: 'sine', gain: 0.12, delay: 0.09 });
  }

  playRespawn() {
    this._noise(0.18, { filterType: 'lowpass', freq: 720, endFreq: 180, q: 0.8, gain: 0.11 });
    this._tone(310, 0.19, { type: 'triangle', gain: 0.09, endFreq: 135 });
  }

  playBonk() {
    this._tone(235, 0.14, { type: 'sine', gain: 0.12, endFreq: 145 });
    this._tone(310, 0.11, { type: 'triangle', gain: 0.06, endFreq: 210, delay: 0.03 });
  }

  playGoal() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      this._tone(n, 0.48, { type: 'sine', gain: 0.13, delay: idx * 0.085 });
      this._tone(n * 2, 0.26, { type: 'triangle', gain: 0.04, delay: idx * 0.085 + 0.01 });
    });
  }

  playPageTurn() {
    this._noise(0.22, { filterType: 'bandpass', freq: 1800, endFreq: 900, q: 0.9, gain: 0.09 });
  }

  startAmbient() {
    if (this.ambientTimer !== null) return;
    // Soft plucked kalimba/music-box loop on a gentle pentatonic motif
    const motif = [392.0, 440.0, 523.25, 659.25, 587.33, 523.25, 440.0, 329.63];
    this.ambientTimer = window.setInterval(() => {
      if (!this._canPlay()) return;
      const note = motif[this.ambientStep % motif.length];
      this.ambientStep += 1;
      // Leave occasional breathing rests so it stays airy
      if (this.ambientStep % 5 === 0) return;
      this._tone(note, 0.95, { type: 'sine', gain: 0.032, attack: 0.015 });
      this._tone(note * 2, 0.45, { type: 'triangle', gain: 0.009, attack: 0.01 });
    }, 2100);
  }

  stopAmbient() {
    if (this.ambientTimer !== null) {
      window.clearInterval(this.ambientTimer);
      this.ambientTimer = null;
    }
  }
}
