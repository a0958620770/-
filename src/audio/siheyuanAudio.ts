/**
 * 100% Procedural Web Audio API Soundscape & SFX Engine for Beijing Siheyuan 3D.
 * Zero external MP3/WAV dependencies — runs seamlessly online and in offline standalone HTML.
 * Features master DynamicsCompressorNode limiting, procedural courtyard ConvolverNode reverb,
 * spatial stereo panning, dual-oscillator brass bugles, multi-layered gunfire & artillery acoustics.
 */

export interface AudioSceneState {
  enabled: boolean;
  timeTarget: number; // 0 = Day, 0.5 = Dusk, 1 = Night
  raining: boolean;
  typhoon?: boolean;
  snowing: boolean;
  fireworks: boolean;
  onFire: boolean;
  extinguishing: boolean;
  constructionActive: boolean;
}

export class SiheyuanAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxDryBus: GainNode | null = null;
  private reverbSend: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  // Continuous ambient layer gains
  private rainGain: GainNode | null = null;
  private fireGain: GainNode | null = null;
  private nightGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private typhoonHowlGain: GainNode | null = null;
  private typhoonFilter: BiquadFilterNode | null = null;
  private steamGain: GainNode | null = null;

  private schedulerId = 0;
  private unlocked = false;
  private disposed = false;
  private lastHitAudioTime = 0;
  private lastEnemyAutoTime = 0;
  private lastFriendlyAutoTime = 0;

  private state: AudioSceneState = {
    enabled: true,
    timeTarget: 0,
    raining: false,
    typhoon: false,
    snowing: false,
    fireworks: false,
    onFire: false,
    extinguishing: false,
    constructionActive: true,
  };

  private createCourtyardImpulse(ctx: AudioContext): AudioBuffer {
    const dur = 0.88;
    const len = Math.floor(ctx.sampleRate * dur);
    const impulse = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        // Early courtyard stone-wall reflections + smooth air-damped decay tail
        const earlyBump = i > ctx.sampleRate * 0.014 && i < ctx.sampleRate * 0.048 ? 1.45 : 1.0;
        const env = Math.pow(1 - t, 2.8) * earlyBump;
        const white = Math.random() * 2 - 1;
        // Progressive high-frequency air absorption
        lp = lp * (0.45 + t * 0.48) + white * (0.55 - t * 0.48);
        data[i] = lp * env * 0.42;
      }
    }
    return impulse;
  }

  private connectSfx(node: AudioNode, pan = 0, reverbMix = 0.22): void {
    if (!this.ctx || !this.sfxDryBus) return;
    let outNode: AudioNode = node;

    if (typeof this.ctx.createStereoPanner === 'function' && Math.abs(pan) > 0.01) {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.85, Math.min(0.85, pan));
      node.connect(panner);
      outNode = panner;
    }

    outNode.connect(this.sfxDryBus);

    if (this.reverbSend && reverbMix > 0.01) {
      const send = this.ctx.createGain();
      send.gain.value = reverbMix;
      outNode.connect(send);
      send.connect(this.reverbSend);
    }
  }

  private chiangSfxBus: GainNode | null = null;

  private connectChiangSfx(node: AudioNode, pan = 0, reverbMix = 0.34): void {
    if (!this.ctx || !this.chiangSfxBus) {
      this.connectSfx(node, pan, reverbMix);
      return;
    }
    let outNode: AudioNode = node;

    if (typeof this.ctx.createStereoPanner === 'function' && Math.abs(pan) > 0.01) {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.85, Math.min(0.85, pan));
      node.connect(panner);
      outNode = panner;
    }

    outNode.connect(this.chiangSfxBus);

    if (this.reverbSend && reverbMix > 0.01) {
      const send = this.ctx.createGain();
      send.gain.value = reverbMix * 1.45;
      outNode.connect(send);
      send.connect(this.reverbSend);
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.disposed || typeof window === 'undefined') return null;
    if (this.ctx) return this.ctx;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    this.masterGain = master;

    // Master bus compressor/limiter to prevent clipping during intense artillery & dogfight barrages
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -13;
    comp.knee.value = 12;
    comp.ratio.value = 4.2;
    comp.attack.value = 0.0025;
    comp.release.value = 0.16;
    comp.connect(master);
    this.compressor = comp;

    const dryBus = ctx.createGain();
    dryBus.gain.value = 1.0;
    dryBus.connect(comp);
    this.sfxDryBus = dryBus;

    // Dedicated high-output hero gunshot bus for Chiang Kai-shek (bypasses ambient comp, fast soft limiter)
    const chiangLimiter = ctx.createDynamicsCompressor();
    chiangLimiter.threshold.value = -2.2;
    chiangLimiter.knee.value = 4;
    chiangLimiter.ratio.value = 14;
    chiangLimiter.attack.value = 0.001;
    chiangLimiter.release.value = 0.085;
    chiangLimiter.connect(master);

    const chiangBus = ctx.createGain();
    chiangBus.gain.value = 3.2;
    chiangBus.connect(chiangLimiter);
    this.chiangSfxBus = chiangBus;

    // Outdoor courtyard stone-wall Convolver reverb bus
    const reverbSend = ctx.createGain();
    reverbSend.gain.value = 1.0;
    const convolver = ctx.createConvolver();
    convolver.buffer = this.createCourtyardImpulse(ctx);
    const reverbReturn = ctx.createGain();
    reverbReturn.gain.value = 0.28;
    const reverbLp = ctx.createBiquadFilter();
    reverbLp.type = 'lowpass';
    reverbLp.frequency.value = 3200;

    reverbSend.connect(convolver);
    convolver.connect(reverbLp);
    reverbLp.connect(reverbReturn);
    reverbReturn.connect(comp);
    this.reverbSend = reverbSend;

    // 3-second seamless pink/brownish noise buffer for rain, wind, fire, steam & gunfire transients
    const len = ctx.sampleRate * 3;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.11;
    }
    this.noiseBuffer = buf;

    const createLoopNoise = (filterType: BiquadFilterType, freq: number, q: number): GainNode => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.playbackRate.value = 0.96 + Math.random() * 0.08;

      const filter = ctx.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.value = freq;
      filter.Q.value = q;

      const gain = ctx.createGain();
      gain.gain.value = 0;

      src.connect(filter);
      filter.connect(gain);
      gain.connect(comp);
      src.start();
      return gain;
    };

    // Courtyard gentle breeze & storm roar
    this.windGain = createLoopNoise('bandpass', 260, 0.65);
    // Steady roof/tile rainfall patter
    this.rainGain = createLoopNoise('bandpass', 1520, 0.42);
    // Low roaring house blaze
    this.fireGain = createLoopNoise('lowpass', 270, 0.75);
    // Extinguishing water steam hiss
    this.steamGain = createLoopNoise('highpass', 2750, 0.65);

    // High-Q howling typhoon wind channel sweeping eerily across eaves
    const howlSrc = ctx.createBufferSource();
    howlSrc.buffer = buf;
    howlSrc.loop = true;
    howlSrc.playbackRate.value = 1.04;
    const howlFilter = ctx.createBiquadFilter();
    howlFilter.type = 'bandpass';
    howlFilter.frequency.value = 540;
    howlFilter.Q.value = 2.6;
    const howlGain = ctx.createGain();
    howlGain.gain.value = 0;
    howlSrc.connect(howlFilter);
    howlFilter.connect(howlGain);
    howlGain.connect(comp);
    howlSrc.start();
    this.typhoonFilter = howlFilter;
    this.typhoonHowlGain = howlGain;

    // Organic evening cricket chorus (dual-tone modulated chirp with slow intermittent swell)
    const cricketOsc = ctx.createOscillator();
    cricketOsc.type = 'sine';
    cricketOsc.frequency.value = 3820;
    const cricketOsc2 = ctx.createOscillator();
    cricketOsc2.type = 'sine';
    cricketOsc2.frequency.value = 3985;

    const cricketLfo = ctx.createOscillator();
    cricketLfo.type = 'sine';
    cricketLfo.frequency.value = 15.5;
    const cricketPhraseLfo = ctx.createOscillator();
    cricketPhraseLfo.type = 'sine';
    cricketPhraseLfo.frequency.value = 0.65;

    const cricketModGain = ctx.createGain();
    cricketModGain.gain.value = 0.35;
    const lfoScale = ctx.createGain();
    lfoScale.gain.value = 0.35;
    cricketLfo.connect(lfoScale);
    lfoScale.connect(cricketModGain.gain);

    const phraseGain = ctx.createGain();
    phraseGain.gain.value = 0.5;
    const phraseScale = ctx.createGain();
    phraseScale.gain.value = 0.45;
    cricketPhraseLfo.connect(phraseScale);
    phraseScale.connect(phraseGain.gain);

    const nightGain = ctx.createGain();
    nightGain.gain.value = 0;

    cricketOsc.connect(cricketModGain);
    cricketOsc2.connect(cricketModGain);
    cricketModGain.connect(phraseGain);
    phraseGain.connect(nightGain);
    nightGain.connect(comp);

    cricketOsc.start();
    cricketOsc2.start();
    cricketLfo.start();
    cricketPhraseLfo.start();
    this.nightGain = nightGain;

    this.startEventScheduler();
    return ctx;
  }

  private startEventScheduler(): void {
    if (this.schedulerId) return;
    let tick = 0;
    this.schedulerId = window.setInterval(() => {
      if (!this.ctx || !this.masterGain || !this.state.enabled || this.ctx.state !== 'running') {
        return;
      }
      tick += 1;
      const { timeTarget, raining, typhoon, snowing, onFire, extinguishing, constructionActive } = this.state;
      const isDay = timeTarget < 0.45;
      const badWeather = raining || snowing || Boolean(typhoon);

      // 1. Daytime Birds Chirping & Distant Mine Pickaxe Clinks (when clear & calm)
      if (isDay && !badWeather && !onFire) {
        if (Math.random() < 0.48) {
          this.playBirdChirp();
        }
        if (tick % 4 === 1 && Math.random() < 0.55) {
          this.playPickaxeClink();
        }
      }

      // 2. Carpentry Wood Hammer Knock / Saw Rasp (when craftsmen are working)
      if (isDay && constructionActive && !badWeather && !onFire && !extinguishing) {
        if (tick % 3 === 0 && Math.random() < 0.65) {
          this.playWoodHammerKnock();
        } else if (Math.random() < 0.35) {
          this.playTimberSaw();
        }
      }

      // 3. Raindrop Lotus-Vat Plink during rain or typhoon + howling typhoon gust modulation
      if ((raining || typhoon) && Math.random() < (typhoon ? 0.85 : 0.68)) {
        this.playRainPlink();
      }
      if (typhoon && this.typhoonFilter && this.ctx) {
        const tNow = this.ctx.currentTime;
        const targetHz = 360 + Math.random() * 520;
        this.typhoonFilter.frequency.exponentialRampToValueAtTime(targetHz, tNow + 0.58);
      }

      // 4. Fire Crackling Pops when house is burning
      if (onFire) {
        this.playFireCrackle();
        if (Math.random() < 0.62) {
          window.setTimeout(() => this.playFireCrackle(), 130 + Math.random() * 220);
        }
      }

      // 5. Rhythmic Bucket Water Splash when firefighting crew is active
      if (extinguishing && tick % 2 === 0) {
        this.playWaterSplash();
      }
    }, 650);
  }

  public unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    this.unlocked = true;
    this.applyTargets();
  }

  public updateState(next: AudioSceneState): void {
    this.state = next;
    if (next.enabled && this.unlocked) {
      this.ensureContext();
    }
    this.applyTargets();
  }

  private applyTargets(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const { enabled, timeTarget, raining, typhoon, snowing, onFire, extinguishing } = this.state;

    const masterVal = enabled && this.ctx.state === 'running' ? 0.62 : 0;
    this.masterGain.gain.setTargetAtTime(masterVal, now, 0.1);

    if (!enabled) return;

    const isNight = timeTarget >= 0.48;
    const isTyphoon = Boolean(typhoon);
    const badWeather = raining || snowing || isTyphoon;
    this.windGain?.gain.setTargetAtTime(
      isTyphoon ? 0.66 : raining ? 0.18 : snowing ? 0.15 : 0.08,
      now,
      0.35,
    );
    this.typhoonHowlGain?.gain.setTargetAtTime(isTyphoon ? 0.34 : 0, now, 0.35);
    this.rainGain?.gain.setTargetAtTime(isTyphoon ? 0.78 : raining ? 0.46 : 0, now, 0.35);
    this.fireGain?.gain.setTargetAtTime(onFire ? 0.52 : 0, now, 0.25);
    this.steamGain?.gain.setTargetAtTime(onFire && extinguishing ? 0.18 : 0, now, 0.25);
    this.nightGain?.gain.setTargetAtTime(isNight && !badWeather && !onFire ? 0.025 : 0, now, 0.45);
  }

  public playFireworkBurst(): void {
    if (!this.state.enabled || !this.ctx || !this.sfxDryBus || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const pan = (Math.random() - 0.5) * 0.9;

    const boomOsc = this.ctx.createOscillator();
    boomOsc.type = 'sine';
    boomOsc.frequency.setValueAtTime(118 + Math.random() * 25, now);
    boomOsc.frequency.exponentialRampToValueAtTime(32, now + 0.34);

    const boomGain = this.ctx.createGain();
    boomGain.gain.setValueAtTime(0.001, now);
    boomGain.gain.linearRampToValueAtTime(0.24, now + 0.015);
    boomGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);

    boomOsc.connect(boomGain);
    this.connectSfx(boomGain, pan, 0.42);
    boomOsc.start(now);
    boomOsc.stop(now + 0.4);

    const burstSrc = this.ctx.createBufferSource();
    burstSrc.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1550, now);
    filter.frequency.exponentialRampToValueAtTime(520, now + 0.45);
    filter.Q.value = 0.7;

    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(0.22, now + 0.02);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.5);

    burstSrc.connect(filter);
    filter.connect(ng);
    this.connectSfx(ng, pan, 0.48);
    burstSrc.start(now, Math.random() * 1.4, 0.52);
  }

  public playRifleShot(isLmg = false): void {
    if (!this.state.enabled || !this.ctx || !this.sfxDryBus || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (isLmg) {
      if (now - this.lastFriendlyAutoTime < 0.07) return;
      this.lastFriendlyAutoTime = now;
    }
    const pan = -0.15 + (Math.random() - 0.5) * 0.45;
    const jitter = 0.95 + Math.random() * 0.1;

    // Crisp rifle / rapid LMG crack transient
    const crack = this.ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime((isLmg ? 2350 : 2020) * jitter, now);
    hp.frequency.exponentialRampToValueAtTime(isLmg ? 540 : 410, now + (isLmg ? 0.085 : 0.16));
    hp.Q.value = isLmg ? 1.0 : 0.78;

    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.001, now);
    cg.gain.linearRampToValueAtTime(isLmg ? 0.22 : 0.34, now + 0.003);
    cg.gain.exponentialRampToValueAtTime(0.001, now + (isLmg ? 0.11 : 0.23));

    crack.connect(hp);
    hp.connect(cg);
    this.connectSfx(cg, pan, 0.28);
    crack.start(now, Math.random() * 1.5, isLmg ? 0.13 : 0.26);

    // Metallic bolt/chamber punch
    const punch = this.ctx.createOscillator();
    punch.type = 'triangle';
    punch.frequency.setValueAtTime((isLmg ? 245 : 192) * jitter, now);
    punch.frequency.exponentialRampToValueAtTime(isLmg ? 68 : 50, now + (isLmg ? 0.05 : 0.095));
    const pg = this.ctx.createGain();
    pg.gain.setValueAtTime(isLmg ? 0.13 : 0.19, now);
    pg.gain.exponentialRampToValueAtTime(0.001, now + (isLmg ? 0.062 : 0.115));
    punch.connect(pg);
    this.connectSfx(pg, pan, 0.14);
    punch.start(now);
    punch.stop(now + (isLmg ? 0.068 : 0.125));
  }

  /**
   * Crisp, high-velocity 5.56x45mm NATO Daewoo K2 (大宇 K2) assault rifle report:
   * 1) Sharp supersonic 5.56mm muzzle crack & birdcage flash-hider hiss
   * 2) Tight, punchy 5.56mm chamber snap (sawtooth + triangle)
   * 3) Distinct K2 long-stroke gas-piston & bolt-carrier zip (+14ms)
   * 4) Courtyard reverberant outdoor tail
   */
  public playAk47Shot(): void {
    if (!this.state.enabled || !this.ctx || !this.sfxDryBus || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') {
      void this.ctx.resume();
      return;
    }
    const now = this.ctx.currentTime;
    const jitter = 0.96 + Math.random() * 0.08;

    const crack = this.ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const crackBp = this.ctx.createBiquadFilter();
    crackBp.type = 'bandpass';
    crackBp.frequency.setValueAtTime(3480 * jitter, now);
    crackBp.frequency.exponentialRampToValueAtTime(740 * jitter, now + 0.115);
    crackBp.Q.value = 0.85;

    const crackGain = this.ctx.createGain();
    crackGain.gain.setValueAtTime(0.001, now);
    crackGain.gain.linearRampToValueAtTime(1.15, now + 0.0018);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.165);

    crack.connect(crackBp);
    crackBp.connect(crackGain);
    this.connectChiangSfx(crackGain, 0.04, 0.36);
    crack.start(now, Math.random() * 1.4, 0.18);

    const bark = this.ctx.createOscillator();
    bark.type = 'sawtooth';
    bark.frequency.setValueAtTime(288 * jitter, now);
    bark.frequency.exponentialRampToValueAtTime(68 * jitter, now + 0.068);
    const barkLp = this.ctx.createBiquadFilter();
    barkLp.type = 'lowpass';
    barkLp.frequency.setValueAtTime(1480, now);
    barkLp.frequency.exponentialRampToValueAtTime(280, now + 0.082);
    const barkGain = this.ctx.createGain();
    barkGain.gain.setValueAtTime(0.001, now);
    barkGain.gain.linearRampToValueAtTime(0.78, now + 0.0016);
    barkGain.gain.exponentialRampToValueAtTime(0.001, now + 0.105);

    bark.connect(barkLp);
    barkLp.connect(barkGain);
    this.connectChiangSfx(barkGain, 0.04, 0.24);
    bark.start(now);
    bark.stop(now + 0.11);

    const sub = this.ctx.createOscillator();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(158 * jitter, now);
    sub.frequency.exponentialRampToValueAtTime(42, now + 0.095);
    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.72, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.125);

    sub.connect(subGain);
    this.connectChiangSfx(subGain, 0.04, 0.14);
    sub.start(now);
    sub.stop(now + 0.13);

    const boltTime = now + 0.014;
    const boltOsc = this.ctx.createOscillator();
    boltOsc.type = 'square';
    boltOsc.frequency.setValueAtTime(2260 * jitter, boltTime);
    boltOsc.frequency.exponentialRampToValueAtTime(1080 * jitter, boltTime + 0.022);
    const boltBp = this.ctx.createBiquadFilter();
    boltBp.type = 'bandpass';
    boltBp.frequency.value = 3050;
    boltBp.Q.value = 2.6;
    const boltGain = this.ctx.createGain();
    boltGain.gain.setValueAtTime(0.001, boltTime);
    boltGain.gain.linearRampToValueAtTime(0.32, boltTime + 0.0018);
    boltGain.gain.exponentialRampToValueAtTime(0.001, boltTime + 0.03);

    boltOsc.connect(boltBp);
    boltBp.connect(boltGain);
    this.connectChiangSfx(boltGain, 0.08, 0.1);
    boltOsc.start(boltTime);
    boltOsc.stop(boltTime + 0.04);

    const tail = this.ctx.createBufferSource();
    tail.buffer = this.noiseBuffer;
    const tailLp = this.ctx.createBiquadFilter();
    tailLp.type = 'lowpass';
    tailLp.frequency.setValueAtTime(920, now + 0.02);
    tailLp.frequency.exponentialRampToValueAtTime(185, now + 0.36);
    const tailGain = this.ctx.createGain();
    tailGain.gain.setValueAtTime(0.001, now + 0.015);
    tailGain.gain.linearRampToValueAtTime(0.42, now + 0.035);
    tailGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);

    tail.connect(tailLp);
    tailLp.connect(tailGain);
    this.connectChiangSfx(tailGain, 0, 0.42);
    tail.start(now + 0.015, Math.random() * 1.3, 0.4);
  }

  /**
   * Authentic heavy 7.62×39mm Soviet AK-47 (АК-47 Type-3) gunshot:
   * 1) Deep authoritative chest-thumping muzzle bark & low-mid blast
   * 2) Dense supersonic crack layered with heavier propellant boom
   * 3) Heavy stamped-steel long-stroke bolt carrier clack (+24ms)
   * 4) Expansive outdoor courtyard reverb tail
   */
  public playSovietAk47Shot(): void {
    if (!this.state.enabled || !this.ctx || !this.sfxDryBus || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') {
      void this.ctx.resume();
      return;
    }
    const now = this.ctx.currentTime;
    const jitter = 0.95 + Math.random() * 0.1;

    // 1. Heavy explosive muzzle blast
    const crack = this.ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const crackBp = this.ctx.createBiquadFilter();
    crackBp.type = 'bandpass';
    crackBp.frequency.setValueAtTime(2480 * jitter, now);
    crackBp.frequency.exponentialRampToValueAtTime(420 * jitter, now + 0.155);
    crackBp.Q.value = 0.72;
    const crackGain = this.ctx.createGain();
    crackGain.gain.setValueAtTime(0.001, now);
    crackGain.gain.linearRampToValueAtTime(1.38, now + 0.002);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
    crack.connect(crackBp);
    crackBp.connect(crackGain);
    this.connectChiangSfx(crackGain, 0.04, 0.42);
    crack.start(now, Math.random() * 1.4, 0.22);

    // 2. Signature throaty 7.62×39mm Kalashnikov bark
    const bark = this.ctx.createOscillator();
    bark.type = 'sawtooth';
    bark.frequency.setValueAtTime(212 * jitter, now);
    bark.frequency.exponentialRampToValueAtTime(48 * jitter, now + 0.095);
    const barkLp = this.ctx.createBiquadFilter();
    barkLp.type = 'lowpass';
    barkLp.frequency.setValueAtTime(1180, now);
    barkLp.frequency.exponentialRampToValueAtTime(210, now + 0.115);
    const barkGain = this.ctx.createGain();
    barkGain.gain.setValueAtTime(0.001, now);
    barkGain.gain.linearRampToValueAtTime(0.95, now + 0.0018);
    barkGain.gain.exponentialRampToValueAtTime(0.001, now + 0.145);
    bark.connect(barkLp);
    barkLp.connect(barkGain);
    this.connectChiangSfx(barkGain, 0.04, 0.28);
    bark.start(now);
    bark.stop(now + 0.155);

    // 3. Chest-punch sub thump
    const sub = this.ctx.createOscillator();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(132 * jitter, now);
    sub.frequency.exponentialRampToValueAtTime(34, now + 0.125);
    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.92, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.165);
    sub.connect(subGain);
    this.connectChiangSfx(subGain, 0.03, 0.18);
    sub.start(now);
    sub.stop(now + 0.175);

    // 4. Heavy steel AK-47 bolt carrier clack & return spring rattle
    const boltTime = now + 0.024;
    const boltOsc = this.ctx.createOscillator();
    boltOsc.type = 'square';
    boltOsc.frequency.setValueAtTime(1680 * jitter, boltTime);
    boltOsc.frequency.exponentialRampToValueAtTime(620 * jitter, boltTime + 0.032);
    const boltBp = this.ctx.createBiquadFilter();
    boltBp.type = 'bandpass';
    boltBp.frequency.value = 1950;
    boltBp.Q.value = 2.2;
    const boltGain = this.ctx.createGain();
    boltGain.gain.setValueAtTime(0.001, boltTime);
    boltGain.gain.linearRampToValueAtTime(0.42, boltTime + 0.002);
    boltGain.gain.exponentialRampToValueAtTime(0.001, boltTime + 0.042);
    boltOsc.connect(boltBp);
    boltBp.connect(boltGain);
    this.connectChiangSfx(boltGain, 0.08, 0.12);
    boltOsc.start(boltTime);
    boltOsc.stop(boltTime + 0.048);

    // 5. Outdoor reverberant tail
    const tail = this.ctx.createBufferSource();
    tail.buffer = this.noiseBuffer;
    const tailLp = this.ctx.createBiquadFilter();
    tailLp.type = 'lowpass';
    tailLp.frequency.setValueAtTime(760, now + 0.022);
    tailLp.frequency.exponentialRampToValueAtTime(145, now + 0.44);
    const tailGain = this.ctx.createGain();
    tailGain.gain.setValueAtTime(0.001, now + 0.018);
    tailGain.gain.linearRampToValueAtTime(0.48, now + 0.04);
    tailGain.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
    tail.connect(tailLp);
    tailLp.connect(tailGain);
    this.connectChiangSfx(tailGain, 0, 0.48);
    tail.start(now + 0.018, Math.random() * 1.3, 0.48);
  }

  /** Crisp close-range Mauser C96 7.63mm pistol shot for Chiang Kai-shek */
  public playC96Shot(): void {
    if (!this.state.enabled || !this.ctx || !this.sfxDryBus || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') {
      void this.ctx.resume();
      return;
    }
    const now = this.ctx.currentTime;
    const jitter = 0.96 + Math.random() * 0.08;

    const crack = this.ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(3400 * jitter, now);
    bp.frequency.exponentialRampToValueAtTime(780 * jitter, now + 0.11);
    bp.Q.value = 0.9;
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.001, now);
    cg.gain.linearRampToValueAtTime(0.95, now + 0.002);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    crack.connect(bp);
    bp.connect(cg);
    this.connectChiangSfx(cg, 0.03, 0.32);
    crack.start(now, Math.random() * 1.5, 0.17);

    const punch = this.ctx.createOscillator();
    punch.type = 'triangle';
    punch.frequency.setValueAtTime(260 * jitter, now);
    punch.frequency.exponentialRampToValueAtTime(60, now + 0.08);
    const pg = this.ctx.createGain();
    pg.gain.setValueAtTime(0.72, now);
    pg.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    punch.connect(pg);
    this.connectChiangSfx(pg, 0.03, 0.18);
    punch.start(now);
    punch.stop(now + 0.105);
  }

  /** Crisp rapid-fire 9x19mm WWII Sten Mk II open-bolt SMG shot for Chiang Kai-shek */
  public playStenShot(): void {
    if (!this.state.enabled || !this.ctx || !this.sfxDryBus || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') {
      void this.ctx.resume();
      return;
    }
    const now = this.ctx.currentTime;
    const jitter = 0.95 + Math.random() * 0.1;

    const pop = this.ctx.createBufferSource();
    pop.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2450 * jitter, now);
    bp.frequency.exponentialRampToValueAtTime(680 * jitter, now + 0.075);
    bp.Q.value = 1.15;

    const pg = this.ctx.createGain();
    pg.gain.setValueAtTime(0.001, now);
    pg.gain.linearRampToValueAtTime(0.92, now + 0.0018);
    pg.gain.exponentialRampToValueAtTime(0.001, now + 0.115);

    pop.connect(bp);
    bp.connect(pg);
    this.connectChiangSfx(pg, 0.03, 0.28);
    pop.start(now, Math.random() * 1.5, 0.12);

    const thump = this.ctx.createOscillator();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(295 * jitter, now);
    thump.frequency.exponentialRampToValueAtTime(76, now + 0.064);
    const tg = this.ctx.createGain();
    tg.gain.setValueAtTime(0.68, now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    thump.connect(tg);
    this.connectChiangSfx(tg, 0.03, 0.16);
    thump.start(now);
    thump.stop(now + 0.085);

    const boltT = now + 0.011;
    const clack = this.ctx.createOscillator();
    clack.type = 'square';
    clack.frequency.setValueAtTime(2300 * jitter, boltT);
    clack.frequency.exponentialRampToValueAtTime(1150, boltT + 0.02);
    const cbp = this.ctx.createBiquadFilter();
    cbp.type = 'bandpass';
    cbp.frequency.value = 3100;
    cbp.Q.value = 2.8;
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.001, boltT);
    cg.gain.linearRampToValueAtTime(0.28, boltT + 0.0015);
    cg.gain.exponentialRampToValueAtTime(0.001, boltT + 0.026);
    clack.connect(cbp);
    cbp.connect(cg);
    this.connectChiangSfx(cg, 0.05, 0.1);
    clack.start(boltT);
    clack.stop(boltT + 0.03);
  }

  /** Steady metallic 9x19mm WWII MP40 open-bolt submachine gun shot (~550 RPM punch) */
  public playMp40Shot(): void {
    if (!this.state.enabled || !this.ctx || !this.sfxDryBus || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') {
      void this.ctx.resume();
      return;
    }
    const now = this.ctx.currentTime;
    const jitter = 0.96 + Math.random() * 0.08;

    const crack = this.ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2150 * jitter, now);
    bp.frequency.exponentialRampToValueAtTime(560 * jitter, now + 0.085);
    bp.Q.value = 1.05;
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.001, now);
    cg.gain.linearRampToValueAtTime(0.98, now + 0.002);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.125);
    crack.connect(bp);
    bp.connect(cg);
    this.connectChiangSfx(cg, 0.03, 0.3);
    crack.start(now, Math.random() * 1.4, 0.135);

    const punch = this.ctx.createOscillator();
    punch.type = 'triangle';
    punch.frequency.setValueAtTime(275 * jitter, now);
    punch.frequency.exponentialRampToValueAtTime(66, now + 0.072);
    const pg = this.ctx.createGain();
    pg.gain.setValueAtTime(0.74, now);
    pg.gain.exponentialRampToValueAtTime(0.001, now + 0.088);
    punch.connect(pg);
    this.connectChiangSfx(pg, 0.03, 0.17);
    punch.start(now);
    punch.stop(now + 0.095);

    const boltT = now + 0.013;
    const boltOsc = this.ctx.createOscillator();
    boltOsc.type = 'square';
    boltOsc.frequency.setValueAtTime(1920 * jitter, boltT);
    boltOsc.frequency.exponentialRampToValueAtTime(880, boltT + 0.022);
    const bbp = this.ctx.createBiquadFilter();
    bbp.type = 'bandpass';
    bbp.frequency.value = 2650;
    bbp.Q.value = 2.4;
    const bg = this.ctx.createGain();
    bg.gain.setValueAtTime(0.001, boltT);
    bg.gain.linearRampToValueAtTime(0.32, boltT + 0.002);
    bg.gain.exponentialRampToValueAtTime(0.001, boltT + 0.028);
    boltOsc.connect(bbp);
    bbp.connect(bg);
    this.connectChiangSfx(bg, 0.05, 0.1);
    boltOsc.start(boltT);
    boltOsc.stop(boltT + 0.034);
  }

  /** Heavy 7.92x57mm Mauser Type 73 / ZB-26 light machine gun bark with resonant bolt clank */
  public playType73Shot(): void {
    if (!this.state.enabled || !this.ctx || !this.sfxDryBus || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') {
      void this.ctx.resume();
      return;
    }
    const now = this.ctx.currentTime;
    const jitter = 0.95 + Math.random() * 0.1;

    // Sharp supersonic rifle crack + heavy outdoor reverberant tail
    const crack = this.ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1950 * jitter, now);
    bp.frequency.exponentialRampToValueAtTime(360 * jitter, now + 0.14);
    bp.Q.value = 0.85;
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.001, now);
    cg.gain.linearRampToValueAtTime(1.25, now + 0.0016);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    crack.connect(bp);
    bp.connect(cg);
    this.connectChiangSfx(cg, 0.02, 0.4);
    crack.start(now, Math.random() * 1.4, 0.24);

    // Deep chest-thumping 7.92mm full-power chamber punch
    const punch = this.ctx.createOscillator();
    punch.type = 'sawtooth';
    punch.frequency.setValueAtTime(195 * jitter, now);
    punch.frequency.exponentialRampToValueAtTime(42, now + 0.11);
    const lpf = this.ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.value = 390;
    const pg = this.ctx.createGain();
    pg.gain.setValueAtTime(0.95, now);
    pg.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    punch.connect(lpf);
    lpf.connect(pg);
    this.connectChiangSfx(pg, 0.02, 0.24);
    punch.start(now);
    punch.stop(now + 0.15);

    // Heavy machined steel bolt cycle clack
    const boltT = now + 0.018;
    const boltOsc = this.ctx.createOscillator();
    boltOsc.type = 'square';
    boltOsc.frequency.setValueAtTime(1480 * jitter, boltT);
    boltOsc.frequency.exponentialRampToValueAtTime(620, boltT + 0.028);
    const bbp = this.ctx.createBiquadFilter();
    bbp.type = 'bandpass';
    bbp.frequency.value = 2250;
    bbp.Q.value = 2.6;
    const bg = this.ctx.createGain();
    bg.gain.setValueAtTime(0.001, boltT);
    bg.gain.linearRampToValueAtTime(0.38, boltT + 0.002);
    bg.gain.exponentialRampToValueAtTime(0.001, boltT + 0.032);
    boltOsc.connect(bbp);
    bbp.connect(bg);
    this.connectChiangSfx(bg, 0.05, 0.12);
    boltOsc.start(boltT);
    boltOsc.stop(boltT + 0.038);
  }

  /** Blistering rapid-fire 9x19mm Glock 18 full-auto machine pistol shot for Chiang Kai-shek */
  public playGlock18Shot(): void {
    if (!this.state.enabled || !this.ctx || !this.sfxDryBus || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') {
      void this.ctx.resume();
      return;
    }
    const now = this.ctx.currentTime;
    const jitter = 0.96 + Math.random() * 0.09;

    const crack = this.ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(3250 * jitter, now);
    bp.frequency.exponentialRampToValueAtTime(920 * jitter, now + 0.052);
    bp.Q.value = 1.35;

    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.001, now);
    cg.gain.linearRampToValueAtTime(0.92, now + 0.0014);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.082);

    crack.connect(bp);
    bp.connect(cg);
    this.connectChiangSfx(cg, 0.04, 0.25);
    crack.start(now, Math.random() * 1.5, 0.092);

    const punch = this.ctx.createOscillator();
    punch.type = 'triangle';
    punch.frequency.setValueAtTime(360 * jitter, now);
    punch.frequency.exponentialRampToValueAtTime(92, now + 0.048);
    const pg = this.ctx.createGain();
    pg.gain.setValueAtTime(0.64, now);
    pg.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    punch.connect(pg);
    this.connectChiangSfx(pg, 0.04, 0.14);
    punch.start(now);
    punch.stop(now + 0.065);

    const slideT = now + 0.009;
    const slide = this.ctx.createOscillator();
    slide.type = 'square';
    slide.frequency.setValueAtTime(2950 * jitter, slideT);
    slide.frequency.exponentialRampToValueAtTime(1480, slideT + 0.015);
    const sbp = this.ctx.createBiquadFilter();
    sbp.type = 'bandpass';
    sbp.frequency.value = 3700;
    sbp.Q.value = 3.2;
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(0.001, slideT);
    sg.gain.linearRampToValueAtTime(0.28, slideT + 0.001);
    sg.gain.exponentialRampToValueAtTime(0.001, slideT + 0.019);
    slide.connect(sbp);
    sbp.connect(sg);
    this.connectChiangSfx(sg, 0.05, 0.1);
    slide.start(slideT);
    slide.stop(slideT + 0.022);
  }

  /** Blistering 1,300+ RPM Soviet PPSh-41 7.62x25mm Tokarev buzzsaw SMG burst sound */
  public playPpshShot(): void {
    if (!this.state.enabled || !this.ctx || !this.sfxDryBus || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') {
      void this.ctx.resume();
      return;
    }
    const now = this.ctx.currentTime;
    const jitter = 0.95 + Math.random() * 0.1;

    const crack = this.ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(3050 * jitter, now);
    bp.frequency.exponentialRampToValueAtTime(900 * jitter, now + 0.044);
    bp.Q.value = 1.2;

    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.001, now);
    cg.gain.linearRampToValueAtTime(0.9, now + 0.0013);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.068);

    crack.connect(bp);
    bp.connect(cg);
    this.connectChiangSfx(cg, 0.04, 0.25);
    crack.start(now, Math.random() * 1.5, 0.075);

    const punch = this.ctx.createOscillator();
    punch.type = 'triangle';
    punch.frequency.setValueAtTime(335 * jitter, now);
    punch.frequency.exponentialRampToValueAtTime(84, now + 0.042);
    const pg = this.ctx.createGain();
    pg.gain.setValueAtTime(0.62, now);
    pg.gain.exponentialRampToValueAtTime(0.001, now + 0.052);
    punch.connect(pg);
    this.connectChiangSfx(pg, 0.04, 0.14);
    punch.start(now);
    punch.stop(now + 0.056);

    const boltT = now + 0.007;
    const bolt = this.ctx.createOscillator();
    bolt.type = 'square';
    bolt.frequency.setValueAtTime(2560 * jitter, boltT);
    bolt.frequency.exponentialRampToValueAtTime(1320, boltT + 0.013);
    const bbp = this.ctx.createBiquadFilter();
    bbp.type = 'bandpass';
    bbp.frequency.value = 3350;
    bbp.Q.value = 2.6;
    const bg = this.ctx.createGain();
    bg.gain.setValueAtTime(0.001, boltT);
    bg.gain.linearRampToValueAtTime(0.28, boltT + 0.001);
    bg.gain.exponentialRampToValueAtTime(0.001, boltT + 0.016);
    bolt.connect(bbp);
    bbp.connect(bg);
    this.connectChiangSfx(bg, 0.05, 0.1);
    bolt.start(boltT);
    bolt.stop(boltT + 0.019);
  }

  /**
   * Benelli M4 Super 90 (M1014) 12-gauge tactical combat shotgun blast:
   * 1) Wide violent broadband buckshot boom & crack
   * 2) Deep chest-thumping low-end percussion punch
   * 3) Crisp semi-auto ARGO chrome bolt cycle clack
   */
  public playBenelliM4Shot(): void {
    if (!this.state.enabled || !this.ctx || !this.sfxDryBus || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') {
      void this.ctx.resume();
      return;
    }
    const now = this.ctx.currentTime;
    const jitter = 0.94 + Math.random() * 0.1;

    // 1. Massive wide-spectrum 12-gauge blast noise
    const blast = this.ctx.createBufferSource();
    blast.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(3400 * jitter, now);
    lp.frequency.exponentialRampToValueAtTime(220 * jitter, now + 0.34);
    const blastGain = this.ctx.createGain();
    blastGain.gain.setValueAtTime(0.001, now);
    blastGain.gain.linearRampToValueAtTime(1.85, now + 0.0025);
    blastGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    blast.connect(lp);
    lp.connect(blastGain);
    this.connectChiangSfx(blastGain, 0.08, 0.56);
    blast.start(now, Math.random() * 1.4, 0.4);

    // 2. Deep chest-punching shotgun sub-thump
    const thump = this.ctx.createOscillator();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(145 * jitter, now);
    thump.frequency.exponentialRampToValueAtTime(28 * jitter, now + 0.22);
    const thumpGain = this.ctx.createGain();
    thumpGain.gain.setValueAtTime(0.001, now);
    thumpGain.gain.linearRampToValueAtTime(1.45, now + 0.003);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    thump.connect(thumpGain);
    this.connectChiangSfx(thumpGain, 0.05, 0.38);
    thump.start(now);
    thump.stop(now + 0.29);

    // 3. Sharp ARGO semi-auto chrome bolt rack clack
    const boltAt = now + 0.055;
    const bolt = this.ctx.createOscillator();
    bolt.type = 'square';
    bolt.frequency.setValueAtTime(1480 * jitter, boltAt);
    bolt.frequency.exponentialRampToValueAtTime(420, boltAt + 0.032);
    const bBp = this.ctx.createBiquadFilter();
    bBp.type = 'bandpass';
    bBp.frequency.value = 1850;
    bBp.Q.value = 2.0;
    const bGain = this.ctx.createGain();
    bGain.gain.setValueAtTime(0.001, boltAt);
    bGain.gain.linearRampToValueAtTime(0.32, boltAt + 0.002);
    bGain.gain.exponentialRampToValueAtTime(0.001, boltAt + 0.04);
    bolt.connect(bBp);
    bBp.connect(bGain);
    this.connectChiangSfx(bGain, 0.02, 0.16);
    bolt.start(boltAt);
    bolt.stop(boltAt + 0.045);
  }

  /**
   * Iconic Desert Eagle Mark XIX (.50 AE) hand-cannon blast:
   * 1) Violent supersonic crack & heavy muzzle blast
   * 2) Deep chest-rattling .50 cal cannon boom
   * 3) Crisp heavy chrome slide slam clack
   */
  public playDeagleShot(): void {
    if (!this.state.enabled || !this.ctx || !this.sfxDryBus || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') {
      void this.ctx.resume();
      return;
    }
    const now = this.ctx.currentTime;
    const jitter = 0.96 + Math.random() * 0.08;

    // 1. Huge supersonic muzzle crack
    const crack = this.ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2200 * jitter, now);
    bp.frequency.exponentialRampToValueAtTime(280 * jitter, now + 0.22);
    bp.Q.value = 0.65;
    const crackGain = this.ctx.createGain();
    crackGain.gain.setValueAtTime(0.001, now);
    crackGain.gain.linearRampToValueAtTime(1.6, now + 0.002);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    crack.connect(bp);
    bp.connect(crackGain);
    this.connectChiangSfx(crackGain, 0.06, 0.5);
    crack.start(now, Math.random() * 1.4, 0.3);

    // 2. Massive .50 AE sub-bass hand-cannon boom
    const boom = this.ctx.createOscillator();
    boom.type = 'sawtooth';
    boom.frequency.setValueAtTime(185 * jitter, now);
    boom.frequency.exponentialRampToValueAtTime(34 * jitter, now + 0.16);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(980, now);
    lp.frequency.exponentialRampToValueAtTime(160, now + 0.18);
    const boomGain = this.ctx.createGain();
    boomGain.gain.setValueAtTime(0.001, now);
    boomGain.gain.linearRampToValueAtTime(1.25, now + 0.002);
    boomGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    boom.connect(lp);
    lp.connect(boomGain);
    this.connectChiangSfx(boomGain, 0.04, 0.36);
    boom.start(now);
    boom.stop(now + 0.25);

    // 3. Heavy chrome steel slide blowback snap
    const slideAt = now + 0.032;
    const slide = this.ctx.createOscillator();
    slide.type = 'square';
    slide.frequency.setValueAtTime(2150 * jitter, slideAt);
    slide.frequency.exponentialRampToValueAtTime(680 * jitter, slideAt + 0.036);
    const slideGain = this.ctx.createGain();
    slideGain.gain.setValueAtTime(0.26, slideAt);
    slideGain.gain.exponentialRampToValueAtTime(0.001, slideAt + 0.042);
    slide.connect(slideGain);
    this.connectChiangSfx(slideGain, 0.01, 0.06);
    slide.start(slideAt);
    slide.stop(slideAt + 0.045);
  }

  public playHuochongShot(): void {
    if (!this.state.enabled || !this.ctx || !this.sfxDryBus || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') {
      void this.ctx.resume();
      return;
    }
    const now = this.ctx.currentTime;
    const jitter = 0.94 + Math.random() * 0.12;

    // 1) Massive sub-bass black-powder cannon boom
    const boom = this.ctx.createOscillator();
    boom.type = 'sawtooth';
    boom.frequency.setValueAtTime(124 * jitter, now);
    boom.frequency.exponentialRampToValueAtTime(28, now + 0.34);
    const boomLp = this.ctx.createBiquadFilter();
    boomLp.type = 'lowpass';
    boomLp.frequency.setValueAtTime(420, now);
    boomLp.frequency.exponentialRampToValueAtTime(95, now + 0.38);
    const boomGain = this.ctx.createGain();
    boomGain.gain.setValueAtTime(0.001, now);
    boomGain.gain.linearRampToValueAtTime(1.25, now + 0.004);
    boomGain.gain.exponentialRampToValueAtTime(0.001, now + 0.44);
    boom.connect(boomLp);
    boomLp.connect(boomGain);
    this.connectChiangSfx(boomGain, 0, 0.45);
    boom.start(now);
    boom.stop(now + 0.46);

    // 2) Roaring fiery muzzle blast noise burst
    const roar = this.ctx.createBufferSource();
    roar.buffer = this.noiseBuffer;
    const roarBp = this.ctx.createBiquadFilter();
    roarBp.type = 'bandpass';
    roarBp.frequency.setValueAtTime(1450 * jitter, now);
    roarBp.frequency.exponentialRampToValueAtTime(220, now + 0.48);
    roarBp.Q.value = 0.65;
    const roarGain = this.ctx.createGain();
    roarGain.gain.setValueAtTime(0.001, now);
    roarGain.gain.linearRampToValueAtTime(1.35, now + 0.003);
    roarGain.gain.exponentialRampToValueAtTime(0.001, now + 0.56);
    roar.connect(roarBp);
    roarBp.connect(roarGain);
    this.connectChiangSfx(roarGain, 0.02, 0.52);
    roar.start(now, Math.random() * 1.1, 0.6);

    // 3) Brief metallic bronze-ring resonance + sizzling black-powder sparks tail
    const ring = this.ctx.createOscillator();
    ring.type = 'triangle';
    ring.frequency.setValueAtTime(480 * jitter, now);
    ring.frequency.exponentialRampToValueAtTime(290 * jitter, now + 0.14);
    const ringGain = this.ctx.createGain();
    ringGain.gain.setValueAtTime(0.001, now);
    ringGain.gain.linearRampToValueAtTime(0.32, now + 0.002);
    ringGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    ring.connect(ringGain);
    this.connectChiangSfx(ringGain, -0.02, 0.25);
    ring.start(now);
    ring.stop(now + 0.18);

    const hiss = this.ctx.createBufferSource();
    hiss.buffer = this.noiseBuffer;
    const hissHp = this.ctx.createBiquadFilter();
    hissHp.type = 'highpass';
    hissHp.frequency.setValueAtTime(2600, now + 0.02);
    const hissGain = this.ctx.createGain();
    hissGain.gain.setValueAtTime(0.001, now + 0.02);
    hissGain.gain.linearRampToValueAtTime(0.28, now + 0.06);
    hissGain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    hiss.connect(hissHp);
    hissHp.connect(hissGain);
    this.connectChiangSfx(hissGain, 0.05, 0.28);
    hiss.start(now + 0.02, Math.random() * 1.2, 0.44);
  }

  /** Crisp 3-stage mechanical reload sound (mag release, mag seat, bolt rack) for Chiang Kai-shek */
  public playReloadSound(): void {
    if (!this.state.enabled || !this.ctx || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') {
      void this.ctx.resume();
      return;
    }
    const now = this.ctx.currentTime;

    const clickStage = (delay: number, freq: number, q: number, dur: number, amp: number, toneFreq?: number) => {
      if (!this.ctx || !this.noiseBuffer) return;
      const t = now + delay;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(freq, t);
      bp.Q.value = q;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(amp, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(bp);
      bp.connect(g);
      this.connectChiangSfx(g, 0, 0.14);
      src.start(t, Math.random() * 1.0, dur + 0.02);

      if (toneFreq) {
        const osc = this.ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(toneFreq, t);
        osc.frequency.exponentialRampToValueAtTime(toneFreq * 0.62, t + dur);
        const og = this.ctx.createGain();
        og.gain.setValueAtTime(0.001, t);
        og.gain.linearRampToValueAtTime(amp * 0.45, t + 0.003);
        og.gain.exponentialRampToValueAtTime(0.001, t + dur);
        osc.connect(og);
        this.connectChiangSfx(og, 0, 0.1);
        osc.start(t);
        osc.stop(t + dur + 0.02);
      }
    };

    // 1) Magazine latch release & slide out
    clickStage(0.0, 2200, 3.2, 0.07, 0.34, 420);
    // 2) Fresh magazine seat click
    clickStage(0.42, 1650, 2.8, 0.095, 0.46, 310);
    // 3) Bolt pull back + crisp spring slam forward
    clickStage(0.86, 2850, 4.0, 0.065, 0.42, 620);
    clickStage(1.02, 3100, 4.5, 0.08, 0.56, 780);
  }

  /** Shattering glass bottle + gasoline flame whoosh for Allied Molotov Cocktails */
  public playMolotovBurst(): void {
    if (!this.state.enabled || !this.ctx || !this.sfxDryBus || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const pan = (Math.random() - 0.5) * 0.55;

    const glass = this.ctx.createBufferSource();
    glass.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(3800, now);
    const gg = this.ctx.createGain();
    gg.gain.setValueAtTime(0.001, now);
    gg.gain.linearRampToValueAtTime(0.22, now + 0.005);
    gg.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    glass.connect(hp);
    hp.connect(gg);
    this.connectSfx(gg, pan, 0.25);
    glass.start(now, Math.random() * 1.4, 0.1);

    const whoosh = this.ctx.createBufferSource();
    whoosh.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'bandpass';
    lp.frequency.setValueAtTime(420, now + 0.015);
    lp.frequency.exponentialRampToValueAtTime(1250, now + 0.14);
    lp.frequency.exponentialRampToValueAtTime(320, now + 0.42);
    lp.Q.value = 0.85;
    const wg = this.ctx.createGain();
    wg.gain.setValueAtTime(0.001, now + 0.01);
    wg.gain.linearRampToValueAtTime(0.32, now + 0.06);
    wg.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    whoosh.connect(lp);
    lp.connect(wg);
    this.connectSfx(wg, pan, 0.3);
    whoosh.start(now + 0.01, Math.random() * 1.3, 0.48);
  }

  /** Crisp FPS crosshair hit-marker tick (brighter double-ping on headshot) */
  public playHitMarker(headshot = false): void {
    if (!this.state.enabled || !this.ctx || !this.sfxDryBus) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(headshot ? 2150 : 1480, now);
    osc.frequency.exponentialRampToValueAtTime(headshot ? 1280 : 680, now + 0.045);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(headshot ? 0.28 : 0.2, now + 0.002);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(g);
    this.connectSfx(g, 0, 0.05);
    osc.start(now);
    osc.stop(now + 0.06);

    if (headshot) {
      const ding = this.ctx.createOscillator();
      ding.type = 'sine';
      ding.frequency.setValueAtTime(2950, now + 0.015);
      ding.frequency.exponentialRampToValueAtTime(2400, now + 0.11);
      const dg = this.ctx.createGain();
      dg.gain.setValueAtTime(0.001, now + 0.015);
      dg.gain.linearRampToValueAtTime(0.22, now + 0.02);
      dg.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      ding.connect(dg);
      this.connectSfx(dg, 0, 0.08);
      ding.start(now + 0.015);
      ding.stop(now + 0.13);
    }
  }

  public playEnemyShot(isAuto = false): void {
    if (!this.state.enabled || !this.ctx || !this.sfxDryBus || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (isAuto) {
      if (now - this.lastEnemyAutoTime < 0.09) return;
      this.lastEnemyAutoTime = now;
    }
    const pan = 0.18 + (Math.random() - 0.5) * 0.5;
    const jitter = 0.94 + Math.random() * 0.12;

    const crack = this.ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime((isAuto ? 1780 : 1480) * jitter, now);
    bp.frequency.exponentialRampToValueAtTime(isAuto ? 440 : 340, now + (isAuto ? 0.08 : 0.14));
    bp.Q.value = isAuto ? 1.05 : 0.9;

    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.001, now);
    cg.gain.linearRampToValueAtTime(isAuto ? 0.15 : 0.19, now + 0.004);
    cg.gain.exponentialRampToValueAtTime(0.001, now + (isAuto ? 0.095 : 0.17));

    crack.connect(bp);
    bp.connect(cg);
    this.connectSfx(cg, pan, 0.28);
    crack.start(now, Math.random() * 1.6, isAuto ? 0.1 : 0.18);

    if (isAuto) {
      const punch = this.ctx.createOscillator();
      punch.type = 'triangle';
      punch.frequency.setValueAtTime(195 * jitter, now);
      punch.frequency.exponentialRampToValueAtTime(58, now + 0.045);
      const pg = this.ctx.createGain();
      pg.gain.setValueAtTime(0.095, now);
      pg.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
      punch.connect(pg);
      this.connectSfx(pg, pan, 0.12);
      punch.start(now);
      punch.stop(now + 0.055);
    }
  }

  public playHitFlesh(lethal = false): void {
    if (!this.state.enabled || !this.ctx || !this.sfxDryBus || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (!lethal && now - this.lastHitAudioTime < 0.075) return;
    this.lastHitAudioTime = now;

    const thump = this.ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(lethal ? 132 : 155, now);
    thump.frequency.exponentialRampToValueAtTime(lethal ? 36 : 48, now + (lethal ? 0.16 : 0.08));
    const tg = this.ctx.createGain();
    tg.gain.setValueAtTime(lethal ? 0.26 : 0.15, now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + (lethal ? 0.18 : 0.09));
    thump.connect(tg);
    this.connectSfx(tg, 0, 0.12);
    thump.start(now);
    thump.stop(now + (lethal ? 0.19 : 0.1));

    if (lethal) {
      const drop = this.ctx.createOscillator();
      drop.type = 'triangle';
      drop.frequency.setValueAtTime(75, now + 0.14);
      drop.frequency.exponentialRampToValueAtTime(28, now + 0.28);
      const dg = this.ctx.createGain();
      dg.gain.setValueAtTime(0.16, now + 0.14);
      dg.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      drop.connect(dg);
      this.connectSfx(dg, 0, 0.14);
      drop.start(now + 0.14);
      drop.stop(now + 0.31);
    }
  }

  public playMortarFire(): void {
    if (!this.state.enabled) return;
    this.unlock();
    const ctx = this.ctx;
    if (!ctx || !this.sfxDryBus || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    const tube = ctx.createOscillator();
    tube.type = 'sine';
    tube.frequency.setValueAtTime(168, now);
    tube.frequency.exponentialRampToValueAtTime(42, now + 0.24);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.001, now);
    tg.gain.linearRampToValueAtTime(0.42, now + 0.012);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    tube.connect(tg);
    this.connectSfx(tg, -0.1, 0.35);
    tube.start(now);
    tube.stop(now + 0.3);

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(640, now);
    lp.frequency.exponentialRampToValueAtTime(190, now + 0.26);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.24, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    src.connect(lp);
    lp.connect(ng);
    this.connectSfx(ng, -0.1, 0.38);
    src.start(now, Math.random() * 1.2, 0.3);
  }

  public playEnemyCannonFire(): void {
    if (!this.state.enabled || !this.ctx || !this.sfxDryBus || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const pan = (Math.random() - 0.5) * 0.45;

    const boom = this.ctx.createOscillator();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(132, now);
    boom.frequency.exponentialRampToValueAtTime(26, now + 0.44);
    const bg = this.ctx.createGain();
    bg.gain.setValueAtTime(0.001, now);
    bg.gain.linearRampToValueAtTime(0.52, now + 0.01);
    bg.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    boom.connect(bg);
    this.connectSfx(bg, pan, 0.4);
    boom.start(now);
    boom.stop(now + 0.52);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1350, now);
    lp.frequency.exponentialRampToValueAtTime(175, now + 0.55);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(0.38, now + 0.01);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
    src.connect(lp);
    lp.connect(ng);
    this.connectSfx(ng, pan, 0.45);
    src.start(now, Math.random() * 1.4, 0.6);
  }

  public playMortarImpact(): void {
    if (!this.state.enabled || !this.ctx || !this.sfxDryBus || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const pan = (Math.random() - 0.5) * 0.6;

    // Deep sub-bass detonation thud
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(108, now);
    sub.frequency.exponentialRampToValueAtTime(22, now + 0.58);
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(0.54, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.64);
    sub.connect(sg);
    this.connectSfx(sg, pan, 0.36);
    sub.start(now);
    sub.stop(now + 0.66);

    // Debris shockwave roar
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1550, now);
    lp.frequency.exponentialRampToValueAtTime(210, now + 0.74);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(0.45, now + 0.015);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.8);
    src.connect(lp);
    lp.connect(ng);
    this.connectSfx(ng, pan, 0.45);
    src.start(now, Math.random() * 1.4, 0.82);

    // Crisp flying masonry & dirt shrapnel scatter tail
    const debris = this.ctx.createBufferSource();
    debris.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(2400, now + 0.06);
    hp.frequency.exponentialRampToValueAtTime(680, now + 0.44);
    hp.Q.value = 0.8;
    const dg = this.ctx.createGain();
    dg.gain.setValueAtTime(0.001, now + 0.05);
    dg.gain.linearRampToValueAtTime(0.16, now + 0.09);
    dg.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    debris.connect(hp);
    hp.connect(dg);
    this.connectSfx(dg, pan, 0.38);
    debris.start(now + 0.05, Math.random() * 1.4, 0.45);
  }

  public playThunder(intensity = 1.0): void {
    if (!this.state.enabled || !this.ctx || !this.sfxDryBus || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const lvl = Math.min(1.15, Math.max(0.35, intensity));

    const crack = this.ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const crackBp = this.ctx.createBiquadFilter();
    crackBp.type = 'bandpass';
    crackBp.frequency.setValueAtTime(1600, now);
    crackBp.frequency.exponentialRampToValueAtTime(340, now + 0.18);
    crackBp.Q.value = 0.9;
    const crackGain = this.ctx.createGain();
    crackGain.gain.setValueAtTime(0.001, now);
    crackGain.gain.linearRampToValueAtTime(0.36 * lvl, now + 0.012);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    crack.connect(crackBp);
    crackBp.connect(crackGain);
    this.connectSfx(crackGain, (Math.random() - 0.5) * 0.7, 0.48);
    crack.start(now, Math.random() * 1.2, 0.28);

    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(76, now);
    sub.frequency.exponentialRampToValueAtTime(24, now + 1.15);
    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.001, now);
    subGain.gain.linearRampToValueAtTime(0.58 * lvl, now + 0.035);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 1.35);
    sub.connect(subGain);
    this.connectSfx(subGain, 0, 0.35);
    sub.start(now);
    sub.stop(now + 1.4);

    const swells: Array<{ delay: number; dur: number; peak: number; freqStart: number; freqEnd: number }> = [
      { delay: 0.02, dur: 1.65, peak: 0.56 * lvl, freqStart: 520, freqEnd: 95 },
      { delay: 0.58, dur: 1.75, peak: 0.36 * lvl, freqStart: 340, freqEnd: 78 },
      { delay: 1.32, dur: 1.85, peak: 0.22 * lvl, freqStart: 220, freqEnd: 62 },
    ];
    for (let i = 0; i < swells.length; i++) {
      const sw = swells[i];
      const t0 = now + sw.delay;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;

      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(sw.freqStart, t0);
      lp.frequency.exponentialRampToValueAtTime(sw.freqEnd, t0 + sw.dur);
      lp.Q.value = 1.1;

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(sw.peak, t0 + 0.08 + i * 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + sw.dur);

      src.connect(lp);
      lp.connect(g);
      this.connectSfx(g, (i % 2 === 0 ? -0.35 : 0.35), 0.4);
      src.start(t0, Math.random() * 1.5, sw.dur + 0.05);
    }
  }

  /** Rich brass military bugle with harmonic filter sweep, lip vibrato & courtyard reverb */
  public playArmyCommand(
    order: 'patrol' | 'drill' | 'hold' | 'charge' | 'surge' | 'nanjing' | 'rally' | 'chiang_rally',
  ): void {
    if (!this.state.enabled) return;
    this.unlock();
    const ctx = this.ctx;
    if (!ctx || !this.sfxDryBus) return;
    const now = ctx.currentTime;

    const seq =
      order === 'chiang_rally'
        ? [523.25, 659.25, 783.99, 1046.5, 1318.51]
        : order === 'nanjing'
          ? [392.0, 523.25, 659.25, 783.99, 659.25]
          : order === 'surge'
            ? [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5]
            : order === 'charge'
              ? [523.25, 659.25, 783.99, 1046.5]
              : order === 'hold'
                ? [659.25, 523.25]
                : order === 'drill'
                  ? [523.25, 659.25, 523.25]
                  : order === 'rally'
                    ? [659.25, 783.99]
                    : [392.0, 523.25];

    seq.forEach((freq, i) => {
      const t = now + i * 0.1;
      const isLast = i === seq.length - 1;
      const dur = isLast ? 0.32 : 0.14;

      // Fundamental warm horn + bright brass harmonic sawtooth
      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.setValueAtTime(freq * 0.985, t);
      osc1.frequency.exponentialRampToValueAtTime(freq, t + 0.018);

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(freq * 1.003, t);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(750, t);
      filter.frequency.exponentialRampToValueAtTime(2450, t + 0.032);
      filter.frequency.exponentialRampToValueAtTime(1450, t + dur);
      filter.Q.value = 1.9;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.115, t + 0.02);
      g.gain.setValueAtTime(0.095, t + dur * 0.65);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);

      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(g);
      this.connectSfx(g, 0, 0.38);

      osc1.start(t);
      osc2.start(t);
      osc1.stop(t + dur + 0.02);
      osc2.stop(t + dur + 0.02);
    });
  }

  public playDoorToggle(opening: boolean): void {
    if (!this.state.enabled) return;
    this.unlock();
    const ctx = this.ctx;
    if (!ctx || !this.sfxDryBus) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    const startF = opening ? 145 : 195;
    const endF = opening ? 215 : 130;
    osc.frequency.setValueAtTime(startF, now);
    osc.frequency.exponentialRampToValueAtTime(endF, now + 0.34);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 340;
    filter.Q.value = 3.5;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.14, now + 0.06);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);

    osc.connect(filter);
    filter.connect(g);
    this.connectSfx(g, 0, 0.32);
    osc.start(now);
    osc.stop(now + 0.4);

    if (!opening) {
      const thud = ctx.createOscillator();
      thud.type = 'sine';
      thud.frequency.setValueAtTime(110, now + 0.28);
      thud.frequency.exponentialRampToValueAtTime(48, now + 0.42);
      const tg = ctx.createGain();
      tg.gain.setValueAtTime(0.22, now + 0.28);
      tg.gain.exponentialRampToValueAtTime(0.001, now + 0.44);
      thud.connect(tg);
      this.connectSfx(tg, 0, 0.28);
      thud.start(now + 0.28);
      thud.stop(now + 0.45);
    }
  }

  public playUiClick(): void {
    if (!this.state.enabled) return;
    this.unlock();
    const ctx = this.ctx;
    if (!ctx || !this.sfxDryBus) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(840, now);
    osc.frequency.exponentialRampToValueAtTime(510, now + 0.055);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.065, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);

    osc.connect(g);
    this.connectSfx(g, 0, 0.08);
    osc.start(now);
    osc.stop(now + 0.075);
  }

  public playExtinguishedChime(): void {
    if (!this.state.enabled || !this.ctx || !this.sfxDryBus) return;
    const now = this.ctx.currentTime;
    const notes = [587.33, 739.99, 880, 1174.66];
    notes.forEach((freq, i) => {
      if (!this.ctx) return;
      const t = now + i * 0.1;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.11, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
      osc.connect(g);
      this.connectSfx(g, (i - 1.5) * 0.14, 0.42);
      osc.start(t);
      osc.stop(t + 0.58);
    });
  }

  private playBirdChirp(): void {
    if (!this.ctx || !this.sfxDryBus) return;
    const now = this.ctx.currentTime;
    const pan = (Math.random() - 0.5) * 1.1;
    const base = 1850 + Math.random() * 900;
    const chirps = Math.random() > 0.4 ? 2 : 1;
    for (let i = 0; i < chirps; i++) {
      const t = now + i * 0.14;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(base, t);
      osc.frequency.exponentialRampToValueAtTime(base * 1.4, t + 0.055);
      osc.frequency.exponentialRampToValueAtTime(base * 0.92, t + 0.11);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.045, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);

      osc.connect(g);
      this.connectSfx(g, pan, 0.35);
      osc.start(t);
      osc.stop(t + 0.13);
    }
  }

  private playWoodHammerKnock(): void {
    if (!this.ctx || !this.sfxDryBus) return;
    const now = this.ctx.currentTime;
    const pan = (Math.random() - 0.5) * 0.6;
    const count = Math.random() > 0.5 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const t = now + i * 0.22;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(240 + Math.random() * 40, t);
      osc.frequency.exponentialRampToValueAtTime(95, t + 0.06);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.068, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.075);

      osc.connect(g);
      this.connectSfx(g, pan, 0.32);
      osc.start(t);
      osc.stop(t + 0.08);
    }
  }

  private playPickaxeClink(): void {
    if (!this.ctx || !this.sfxDryBus) return;
    const now = this.ctx.currentTime;
    const f1 = 2350 + Math.random() * 450;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f1, now);
    osc.frequency.exponentialRampToValueAtTime(f1 * 0.88, now + 0.14);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.032, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

    osc.connect(g);
    this.connectSfx(g, -0.55, 0.4);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  private playTimberSaw(): void {
    if (!this.ctx || !this.sfxDryBus || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1800;
    filter.Q.value = 3.2;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.045, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

    src.connect(filter);
    filter.connect(g);
    this.connectSfx(g, 0.28, 0.25);
    src.start(now, Math.random() * 1.5, 0.25);
  }

  private playRainPlink(): void {
    if (!this.ctx || !this.sfxDryBus) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    const f = 900 + Math.random() * 850;
    osc.frequency.setValueAtTime(f, now);
    osc.frequency.exponentialRampToValueAtTime(f * 1.28, now + 0.045);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.024, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);

    osc.connect(g);
    this.connectSfx(g, (Math.random() - 0.5) * 0.9, 0.3);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  private playFireCrackle(): void {
    if (!this.ctx || !this.sfxDryBus || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 2400 + Math.random() * 1800;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.14 + Math.random() * 0.1, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);

    src.connect(filter);
    filter.connect(g);
    this.connectSfx(g, (Math.random() - 0.5) * 0.5, 0.16);
    src.start(now, Math.random() * 2.0, 0.08);
  }

  private playWaterSplash(): void {
    if (!this.ctx || !this.sfxDryBus || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(750, now);
    filter.frequency.exponentialRampToValueAtTime(1600, now + 0.25);
    filter.Q.value = 1.1;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.24, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);

    src.connect(filter);
    filter.connect(g);
    this.connectSfx(g, (Math.random() - 0.5) * 0.4, 0.3);
    src.start(now, Math.random() * 1.8, 0.48);
  }

  public playHarvestChime(): void {
    if (!this.ctx || !this.sfxDryBus) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const t = now + idx * 0.065;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.11, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);

      osc.connect(g);
      this.connectSfx(g, (idx - 1.5) * 0.14, 0.25);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  public dispose(): void {
    this.disposed = true;
    if (this.schedulerId) {
      clearInterval(this.schedulerId);
      this.schedulerId = 0;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
