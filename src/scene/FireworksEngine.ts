import * as THREE from 'three';

export type ShellType =
  | 'chrysanthemum'
  | 'willow'
  | 'kamuro'
  | 'peony'
  | 'crossette'
  | 'ring'
  | 'palm'
  | 'mine';

export interface FireworkEventCallbacks {
  onLaunch?: (pan: number, volumeScale: number) => void;
  onBurst?: (
    pos: THREE.Vector3,
    color: THREE.Color,
    intensity: number,
    hasCrackle: boolean,
    pan: number,
    volumeScale: number
  ) => void;
}

interface ActiveShell {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  targetY: number;
  type: ShellType;
  primaryColor: THREE.Color;
  secondaryColor: THREE.Color;
  size: number;
  trailTimer: number;
  seed: number;
  volumeScale: number;
}

interface ScheduledCue {
  time: number;
  bargeIndex: number; // 0..6
  targetXOffset: number;
  targetY: number;
  targetZ: number;
  type: ShellType;
  paletteIndex: number;
  size: number;
  seed: number;
}

interface SmokeFlash {
  pos: THREE.Vector3;
  color: THREE.Vector3;
  intensity: number;
}

const MAX_PARTICLES = 42000;
const MAX_SMOKE = 850;
const MAX_SMOKE_FLASHES = 4;

// 7 grand waterfront launch barges spanning the bay horizon
export const BARGE_XS = [-56, -38, -19, 0, 19, 38, 56];

// Luxury concert firework palettes
const PALETTES: [number, number][] = [
  [0xffd67a, 0xfff7dd], // 0: Royal Gold & Champagne
  [0xffb857, 0xff7b2e], // 1: Brocade Amber Willow
  [0x78cbff, 0xedf8ff], // 2: Sapphire & Ice Silver
  [0xff8da8, 0xffdcb8], // 3: Rose Quartz & Warm Gold
  [0x8cf2cc, 0xe8fff6], // 4: Mint Emerald & Pearl
  [0xff5968, 0xffd170], // 5: Crimson Ruby & Gold
  [0xcba6ff, 0xfff2d8], // 6: Amethyst & Champagne
  [0xfff5d6, 0xffca62], // 7: Pure Silver-Gold Grand Finale
];

