import type { SfxName } from '../minigames/sdk/types';

export type UiSound = 'skip' | 'timeUp' | 'boss' | 'continue' | 'click';
export type SoundName = SfxName | UiSound;

/**
 * 100 % synthesized audio (WebAudio): no audio file, no license.
 *  - play(name): short procedural sound effects;
 *  - music: a 16-step sequencer (kick, hi-hat, bass, arpeggio) whose tempo
 *    and density follow `setTension(0..1)`.
 * The AudioContext is created on the first user gesture (browser policy).
 */
export class AudioService {
  private ctx?: AudioContext;
  private master?: GainNode;
  private sfxBus?: GainNode;
  private musicBus?: GainNode;
  private noise?: AudioBuffer;
  soundOn = true;
  musicOn = true;

  // Sequencer state
  private playing = false;
  private tension = 0;
  private step = 0;
  private nextTime = 0;
  private timer?: ReturnType<typeof setInterval>;

  /** Installs the unlock-on-first-gesture listener. */
  install(): void {
    const unlock = () => {
      this.ensure();
      void this.ctx?.resume();
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void this.ctx?.suspend();
      else if (this.ctx?.state === 'suspended') void this.ctx.resume();
    });
  }

  private ensure(): AudioContext | undefined {
    if (this.ctx) return this.ctx;
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return undefined;
    const ctx = new Ctor();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.8;
    this.master.connect(ctx.destination);
    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = this.soundOn ? 0.6 : 0;
    this.sfxBus.connect(this.master);
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = this.musicOn ? 0.32 : 0;
    this.musicBus.connect(this.master);
    // 1 s of white noise, reused by drums and whooshes.
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return ctx;
  }

  setSound(on: boolean): void {
    this.soundOn = on;
    if (this.sfxBus) this.sfxBus.gain.value = on ? 0.6 : 0;
  }

  setMusic(on: boolean): void {
    this.musicOn = on;
    if (this.musicBus) this.musicBus.gain.value = on ? 0.32 : 0;
  }

  // --- Sound effects -----------------------------------------------------------

  play(name: SoundName): void {
    if (!this.soundOn) return;
    const ctx = this.ensure();
    if (!ctx || ctx.state !== 'running' || !this.sfxBus) return;
    const t = ctx.currentTime;
    const out = this.sfxBus;
    switch (name) {
      case 'tap':
      case 'click':
        this.tone(out, 'square', 620, 620, t, 0.045, 0.18);
        break;
      case 'pop':
        this.tone(out, 'sine', 480, 980, t, 0.08, 0.5);
        break;
      case 'good':
        this.tone(out, 'triangle', 660, 660, t, 0.09, 0.45);
        this.tone(out, 'triangle', 990, 990, t + 0.08, 0.14, 0.45);
        break;
      case 'bad':
        this.tone(out, 'sawtooth', 320, 90, t, 0.28, 0.35);
        this.noiseHit(out, t, 0.15, 900, 0.25);
        break;
      case 'tick':
        this.tone(out, 'square', 1600, 1600, t, 0.03, 0.15);
        break;
      case 'whoosh':
      case 'skip':
        this.noiseSweep(out, t, 0.25, 400, 3000, 0.35);
        break;
      case 'note1':
        this.tone(out, 'sine', 523, 523, t, 0.25, 0.5);
        break;
      case 'note2':
        this.tone(out, 'sine', 659, 659, t, 0.25, 0.5);
        break;
      case 'note3':
        this.tone(out, 'sine', 784, 784, t, 0.25, 0.5);
        break;
      case 'note4':
        this.tone(out, 'sine', 1047, 1047, t, 0.25, 0.5);
        break;
      case 'timeUp':
        [440, 370, 311, 220].forEach((f, i) =>
          this.tone(out, 'square', f, f * 0.98, t + i * 0.14, 0.16, 0.3),
        );
        break;
      case 'boss':
        [220, 277, 330, 440].forEach((f, i) =>
          this.tone(out, 'sawtooth', f, f, t + i * 0.07, 0.12, 0.25),
        );
        break;
      case 'continue':
        [523, 659, 784, 1047].forEach((f, i) =>
          this.tone(out, 'triangle', f, f, t + i * 0.06, 0.12, 0.4),
        );
        break;
    }
  }

  private tone(
    out: AudioNode,
    type: OscillatorType,
    f0: number,
    f1: number,
    t: number,
    dur: number,
    vol: number,
  ): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(out);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private noiseHit(out: AudioNode, t: number, dur: number, cutoff: number, vol: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise!;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = cutoff;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(out);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  private noiseSweep(
    out: AudioNode,
    t: number,
    dur: number,
    f0: number,
    f1: number,
    vol: number,
  ): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise!;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 2;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.4);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(out);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  // --- Music ------------------------------------------------------------------

  /** 0 = calm, 1 = panic (low chrono / late game). Tempo and layers follow. */
  setTension(v: number): void {
    this.tension = Math.max(0, Math.min(1, v));
  }

  startMusic(): void {
    if (this.playing) return;
    this.playing = true;
    this.step = 0;
    this.nextTime = 0;
    this.timer = setInterval(() => this.schedule(), 25);
  }

  stopMusic(): void {
    this.playing = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.musicBus || !this.musicOn) return;
    if (this.nextTime < ctx.currentTime) this.nextTime = ctx.currentTime + 0.05;
    const bpm = 112 + 58 * this.tension;
    const stepDur = 60 / bpm / 4;
    // Minor pentatonic bass line (A).
    const BASS = [110, 110, 131, 110, 147, 110, 131, 165];
    const ARP = [440, 523, 659, 784, 659, 523];
    while (this.nextTime < ctx.currentTime + 0.12) {
      const s = this.step % 16;
      const t = this.nextTime;
      const out = this.musicBus;
      if (s % 4 === 0) this.kick(out, t);
      if (s % 2 === 1) this.noiseHit(out, t, 0.03, 9000, 0.12 + 0.1 * this.tension);
      if (s % 2 === 0) {
        const f = BASS[(this.step >> 1) % BASS.length];
        this.tone(out, 'triangle', f, f, t, stepDur * 1.6, 0.35);
      }
      if (this.tension > 0.45) {
        const f = ARP[this.step % ARP.length] * (this.tension > 0.8 ? 2 : 1);
        this.tone(out, 'square', f, f, t, stepDur * 0.7, 0.06 + 0.06 * this.tension);
      }
      this.step++;
      this.nextTime += stepDur;
    }
  }

  private kick(out: AudioNode, t: number): void {
    this.tone(out, 'sine', 150, 45, t, 0.18, 0.9);
  }
}
