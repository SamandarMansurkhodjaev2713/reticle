import { multiply, type Inputs } from '../state/optics';
import { clamp } from '../motion/curves';

/** Four detectors, four partials of one note. A dark output is a missing partial. */
const NOTES = [164.8, 247.2, 329.6, 494.4];

/** The sound of the instrument: filtered clean-room air, a click per decade on the barrel, the detectors humming. */
export class RoomSound {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private air: BiquadFilterNode | null = null;
  private readonly voices: GainNode[] = [];
  private near = 0;
  private inputs: Inputs = [0, 0];
  private decade = 0;

  get on(): boolean {
    return this.context?.state === 'running';
  }

  async toggle(): Promise<boolean> {
    if (this.on) {
      this.master?.gain.setTargetAtTime(0, this.context?.currentTime ?? 0, 0.05);
      await new Promise((r) => setTimeout(r, 180));
      await this.context?.suspend();
      return false;
    }
    if (!this.context) this.build();
    await this.context?.resume();
    this.master?.gain.setTargetAtTime(0.5, this.context?.currentTime ?? 0, 0.2);
    this.hum();
    return true;
  }

  private build(): void {
    const c = new AudioContext();
    const master = c.createGain();
    master.gain.value = 0;
    master.connect(c.destination);
    const noise = c.createBuffer(1, c.sampleRate * 3, c.sampleRate);
    const data = noise.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      last = last * 0.97 + (Math.random() * 2 - 1) * 0.03;
      data[i] = last * 4;
    }
    const source = c.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    const air = c.createBiquadFilter();
    air.type = 'lowpass';
    air.frequency.value = 500;
    const level = c.createGain();
    level.gain.value = 0.1;
    source.connect(air).connect(level).connect(master);
    source.start();
    for (const f of NOTES) {
      const o = c.createOscillator();
      const g = c.createGain();
      o.frequency.value = f;
      g.gain.value = 0;
      o.connect(g).connect(master);
      o.start();
      this.voices.push(g);
    }
    this.context = c;
    this.master = master;
    this.air = air;
  }

  /** Scale and distance to the mesh, sent once per drawn frame. */
  move(z: number, near: number): void {
    const decade = Math.round(z);
    if (decade !== this.decade) {
      this.decade = decade;
      this.click(0.16);
    }
    if (!this.on || !this.context) return;
    // the further in, the closer and duller the air
    this.air?.frequency.setTargetAtTime(
      clamp(700 * 10 ** (z / 9), 70, 700),
      this.context.currentTime,
      0.2,
    );
    if (Math.abs(near - this.near) > 0.01) {
      this.near = near;
      this.hum();
    }
  }

  set(inputs: Inputs): void {
    this.inputs = inputs;
    this.hum();
  }

  private hum(): void {
    const c = this.context;
    if (!c) return;
    multiply(this.inputs).forEach((y, i) => {
      this.voices[i]?.gain.setTargetAtTime(y * y * 0.16 * this.near, c.currentTime, 0.04);
    });
  }

  click(level: number): void {
    const c = this.context;
    if (!c || !this.on || !this.master) return;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(2300, c.currentTime);
    o.frequency.exponentialRampToValueAtTime(420, c.currentTime + 0.025);
    g.gain.setValueAtTime(level, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.05);
    o.connect(g).connect(this.master);
    o.start();
    o.stop(c.currentTime + 0.06);
  }
}
