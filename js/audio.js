/* ============================================================================
 * 《熱血社畜棒球》零依賴 Web Audio 街機音效與球場電子琴 BGM (js/audio.js)
 * ========================================================================== */
(function (global) {
  'use strict';

  class BaseballAudioEngine {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.compressor = null;
      this.volume = 0.9;
      this.sfxEnabled = true;
      this.bgmEnabled = false;
      this.bgmTimer = null;
      this.bgmStep = 0;
      this.noiseBuf = null;
      this._boundUnlock = this.unlock.bind(this);
      window.addEventListener('pointerdown', this._boundUnlock, { once: true, capture: true });
      window.addEventListener('keydown', this._boundUnlock, { once: true, capture: true });
    }

    ensureCtx() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.72 * this.volume;
        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.value = -12;
        this.compressor.knee.value = 12;
        this.compressor.ratio.value = 5;
        this.master.connect(this.compressor);
        this.compressor.connect(this.ctx.destination);

        const len = Math.floor(this.ctx.sampleRate * 0.8);
        this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    unlock() {
      this.ensureCtx();
    }

    setVolume(v) {
      this.volume = Math.max(0, Math.min(1.5, v));
      if (this.master) this.master.gain.value = 0.72 * this.volume;
    }

    _osc(type, f1, f2, dur, vol = 0.35, delay = 0) {
      if (!this.sfxEnabled) return;
      const ctx = this.ensureCtx();
      if (!ctx) return;
      const t = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(40, f1), t);
      if (f2 && f2 !== f1) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, f2), t + dur);
      }
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(Math.min(0.95, vol), t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g);
      g.connect(this.master);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    }

    _noise(dur, filterFreq = 1200, q = 1.2, vol = 0.35, delay = 0) {
      if (!this.sfxEnabled) return;
      const ctx = this.ensureCtx();
      if (!ctx || !this.noiseBuf) return;
      const t = ctx.currentTime + delay;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const flt = ctx.createBiquadFilter();
      flt.type = 'bandpass';
      flt.frequency.setValueAtTime(filterFreq, t);
      flt.Q.setValueAtTime(q, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(Math.min(0.95, vol), t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(flt);
      flt.connect(g);
      g.connect(this.master);
      src.start(t);
      src.stop(t + dur + 0.02);
    }

    playUiClick() {
      this._osc('triangle', 660, 990, 0.055, 0.22);
    }

    playPlayBall() {
      // Classic bright baseball stadium "Charge!" fanfare
      const notes = [392, 523, 659, 784, 659, 784];
      const times = [0, 0.09, 0.18, 0.28, 0.42, 0.52];
      const durs  = [0.08, 0.08, 0.08, 0.12, 0.08, 0.26];
      notes.forEach((n, i) => {
        this._osc('square', n, n, durs[i], 0.22, times[i]);
        this._osc('triangle', n * 0.5, n * 0.5, durs[i], 0.20, times[i]);
      });
    }

    playPitch(isSuper) {
      this._noise(0.11, 1800, 1.8, 0.28);
      this._osc('triangle', 380, 180, 0.10, 0.22);
      if (isSuper) {
        this._osc('sawtooth', 420, 1180, 0.18, 0.28, 0);
        this._osc('square', 980, 320, 0.24, 0.22, 0.10);
      }
    }

    playSwing() {
      this._noise(0.09, 2200, 2.0, 0.25);
      this._osc('sine', 420, 160, 0.08, 0.16);
    }

    playBatCrack(quality) {
      // quality: 'bunt' | 'weak' | 'solid' | 'homerun'
      if (quality === 'bunt') {
        this._noise(0.05, 1100, 2.2, 0.24);
        this._osc('triangle', 480, 220, 0.05, 0.25);
        return;
      }
      if (quality === 'homerun') {
        this._noise(0.11, 2100, 1.4, 0.65);
        this._osc('triangle', 1250, 280, 0.09, 0.55);
        this._osc('square', 680, 190, 0.12, 0.35, 0.01);
        this._noise(0.55, 800, 0.6, 0.25, 0.12); // Crowd roar burst
        return;
      }
      if (quality === 'solid') {
        this._noise(0.085, 1950, 1.8, 0.52);
        this._osc('triangle', 1050, 260, 0.075, 0.48);
        return;
      }
      this._noise(0.06, 1350, 2.0, 0.34);
      this._osc('triangle', 680, 210, 0.06, 0.32);
    }

    playMitt() {
      this._noise(0.065, 650, 1.1, 0.42);
      this._osc('sine', 165, 62, 0.08, 0.42);
    }

    playThrow() {
      this._noise(0.07, 1750, 1.6, 0.22);
      this._osc('triangle', 460, 260, 0.07, 0.18);
    }

    playBounce() {
      this._osc('sine', 160, 90, 0.05, 0.18);
    }

    playUmpire(call) {
      if (call === 'strike') {
        this._osc('square', 440, 392, 0.09, 0.20, 0);
        this._osc('square', 330, 330, 0.12, 0.20, 0.09);
      } else if (call === 'ball') {
        this._osc('triangle', 349, 440, 0.10, 0.20);
      } else if (call === 'foul') {
        this._osc('sawtooth', 520, 310, 0.14, 0.18);
      } else if (call === 'safe') {
        this._osc('triangle', 523, 659, 0.08, 0.24, 0);
        this._osc('triangle', 659, 784, 0.12, 0.26, 0.08);
      } else if (call === 'out' || call === 'strikeout') {
        this._osc('square', 392, 311, 0.10, 0.24, 0);
        this._osc('square', 262, 220, 0.16, 0.24, 0.10);
      }
    }

    playHomeRunFanfare() {
      const notes = [523, 659, 784, 1046, 880, 1046, 1175, 1046];
      const times = [0, 0.09, 0.18, 0.28, 0.42, 0.52, 0.64, 0.78];
      notes.forEach((n, i) => {
        this._osc('square', n, n, i === notes.length - 1 ? 0.34 : 0.09, 0.24, times[i]);
        this._osc('triangle', n * 0.5, n * 0.5, 0.12, 0.22, times[i]);
      });
      this._noise(0.65, 900, 0.5, 0.28, 0.05);
    }

    playInningChange() {
      const notes = [523, 587, 659, 784, 659, 523];
      notes.forEach((n, i) => {
        this._osc('triangle', n, n, 0.10, 0.22, i * 0.09);
      });
    }

    playStamp() {
      this._noise(0.12, 520, 1.0, 0.42);
      this._osc('square', 170, 72, 0.15, 0.34);
      this._osc('square', 660, 880, 0.10, 0.20, 0.08);
    }

    playFullCountTension() {
      // Suspenseful heartbeat lub-dub + electric shimmer for 3-2, 2 outs!
      this._osc('sine', 95, 42, 0.16, 0.45, 0);
      this._osc('sine', 85, 38, 0.18, 0.38, 0.19);
      this._osc('triangle', 880, 1175, 0.22, 0.14, 0.05);
    }

    playEpicHomeRun() {
      // Dragon-King summon tier golden impact + booming bass + heroic brass fanfare + crowd roar!
      this._noise(0.28, 700, 0.8, 0.65, 0);
      this._osc('sawtooth', 140, 46, 0.42, 0.55, 0);
      this._osc('square', 262, 523, 0.20, 0.32, 0.05);
      const fanfare = [523, 659, 784, 1046, 988, 1046, 1318, 1568];
      const times   = [0.10, 0.19, 0.28, 0.38, 0.52, 0.60, 0.72, 0.88];
      fanfare.forEach((n, i) => {
        const dur = i === fanfare.length - 1 ? 0.55 : 0.13;
        this._osc('square', n, n, dur, 0.26, times[i]);
        this._osc('sawtooth', n * 0.5, n * 0.5, dur, 0.22, times[i]);
      });
      this._noise(0.75, 1100, 0.45, 0.36, 0.15);
    }

    playClutchStrikeout() {
      // Thunderbolt crack + dramatic low boom + sharp anime-summon electric stinger!
      this._noise(0.24, 2600, 0.9, 0.65, 0);
      this._osc('sawtooth', 1200, 120, 0.28, 0.42, 0);
      this._osc('sine', 130, 38, 0.48, 0.58, 0.04);
      const stinger = [440, 587, 880, 1175];
      stinger.forEach((n, i) => {
        this._osc('square', n, n, i === 3 ? 0.45 : 0.10, 0.26, 0.16 + i * 0.09);
        this._osc('triangle', n * 0.5, n * 0.5, 0.18, 0.24, 0.16 + i * 0.09);
      });
      this._noise(0.65, 950, 0.5, 0.32, 0.22);
    }

    playVictory() {
      const notes = [523, 659, 784, 1046, 784, 1046, 1318];
      const times = [0, 0.10, 0.20, 0.32, 0.48, 0.58, 0.70];
      notes.forEach((n, i) => {
        this._osc('square', n, n, i === 6 ? 0.42 : 0.11, 0.24, times[i]);
      });
    }

    playDefeat() {
      const notes = [392, 370, 349, 311, 262];
      notes.forEach((n, i) => {
        this._osc('sawtooth', n, n * 0.96, 0.18, 0.18, i * 0.16);
      });
    }

    toggleBgm() {
      this.bgmEnabled = !this.bgmEnabled;
      if (this.bgmEnabled) this.startBgm();
      else this.stopBgm();
      return this.bgmEnabled;
    }

    startBgm() {
      if (this.bgmTimer) return;
      this.ensureCtx();
      // Upbeat Power Pros / 1983 stadium organ cheerful melody
      const lead = [
        523, 0, 659, 784, 880, 784, 659, 523,
        587, 0, 659, 784, 659, 0, 587, 0,
        523, 0, 659, 784, 1046, 0, 880, 784,
        659, 784, 587, 659, 523, 0, 0, 0
      ];
      const bass = [
        131, 196, 131, 196, 175, 220, 175, 220,
        147, 220, 196, 247, 131, 196, 147, 196,
        131, 196, 131, 196, 175, 262, 175, 220,
        196, 247, 147, 196, 131, 196, 131, 0
      ];
      this.bgmTimer = setInterval(() => {
        if (!this.bgmEnabled || !this.ctx || this.ctx.state !== 'running') return;
        const idx = this.bgmStep % lead.length;
        if (lead[idx]) this._bgmNote('triangle', lead[idx], 0.13, 0.16);
        if (bass[idx]) this._bgmNote('sine', bass[idx], 0.14, 0.22);
        if (idx % 4 === 2) this._noise(0.025, 3400, 1.5, 0.06);
        this.bgmStep++;
      }, 155);
    }

    _bgmNote(type, freq, dur, vol) {
      const ctx = this.ctx;
      if (!ctx) return;
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g);
      g.connect(this.master);
      osc.start(t);
      osc.stop(t + dur + 0.01);
    }

    stopBgm() {
      if (this.bgmTimer) {
        clearInterval(this.bgmTimer);
        this.bgmTimer = null;
      }
    }
  }

  global.BaseballAudio = new BaseballAudioEngine();
})(window);
