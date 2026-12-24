import { multiply, type Inputs } from '../state/optics';
import { clamp, mix } from '../motion/curves';

/** Four detectors, four partials of one note. A dark output is a missing partial. */
const NOTES = [164.8, 247.2, 329.6, 494.4] as const;

/** What stands in the room at each scale: moving air, how bright it is, one machine and how loud it is. */
type Tone = readonly [air: number, bright: number, machine: number, hum: number];
const TONES: readonly Tone[] = [
  // the wafer: filtered air falls from the whole ceiling
  [0.105, 620, 98, 0.006],
  // the chip: the lid is down, a servo holds the stage still
  [0.05, 400, 196, 0.007],
  // the mesh: a small closed chamber, and the detectors sing over it
  [0.026, 260, 73.4, 0.012],
  // the waveguide: only the pump that keeps the vacuum
  [0.007, 130, 55, 0.05],
  // the atoms: vacuum carries nothing
  [0, 80, 55, 0],
  // the kit: an ordinary room with a table in it
  [0.045, 950, 98, 0],
];
/** The loudest sample that can leave the page: -9.1 dB. */
const ROOF = 0.35;

/**
 * The sound of the instrument, made here from noise and sines. It takes any audio context, so a test can
 * render it into a file and look at every sample.
 */
export class Instrument {
  readonly master: GainNode;
  private readonly air: BiquadFilterNode;
  private readonly breath: GainNode;
  private readonly machine: readonly OscillatorNode[];
  private readonly hum: GainNode;
  private readonly voices: readonly GainNode[];
  private readonly noise: AudioBuffer;
  private readonly hiss: AudioBuffer;
  private shown: Tone = [0, 0, 0, 0];

  constructor(private readonly c: BaseAudioContext) {
    this.master = c.createGain();
    this.master.gain.value = 0;
    // a soft roof instead of a compressor: quiet sounds pass untouched and nothing can go over it
    const roof = c.createWaveShaper();
    roof.curve = Float32Array.from(
      { length: 2049 },
      (_, i) => ROOF * Math.tanh((i / 1024 - 1) / ROOF),
    );
    this.master.connect(roof).connect(c.destination);

    this.hiss = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const white = this.hiss.getChannelData(0);
    for (let i = 0; i < white.length; i++) white[i] = Math.random() * 2 - 1;
    this.noise = Instrument.brown(c);
    const source = c.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    this.air = c.createBiquadFilter();
    this.air.type = 'lowpass';
    this.breath = this.gain(0, this.master);
    source.connect(this.air).connect(this.breath);
    source.start();

    // two motors never turn at quite the same speed, so the hum breathes
    this.hum = this.gain(0, this.master);
    this.machine = [1, 1.006].map((k) => {
      const o = c.createOscillator();
      o.type = 'triangle';
      o.frequency.value = 98 * k;
      o.connect(this.hum);
      o.start();
      return o;
    });
    this.voices = NOTES.map((f) => {
      const g = this.gain(0, this.master);
      const o = c.createOscillator();
      o.frequency.value = f;
      o.connect(g);
      o.start();
      return g;
    });
  }

  /** Four seconds of dark noise whose end runs into its beginning, so the loop has no seam to hear. */
  private static brown(c: BaseAudioContext): AudioBuffer {
    const [length, seam] = [c.sampleRate * 4, c.sampleRate >> 1];
    const raw = new Float32Array(length + seam);
    let last = 0;
    for (let i = 0; i < raw.length; i++) {
      last = last * 0.97 + (Math.random() * 2 - 1) * 0.03;
      raw[i] = last * 4;
    }
    const buffer = c.createBuffer(1, length, c.sampleRate);
    const data = buffer.getChannelData(0);
    data.set(raw.subarray(0, length));
    for (let i = 0; i < seam; i++) {
      const k = i / seam;
      data[i] = (raw[i] ?? 0) * Math.sqrt(k) + (raw[length + i] ?? 0) * Math.sqrt(1 - k);
    }
    return buffer;
  }

  private gain(value: number, to: AudioNode): GainNode {
    const g = this.c.createGain();
    g.gain.value = value;
    g.connect(to);
    return g;
  }

  /** Hands and springs never repeat themselves exactly. */
  private static about(value: number, spread = 0.05): number {
    return value * (1 + (Math.random() * 2 - 1) * spread);
  }

  /** A burst of noise through a narrow window: the sound of one hard surface meeting another. */
  private knock(at: number, pitch: number, level: number, fade: number, q = 1.6, to = pitch): void {
    const { c } = this;
    const source = c.createBufferSource();
    source.buffer = this.hiss;
    const band = c.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = q;
    band.frequency.setValueAtTime(Instrument.about(pitch), at);
    if (to !== pitch) band.frequency.exponentialRampToValueAtTime(to, at + fade);
    const g = this.envelope(at, Instrument.about(level, 0.15), 0.0012, fade);
    source.connect(band).connect(g);
    source.start(at, Math.random() * 0.4, fade + 0.02);
  }