function createRng(initialSeed: number): () => number {
  let s = initialSeed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export class FireworksEngine {
  // === Bright Spark Particle System ===
  private readonly points: THREE.Points;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;

  private readonly posArr = new Float32Array(MAX_PARTICLES * 3);
  private readonly velArr = new Float32Array(MAX_PARTICLES * 3);
  private readonly colArr = new Float32Array(MAX_PARTICLES * 3);
  private readonly sizeArr = new Float32Array(MAX_PARTICLES);
  private readonly lifeArr = new Float32Array(MAX_PARTICLES);
  private readonly maxLifeArr = new Float32Array(MAX_PARTICLES);
  private readonly dragArr = new Float32Array(MAX_PARTICLES);
  private readonly gravArr = new Float32Array(MAX_PARTICLES);
  private readonly flagsArr = new Uint8Array(MAX_PARTICLES);
  private readonly alphaArr = new Float32Array(MAX_PARTICLES);
  private activeCount = 0;

  // === Volumetric Illuminated Smoke System ===
  private readonly smokePoints: THREE.Points;
  private readonly smokeGeom: THREE.BufferGeometry;
  private readonly smokeMat: THREE.ShaderMaterial;

  private readonly smPos = new Float32Array(MAX_SMOKE * 3);
  private readonly smVel = new Float32Array(MAX_SMOKE * 3);
  private readonly smCol = new Float32Array(MAX_SMOKE * 3);
  private readonly smSize = new Float32Array(MAX_SMOKE);
  private readonly smLife = new Float32Array(MAX_SMOKE);
  private readonly smMaxLife = new Float32Array(MAX_SMOKE);
  private readonly smAlpha = new Float32Array(MAX_SMOKE);
  private readonly smSeed = new Float32Array(MAX_SMOKE);
  private activeSmokeCount = 0;

  private readonly smokeFlashes: SmokeFlash[] = [];
  private readonly flashPosUniform: THREE.Vector3[] = [];
  private readonly flashColUniform: THREE.Vector3[] = [];
  private readonly flashIntUniform: number[] = [];

  private readonly shells: ActiveShell[] = [];
  private readonly cues: ScheduledCue[] = [];
  private nextCueIndex = 0;
  private callbacks: FireworkEventCallbacks;

  private videoFramingTimer = 1.2;
  private textFramingTimer = 0.9;
  private framingStep = 0;

  constructor(scene: THREE.Scene, callbacks: FireworkEventCallbacks = {}) {
    this.callbacks = callbacks;

    for (let i = 0; i < MAX_SMOKE_FLASHES; i++) {
      this.flashPosUniform.push(new THREE.Vector3(0, 30, -20));
      this.flashColUniform.push(new THREE.Vector3(1, 0.85, 0.6));
      this.flashIntUniform.push(0);
    }

    // 1. Volumetric smoke layer (renders behind bright additive firework sparks)
    this.smokeGeom = new THREE.BufferGeometry();
    this.smokeGeom.setAttribute('position', new THREE.BufferAttribute(this.smPos, 3));
    this.smokeGeom.setAttribute('aColor', new THREE.BufferAttribute(this.smCol, 3));
    this.smokeGeom.setAttribute('aSize', new THREE.BufferAttribute(this.smSize, 1));
    this.smokeGeom.setAttribute('aAlpha', new THREE.BufferAttribute(this.smAlpha, 1));
    this.smokeGeom.setAttribute('aSeed', new THREE.BufferAttribute(this.smSeed, 1));

    this.smokeMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: {
        uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
        uFlashPos: { value: this.flashPosUniform },
        uFlashCol: { value: this.flashColUniform },
        uFlashInt: { value: this.flashIntUniform },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        attribute float aSeed;

        uniform float uPixelRatio;
        uniform vec3 uFlashPos[4];
        uniform vec3 uFlashCol[4];
        uniform float uFlashInt[4];

        varying vec3 vColor;
        varying float vAlpha;
        varying float vSeed;

        void main() {
          vSeed = aSeed;
          vAlpha = aAlpha;

          // Base night-sky smoke tint + dynamic scattered light from nearby new firework bursts!
          vec3 lit = aColor * 0.24 + vec3(0.055, 0.068, 0.095);
          for (int i = 0; i < 4; i++) {
            float inten = uFlashInt[i];
            if (inten > 0.01) {
              float dist = length(position - uFlashPos[i]);
              float scatter = exp(-dist * 0.048) * inten;
              lit += uFlashCol[i] * scatter * 0.72;
            }
          }
          vColor = min(lit, vec3(1.15));

          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPos;
          gl_PointSize = clamp(aSize * uPixelRatio * (135.0 / max(-mvPos.z, 1.0)), 6.0, 190.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        varying float vSeed;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }

        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        void main() {
          if (vAlpha <= 0.003) discard;
          vec2 uv = gl_PointCoord - vec2(0.5);
          float d = length(uv);
          if (d > 0.5) discard;

          // Billowing soft procedural puff shape
          float ang = vSeed * 6.2831;
          mat2 rot = mat2(cos(ang), -sin(ang), sin(ang), cos(ang));
          vec2 p = rot * uv * 4.2 + vec2(vSeed * 13.7, vSeed * 7.3);
          float n = noise(p) * 0.65 + noise(p * 2.1) * 0.35;

          float radial = smoothstep(0.5, 0.06, d);
          float puff = radial * (0.52 + 0.48 * n);
          float alpha = puff * vAlpha;
          if (alpha < 0.003) discard;

          gl_FragColor = vec4(vColor, alpha);
        }
      `,
    });

    this.smokePoints = new THREE.Points(this.smokeGeom, this.smokeMat);
    this.smokePoints.frustumCulled = false;
    this.smokePoints.renderOrder = 2;
    scene.add(this.smokePoints);

    // 2. Incandescent additive spark particle layer
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.posArr, 3));
    this.geometry.setAttribute('aColor', new THREE.BufferAttribute(this.colArr, 3));
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(this.sizeArr, 1));
    this.geometry.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphaArr, 1));

    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vAlpha;

        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPos;
          gl_PointSize = clamp(aSize * uPixelRatio * (140.0 / max(-mvPos.z, 1.0)), 1.1, 60.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;

        void main() {
          if (vAlpha <= 0.004) discard;
          vec2 uv = gl_PointCoord - vec2(0.5);
          float d = length(uv);
          if (d > 0.5) discard;

          float core = exp(-d * d * 36.0);
          float halo = exp(-d * d * 8.2) * 0.68;
          vec3 col = mix(vColor, vec3(1.0, 0.99, 0.95), core * 0.74);
          float alpha = clamp((core + halo) * vAlpha, 0.0, 1.0);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
    scene.add(this.points);

    this.buildConcertChoreography();
    window.addEventListener('resize', this.handleResize);
  }

  private buildConcertChoreography(): void {
    this.cues.length = 0;
    const rng = createRng(25702027);

    const push = (
      time: number,
      bargeIndex: number,
      type: ShellType,
      paletteIndex: number,
      size: number,
      yMin = 30,
      yMax = 49,
      xOffset?: number
    ) => {
      this.cues.push({
        time,
        bargeIndex: Math.max(0, Math.min(BARGE_XS.length - 1, bargeIndex)),
        targetXOffset: xOffset !== undefined ? xOffset : (rng() - 0.5) * 7.5,
        targetY: yMin + rng() * (yMax - yMin),
        targetZ: -16 - rng() * 18,
        type,
        paletteIndex,
        size,
        seed: Math.floor(rng() * 1_000_000) + 1,
      });
    };

    // === ACT 1A (0s - 10s): COLOSSAL MIDNIGHT OPENING SALVO ===
    // Instant 7-barge waterfront glitter mine fan right at 00:00:00!
    for (let i = 0; i < 7; i++) {
      push(0.02 + Math.abs(i - 3) * 0.06, i, 'mine', 0, 1.15, 16, 18, 0);
    }
    // Simultaneous 5-shell high/mid golden Kamuro + Chrysanthemum crown
    push(0.06, 3, 'kamuro', 0, 1.38, 46, 50, 0);
    push(0.18, 2, 'chrysanthemum', 7, 1.22, 38, 42, -2);
    push(0.18, 4, 'chrysanthemum', 7, 1.22, 38, 42, 2);
    push(0.32, 1, 'willow', 1, 1.18, 34, 38, -3);
    push(0.32, 5, 'willow', 1, 1.18, 34, 38, 3);
    push(0.55, 0, 'peony', 2, 1.12, 32, 36, -2);
    push(0.55, 6, 'peony', 2, 1.12, 32, 36, 2);

    // Sweeping 7-barge wave left -> right + counter-wave right -> left
    for (let i = 0; i < 7; i++) {
      const archY = 31 + Math.sin((i / 6) * Math.PI) * 14;
      push(2.8 + i * 0.24, i, i % 2 === 0 ? 'palm' : 'chrysanthemum', 0, 1.12, archY, archY + 2);
    }
    // Twin rings flanking a massive rose-gold chrysanthemum + twin mines
    push(5.6, 3, 'kamuro', 3, 1.34, 45, 49);
    push(5.75, 1, 'ring', 2, 1.22, 37, 41);
    push(5.75, 5, 'ring', 2, 1.22, 37, 41);
    push(6.1, 2, 'crossette', 0, 1.12, 33, 37);
    push(6.1, 4, 'crossette', 0, 1.12, 33, 37);
    for (let i = 0; i < 7; i += 2) {
      push(7.6 + i * 0.08, i, 'mine', 7, 1.05, 15, 17, 0);
    }
    push(8.1, 0, 'willow', 1, 1.2, 36, 42);
    push(8.1, 3, 'chrysanthemum', 5, 1.28, 44, 49);
    push(8.1, 6, 'willow', 1, 1.2, 36, 42);

    // === ACT 1B (10s - 24s): SYMPHONIC MULTI-SHELL CONCERT ===
    const midTypes: ShellType[] = ['peony', 'crossette', 'ring', 'chrysanthemum', 'palm', 'willow'];
    for (let t = 10.2; t < 23.6; t += 1.05) {
      const pal = Math.floor(rng() * 7);
      const bCenter = Math.floor(rng() * 7);
      const bMirror = 6 - bCenter;
      const typeA = midTypes[Math.floor(rng() * midTypes.length)];
      const typeB = midTypes[Math.floor(rng() * midTypes.length)];

      // Launch 2 to 4 coordinated shells per beat!
      push(t, bCenter, typeA, pal, 1.02 + rng() * 0.28, 32, 47);
      push(t + 0.14, bMirror, typeA, pal, 1.0 + rng() * 0.26, 32, 47);
      if (rng() < 0.65) {
        const b3 = (bCenter + 3) % 7;
        push(t + 0.34, b3, typeB, (pal + 2) % 7, 0.96 + rng() * 0.24, 29, 43);
      }
      if (rng() < 0.35) {
        push(t + 0.05, bCenter, 'mine', pal, 0.95, 14, 16, 0);
        push(t + 0.05, bMirror, 'mine', pal, 0.95, 14, 16, 0);
      }
    }

    // Centerpiece 5-shell Jewel Fan at 17.5s
    for (let i = 1; i <= 5; i++) {
      push(17.4 + Math.abs(i - 3) * 0.14, i, i === 3 ? 'kamuro' : 'ring', i === 3 ? 0 : 2, 1.24, 37 + (2 - Math.abs(i - 3)) * 4.5, 39 + (2 - Math.abs(i - 3)) * 4.5);
    }

    // === ACT 1C (24s - 37s): CATHEDRAL OF GOLDEN WILLOWS & KAMURO ===
    // 7-barge weeping gold curtain wave
    for (let i = 0; i < 7; i++) {
      push(24.2 + i * 0.2, 6 - i, i % 2 === 0 ? 'kamuro' : 'willow', 1, 1.22, 39, 48);
    }
    for (let i = 0; i < 7; i++) {
      push(26.6 + i * 0.12, i, 'mine', 0, 1.08, 15, 17, 0);
    }
    push(27.3, 1, 'kamuro', 0, 1.32, 43, 48);
    push(27.3, 3, 'kamuro', 7, 1.42, 48, 52);
    push(27.3, 5, 'kamuro', 0, 1.32, 43, 48);
    push(28.1, 0, 'crossette', 3, 1.12, 33, 38);
    push(28.1, 2, 'crossette', 4, 1.12, 33, 38);
    push(28.1, 4, 'crossette', 4, 1.12, 33, 38);
    push(28.1, 6, 'crossette', 3, 1.12, 33, 38);

    for (let t = 29.8; t < 36.8; t += 0.92) {
      const b1 = Math.floor(rng() * 7);
      const b2 = 6 - b1;
      push(t, b1, rng() < 0.55 ? 'willow' : 'chrysanthemum', rng() < 0.65 ? 0 : 6, 1.06 + rng() * 0.26, 34, 48);
      push(t + 0.18, b2, rng() < 0.55 ? 'willow' : 'peony', rng() < 0.5 ? 3 : 2, 1.04 + rng() * 0.24, 32, 46);
      if (rng() < 0.5) {
        push(t + 0.36, 3, 'palm', 7, 1.16, 40, 48);
      }
    }

    // === ACT 1D (37s - 49.5s): COLOSSAL CONCERT GRAND FINALE BARRAGE ===
    // 3 rapid full-horizon 7-barge waves!
    for (let wave = 0; wave < 3; wave++) {
      const baseT = 37.2 + wave * 2.15;
      for (let i = 0; i < 7; i++) {
        const barge = wave % 2 === 0 ? i : 6 - i;
        push(
          baseT + i * 0.16,
          barge,
          i % 2 === 0 ? 'chrysanthemum' : 'willow',
          wave === 2 ? 7 : wave === 1 ? 3 : 0,
          1.15 + wave * 0.08,
          34,
          48
        );
      }
      // Accent waterfront mines on each wave
      push(baseT + 0.1, 0, 'mine', 7, 1.1, 15, 17, 0);
      push(baseT + 0.1, 3, 'mine', 0, 1.15, 16, 18, 0);
      push(baseT + 0.1, 6, 'mine', 7, 1.1, 15, 17, 0);
    }

    // Relentless 5-second multi-shell sky crescendo!
    for (let t = 43.4; t <= 47.8; t += 0.34) {
      const bA = Math.floor(rng() * 7);
      const bB = 6 - bA;
      const type: ShellType = t > 46.2 ? 'kamuro' : rng() < 0.45 ? 'chrysanthemum' : rng() < 0.75 ? 'willow' : 'crossette';
      push(t, bA, type, t > 45.8 ? 7 : Math.floor(rng() * 4), 1.12 + rng() * 0.3, 33, 50);
      if (rng() < 0.72) {
        push(t + 0.12, bB, rng() < 0.5 ? 'willow' : 'peony', 0, 1.08 + rng() * 0.25, 31, 47);
      }
    }

    // Crowning simultaneous 7-barge wall of pure silver-gold Kamuro + 7 waterfront mines!
    for (let i = 0; i < 7; i++) {
      push(48.1 + Math.abs(i - 3) * 0.05, i, 'mine', 7, 1.25, 16, 18, 0);
      push(
        48.25 + Math.abs(i - 3) * 0.06,
        i,
        'kamuro',
        7,
        1.32 + (3 - Math.abs(i - 3)) * 0.05,
        39 + (3 - Math.abs(i - 3)) * 3.4,
        41 + (3 - Math.abs(i - 3)) * 3.4,
        0
      );
    }

    this.cues.sort((a, b) => a.time - b.time);
  }

  public syncToShowTime(showSeconds: number): void {
    this.nextCueIndex = 0;
    while (this.nextCueIndex < this.cues.length && this.cues[this.nextCueIndex].time < showSeconds - 0.15) {
      this.nextCueIndex++;
    }
  }

  public clearAll(): void {
    this.shells.length = 0;
    this.activeCount = 0;
    this.activeSmokeCount = 0;
    this.smokeFlashes.length = 0;
    this.alphaArr.fill(0);
    this.smAlpha.fill(0);
    this.geometry.setDrawRange(0, 0);
    this.smokeGeom.setDrawRange(0, 0);
  }

  public triggerChoreographyAt(showSeconds: number): void {
    while (this.nextCueIndex < this.cues.length && this.cues[this.nextCueIndex].time <= showSeconds) {
      const cue = this.cues[this.nextCueIndex++];
      if (showSeconds - cue.time < 1.8) {
        this.launchCue(cue, 1.0);
      }
    }
  }

  /**
   * Grand symmetrical framing fireworks while the couple's memory video plays on the Drone Matrix.
   * Carefully launches on outer left/right sky wings + low waterfront mines so faces are NEVER obscured!
   */
  public updateDroneVideoFraming(dt: number, isPortraitVideo: boolean): void {
    this.videoFramingTimer -= dt;
    if (this.videoFramingTimer > 0) return;

    this.framingStep++;
    const rng = createRng(552570 + this.framingStep * 97);
    this.videoFramingTimer = 2.6 + rng() * 1.4;

    const vol = 0.48; // balanced so video audio stays crystal clear
    const pal = [0, 3, 7, 1, 2][this.framingStep % 5];
    const outerSpread = isPortraitVideo ? 4 : 9;

    // Symmetrical twin outer-wing fireworks framing the left & right sides of the sky!
    const bargeLeft = isPortraitVideo && this.framingStep % 3 === 0 ? 1 : 0;
    const bargeRight = 6 - bargeLeft;
    const type: ShellType =
      this.framingStep % 4 === 0
        ? 'kamuro'
        : this.framingStep % 3 === 0
          ? 'ring'
          : this.framingStep % 2 === 0
            ? 'willow'
            : 'chrysanthemum';

    const burstY = 30 + rng() * 16;
    const sz = 0.92 + rng() * 0.22;

    this.launchCue(
      {
        time: 0,
        bargeIndex: bargeLeft,
        targetXOffset: -outerSpread - rng() * 4,
        targetY: burstY,
        targetZ: -26 - rng() * 10,
        type,
        paletteIndex: pal,
        size: sz,
        seed: Math.floor(rng() * 999999) + 1,
      },
      vol
    );
    this.launchCue(
      {
        time: 0,
        bargeIndex: bargeRight,
        targetXOffset: outerSpread + rng() * 4,
        targetY: burstY + (rng() - 0.5) * 3,
        targetZ: -26 - rng() * 10,
        type,
        paletteIndex: pal,
        size: sz,
        seed: Math.floor(rng() * 999999) + 7,
      },
      vol
    );

    // Every other beat: launch low glittering waterfront mines safely beneath the video frame!
    if (this.framingStep % 2 === 0) {
      for (const bi of [0, 1, 5, 6]) {
        this.launchCue(
          {
            time: 0,
            bargeIndex: bi,
            targetXOffset: 0,
            targetY: 13,
            targetZ: -20,
            type: 'mine',
            paletteIndex: 0,
            size: 0.85,
            seed: Math.floor(rng() * 999999) + bi * 13,
          },
          vol * 0.75
        );
      }
    }
  }

  /**
   * Rich grand-concert framing fireworks while drones display HAPPY NEW YEAR / 2570 & custom messages.
   */
  public updateDroneTextFraming(dt: number, enabled: boolean): void {
    if (!enabled) return;
    this.textFramingTimer -= dt;
    if (this.textFramingTimer > 0) return;

    this.framingStep++;
    const rng = createRng(882570 + this.framingStep * 131);
    this.textFramingTimer = 2.1 + rng() * 1.25;

    const vol = 0.78;
    const pal = [0, 7, 3, 1, 2, 6][this.framingStep % 6];
    const type: ShellType =
      this.framingStep % 3 === 0 ? 'kamuro' : this.framingStep % 2 === 0 ? 'willow' : 'chrysanthemum';

    // Twin dramatic left & right perimeter bursts
    const burstY = 30 + rng() * 18;
    this.launchCue(
      {
        time: 0,
        bargeIndex: 0,
        targetXOffset: -3 + (rng() - 0.5) * 6,
        targetY: burstY,
        targetZ: -24 - rng() * 10,
        type,
        paletteIndex: pal,
        size: 1.05 + rng() * 0.22,
        seed: Math.floor(rng() * 999999) + 3,
      },
      vol
    );
    this.launchCue(
      {
        time: 0,
        bargeIndex: 6,
        targetXOffset: 3 + (rng() - 0.5) * 6,
        targetY: burstY + (rng() - 0.5) * 4,
        targetZ: -24 - rng() * 10,
        type,
        paletteIndex: pal,
        size: 1.05 + rng() * 0.22,
        seed: Math.floor(rng() * 999999) + 19,
      },
      vol
    );

    // Secondary staggered mid-outer accent + low golden riverfront mines
    if (this.framingStep % 2 === 1) {
      const side = this.framingStep % 4 === 1 ? 1 : 5;
      this.launchCue(
        {
          time: 0,
          bargeIndex: side,
          targetXOffset: side === 1 ? -11 : 11,
          targetY: 46 + rng() * 7,
          targetZ: -30,
          type: 'crossette',
          paletteIndex: 7,
          size: 0.95,
          seed: Math.floor(rng() * 999999) + 41,
        },
        vol * 0.85
      );
      for (const bi of [0, 2, 4, 6]) {
        this.launchCue(
          {
            time: 0,
            bargeIndex: bi,
            targetXOffset: 0,
            targetY: 13,
            targetZ: -20,
            type: 'mine',
            paletteIndex: 0,
            size: 0.92,
            seed: Math.floor(rng() * 999999) + bi * 29,
          },
          vol * 0.65
        );
      }
    }
  }

  /** Triggered whenever the drone swarm locks into a new message formation for grand emotional punctuation! */
  public triggerFormationCelebration(): void {
    const rng = createRng(Math.floor(performance.now()) & 0xffffff);
    const vol = 0.88;
    for (const bi of [0, 1, 5, 6]) {
      this.launchCue(
        {
          time: 0,
          bargeIndex: bi,
          targetXOffset: bi < 3 ? -6 : 6,
          targetY: bi === 0 || bi === 6 ? 34 : 47,
          targetZ: -26,
          type: bi === 0 || bi === 6 ? 'willow' : 'kamuro',
          paletteIndex: 7,
          size: 1.15,
          seed: Math.floor(rng() * 999999) + bi * 17,
        },
        vol
      );
      this.launchCue(
        {
          time: 0,
          bargeIndex: bi,
          targetXOffset: 0,
          targetY: 14,
          targetZ: -20,
          type: 'mine',
          paletteIndex: 0,
          size: 1.0,
          seed: Math.floor(rng() * 999999) + bi * 53,
        },
        vol * 0.7
      );
    }
  }

  private launchCue(cue: ScheduledCue, volumeScale: number): void {
    const startX = BARGE_XS[cue.bargeIndex];
    const [c1Hex, c2Hex] = PALETTES[cue.paletteIndex % PALETTES.length];
    const c1 = new THREE.Color(c1Hex);
    const c2 = new THREE.Color(c2Hex);

    // Waterfront Glitter Mine erupts immediately off the barge!
    if (cue.type === 'mine') {
      this.explodeMine(startX, -20, c1, c2, cue.size, cue.seed, volumeScale);
      return;
    }

    const targetX = startX + cue.targetXOffset;
    const gravity = 15.8;
    const dy = Math.max(18, cue.targetY - 0.5);
    const flightTime = Math.sqrt((2 * dy) / gravity);
    const vy = gravity * flightTime;
    const vx = (targetX - startX) / flightTime;
    const vz = (cue.targetZ - -20) / flightTime;

    this.shells.push({
      pos: new THREE.Vector3(startX, 0.65, -20),
      vel: new THREE.Vector3(vx, vy, vz),
      targetY: cue.targetY,
      type: cue.type,
      primaryColor: c1,
      secondaryColor: c2,
      size: cue.size,
      trailTimer: 0,
      seed: cue.seed,
      volumeScale,
    });

    const pan = THREE.MathUtils.clamp(startX / 62, -0.9, 0.9);
    this.callbacks.onLaunch?.(pan, volumeScale);
  }

  private explodeMine(
    x: number,
    z: number,
    c1: THREE.Color,
    c2: THREE.Color,
    scale: number,
    seed: number,
    volumeScale: number
  ): void {
    const rng = createRng(seed);
    const count = Math.floor(64 * scale);
    for (let i = 0; i < count; i++) {
      const spreadX = (rng() - 0.5) * 14 * scale;
      const upY = (14 + rng() * 14) * scale;
      const spreadZ = (rng() - 0.5) * 6;
      const col = rng() < 0.45 ? c2 : c1;
      this.spawnParticle(
        x + (rng() - 0.5) * 1.4,
        0.9,
        z,
        spreadX,
        upY,
        spreadZ,
        col.r,
        col.g,
        col.b,
        3.2 * scale,
        0.95 + rng() * 0.55,
        0.945,
        13.5,
        1 | 2
      );
    }

    // Subtle low waterfront smoke puff
    this.spawnSmokePuff(x, 3.2, z, c1, 14 * scale, 5.5, 0.14);

    const pan = THREE.MathUtils.clamp(x / 62, -0.9, 0.9);
    this.callbacks.onLaunch?.(pan, volumeScale * 0.9);
  }

  private spawnSmokePuff(
    x: number,
    y: number,
    z: number,
    tint: THREE.Color,
    initialSize: number,
    maxLife: number,
    peakAlpha: number
  ): void {
    if (this.activeSmokeCount >= MAX_SMOKE) return;
    const i = this.activeSmokeCount++;
    const i3 = i * 3;
    this.smPos[i3] = x;
    this.smPos[i3 + 1] = y;
    this.smPos[i3 + 2] = z;
    this.smVel[i3] = 0.65 + (Math.random() - 0.3) * 0.75; // gentle rightward night river breeze
    this.smVel[i3 + 1] = 0.35 + Math.random() * 0.45;
    this.smVel[i3 + 2] = (Math.random() - 0.5) * 0.4;
    this.smCol[i3] = tint.r;
    this.smCol[i3 + 1] = tint.g;
    this.smCol[i3 + 2] = tint.b;
    this.smSize[i] = initialSize;
    this.smLife[i] = 0;
    this.smMaxLife[i] = maxLife;
    this.smAlpha[i] = peakAlpha;
    this.smSeed[i] = Math.random();
  }

  private spawnParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    r: number,
    g: number,
    b: number,
    size: number,
    maxLife: number,
    drag: number,
    grav: number,
    flags: number
  ): void {
    if (this.activeCount >= MAX_PARTICLES) return;
    const i = this.activeCount++;
    const i3 = i * 3;
    this.posArr[i3] = x;
    this.posArr[i3 + 1] = y;
    this.posArr[i3 + 2] = z;
    this.velArr[i3] = vx;
    this.velArr[i3 + 1] = vy;
    this.velArr[i3 + 2] = vz;
    this.colArr[i3] = r;
    this.colArr[i3 + 1] = g;
    this.colArr[i3 + 2] = b;
    this.sizeArr[i] = size;
    this.lifeArr[i] = 0;
    this.maxLifeArr[i] = maxLife;
    this.dragArr[i] = drag;
    this.gravArr[i] = grav;
    this.flagsArr[i] = flags;
    this.alphaArr[i] = 1.0;
  }

  private explodeShell(shell: ActiveShell): void {
    const rng = createRng(shell.seed);
    const { x, y, z } = shell.pos;
    const c1 = shell.primaryColor;
    const c2 = shell.secondaryColor;
    const scale = shell.size;

    // Register dynamic flash so lingering smoke plumes light up in this burst's color!
    this.smokeFlashes.push({
      pos: shell.pos.clone(),
      color: new THREE.Vector3(c1.r, c1.g, c1.b),
      intensity: 1.15 * scale,
    });
    if (this.smokeFlashes.length > MAX_SMOKE_FLASHES * 2) {
      this.smokeFlashes.shift();
    }

    // Spawn 6 billowing translucent volumetric smoke puffs around the detonation core
    const smokePuffs = 5 + Math.floor(scale * 2.5);
    for (let s = 0; s < smokePuffs; s++) {
      const ang = (s / smokePuffs) * Math.PI * 2 + rng() * 0.8;
      const rad = (1.5 + rng() * 5.2) * scale;
      this.spawnSmokePuff(
        x + Math.cos(ang) * rad,
        y + (rng() - 0.5) * 4.2 * scale,
        z - 1.2 + (rng() - 0.5) * 3.0,
        c1,
        (18 + rng() * 14) * scale,
        8.5 + rng() * 5.0,
        0.16 + rng() * 0.08
      );
    }

    // Bright central flash spark cluster
    for (let i = 0; i < 20; i++) {
      const sp = 2.0 + rng() * 5.5;
      const th = rng() * Math.PI * 2;
      const ph = Math.acos(2 * rng() - 1);
      this.spawnParticle(
        x, y, z,
        Math.sin(ph) * Math.cos(th) * sp,
        Math.cos(ph) * sp,
        Math.sin(ph) * Math.sin(th) * sp,
        1.0, 0.98, 0.90,
        6.2 * scale,
        0.26 + rng() * 0.14,
        0.92,
        2.0,
        0
      );
    }

    let hasCrackle = false;

    if (shell.type === 'kamuro') {
      // Colossal silver-gold brocade crown cascading lazily all the way down toward the river!
      hasCrackle = true;
      const starCount = Math.floor(210 * scale);
      for (let i = 0; i < starCount; i++) {
        const th = rng() * Math.PI * 2;
        const ph = Math.acos(2 * rng() - 1);
        const speed = (17 + rng() * 11.5) * scale;
        const mixT = rng() * 0.5;
        this.spawnParticle(
          x, y, z,
          Math.sin(ph) * Math.cos(th) * speed,
          Math.cos(ph) * speed + 3.8,
          Math.sin(ph) * Math.sin(th) * speed,
          THREE.MathUtils.lerp(c1.r, c2.r, mixT),
          THREE.MathUtils.lerp(c1.g, c2.g, mixT),
          THREE.MathUtils.lerp(c1.b, c2.b, mixT),
          3.9 * scale,
          3.3 + rng() * 1.35,
          0.955,
          8.2,
          1 | 2
        );
      }
    } else if (shell.type === 'willow') {
      hasCrackle = true;
      const starCount = Math.floor(155 * scale);
      for (let i = 0; i < starCount; i++) {
        const th = rng() * Math.PI * 2;
        const ph = Math.acos(2 * rng() - 1);
        const speed = (15 + rng() * 9.5) * scale;
        const mixT = rng() * 0.35;
        this.spawnParticle(
          x, y, z,
          Math.sin(ph) * Math.cos(th) * speed,
          Math.cos(ph) * speed + 2.6,
          Math.sin(ph) * Math.sin(th) * speed,
          THREE.MathUtils.lerp(c1.r, c2.r, mixT),
          THREE.MathUtils.lerp(c1.g, c2.g, mixT),
          THREE.MathUtils.lerp(c1.b, c2.b, mixT),
          3.6 * scale,
          2.75 + rng() * 1.2,
          0.956,
          7.6,
          1 | 2
        );
      }
    } else if (shell.type === 'chrysanthemum') {
      const starCount = Math.floor(185 * scale);
      for (let i = 0; i < starCount; i++) {
        const th = rng() * Math.PI * 2;
        const ph = Math.acos(2 * rng() - 1);
        const speed = (20 + rng() * 4.8) * scale;
        const isCore = i < starCount * 0.28;
        const col = isCore ? c2 : c1;
        const s = isCore ? speed * 0.56 : speed;
        this.spawnParticle(
          x, y, z,
          Math.sin(ph) * Math.cos(th) * s,
          Math.cos(ph) * s,
          Math.sin(ph) * Math.sin(th) * s,
          col.r, col.g, col.b,
          (isCore ? 3.0 : 3.9) * scale,
          1.85 + rng() * 0.7,
          0.952,
          5.3,
          1
        );
      }
    } else if (shell.type === 'peony') {
      const starCount = Math.floor(200 * scale);
      for (let i = 0; i < starCount; i++) {
        const th = rng() * Math.PI * 2;
        const ph = Math.acos(2 * rng() - 1);
        const layer = rng() < 0.32 ? 0.54 : 1.0;
        const speed = (18 + rng() * 5.2) * scale * layer;
        const col = layer < 0.8 ? c2 : c1;
        this.spawnParticle(
          x, y, z,
          Math.sin(ph) * Math.cos(th) * speed,
          Math.cos(ph) * speed,
          Math.sin(ph) * Math.sin(th) * speed,
          col.r, col.g, col.b,
          4.1 * scale,
          1.7 + rng() * 0.6,
          0.955,
          4.9,
          2
        );
      }
    } else if (shell.type === 'crossette') {
      hasCrackle = true;
      const starCount = Math.floor(66 * scale);
      for (let i = 0; i < starCount; i++) {
        const th = rng() * Math.PI * 2;
        const ph = Math.acos(2 * rng() - 1);
        const speed = (18 + rng() * 4.8) * scale;
        this.spawnParticle(
          x, y, z,
          Math.sin(ph) * Math.cos(th) * speed,
          Math.cos(ph) * speed,
          Math.sin(ph) * Math.sin(th) * speed,
          c1.r, c1.g, c1.b,
          4.4 * scale,
          0.8 + rng() * 0.26,
          0.958,
          4.6,
          1 | 4
        );
      }
    } else if (shell.type === 'ring') {
      const tiltX = (rng() - 0.5) * 1.1;
      const tiltZ = (rng() - 0.5) * 0.8;
      const rot = new THREE.Euler(tiltX, 0, tiltZ);
      const v = new THREE.Vector3();
      const count = Math.floor(124 * scale);
      for (let ring = 0; ring < 2; ring++) {
        const radiusSpd = (ring === 0 ? 20.5 : 12.0) * scale;
        const col = ring === 0 ? c1 : c2;
        const n = ring === 0 ? count : Math.floor(count * 0.62);
        for (let i = 0; i < n; i++) {
          const ang = (i / n) * Math.PI * 2 + rng() * 0.04;
          v.set(Math.cos(ang) * radiusSpd, Math.sin(ang) * radiusSpd, (rng() - 0.5) * 1.4);
          v.applyEuler(rot);
          this.spawnParticle(
            x, y, z,
            v.x, v.y, v.z,
            col.r, col.g, col.b,
            3.9 * scale,
            1.85 + rng() * 0.45,
            0.955,
            4.2,
            1 | 2
          );
        }
      }
    } else if (shell.type === 'palm') {
      const fronds = 13;
      for (let f = 0; f < fronds; f++) {
        const th = (f / fronds) * Math.PI * 2 + rng() * 0.22;
        const elev = 0.2 + rng() * 0.88;
        const dx = Math.cos(elev) * Math.cos(th);
        const dy = Math.sin(elev);
        const dz = Math.cos(elev) * Math.sin(th);
        for (let k = 0; k < 13; k++) {
          const sp = (9 + k * 1.65) * scale;
          this.spawnParticle(
            x, y, z,
            dx * sp + (rng() - 0.5) * 1.2,
            dy * sp + (rng() - 0.5) * 1.2,
            dz * sp + (rng() - 0.5) * 1.2,
            THREE.MathUtils.lerp(c1.r, c2.r, k / 13),
            THREE.MathUtils.lerp(c1.g, c2.g, k / 13),
            THREE.MathUtils.lerp(c1.b, c2.b, k / 13),
            (4.3 - k * 0.14) * scale,
            1.85 + rng() * 0.55,
            0.952,
            6.9,
            k > 8 ? 1 | 2 : 1
          );
        }
      }
    }

    const pan = THREE.MathUtils.clamp(x / 62, -0.92, 0.92);
    this.callbacks.onBurst?.(shell.pos, c1, 0.95 * scale, hasCrackle, pan, shell.volumeScale);
  }

  public update(dt: number): void {
    const safeDt = Math.min(dt, 0.05);

    // 0. Update dynamic smoke illumination flashes
    for (let i = this.smokeFlashes.length - 1; i >= 0; i--) {
      this.smokeFlashes[i].intensity *= Math.exp(-safeDt * 2.8);
      if (this.smokeFlashes[i].intensity < 0.01) {
        this.smokeFlashes.splice(i, 1);
      }
    }
    for (let i = 0; i < MAX_SMOKE_FLASHES; i++) {
      const f = this.smokeFlashes[this.smokeFlashes.length - 1 - i];
      if (f) {
        this.flashPosUniform[i].copy(f.pos);
        this.flashColUniform[i].copy(f.color);
        this.flashIntUniform[i] = f.intensity;
      } else {
        this.flashIntUniform[i] = 0;
      }
    }
    this.smokeMat.uniforms.uFlashInt.value = this.flashIntUniform;

    // 1. Update rising shells
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const sh = this.shells[i];
      sh.vel.y -= 15.8 * safeDt;
      sh.pos.addScaledVector(sh.vel, safeDt);

      sh.trailTimer += safeDt;
      if (sh.trailTimer >= 0.015) {
        sh.trailTimer = 0;
        this.spawnParticle(
          sh.pos.x + (Math.random() - 0.5) * 0.25,
          sh.pos.y,
          sh.pos.z + (Math.random() - 0.5) * 0.25,
          (Math.random() - 0.5) * 1.9,
          -2.6 - Math.random() * 2.2,
          (Math.random() - 0.5) * 1.9,
          1.0, 0.84, 0.48,
          2.8,
          0.36 + Math.random() * 0.18,
          0.94,
          4.0,
          0
        );
      }

      if (sh.vel.y <= 0.6 || sh.pos.y >= sh.targetY) {
        this.explodeShell(sh);
        this.shells.splice(i, 1);
      }
    }

    // 2. Update volumetric smoke plumes
    let sIdx = 0;
    while (sIdx < this.activeSmokeCount) {
      this.smLife[sIdx] += safeDt;
      const life = this.smLife[sIdx];
      const maxLife = this.smMaxLife[sIdx];
      if (life >= maxLife) {
        const last = --this.activeSmokeCount;
        if (sIdx !== last) {
          const s3 = sIdx * 3;
          const l3 = last * 3;
          this.smPos[s3] = this.smPos[l3];
          this.smPos[s3 + 1] = this.smPos[l3 + 1];
          this.smPos[s3 + 2] = this.smPos[l3 + 2];
          this.smVel[s3] = this.smVel[l3];
          this.smVel[s3 + 1] = this.smVel[l3 + 1];
          this.smVel[s3 + 2] = this.smVel[l3 + 2];
          this.smCol[s3] = this.smCol[l3];
          this.smCol[s3 + 1] = this.smCol[l3 + 1];
          this.smCol[s3 + 2] = this.smCol[l3 + 2];
          this.smSize[sIdx] = this.smSize[last];
          this.smLife[sIdx] = this.smLife[last];
          this.smMaxLife[sIdx] = this.smMaxLife[last];
          this.smAlpha[sIdx] = this.smAlpha[last];
          this.smSeed[sIdx] = this.smSeed[last];
        }
        continue;
      }

      const s3 = sIdx * 3;
      this.smPos[s3] += this.smVel[s3] * safeDt;
      this.smPos[s3 + 1] += this.smVel[s3 + 1] * safeDt;
      this.smPos[s3 + 2] += this.smVel[s3 + 2] * safeDt;
      // Billow outward gently as smoke cools and dissipates
      this.smSize[sIdx] += safeDt * 3.8;

      const p = life / maxLife;
      const fadeIn = Math.min(1.0, p / 0.12);
      const fadeOut = Math.pow(1.0 - p, 1.45);
      // Store smooth current opacity scaled from subtle base
      this.smAlpha[sIdx] = fadeIn * fadeOut * 0.22;
      sIdx++;
    }

    this.smokeGeom.setDrawRange(0, this.activeSmokeCount);
    (this.smokeGeom.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.smokeGeom.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
    (this.smokeGeom.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
    (this.smokeGeom.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
    (this.smokeGeom.attributes.aSeed as THREE.BufferAttribute).needsUpdate = true;

    // 3. Update incandescent firework sparks
    const frameDragScale = safeDt * 60;
    let i = 0;
    while (i < this.activeCount) {
      this.lifeArr[i] += safeDt;
      const life = this.lifeArr[i];
      const maxLife = this.maxLifeArr[i];

      if (life >= maxLife) {
        if ((this.flagsArr[i] & 4) !== 0) {
          const i3 = i * 3;
          const px = this.posArr[i3];
          const py = this.posArr[i3 + 1];
          const pz = this.posArr[i3 + 2];
          const r = this.colArr[i3];
          const g = this.colArr[i3 + 1];
          const b = this.colArr[i3 + 2];
          for (let s = 0; s < 4; s++) {
            const ang = (s / 4) * Math.PI * 2 + Math.random() * 0.5;
            const sp = 5.8 + Math.random() * 3.6;
            this.spawnParticle(
              px, py, pz,
              Math.cos(ang) * sp,
              (Math.random() - 0.35) * sp,
              Math.sin(ang) * sp,
              Math.min(1, r + 0.16), Math.min(1, g + 0.16), Math.min(1, b + 0.16),
              2.8,
              0.68 + Math.random() * 0.3,
              0.94,
              6.2,
              2
            );
          }
        }

        const last = --this.activeCount;
        if (i !== last) {
          const i3 = i * 3;
          const l3 = last * 3;
          this.posArr[i3] = this.posArr[l3];
          this.posArr[i3 + 1] = this.posArr[l3 + 1];
          this.posArr[i3 + 2] = this.posArr[l3 + 2];
          this.velArr[i3] = this.velArr[l3];
          this.velArr[i3 + 1] = this.velArr[l3 + 1];
          this.velArr[i3 + 2] = this.velArr[l3 + 2];
          this.colArr[i3] = this.colArr[l3];
          this.colArr[i3 + 1] = this.colArr[l3 + 1];
          this.colArr[i3 + 2] = this.colArr[l3 + 2];
          this.sizeArr[i] = this.sizeArr[last];
          this.lifeArr[i] = this.lifeArr[last];
          this.maxLifeArr[i] = this.maxLifeArr[last];
          this.dragArr[i] = this.dragArr[last];
          this.gravArr[i] = this.gravArr[last];
          this.flagsArr[i] = this.flagsArr[last];
          this.alphaArr[i] = this.alphaArr[last];
        }
        continue;
      }

      const i3 = i * 3;
      const damp = Math.pow(this.dragArr[i], frameDragScale);
      this.velArr[i3] *= damp;
      this.velArr[i3 + 1] = this.velArr[i3 + 1] * damp - this.gravArr[i] * safeDt;
      this.velArr[i3 + 2] *= damp;

      this.posArr[i3] += this.velArr[i3] * safeDt;
      this.posArr[i3 + 1] += this.velArr[i3 + 1] * safeDt;
      this.posArr[i3 + 2] += this.velArr[i3 + 2] * safeDt;

      if (this.posArr[i3 + 1] < 0.25) {
        this.lifeArr[i] = maxLife;
        this.alphaArr[i] = 0;
        i++;
        continue;
      }

      const progress = life / maxLife;
      let alpha = Math.pow(1.0 - progress, 1.5);
      if ((this.flagsArr[i] & 2) !== 0 && progress > 0.4) {
        const flicker = Math.sin(life * 48.0 + i * 1.7);
        alpha *= flicker > -0.15 ? 1.18 : 0.2;
      }
      this.alphaArr[i] = Math.min(1.0, alpha);

      if ((this.flagsArr[i] & 1) !== 0 && progress < 0.84 && Math.random() < 0.45 && this.activeCount < MAX_PARTICLES - 96) {
        this.spawnParticle(
          this.posArr[i3],
          this.posArr[i3 + 1],
          this.posArr[i3 + 2],
          this.velArr[i3] * 0.14 + (Math.random() - 0.5) * 0.6,
          this.velArr[i3 + 1] * 0.14 - 0.5,
          this.velArr[i3 + 2] * 0.14 + (Math.random() - 0.5) * 0.6,
          this.colArr[i3] * 0.94,
          this.colArr[i3 + 1] * 0.84,
          this.colArr[i3 + 2] * 0.68,
          this.sizeArr[i] * 0.58,
          0.28 + Math.random() * 0.24,
          0.91,
          2.6,
          0
        );
      }

      i++;
    }

    this.geometry.setDrawRange(0, this.activeCount);
    (this.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
  }

  private handleResize = (): void => {
    const pr = Math.min(window.devicePixelRatio, 2);
    this.material.uniforms.uPixelRatio.value = pr;
    this.smokeMat.uniforms.uPixelRatio.value = pr;
  };

  public dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    this.geometry.dispose();
    this.material.dispose();
    this.smokeGeom.dispose();
    this.smokeMat.dispose();
  }
}
