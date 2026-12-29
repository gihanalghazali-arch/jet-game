import type { GemType } from './types';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private noiseBuffer: AudioBuffer | null = null;

  public unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      const length = this.ctx.sampleRate * 0.5;
      const buf = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buf;
    } catch {
      this.ctx = null;
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(m: boolean): void {
    this.muted = m;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  private getReadyCtx(): AudioContext | null {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0,
    freqEnd?: number
  ): void {
    const ctx = this.getReadyCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (freqEnd !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.03);
  }

  public playGemCollect(type: GemType, combo: number): void {
    const pitchScale = Math.min(1.5, 1 + (combo - 1) * 0.07);
    if (type === 'emerald') {
      this.playTone(523.25 * pitchScale, 0.22, 'triangle', 0.12, 0);
      this.playTone(659.25 * pitchScale, 0.28, 'sine', 0.11, 0.055);
      this.playTone(783.99 * pitchScale, 0.36, 'sine', 0.1, 0.11);
    } else if (type === 'sapphire') {
      this.playTone(587.33 * pitchScale, 0.34, 'sine', 0.13, 0);
      this.playTone(880 * pitchScale, 0.42, 'triangle', 0.09, 0.04);
      this.playTone(1174.66 * pitchScale, 0.5, 'sine', 0.08, 0.09);
    } else if (type === 'amber') {
      this.playTone(440 * pitchScale, 0.3, 'triangle', 0.11, 0);
      this.playTone(554.37 * pitchScale, 0.35, 'sine', 0.1, 0.06);
      this.playTone(659.25 * pitchScale, 0.44, 'sine', 0.11, 0.12);
      this.playTone(329.63 * pitchScale, 0.45, 'sine', 0.06, 0.02);
    } else {
      // Ruby nova chord
      this.playTone(220, 0.36, 'sawtooth', 0.07, 0, 110);
      this.playTone(523.25 * pitchScale, 0.3, 'triangle', 0.12, 0);
      this.playTone(659.25 * pitchScale, 0.35, 'triangle', 0.1, 0.05);
      this.playTone(1046.5 * pitchScale, 0.42, 'sine', 0.09, 0.1);
    }
  }

  public playJump(): void {
    this.playTone(170, 0.18, 'triangle', 0.08, 0, 360);
  }

  public playLand(): void {
    this.playTone(95, 0.09, 'sine', 0.06, 0, 52);
  }

  public playDash(): void {
    const ctx = this.getReadyCtx();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1600, now);
    filter.frequency.exponentialRampToValueAtTime(320, now + 0.22);
    filter.Q.value = 1.6;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.26);
    this.playTone(130, 0.16, 'sine', 0.08, 0, 62);
  }

  public playStep(): void {
    this.playTone(88 + Math.random() * 24, 0.045, 'triangle', 0.024, 0, 55);
  }

  public playShieldBreak(): void {
    this.playTone(880, 0.28, 'triangle', 0.14, 0, 260);
    this.playTone(1320, 0.22, 'sine', 0.11, 0.03, 420);
    this.playTone(165, 0.24, 'sawtooth', 0.08, 0, 70);
  }

  public playHit(): void {
    this.playTone(145, 0.28, 'sawtooth', 0.16, 0, 42);
    this.playTone(82, 0.34, 'triangle', 0.18, 0, 34);
    const ctx = this.getReadyCtx();
    if (ctx && this.noiseBuffer) {
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 600;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.15, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(now);
      src.stop(now + 0.2);
    }
  }

  public playPortalUnlock(): void {
    const notes = [261.63, 329.63, 392.0, 523.25, 659.25];
    notes.forEach((n, i) => {
      this.playTone(n, 0.85, i === 0 ? 'triangle' : 'sine', 0.095, i * 0.08);
    });
  }

  public playVictory(): void {
    const notes = [392.0, 523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      this.playTone(n, 0.65, 'triangle', 0.12, i * 0.1);
    });
  }

  public playGameOver(): void {
    const notes = [293.66, 261.63, 220.0, 146.83];
    notes.forEach((n, i) => {
      this.playTone(n, 0.52, 'sawtooth', 0.075, i * 0.14);
    });
  }

  public playSpikeTelegraph(): void {
    this.playTone(340, 0.07, 'square', 0.025, 0, 480);
  }

  public playMonsterStep(volumeScale: number): void {
    const v = Math.min(1, Math.max(0, volumeScale));
    if (v < 0.04) return;
    this.playTone(62, 0.22, 'sine', 0.24 * v, 0, 28);
    this.playTone(46, 0.26, 'triangle', 0.14 * v, 0.01, 22);
  }

  public playMonsterRoar(): void {
    const ctx = this.getReadyCtx();
    if (!ctx) return;
    this.playTone(118, 0.65, 'sawtooth', 0.13, 0, 56);
    this.playTone(84, 0.72, 'square', 0.06, 0.03, 44);
    if (this.noiseBuffer) {
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(520, now);
      filter.frequency.exponentialRampToValueAtTime(160, now + 0.58);
      filter.Q.value = 1.4;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.18, now + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.62);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(now);
      src.stop(now + 0.65);
    }
  }

  public playKeyFound(): void {
    const notes = [659.25, 880, 1174.66, 1318.5, 1760];
    notes.forEach((n, i) => {
      this.playTone(n, 0.55, i % 2 === 0 ? 'triangle' : 'sine', 0.11, i * 0.065);
    });
  }

  public playUrnBreak(): void {
    const ctx = this.getReadyCtx();
    if (!ctx) return;
    this.playTone(290, 0.09, 'triangle', 0.09, 0, 110);
    this.playTone(430, 0.07, 'square', 0.035, 0.02, 160);
    if (this.noiseBuffer) {
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.value = 1100;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.11, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(now);
      src.stop(now + 0.16);
    }
  }

  public playBoulderBounce(volumeScale: number): void {
    const v = Math.min(1, Math.max(0, volumeScale));
    if (v < 0.06) return;
    this.playTone(74, 0.2, 'sine', 0.2 * v, 0, 32);
  }

  public playDoubleJump(): void {
    this.playTone(240, 0.19, 'sine', 0.09, 0, 540);
    this.playTone(360, 0.14, 'triangle', 0.05, 0.02, 700);
  }

  public playUiClick(): void {
    this.playTone(540, 0.06, 'sine', 0.06, 0, 720);
  }
}
