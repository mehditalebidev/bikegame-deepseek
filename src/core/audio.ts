/**
 * All audio is synthesised with the WebAudio API — no asset files.
 * The engine is a two-oscillator "putt" whose pitch tracks wheel speed, plus a
 * noise layer for intake/wind. Everything else is one-shot blips and bursts.
 */

export class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private oscA: OscillatorNode | null = null;
  private oscB: OscillatorNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private brakeGain: GainNode | null = null;
  volume = 0.7;
  muted = false;

  /** Must be called from a user gesture. */
  async unlock() {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      this.master.connect(this.ctx.destination);
      this.noiseBuffer = makeNoise(this.ctx, 2);
      this.buildEngine();
      this.buildBrake();
    }
    if (this.ctx.state === 'suspended') await this.ctx.resume();
  }

  private buildEngine() {
    const ctx = this.ctx!;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    filter.Q.value = 3;
    const oscA = ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscA.frequency.value = 50;
    const oscB = ctx.createOscillator();
    oscB.type = 'square';
    oscB.frequency.value = 101;
    const bGain = ctx.createGain();
    bGain.gain.value = 0.35;
    oscA.connect(filter);
    oscB.connect(bGain);
    bGain.connect(filter);
    filter.connect(gain);
    gain.connect(this.master!);
    oscA.start();
    oscB.start();
    this.oscA = oscA;
    this.oscB = oscB;
    this.engineGain = gain;
    this.engineFilter = filter;

    // intake / wind noise
    const wind = ctx.createBufferSource();
    wind.buffer = this.noiseBuffer!;
    wind.loop = true;
    const wf = ctx.createBiquadFilter();
    wf.type = 'bandpass';
    wf.frequency.value = 700;
    wf.Q.value = 0.8;
    const wg = ctx.createGain();
    wg.gain.value = 0;
    wind.connect(wf);
    wf.connect(wg);
    wg.connect(this.master!);
    wind.start();
    this.windGain = wg;
    this.windFilter = wf;
  }

  private buildBrake() {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer!;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 2600;
    f.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.value = 0;
    src.connect(f);
    f.connect(g);
    g.connect(this.master!);
    src.start();
    this.brakeGain = g;
  }

  /**
   * @param rpm 0..1 engine speed (wheel spin)
   * @param load 0..1 throttle / traction load
   * @param speed 0..1 ground speed
   */
  setEngine(rpm: number, load: number, speed: number, alive: boolean) {
    if (!this.ctx || !this.engineGain || !this.oscA || !this.oscB) return;
    const t = this.ctx.currentTime;
    const r = Math.max(0, Math.min(1.25, rpm));
    const f = 46 + r * 118;
    this.oscA.frequency.setTargetAtTime(f, t, 0.05);
    this.oscB.frequency.setTargetAtTime(f * 2.02 + 2, t, 0.05);
    const vol = alive ? (0.055 + load * 0.075 + r * 0.03) * (1 - speed * 0.25) : 0;
    this.engineGain.gain.setTargetAtTime(vol, t, 0.08);
    this.engineFilter?.frequency.setTargetAtTime(600 + r * 2200 + load * 900, t, 0.1);
    this.windGain?.gain.setTargetAtTime(alive ? speed * 0.03 : 0, t, 0.15);
    this.windFilter?.frequency.setTargetAtTime(500 + speed * 1400, t, 0.2);
  }

  setBrake(amount: number, speed: number) {
    if (!this.brakeGain || !this.ctx) return;
    const target = amount * Math.min(1, speed / 8) * 0.06;
    this.brakeGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.06);
  }

  private burst(opts: {
    freq: number;
    freqEnd?: number;
    dur: number;
    type?: OscillatorType | 'none';
    gain?: number;
    noise?: number;
    noiseFreq?: number;
  }) {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(opts.gain ?? 0.25, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + opts.dur);
    g.connect(this.master);
    if (opts.type !== 'none') {
      const o = ctx.createOscillator();
      o.type = opts.type ?? 'sine';
      o.frequency.setValueAtTime(opts.freq, t);
      if (opts.freqEnd) o.frequency.exponentialRampToValueAtTime(Math.max(20, opts.freqEnd), t + opts.dur);
      o.connect(g);
      o.start(t);
      o.stop(t + opts.dur + 0.02);
    }
    if (opts.noise) {
      const n = ctx.createBufferSource();
      n.buffer = this.noiseBuffer!;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = opts.noiseFreq ?? 1200;
      const ng = ctx.createGain();
      ng.gain.value = opts.noise;
      n.connect(f);
      f.connect(ng);
      ng.connect(g);
      n.start(t);
      n.stop(t + opts.dur + 0.02);
    }
  }

  impact(strength: number) {
    const s = Math.max(0.15, Math.min(1, strength));
    this.burst({ freq: 150 + s * 90, freqEnd: 45, dur: 0.16 + s * 0.1, type: 'sine', gain: 0.16 * s, noise: 0.12 * s, noiseFreq: 900 });
  }

  land(strength: number) {
    const s = Math.max(0.1, Math.min(1, strength));
    this.burst({ freq: 110 + s * 40, freqEnd: 40, dur: 0.12 + s * 0.08, type: 'triangle', gain: 0.14 * s, noise: 0.1 * s, noiseFreq: 500 });
  }

  pickup() {
    this.burst({ freq: 900, freqEnd: 1500, dur: 0.1, type: 'square', gain: 0.1 });
    window.setTimeout(() => this.burst({ freq: 1400, dur: 0.12, type: 'square', gain: 0.08 }), 70);
  }

  crash() {
    this.burst({ freq: 220, freqEnd: 50, dur: 0.5, type: 'sawtooth', gain: 0.22, noise: 0.3, noiseFreq: 700 });
  }

  smash() {
    this.burst({ freq: 320, freqEnd: 120, dur: 0.18, type: 'square', gain: 0.1, noise: 0.22, noiseFreq: 1800 });
  }

  stall() {
    for (let i = 0; i < 4; i++) {
      window.setTimeout(
        () => this.burst({ freq: 90 - i * 8, freqEnd: 60, dur: 0.16, type: 'sawtooth', gain: 0.12 }),
        i * 170
      );
    }
  }

  complete() {
    const notes = [523, 659, 784, 1046];
    notes.forEach((f, i) =>
      window.setTimeout(() => this.burst({ freq: f, dur: 0.34, type: 'triangle', gain: 0.16 }), i * 130)
    );
  }

  uiClick() {
    this.burst({ freq: 660, dur: 0.05, type: 'square', gain: 0.05 });
  }

  setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.master) this.master.gain.value = this.muted ? 0 : this.volume;
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.master) this.master.gain.value = this.muted ? 0 : this.volume;
  }

  silence() {
    this.setEngine(0, 0, 0, false);
    this.setBrake(0, 0);
  }
}

function makeNoise(ctx: AudioContext, seconds: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    last = (last + 0.02 * white) / 1.02;
    data[i] = white * 0.7 + last * 3;
  }
  return buf;
}
