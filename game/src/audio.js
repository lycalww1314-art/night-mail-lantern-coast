// Procedural sound: a puttering radial engine, wind over the wires, and
// small chimes for lanterns and deliveries. No audio files, all WebAudio.

export class SoundBank {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  ensure() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(ctx.destination);

    // Engine: two detuned saws through a lowpass, putter from an LFO.
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 520;
    this.oscA = ctx.createOscillator();
    this.oscA.type = 'sawtooth';
    this.oscB = ctx.createOscillator();
    this.oscB.type = 'square';
    const putter = ctx.createOscillator();
    putter.frequency.value = 11;
    this.putterGain = ctx.createGain();
    this.putterGain.gain.value = 0.35;
    putter.connect(this.putterGain);
    this.putterGain.connect(this.engineGain.gain);
    this.oscA.connect(engineFilter);
    this.oscB.connect(engineFilter);
    engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.master);
    this.oscA.start(); this.oscB.start(); putter.start();

    // Wind: filtered noise, gain follows airspeed.
    const noiseLen = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < noiseLen; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buffer;
    const wind = ctx.createBufferSource();
    wind.buffer = buffer; wind.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 640;
    windFilter.Q.value = 0.6;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    wind.connect(windFilter);
    windFilter.connect(this.windGain);
    this.windGain.connect(this.master);
    wind.start();
  }

  update(throttle, speed, stalled) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = 38 + throttle * 74;
    this.oscA.frequency.setTargetAtTime(rpm, t, 0.08);
    this.oscB.frequency.setTargetAtTime(rpm * 0.5 + 1.5, t, 0.08);
    this.engineGain.gain.setTargetAtTime(
      this.muted ? 0 : 0.05 + throttle * 0.16, t, 0.1);
    this.windGain.gain.setTargetAtTime(
      this.muted ? 0 : Math.min(0.20, speed * 0.0018) + (stalled ? 0.05 : 0), t, 0.15);
  }

  blip(freq, dur = 0.18, type = 'sine', gain = 0.22, when = 0) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g); g.connect(this.master);
    osc.start(t); osc.stop(t + dur + 0.02);
  }

  event(name) {
    if (!this.ctx) return;
    switch (name) {
      case 'ring': this.blip(880, 0.22); this.blip(1318, 0.3, 'sine', 0.18, 0.09); break;
      case 'delivered': this.blip(659, 0.2); this.blip(988, 0.34, 'sine', 0.2, 0.11); break;
      case 'missed': this.blip(220, 0.3, 'triangle', 0.16); break;
      case 'drop': this.blip(520, 0.16, 'triangle', 0.14); break;
      case 'takeoff': this.blip(784, 0.25, 'sine', 0.14); break;
      case 'touchdown': this.blip(140, 0.22, 'triangle', 0.3); break;
      case 'stall': this.blip(1175, 0.12, 'square', 0.05); break;
      case 'finished':
        [523, 659, 784, 1047].forEach((f, i) => this.blip(f, 0.4, 'sine', 0.2, i * 0.14));
        break;
      case 'crash': {
        if (this.muted) break;
        const ctx = this.ctx;
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.5, ctx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.7);
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass'; f.frequency.value = 300;
        src.connect(f); f.connect(g); g.connect(this.master);
        src.start(); src.stop(ctx.currentTime + 0.75);
        break;
      }
      default: break;
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  }
}