  /** The body of the thing that was hit: one low note that sinks as it dies. */
  private body(at: number, from: number, to: number, level: number, fade: number): void {
    const o = this.c.createOscillator();
    o.frequency.setValueAtTime(Instrument.about(from, 0.03), at);
    o.frequency.exponentialRampToValueAtTime(to, at + fade);
    o.connect(this.envelope(at, Instrument.about(level, 0.1), 0.002, fade));
    o.start(at);
    o.stop(at + fade + 0.02);
  }

  /** Starts and ends at nothing, so no sound opens or closes with a snap of its own. */
  private envelope(at: number, level: number, attack: number, fade: number): GainNode {
    const g = this.gain(0, this.master);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(level, at + attack);
    g.gain.exponentialRampToValueAtTime(level * 0.001, at + fade);
    g.gain.linearRampToValueAtTime(0, at + fade + 0.008);
    return g;
  }

  /** One power of ten went by on the barrel: a ball rides over a notch. */
  notch(level = 1): void {
    const t = this.c.currentTime;
    this.knock(t, 3100, 0.16 * level, 0.014, 2.2);
    this.body(t, 640, 380, 0.03 * level, 0.03);
  }

  /** The turret brings another objective: it slides, falls into its detent and settles. */
  turret(level = 1): void {
    const t = this.c.currentTime;
    this.knock(t, 700, 0.09 * level, 0.075, 0.9, 1500);
    this.knock(t + 0.062, 2350, 0.34 * level, 0.02, 1.4);
    this.body(t + 0.062, 236, 148, 0.17 * level, 0.085);
    this.knock(t + 0.062 + Instrument.about(0.026, 0.2), 1900, 0.1 * level, 0.018, 1.8);
  }

  /** Two curtains of a shutter, one after the other. */
  shutter(level = 1): void {
    const t = this.c.currentTime;
    this.knock(t, 2700, 0.26 * level, 0.016, 1.1);
    this.body(t, 310, 190, 0.07 * level, 0.04);
    this.knock(t + Instrument.about(0.05, 0.12), 2050, 0.2 * level, 0.022, 1.1);
  }

  /** The barrel grows into the menu, or shrinks back: notches run past, slowing down or speeding up. */
  barrel(opens: boolean): void {
    const t = this.c.currentTime;
    this.knock(t, opens ? 420 : 1100, 0.07, opens ? 0.3 : 0.2, 0.8, opens ? 1100 : 420);
    for (let i = 0; i < 6; i++) {
      const k = i / 5;
      const at = opens ? 0.4 * k ** 1.5 : 0.26 * (1 - (1 - k) ** 1.5);
      this.knock(t + at, 2900, 0.075 * (opens ? 1 - 0.5 * k : 0.5 + 0.5 * k), 0.012, 2.4);
    }
  }

