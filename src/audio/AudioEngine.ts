import { SHOW_CONFIG } from '../config/showConfig';

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private muted = false;
  private unlocked = false;
  private customBgmEl: HTMLAudioElement | null = null;
  private padTimer: number | null = null;
  private chordIndex = 0;

  public async unlock(): Promise<void> {
    if (this.unlocked) return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new AudioCtx();
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    const compressor = this.ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 18;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.006;
    compressor.release.value = 0.22;

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.85;

    this.sfxBus = this.ctx.createGain();
    this.sfxBus.gain.value = 0.92;

    this.musicBus = this.ctx.createGain();
    this.musicBus.gain.value = 0.34;

    this.sfxBus.connect(compressor);
    this.musicBus.connect(compressor);
    compressor.connect(this.masterGain);
    this.masterGain.connect(this.ctx.destination);

    this.noiseBuffer = this.createNoiseBuffer(this.ctx, 2.5);
    this.unlocked = true;

    await this.startBackgroundMusic();
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.85, this.ctx.currentTime, 0.08);
    }
    if (this.customBgmEl) {
      this.customBgmEl.muted = this.muted;
    }
    return this.muted;
  }

  /** Duck ambient music gently while couple memory video audio is playing */
  public setMusicDucking(ducked: boolean): void {
    if (!this.ctx || !this.musicBus) return;
    const target = ducked ? 0.07 : 0.34;
    this.musicBus.gain.setTargetAtTime(target, this.ctx.currentTime, 0.65);
    if (this.customBgmEl) {
      this.customBgmEl.volume = ducked ? 0.09 : 0.42;
    }
  }

  public playCountdownTick(isMidnight: boolean): void {
    if (!this.ctx || !this.sfxBus || this.muted) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isMidnight ? 880 : 587.33, now);
    if (isMidnight) {
      osc.frequency.exponentialRampToValueAtTime(440, now + 0.9);
    }

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(isMidnight ? 0.24 : 0.11, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + (isMidnight ? 1.4 : 0.42));

    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + (isMidnight ? 1.45 : 0.45));
  }

  public playLaunch(pan: number): void {
    if (!this.ctx || !this.sfxBus || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    const panner = this.ctx.createStereoPanner();
    panner.pan.value = pan;
    panner.connect(this.sfxBus);

    // Distant mortar thump
    const thump = this.ctx.createOscillator();
    const thumpGain = this.ctx.createGain();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(115, now);
    thump.frequency.exponentialRampToValueAtTime(34, now + 0.16);
    thumpGain.gain.setValueAtTime(0.18, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    thump.connect(thumpGain);
    thumpGain.connect(panner);
    thump.start(now);
    thump.stop(now + 0.2);

    // Air rush whoosh
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(700, now);
    filter.frequency.exponentialRampToValueAtTime(2200, now + 0.45);
    filter.Q.value = 1.6;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.001, now);
    nGain.gain.linearRampToValueAtTime(0.055, now + 0.05);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.52);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(panner);
    noise.start(now, Math.random() * 0.8, 0.55);
  }

  public playBurst(pan: number, intensity: number, hasCrackle: boolean): void {
    if (!this.ctx || !this.sfxBus || !this.noiseBuffer || this.muted) return;
    // Authentic slight acoustic speed-of-sound delay over the river
    const delay = 0.09 + Math.random() * 0.12;
    const start = this.ctx.currentTime + delay;

    const panner = this.ctx.createStereoPanner();
    panner.pan.value = pan;
    panner.connect(this.sfxBus);

    // 1. Deep concert-grade sub-bass shockwave
    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(84 + Math.random() * 18, start);
    sub.frequency.exponentialRampToValueAtTime(24, start + 0.42);
    subGain.gain.setValueAtTime(0.001, start);
    subGain.gain.linearRampToValueAtTime(0.42 * intensity, start + 0.015);
    subGain.gain.exponentialRampToValueAtTime(0.001, start + 0.55);
    sub.connect(subGain);
    subGain.connect(panner);
    sub.start(start);
    sub.stop(start + 0.58);

    // 2. Wide reverberant explosion body (low-passed filtered noise)
    const boom = this.ctx.createBufferSource();
    boom.buffer = this.noiseBuffer;
    const lpf = this.ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(1150, start);
    lpf.frequency.exponentialRampToValueAtTime(160, start + 1.35);

    const bGain = this.ctx.createGain();
    bGain.gain.setValueAtTime(0.001, start);
    bGain.gain.linearRampToValueAtTime(0.38 * intensity, start + 0.02);
    bGain.gain.exponentialRampToValueAtTime(0.001, start + 1.45);

    boom.connect(lpf);
    lpf.connect(bGain);
    bGain.connect(panner);
    boom.start(start, Math.random() * 0.5, 1.5);

    // 3. Optional cascading crackle/glitter tails for willow & crossette shells
    if (hasCrackle) {
      const popCount = 7 + Math.floor(Math.random() * 6);
      for (let i = 0; i < popCount; i++) {
        const popTime = start + 0.32 + Math.random() * 0.95;
        const pop = this.ctx.createBufferSource();
        pop.buffer = this.noiseBuffer;
        const hpf = this.ctx.createBiquadFilter();
        hpf.type = 'bandpass';
        hpf.frequency.value = 2600 + Math.random() * 2400;
        hpf.Q.value = 2.8;

        const pGain = this.ctx.createGain();
        pGain.gain.setValueAtTime(0.001, popTime);
        pGain.gain.linearRampToValueAtTime(0.075 * intensity, popTime + 0.005);
        pGain.gain.exponentialRampToValueAtTime(0.001, popTime + 0.065);

        pop.connect(hpf);
        hpf.connect(pGain);
        pGain.connect(panner);
        pop.start(popTime, Math.random() * 1.4, 0.08);
      }
    }
  }

  private async startBackgroundMusic(): Promise<void> {
    // Try loading user's custom bgm.mp3 first; gracefully fall back to lush built-in synth pad
    try {
      const res = await fetch(SHOW_CONFIG.bgmUrl, { method: 'HEAD' });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('audio')) {
        const audio = new Audio(SHOW_CONFIG.bgmUrl);
        audio.loop = true;
        audio.volume = 0.42;
        audio.muted = this.muted;
        await audio.play();
        this.customBgmEl = audio;
        return;
      }
    } catch {
      // Fallback to built-in ambient cinematic pad
    }

    this.startAmbientPadLoop();
  }

  private startAmbientPadLoop(): void {
    // Warm emotional progression (Dmaj9 -> Bm9 -> Gmaj7 -> Asus4)
    const chords: number[][] = [
      [146.83, 220.0, 277.18, 329.63, 369.99], // Dmaj9
      [123.47, 185.0, 220.0, 293.66, 369.99],  // Bm9
      [98.0, 146.83, 196.0, 246.94, 329.63],   // Gmaj9
      [110.0, 164.81, 220.0, 293.66, 329.63],  // Asus4
    ];

    const playNextChord = () => {
      if (!this.ctx || !this.musicBus) return;
      const now = this.ctx.currentTime;
      const notes = chords[this.chordIndex % chords.length];
      this.chordIndex++;

      const chordDur = 6.2;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(620, now);
      filter.frequency.linearRampToValueAtTime(1150, now + 2.8);
      filter.frequency.linearRampToValueAtTime(520, now + chordDur);
      filter.connect(this.musicBus);

      notes.forEach((freq, idx) => {
        if (!this.ctx) return;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = idx === 0 ? 'sine' : 'triangle';
        osc.frequency.value = freq * (1 + (idx % 2 === 0 ? 0.0018 : -0.0018));

        const peak = idx === 0 ? 0.16 : 0.065;
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(peak, now + 2.1);
        gain.gain.linearRampToValueAtTime(peak * 0.85, now + 4.3);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + chordDur + 0.6);

        osc.connect(gain);
        gain.connect(filter);
        osc.start(now);
        osc.stop(now + chordDur + 0.7);
      });
    };

    playNextChord();
    this.padTimer = window.setInterval(playNextChord, 5600);
  }

  private createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // Warm pink-ish noise shaping for realistic deep pyrotechnic booms
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.18) * 1.45));
    }
    return buffer;
  }

  public dispose(): void {
    if (this.padTimer !== null) {
      clearInterval(this.padTimer);
    }
    if (this.customBgmEl) {
      this.customBgmEl.pause();
      this.customBgmEl = null;
    }
    this.ctx?.close();
  }
}
