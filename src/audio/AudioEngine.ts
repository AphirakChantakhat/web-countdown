import { SHOW_CONFIG } from '../config/showConfig';

export type BgmStartMode = 'immediate' | 'at_midnight';

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxDryBus: GainNode | null = null;
  private sfxReverbBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private bassShaper: WaveShaperNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private muted = false;
  private bgmEnabled = true;
  private bgmPaused = false;
  private bgmStartMode: BgmStartMode = 'immediate';
  private bgmVolume = 0.78; // 0..1 user-controlled live BGM volume
  private musicDucked = false;
  private unlocked = false;
  private customBgmEl: HTMLAudioElement | null = null;
  private customBgmObjectUrl: string | null = null;
  private pianoTimer: number | null = null;
  private stepCounter = 0;
  private lastBurstAudioMs = 0;

  public async unlock(): Promise<void> {
    if (this.unlocked) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new AudioCtx();
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    const compressor = this.ctx.createDynamicsCompressor();
    compressor.threshold.value = -12;
    compressor.knee.value = 16;
    compressor.ratio.value = 4.5;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.24;

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.92;

    // Wide open-air waterfront reverb (2.8s stereo tail for authentic thunderous echo & romantic piano bloom)
    this.reverbNode = this.ctx.createConvolver();
    this.reverbNode.buffer = this.createWaterfrontImpulse(this.ctx, 2.8);

    const reverbReturn = this.ctx.createGain();
    reverbReturn.gain.value = 0.62;
    this.reverbNode.connect(reverbReturn);
    reverbReturn.connect(compressor);

    // Subtle warm saturation curve so deep sub-bass firework booms feel powerful even on phones/laptops
    this.bassShaper = this.ctx.createWaveShaper();
    this.bassShaper.curve = this.createWarmSaturationCurve(256);
    this.bassShaper.oversample = '2x';

    this.sfxDryBus = this.ctx.createGain();
    this.sfxDryBus.gain.value = 1.0;

    this.sfxReverbBus = this.ctx.createGain();
    this.sfxReverbBus.gain.value = 0.72;

    this.musicBus = this.ctx.createGain();
    this.musicBus.gain.value = this.bgmEnabled ? 0.48 * this.bgmVolume : 0.0;

    this.sfxDryBus.connect(this.bassShaper);
    this.bassShaper.connect(compressor);
    this.sfxReverbBus.connect(this.reverbNode);

    this.musicBus.connect(compressor);
    const musicReverbSend = this.ctx.createGain();
    musicReverbSend.gain.value = 0.55;
    this.musicBus.connect(musicReverbSend);
    musicReverbSend.connect(this.reverbNode);

    compressor.connect(this.masterGain);
    this.masterGain.connect(this.ctx.destination);

    this.noiseBuffer = this.createNoiseBuffer(this.ctx, 3.0);
    this.unlocked = true;

    await this.startBackgroundMusic();
  }

  /** Cleanly silences and suspends all audio when user clicks EXIT to return to landing screen */
  public async suspendAll(): Promise<void> {
    this.stopBuiltInPianoLoop();
    if (this.customBgmEl) {
      this.customBgmEl.pause();
    }
    if (this.ctx && this.ctx.state === 'running') {
      try {
        await this.ctx.suspend();
      } catch {
        // Ignore suspend error
      }
    }
  }

  /** Resumes audio cleanly if user re-enters the show after clicking EXIT */
  public async resumeFromExit(): Promise<void> {
    if (!this.unlocked) {
      await this.unlock();
      return;
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    if (this.bgmEnabled && !this.bgmPaused) {
      this.playBgm();
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.92, this.ctx.currentTime, 0.08);
    }
    if (this.customBgmEl) {
      this.customBgmEl.muted = this.muted || !this.bgmEnabled;
    }
    return this.muted;
  }

  public isBgmEnabled(): boolean {
    return this.bgmEnabled;
  }

  public setBgmEnabled(enabled: boolean): boolean {
    this.bgmEnabled = enabled;
    this.applyMusicVolume(0.25);
    if (this.customBgmEl) {
      this.customBgmEl.muted = this.muted || !this.bgmEnabled;
    }
    return this.bgmEnabled;
  }

  public toggleBgm(): boolean {
    return this.setBgmEnabled(!this.bgmEnabled);
  }

  public getBgmVolume(): number {
    return this.bgmVolume;
  }

  public setBgmVolume(volume: number): void {
    this.bgmVolume = Math.max(0, Math.min(1, volume));
    if (this.bgmVolume > 0 && !this.bgmEnabled) {
      this.bgmEnabled = true;
    }
    this.applyMusicVolume(0.08);
    if (this.customBgmEl) {
      this.customBgmEl.muted = this.muted || !this.bgmEnabled;
    }
  }

  public isBgmPaused(): boolean {
    return this.bgmPaused;
  }

  public getBgmStartMode(): BgmStartMode {
    return this.bgmStartMode;
  }

  public setBgmStartMode(mode: BgmStartMode, isCurrentlyCountdown: boolean): void {
    this.bgmStartMode = mode;
    if (mode === 'at_midnight' && isCurrentlyCountdown) {
      this.pauseBgm(true);
    } else if (mode === 'immediate' && this.unlocked && this.bgmPaused) {
      this.playBgm();
    }
  }

  public playBgm(): void {
    this.bgmPaused = false;
    this.bgmEnabled = true;
    this.applyMusicVolume(0.18);
    if (this.customBgmEl) {
      this.customBgmEl.muted = this.muted || !this.bgmEnabled;
      this.customBgmEl.play().catch(() => undefined);
    } else if (this.unlocked && this.pianoTimer === null) {
      this.startRomanticScoreLoop();
    }
  }

  public pauseBgm(rewindToStart = false): void {
    this.bgmPaused = true;
    if (this.customBgmEl) {
      this.customBgmEl.pause();
      if (rewindToStart) {
        try {
          this.customBgmEl.currentTime = 0;
        } catch {
          // Ignore before seekable
        }
      }
    } else {
      this.stopBuiltInPianoLoop();
      if (rewindToStart) {
        this.stepCounter = 0;
      }
    }
    this.applyMusicVolume(0.15);
  }

  public toggleBgmPlayPause(): boolean {
    if (this.bgmPaused) {
      this.playBgm();
    } else {
      this.pauseBgm(false);
    }
    return this.bgmPaused;
  }

  public restartBgm(autoPlay = true): void {
    if (this.customBgmEl) {
      try {
        this.customBgmEl.currentTime = 0;
      } catch {
        // Ignore before seekable
      }
      if (autoPlay) {
        this.playBgm();
      }
    } else {
      this.stepCounter = 0;
      this.stopBuiltInPianoLoop();
      if (autoPlay && this.unlocked) {
        this.bgmPaused = false;
        this.bgmEnabled = true;
        this.applyMusicVolume(0.15);
        this.startRomanticScoreLoop();
      }
    }
  }

  /** Called right when Midnight / Fireworks show starts */
  public notifyShowStarted(): void {
    if (this.bgmStartMode === 'at_midnight' && this.bgmEnabled) {
      this.restartBgm(true);
    }
  }

  /**
   * Loads a user-selected local audio file (.mp3/.m4a/.wav/.ogg) into browser memory only.
   * Zero server upload, zero third-party platform streaming (copyright-safe & PDPA-safe).
   */
  public loadCustomBgmFile(file: File, isCurrentlyCountdown = false): string {
    this.stopBuiltInPianoLoop();
    this.cleanupCustomBgmElement();

    const url = URL.createObjectURL(file);
    this.customBgmObjectUrl = url;

    const audio = new Audio(url);
    audio.loop = true;
    audio.muted = this.muted || !this.bgmEnabled;
    audio.volume = this.computeCustomElVolume();
    this.customBgmEl = audio;

    if (this.bgmStartMode === 'at_midnight' && isCurrentlyCountdown) {
      this.bgmPaused = true;
    } else if (this.unlocked) {
      this.bgmPaused = false;
      audio.play().catch(() => undefined);
    }

    return file.name;
  }

  /** Reverts from local custom BGM back to the built-in copyright-free romantic piano & strings score */
  public clearCustomBgm(isCurrentlyCountdown = false): void {
    this.cleanupCustomBgmElement();
    if (this.bgmStartMode === 'at_midnight' && isCurrentlyCountdown) {
      this.bgmPaused = true;
    } else if (this.unlocked && this.pianoTimer === null) {
      this.bgmPaused = false;
      this.startRomanticScoreLoop();
    }
    this.applyMusicVolume(0.25);
  }

  /** Smoothly lowers romantic BGM while the couple's memory video audio plays, then swells back warmly */
  public setMusicDucking(ducked: boolean): void {
    this.musicDucked = ducked;
    this.applyMusicVolume(0.75);
  }

  private computeCustomElVolume(): number {
    if (!this.bgmEnabled || this.bgmPaused) return 0;
    const base = 0.65 * this.bgmVolume;
    return this.musicDucked ? base * 0.2 : base;
  }

  private applyMusicVolume(timeConstant: number): void {
    if (this.ctx && this.musicBus) {
      const target = !this.bgmEnabled || this.bgmPaused
        ? 0.0
        : (this.musicDucked ? 0.095 : 0.48) * this.bgmVolume;
      this.musicBus.gain.setTargetAtTime(target, this.ctx.currentTime, timeConstant);
    }
    if (this.customBgmEl) {
      this.customBgmEl.volume = this.computeCustomElVolume();
      this.customBgmEl.muted = this.muted || !this.bgmEnabled;
    }
  }

  public playCountdownTick(isMidnight: boolean): void {
    if (!this.ctx || !this.sfxDryBus || !this.sfxReverbBus || this.muted) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const harm = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    harm.type = 'triangle';
    const baseFreq = isMidnight ? 587.33 : 440;
    osc.frequency.setValueAtTime(baseFreq, now);
    harm.frequency.setValueAtTime(baseFreq * 2, now);

    const hGain = this.ctx.createGain();
    hGain.gain.value = 0.22;

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(isMidnight ? 0.30 : 0.14, now + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + (isMidnight ? 1.8 : 0.55));

    osc.connect(gain);
    harm.connect(hGain);
    hGain.connect(gain);
    gain.connect(this.sfxDryBus);
    gain.connect(this.sfxReverbBus);

    osc.start(now);
    harm.start(now);
    osc.stop(now + (isMidnight ? 1.85 : 0.6));
    harm.stop(now + (isMidnight ? 1.85 : 0.6));
  }

  public playLaunch(pan: number, volumeScale = 1.0): void {
    if (!this.ctx || !this.sfxDryBus || !this.sfxReverbBus || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    const panner = this.ctx.createStereoPanner();
    panner.pan.value = pan;
    panner.connect(this.sfxDryBus);
    panner.connect(this.sfxReverbBus);

    // Deep resonant mortar tube "THOOMP!"
    const thump = this.ctx.createOscillator();
    const thumpGain = this.ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(135 + Math.random() * 18, now);
    thump.frequency.exponentialRampToValueAtTime(36, now + 0.18);
    thumpGain.gain.setValueAtTime(0.28 * volumeScale, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    thump.connect(thumpGain);
    thumpGain.connect(panner);
    thump.start(now);
    thump.stop(now + 0.26);

    // Rising rocket air-rush hiss
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(750, now);
    filter.frequency.exponentialRampToValueAtTime(2400, now + 0.52);
    filter.Q.value = 1.4;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.001, now);
    nGain.gain.linearRampToValueAtTime(0.08 * volumeScale, now + 0.05);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(panner);
    noise.start(now, Math.random() * 0.8, 0.62);
  }

  public playBurst(
    pan: number,
    intensity: number,
    hasCrackle: boolean,
    volumeScale = 1.0
  ): void {
    if (!this.ctx || !this.sfxDryBus || !this.sfxReverbBus || !this.noiseBuffer || this.muted) return;

    // Gentle voice rate guard during colossal 7-shell simultaneous barrages so output stays thunderous & clean
    const nowMs = performance.now();
    const densityAtten = nowMs - this.lastBurstAudioMs < 75 ? 0.68 : 1.0;
    this.lastBurstAudioMs = nowMs;

    const v = Math.min(1.35, intensity * volumeScale * densityAtten);
    // Authentic slight acoustic speed-of-sound delay across the river
    const delay = 0.08 + Math.random() * 0.14;
    const start = this.ctx.currentTime + delay;

    const panner = this.ctx.createStereoPanner();
    panner.pan.value = pan;
    panner.connect(this.sfxDryBus);
    panner.connect(this.sfxReverbBus);

    // Layer 1: Sharp initial atmospheric pressure crack (authentic firework snap!)
    const crack = this.ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const crackBpf = this.ctx.createBiquadFilter();
    crackBpf.type = 'bandpass';
    crackBpf.frequency.setValueAtTime(1650 + Math.random() * 450, start);
    crackBpf.frequency.exponentialRampToValueAtTime(320, start + 0.14);
    crackBpf.Q.value = 0.9;
    const crackGain = this.ctx.createGain();
    crackGain.gain.setValueAtTime(0.001, start);
    crackGain.gain.linearRampToValueAtTime(0.46 * v, start + 0.004);
    crackGain.gain.exponentialRampToValueAtTime(0.001, start + 0.16);
    crack.connect(crackBpf);
    crackBpf.connect(crackGain);
    crackGain.connect(panner);
    crack.start(start, Math.random() * 0.5, 0.18);

    // Layer 2: Deep chest-thumping concert sub-bass shockwave
    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(98 + Math.random() * 20, start);
    sub.frequency.exponentialRampToValueAtTime(22, start + 0.52);
    subGain.gain.setValueAtTime(0.001, start);
    subGain.gain.linearRampToValueAtTime(0.68 * v, start + 0.012);
    subGain.gain.exponentialRampToValueAtTime(0.001, start + 0.68);
    sub.connect(subGain);
    subGain.connect(panner);
    sub.start(start);
    sub.stop(start + 0.72);

    // Layer 3: Rolling open-air riverside thunder rumble tail
    const boom = this.ctx.createBufferSource();
    boom.buffer = this.noiseBuffer;
    const lpf = this.ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(920, start);
    lpf.frequency.exponentialRampToValueAtTime(115, start + 1.85);

    const bGain = this.ctx.createGain();
    bGain.gain.setValueAtTime(0.001, start);
    bGain.gain.linearRampToValueAtTime(0.58 * v, start + 0.025);
    bGain.gain.exponentialRampToValueAtTime(0.001, start + 1.95);

    boom.connect(lpf);
    lpf.connect(bGain);
    bGain.connect(panner);
    boom.start(start, Math.random() * 0.6, 2.0);

    // Layer 4: Dense sparkling crackle chorus for Kamuro, Willow & Crossette shells
    if (hasCrackle) {
      const popCount = 10 + Math.floor(Math.random() * 8);
      for (let i = 0; i < popCount; i++) {
        const popTime = start + 0.28 + Math.random() * 1.25;
        const pop = this.ctx.createBufferSource();
        pop.buffer = this.noiseBuffer;
        const hpf = this.ctx.createBiquadFilter();
        hpf.type = 'bandpass';
        hpf.frequency.value = 2400 + Math.random() * 2800;
        hpf.Q.value = 2.6;

        const pGain = this.ctx.createGain();
        pGain.gain.setValueAtTime(0.001, popTime);
        pGain.gain.linearRampToValueAtTime(0.11 * v, popTime + 0.004);
        pGain.gain.exponentialRampToValueAtTime(0.001, popTime + 0.075);

        pop.connect(hpf);
        hpf.connect(pGain);
        pGain.connect(panner);
        pop.start(popTime, Math.random() * 1.5, 0.09);
      }
    }
  }

  private async startBackgroundMusic(): Promise<void> {
    if (this.bgmStartMode === 'at_midnight') {
      this.bgmPaused = true;
      return;
    }

    // If the user already chose a local BGM file before clicking Enter, play it immediately!
    if (this.customBgmEl) {
      this.bgmPaused = false;
      this.customBgmEl.muted = this.muted || !this.bgmEnabled;
      this.customBgmEl.volume = this.computeCustomElVolume();
      this.customBgmEl.play().catch(() => undefined);
      return;
    }

    try {
      const res = await fetch(SHOW_CONFIG.bgmUrl, { method: 'HEAD' });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('audio')) {
        const audio = new Audio(SHOW_CONFIG.bgmUrl);
        audio.loop = true;
        audio.volume = this.computeCustomElVolume();
        audio.muted = this.muted || !this.bgmEnabled;
        await audio.play();
        this.customBgmEl = audio;
        return;
      }
    } catch {
      // Fall back to built-in romantic felt-piano & warm strings score
    }

    this.startRomanticScoreLoop();
  }

  private stopBuiltInPianoLoop(): void {
    if (this.pianoTimer !== null) {
      clearInterval(this.pianoTimer);
      this.pianoTimer = null;
    }
  }

  private cleanupCustomBgmElement(): void {
    if (this.customBgmEl) {
      this.customBgmEl.pause();
      this.customBgmEl.src = '';
      this.customBgmEl = null;
    }
    if (this.customBgmObjectUrl) {
      URL.revokeObjectURL(this.customBgmObjectUrl);
      this.customBgmObjectUrl = null;
    }
  }

  /**
   * Lush romantic 8-bar cinematic soundtrack in D Major:
   * Tender felt-piano arpeggio melody + warm breathing cello/violin strings swell.
   */
  private startRomanticScoreLoop(): void {
    // 8 deeply romantic bars (each bar = 8 eighth-note steps @ 480ms = 3.84s/bar)
    const progression: Array<{
      strings: number[];
      arpeggio: number[];
    }> = [
      // Bar 1: Dmaj9
      { strings: [73.42, 146.83, 220.0, 277.18, 369.99], arpeggio: [293.66, 369.99, 440.0, 554.37, 659.25, 554.37, 440.0, 369.99] },
      // Bar 2: F#m7
      { strings: [92.5, 185.0, 220.0, 277.18, 329.63], arpeggio: [369.99, 440.0, 554.37, 659.25, 554.37, 440.0, 554.37, 369.99] },
      // Bar 3: Bm9
      { strings: [61.74, 123.47, 185.0, 293.66, 369.99], arpeggio: [246.94, 369.99, 440.0, 587.33, 554.37, 440.0, 369.99, 293.66] },
      // Bar 4: Gmaj9
      { strings: [98.0, 146.83, 196.0, 246.94, 369.99], arpeggio: [196.0, 293.66, 369.99, 440.0, 587.33, 440.0, 369.99, 293.66] },
      // Bar 5: D/F#
      { strings: [92.5, 146.83, 220.0, 293.66, 369.99], arpeggio: [293.66, 440.0, 587.33, 739.99, 659.25, 587.33, 440.0, 369.99] },
      // Bar 6: Em9
      { strings: [82.41, 164.81, 196.0, 293.66, 369.99], arpeggio: [329.63, 392.0, 493.88, 587.33, 659.25, 587.33, 493.88, 392.0] },
      // Bar 7: Gmaj7 -> A6sus4
      { strings: [98.0, 146.83, 220.0, 277.18, 329.63], arpeggio: [293.66, 369.99, 493.88, 587.33, 554.37, 440.0, 329.63, 440.0] },
      // Bar 8: Asus4 -> A7 (tender longing resolution back to Dmaj9)
      { strings: [110.0, 164.81, 220.0, 277.18, 329.63], arpeggio: [220.0, 329.63, 440.0, 554.37, 659.25, 554.37, 440.0, 329.63] },
    ];

    const playFeltPianoNote = (freq: number, velocity: number, duration: number) => {
      if (!this.ctx || !this.musicBus) return;
      const now = this.ctx.currentTime;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1950, now);
      filter.frequency.exponentialRampToValueAtTime(620, now + duration);

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(velocity, now + 0.022);
      env.gain.exponentialRampToValueAtTime(velocity * 0.36, now + 0.42);
      env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      const osc1 = this.ctx.createOscillator();
      osc1.type = 'sine';
      osc1.frequency.value = freq;

      const osc2 = this.ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.value = freq * 2;
      const g2 = this.ctx.createGain();
      g2.gain.value = 0.14;

      const osc3 = this.ctx.createOscillator();
      osc3.type = 'sine';
      osc3.frequency.value = freq * 3;
      const g3 = this.ctx.createGain();
      g3.gain.value = 0.04;

      osc1.connect(filter);
      osc2.connect(g2);
      g2.connect(filter);
      osc3.connect(g3);
      g3.connect(filter);
      filter.connect(env);
      env.connect(this.musicBus);

      osc1.start(now);
      osc2.start(now);
      osc3.start(now);
      osc1.stop(now + duration + 0.08);
      osc2.stop(now + duration + 0.08);
      osc3.stop(now + duration + 0.08);
    };

    const playWarmStringChord = (freqs: number[], barDur: number) => {
      if (!this.ctx || !this.musicBus) return;
      const now = this.ctx.currentTime;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(540, now);
      filter.frequency.linearRampToValueAtTime(1180, now + barDur * 0.52);
      filter.frequency.linearRampToValueAtTime(480, now + barDur + 0.6);
      filter.connect(this.musicBus);

      freqs.forEach((f, idx) => {
        if (!this.ctx) return;
        const oscA = this.ctx.createOscillator();
        const oscB = this.ctx.createOscillator();
        oscA.type = idx === 0 ? 'sine' : 'sawtooth';
        oscB.type = idx === 0 ? 'triangle' : 'triangle';
        oscA.frequency.value = f * 0.9982;
        oscB.frequency.value = f * 1.0018;

        const peak = idx === 0 ? 0.14 : 0.032;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(peak, now + barDur * 0.45);
        g.gain.exponentialRampToValueAtTime(0.0001, now + barDur + 0.9);

        oscA.connect(g);
        oscB.connect(g);
        g.connect(filter);
        oscA.start(now);
        oscB.start(now);
        oscA.stop(now + barDur + 1.0);
        oscB.stop(now + barDur + 1.0);
      });
    };

    const stepMs = 480;
    const tickStep = () => {
      if (!this.ctx || !this.musicBus) return;
      const barIdx = Math.floor(this.stepCounter / 8) % progression.length;
      const beatIdx = this.stepCounter % 8;
      const bar = progression[barIdx];

      if (beatIdx === 0) {
        playWarmStringChord(bar.strings, (stepMs * 8) / 1000);
      }

      const noteFreq = bar.arpeggio[beatIdx];
      // Expressive phrasing accents on beats 0 and 4
      const vel = beatIdx === 0 ? 0.15 : beatIdx === 4 ? 0.13 : 0.095;
      playFeltPianoNote(noteFreq, vel, 2.6);

      // Gentle delicate high crystalline bell harmony on bar peaks
      if (beatIdx === 4 && barIdx % 2 === 0) {
        playFeltPianoNote(noteFreq * 2, 0.036, 3.1);
      }

      this.stepCounter++;
    };

    tickStep();
    this.pianoTimer = window.setInterval(tickStep, stepMs);
  }

  private createWaterfrontImpulse(ctx: AudioContext, durationSec: number): AudioBuffer {
    const rate = ctx.sampleRate;
    const len = Math.floor(rate * durationSec);
    const buffer = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.pow(1 - t, 2.45);
        // Gentle early river-canyon reflection cluster + smooth diffuse tail
        const early = i > rate * 0.06 && i < rate * 0.22 ? 1.25 : 1.0;
        const white = (Math.random() * 2 - 1) * env * early;
        // Progressive high-frequency air absorption over distance
        lp = lp * 0.72 + white * 0.28;
        data[i] = lp * 0.65;
      }
    }
    return buffer;
  }

  private createWarmSaturationCurve(samples: number): Float32Array<ArrayBuffer> {
    const curve = new Float32Array(new ArrayBuffer(samples * 4));
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = Math.tanh(x * 1.45);
    }
    return curve;
  }

  private createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.22) * 1.48));
    }
    return buffer;
  }

  public dispose(): void {
    this.stopBuiltInPianoLoop();
    this.cleanupCustomBgmElement();
    this.ctx?.close();
  }
}
