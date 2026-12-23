/** Every sound is synthesised with WebAudio, so there are no audio files to load. */
export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;

  constructor(public volume: number, public announcer: boolean) {}

  /** Must be called from a user gesture at least once. */
  resume() {
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext();
      } catch {
        return;
      }
      const limiter = this.ctx.createDynamicsCompressor();
      limiter.connect(this.ctx.destination);
      this.master = this.ctx.createGain();
      this.master.connect(limiter);
      this.noise = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    this.master!.gain.value = this.volume;
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  setVolume(volume: number) {
    this.volume = volume;
    if (this.master) this.master.gain.value = volume;
  }

  private output(gain: number, pan: number, at: number, duration: number) {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.0001, gain), at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    g.connect(p).connect(this.master!);
    return g;
  }

  private tone(type: OscillatorType, from: number, to: number, duration: number, gain: number, delay = 0, pan = 0) {
    if (!this.ctx || gain < 0.004) return;
    const at = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + duration);
    osc.connect(this.output(gain, pan, at, duration));
    osc.start(at);
    osc.stop(at + duration + 0.02);
  }

  private hiss(filter: BiquadFilterType, from: number, to: number, duration: number, gain: number, delay = 0, pan = 0) {
    if (!this.ctx || gain < 0.004) return;
    const at = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = filter;
    f.frequency.setValueAtTime(from, at);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, to), at + duration);
    src.connect(f).connect(this.output(gain, pan, at, duration));
    src.start(at, Math.random() * 0.4);
    src.stop(at + duration + 0.02);
  }

  shot(weapon: number, gain = 1, pan = 0) {
    if (weapon === 0) {
      this.tone("square", 760, 180, 0.1, 0.16 * gain, 0, pan);
      this.hiss("highpass", 2400, 1200, 0.06, 0.2 * gain, 0, pan);
    } else if (weapon === 1) {
      this.tone("sawtooth", 1100, 240, 0.08, 0.11 * gain, 0, pan);
      this.hiss("bandpass", 2600, 900, 0.07, 0.3 * gain, 0, pan);
    } else if (weapon === 2) {
      this.hiss("lowpass", 3600, 260, 0.3, 0.75 * gain, 0, pan);
      this.tone("sine", 180, 46, 0.24, 0.55 * gain, 0, pan);
    } else if (weapon === 3) {
      this.hiss("lowpass", 6000, 200, 0.42, 0.6 * gain, 0, pan);
      this.tone("sawtooth", 1900, 90, 0.34, 0.2 * gain, 0, pan);
    } else {
      this.hiss("bandpass", 500, 1700, 0.4, 0.55 * gain, 0, pan);
      this.tone("sine", 150, 60, 0.3, 0.4 * gain, 0, pan);
    }
  }

  explosion(gain = 1, pan = 0) {
    this.hiss("lowpass", 2600, 70, 0.85, 1 * gain, 0, pan);
    this.tone("sine", 130, 30, 0.6, 0.8 * gain, 0, pan);
  }

  hit(headshot: boolean) {
    this.tone("square", headshot ? 1900 : 1150, headshot ? 1500 : 900, 0.05, 0.12);
    if (headshot) this.tone("triangle", 2600, 2200, 0.16, 0.16, 0.03);
  }

  hurt() {
    this.tone("sawtooth", 190, 80, 0.18, 0.22);
    this.hiss("lowpass", 700, 200, 0.12, 0.3);
  }

  kill() {
    this.tone("triangle", 660, 660, 0.09, 0.25);
    this.tone("triangle", 990, 990, 0.2, 0.25, 0.08);
  }

  multi(level: number) {
    const notes = [523, 659, 784, 1047, 1319];
    for (let i = 0; i < Math.min(5, level + 1); i++) this.tone("square", notes[i], notes[i], 0.2, 0.13, 0.15 + i * 0.08);
  }

  pickup(boost: boolean) {
    this.tone("sine", boost ? 300 : 520, boost ? 1500 : 1040, 0.28, 0.3);
    this.tone("triangle", boost ? 600 : 780, boost ? 2200 : 1560, 0.24, 0.15, 0.08);
  }

  jump(gain = 1) {
    this.tone("sine", 240, 430, 0.12, 0.12 * gain);
  }
  land() {
    this.hiss("lowpass", 500, 120, 0.12, 0.3);
  }
  step(gain = 1) {
    this.hiss("lowpass", 900, 250, 0.06, 0.09 * gain);
  }
  pad() {
    this.tone("sine", 180, 900, 0.35, 0.28);
  }
  reload() {
    this.hiss("highpass", 3000, 3000, 0.05, 0.18);
    this.hiss("highpass", 1800, 1800, 0.06, 0.2, 0.22);
    this.tone("square", 320, 420, 0.05, 0.07, 0.22);
  }
  switchWeapon() {
    this.hiss("bandpass", 1400, 2800, 0.08, 0.2);
  }
  death() {
    this.tone("sawtooth", 420, 60, 0.6, 0.22);
  }
  respawn() {
    this.tone("sine", 330, 660, 0.25, 0.2);
    this.tone("sine", 495, 990, 0.25, 0.15, 0.1);
  }

  say(text: string) {
    if (!this.announcer || this.volume <= 0 || typeof speechSynthesis === "undefined") return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-US";
    u.rate = 1.05;
    u.pitch = 0.85;
    u.volume = Math.min(1, this.volume * 1.2);
    speechSynthesis.speak(u);
  }

  dispose() {
    if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
    void this.ctx?.close();
    this.ctx = null;
  }
}
