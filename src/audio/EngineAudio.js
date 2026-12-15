/**
 * Synthesized engine, tire and wind audio (WebAudio, no assets).
 * Must be started from a user gesture.
 */
export class EngineAudio {
  constructor() {
    this.ctx = null;
    this.volume = 0.6;
  }

  start() {
    if (this.ctx) {
      this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(ctx.destination);

    // Engine: two detuned saws + a sub sine through a lowpass whose cutoff follows load.
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.Q.value = 2.5;
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.master);
    this.oscs = [
      { type: 'sawtooth', mult: 1, gain: 0.35, detune: 0 },
      { type: 'sawtooth', mult: 0.5, gain: 0.3, detune: 7 },
      { type: 'square', mult: 2, gain: 0.06, detune: -5 },
      { type: 'sine', mult: 0.25, gain: 0.5, detune: 0 },
    ].map((o) => {
      const osc = ctx.createOscillator();
      osc.type = o.type;
      osc.detune.value = o.detune;
      const g = ctx.createGain();
      g.gain.value = o.gain;
      osc.connect(g);
      g.connect(this.engineFilter);
      osc.start();
      return { osc, mult: o.mult };
    });

    // Noise source shared by tire squeal and wind.
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const makeNoise = () => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.start();
      return src;
    };

    this.tireFilter = ctx.createBiquadFilter();
    this.tireFilter.type = 'bandpass';
    this.tireFilter.frequency.value = 1100;
    this.tireFilter.Q.value = 6;
    this.tireGain = ctx.createGain();
    this.tireGain.gain.value = 0;
    makeNoise().connect(this.tireFilter);
    this.tireFilter.connect(this.tireGain);
    this.tireGain.connect(this.master);

    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'lowpass';
    this.windFilter.frequency.value = 500;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    makeNoise().connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.master);

    // Gravel / grass rumble
    this.roughFilter = ctx.createBiquadFilter();
    this.roughFilter.type = 'lowpass';
    this.roughFilter.frequency.value = 220;
    this.roughGain = ctx.createGain();
    this.roughGain.gain.value = 0;
    makeNoise().connect(this.roughFilter);
    this.roughFilter.connect(this.roughGain);
    this.roughGain.connect(this.master);
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  suspend() {
    this.ctx?.suspend();
  }
  resume() {
    this.ctx?.resume();
  }

  update(vehicle) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const rpm = vehicle.rpm;
    const thr = vehicle.drivetrain.throttleOut;
    // 4-cylinder four-stroke firing frequency = rpm / 60 * 2.
    const fire = (rpm / 60) * 2;
    for (const o of this.oscs) o.osc.frequency.setTargetAtTime(fire * o.mult, t, 0.015);
    const load = 0.35 + 0.65 * thr;
    this.engineFilter.frequency.setTargetAtTime(300 + rpm * 0.35 * load + thr * 600, t, 0.03);
    this.engineGain.gain.setTargetAtTime(0.1 + 0.16 * load + (rpm / 7000) * 0.06, t, 0.04);

    let slide = 0, rough = 0, grounded = 0;
    for (const w of vehicle.wheels) {
      if (!w.contact) continue;
      grounded++;
      const paved = w.surface && (w.surface.name === 'asphalt' || w.surface.name === 'concrete' || w.surface.name === 'curb');
      if (paved) slide += Math.min(1, w.sliding * 0.9) * Math.min(1, w.load / 3000);
      else rough += 1;
    }
    slide = Math.min(1, slide / 2);
    const sp = vehicle.speed;
    this.tireGain.gain.setTargetAtTime(slide * 0.22 * Math.min(1, sp / 3), t, 0.05);
    this.tireFilter.frequency.setTargetAtTime(900 + slide * 500, t, 0.1);
    this.windGain.gain.setTargetAtTime(Math.min(0.25, sp * sp * 0.00008), t, 0.1);
    this.windFilter.frequency.setTargetAtTime(300 + sp * 20, t, 0.1);
    this.roughGain.gain.setTargetAtTime(grounded ? (rough / grounded) * Math.min(0.35, sp * 0.03) : 0, t, 0.1);
  }
}