  /** The stage of a stepper scans one field, from one side to the other. */
  scan(row: number, seconds: number): void {
    const { c } = this;
    const t = c.currentTime;
    const side = row % 2 ? 1 : -1;
    const source = c.createBufferSource();
    source.buffer = this.hiss;
    const band = c.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 5;
    band.frequency.value = Instrument.about(1250 + row * 130, 0.02);
    const g = this.gain(0, this.master);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.085, t + seconds * 0.2);
    g.gain.setValueAtTime(0.085, t + seconds * 0.75);
    g.gain.linearRampToValueAtTime(0, t + seconds);
    const pan = c.createStereoPanner();
    pan.pan.setValueAtTime(side * 0.7, t);
    pan.pan.linearRampToValueAtTime(-side * 0.7, t + seconds);
    source.connect(band).connect(pan).connect(g);
    source.start(t, 0, seconds + 0.02);
    this.knock(t, 2500, 0.1, 0.014);
  }

  /** Light has no sound. This is the lock-in amplifier that follows it across the chip. */
  light(seconds: number): void {
    const { c } = this;
    const t = c.currentTime;
    this.shutter(0.8);
    const o = c.createOscillator();
    o.frequency.setValueAtTime(NOTES[0], t);
    o.frequency.exponentialRampToValueAtTime(NOTES[2], t + seconds);
    const g = this.gain(0, this.master);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.035, t + seconds * 0.8);
    g.gain.linearRampToValueAtTime(0, t + seconds + 0.12);
    o.connect(g);
    o.start(t);
    o.stop(t + seconds + 0.14);
  }

  /** The ring slips its stop and a hundred million times of distance go past. */
  flight(seconds: number): void {
    const { c } = this;
    const t = c.currentTime;
    this.turret(1.1);
    const source = c.createBufferSource();
    source.buffer = this.noise;
    const low = c.createBiquadFilter();
    low.type = 'bandpass';
    low.Q.value = 0.7;
    low.frequency.setValueAtTime(90, t);
    low.frequency.exponentialRampToValueAtTime(900, t + seconds * 0.45);
    low.frequency.exponentialRampToValueAtTime(160, t + seconds);
    const g = this.gain(0, this.master);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.55, t + seconds * 0.4);
    g.gain.linearRampToValueAtTime(0, t + seconds);
    source.connect(low).connect(g);
    source.start(t, Math.random(), seconds + 0.02);
  }

  /** Half a kilogram of aluminium is put on a table. */
  land(): void {
    const t = this.c.currentTime;
    this.body(t, 118, 62, 0.3, 0.16);
    this.knock(t, 480, 0.16, 0.05, 0.9);
    this.knock(t + Instrument.about(0.034, 0.15), 620, 0.06, 0.04, 0.9);
  }

  /** Every detector answers, one after another. */
  answer(): void {
    const t = this.c.currentTime;
    NOTES.forEach((f, i) => {
      const at = t + i * 0.075;
      const o = this.c.createOscillator();
      o.frequency.value = f;
      o.connect(this.envelope(at, 0.085, 0.012, 1.3 - i * 0.12));
      o.start(at);
      o.stop(at + 1.4);
    });
  }

  /** The layers did not line up: two notes too close together. */
  miss(): void {
    const t = this.c.currentTime;
    for (const f of [NOTES[0], NOTES[0] * 1.075]) this.body(t, f, f * 0.985, 0.1, 0.3);
    this.knock(t, 900, 0.08, 0.03);
  }

  /** Journey position, 0 to 5: every room fades into the next. */
  place(u: number): void {
    const i = Math.min(TONES.length - 2, Math.floor(u));
    const [a, b] = [TONES[i], TONES[i + 1]];
    if (!a || !b) return;
    const k = clamp((u - i - 0.15) / 0.7);
    const tone = a.map((v, n) => mix(v, b[n] ?? v, k)) as unknown as Tone;
    if (tone.every((v, n) => Math.abs(v - (this.shown[n] ?? 0)) <= Math.abs(v) * 0.02)) return;
    this.shown = tone;
    const { currentTime: t } = this.c;
    const [air, bright, pitch, hum] = tone;
    this.breath.gain.setTargetAtTime(air, t, 0.12);
    this.air.frequency.setTargetAtTime(bright, t, 0.12);
    this.hum.gain.setTargetAtTime(hum, t, 0.12);
    this.machine.forEach((o, n) => o.frequency.setTargetAtTime(pitch * (n ? 1.006 : 1), t, 0.12));
  }

  /** What the four detectors measure, and how close the visitor is to them. */
  sing(inputs: Inputs, near: number): void {
    multiply(inputs).forEach((y, i) => {
      this.voices[i]?.gain.setTargetAtTime(y * y * 0.16 * near, this.c.currentTime, 0.04);
    });
  }
}

/** Decides when the instrument may be heard. Silent until asked for, and never heard from another tab. */
export class RoomSound {
  private context: AudioContext | null = null;
  private player: Instrument | null = null;
  private wanted = false;
  private u = 0;
  private near = 0;
  private inputs: Inputs = [0, 0];
  private decade = NaN;
  private station = NaN;

  get on(): boolean {
    return this.wanted;
  }

  /** The visitor chose sound last time. A browser only allows it after a touch, so it waits for one. */
  remember(): void {
    this.wanted = true;
  }

  async turn(on: boolean): Promise<void> {
    this.wanted = on;
    if (on && !this.context) {
      this.context = new AudioContext({ latencyHint: 'interactive' });
      this.player = new Instrument(this.context);
    }
    await this.follow();
  }

  /** Heard or not: a hidden page fades out and lets the sound card sleep. */
  async follow(): Promise<void> {
    const { context, player } = this;
    if (!context || !player) return;
    if (this.wanted && !document.hidden) {
      await context.resume();
      player.master.gain.setTargetAtTime(1, context.currentTime, 0.12);
      player.place(this.u);
      player.sing(this.inputs, this.near);
      return;
    }
    player.master.gain.setTargetAtTime(0, context.currentTime, 0.035);
    await new Promise((r) => setTimeout(r, 200));
    // another press may have come in the meantime
    if (!this.wanted || document.hidden) await context.suspend();
  }

  /** One of the instrument's sounds, if anybody is listening. */
  play(sound: (instrument: Instrument) => void): void {
    if (this.wanted && this.player && this.context?.state === 'running') sound(this.player);
  }

  /** Sent once per drawn frame: scale, journey position and distance to the mesh. */
  move(z: number, u: number, near: number): void {
    const [decade, station] = [Math.round(z), Math.round(u)];
    const [notch, turret] = [decade !== this.decade, station !== this.station];
    if (!Number.isNaN(this.station)) {
      if (turret) this.play((s) => s.turret());
      else if (notch) this.play((s) => s.notch());
    }
    this.decade = decade;
    this.station = station;
    this.u = u;
    this.play((s) => s.place(u));
    if (Math.abs(near - this.near) > 0.01) {
      this.near = near;
      this.play((s) => s.sing(this.inputs, near));
    }
  }

  set(inputs: Inputs): void {
    this.inputs = inputs;
    this.play((s) => s.sing(inputs, this.near));
  }
}
