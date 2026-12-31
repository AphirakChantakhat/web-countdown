import * as THREE from 'three';

export type ShellType = 'chrysanthemum' | 'willow' | 'peony' | 'crossette' | 'ring' | 'palm';

export interface FireworkEventCallbacks {
  onLaunch?: (pan: number) => void;
  onBurst?: (pos: THREE.Vector3, color: THREE.Color, intensity: number, hasCrackle: boolean, pan: number) => void;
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
}

interface ScheduledCue {
  time: number;
  bargeIndex: number; // 0..4
  targetXOffset: number;
  targetY: number;
  targetZ: number;
  type: ShellType;
  paletteIndex: number;
  size: number;
  seed: number;
}

const MAX_PARTICLES = 24000;
const BARGE_XS = [-44, -22, 0, 22, 44];

// Luxury concert firework palettes (warm champagne, royal gold, pearl, sapphire, rose gold, emerald, ruby)
const PALETTES: [number, number][] = [
  [0xffd479, 0xfff5d6], // 0: Royal Gold & Champagne
  [0xffb85c, 0xff7e33], // 1: Brocade Amber Willow
  [0x7cc8ff, 0xe8f6ff], // 2: Sapphire & Ice Silver
  [0xff8da8, 0xffd7b5], // 3: Rose Quartz & Warm Gold
  [0x92f0cc, 0xe8fff5], // 4: Mint Emerald & Pearl
  [0xff5e6c, 0xffcf70], // 5: Crimson Ruby & Gold
  [0xc8a4ff, 0xfff0d4], // 6: Amethyst & Champagne
  [0xfff2cc, 0xffc65c], // 7: Pure Silver-Gold Finale
];

function createRng(initialSeed: number): () => number {
  let s = initialSeed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export class FireworksEngine {
  private readonly points: THREE.Points;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;

  // Flat typed arrays for zero-GC 60FPS particle physics
  private readonly posArr = new Float32Array(MAX_PARTICLES * 3);
  private readonly velArr = new Float32Array(MAX_PARTICLES * 3);
  private readonly colArr = new Float32Array(MAX_PARTICLES * 3);
  private readonly sizeArr = new Float32Array(MAX_PARTICLES);
  private readonly lifeArr = new Float32Array(MAX_PARTICLES);
  private readonly maxLifeArr = new Float32Array(MAX_PARTICLES);
  private readonly dragArr = new Float32Array(MAX_PARTICLES);
  private readonly gravArr = new Float32Array(MAX_PARTICLES);
  private readonly flagsArr = new Uint8Array(MAX_PARTICLES); // bit0: trailEmitter, bit1: strobe, bit2: crossetteSplit
  private readonly alphaArr = new Float32Array(MAX_PARTICLES);

  private activeCount = 0;
  private readonly shells: ActiveShell[] = [];
  private readonly cues: ScheduledCue[] = [];
  private nextCueIndex = 0;
  private callbacks: FireworkEventCallbacks;

  private ambientTimer = 0;
  private ambientSeed = 992570;

  constructor(scene: THREE.Scene, callbacks: FireworkEventCallbacks = {}) {
    this.callbacks = callbacks;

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
          gl_PointSize = clamp(aSize * uPixelRatio * (135.0 / max(-mvPos.z, 1.0)), 1.0, 56.0);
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

          // Hot incandescent white center + saturated chromatic bloom halo
          float core = exp(-d * d * 36.0);
          float halo = exp(-d * d * 8.5) * 0.65;
          vec3 col = mix(vColor, vec3(1.0, 0.99, 0.95), core * 0.72);
          float alpha = clamp((core + halo) * vAlpha, 0.0, 1.0);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    scene.add(this.points);

    this.buildConcertChoreography();
    window.addEventListener('resize', this.handleResize);
  }

  private buildConcertChoreography(): void {
    this.cues.length = 0;
    const rng = createRng(25700101);

    const push = (
      time: number,
      bargeIndex: number,
      type: ShellType,
      paletteIndex: number,
      size: number,
      yMin = 30,
      yMax = 47
    ) => {
      this.cues.push({
        time,
        bargeIndex,
        targetXOffset: (rng() - 0.5) * 7.5,
        targetY: yMin + rng() * (yMax - yMin),
        targetZ: -16 - rng() * 16,
        type,
        paletteIndex,
        size,
        seed: Math.floor(rng() * 1_000_000) + 1,
      });
    };

    // === ACT 1A (0s - 11s): GRAND OPENING SALVO ===
    // Immediate triumphant 3-barge opening at midnight!
    push(0.05, 2, 'chrysanthemum', 0, 1.25, 42, 46);
    push(0.25, 1, 'willow', 1, 1.12, 36, 41);
    push(0.25, 3, 'willow', 1, 1.12, 36, 41);
    push(1.2, 0, 'peony', 2, 1.0, 32, 38);
    push(1.2, 4, 'peony', 2, 1.0, 32, 38);

    // Sweeping 5-barge fan wave left -> right
    for (let i = 0; i < 5; i++) {
      push(3.0 + i * 0.38, i, 'palm', 0, 1.02, 33 + Math.sin((i / 4) * Math.PI) * 9, 36 + Math.sin((i / 4) * Math.PI) * 9);
    }
    push(6.2, 2, 'ring', 3, 1.22, 41, 45);
    push(6.8, 1, 'chrysanthemum', 0, 1.08, 35, 40);
    push(6.8, 3, 'chrysanthemum', 0, 1.08, 35, 40);
    push(8.6, 0, 'crossette', 2, 1.0, 34, 40);
    push(8.9, 4, 'crossette', 3, 1.0, 34, 40);
    push(9.6, 2, 'willow', 1, 1.26, 43, 47);

    // === ACT 1B (11s - 25s): SYMPHONIC COLOR & GEOMETRY ===
    const midTypes: ShellType[] = ['peony', 'crossette', 'ring', 'chrysanthemum', 'palm', 'willow'];
    for (let t = 11.4; t < 24.5; t += 1.25) {
      const barge = Math.floor(rng() * 5);
      const type = midTypes[Math.floor(rng() * midTypes.length)];
      const pal = Math.floor(rng() * 7);
      push(t, barge, type, pal, 0.92 + rng() * 0.32, 30, 45);

      if (rng() < 0.58) {
        const pairBarge = 4 - barge;
        push(t + 0.24, pairBarge, type, pal, 0.88 + rng() * 0.26, 31, 44);
      }
    }

    // Symmetrical double-ring showcase at 18.2s
    push(18.0, 1, 'ring', 2, 1.15, 38, 42);
    push(18.0, 3, 'ring', 3, 1.15, 38, 42);
    push(18.5, 2, 'chrysanthemum', 0, 1.28, 44, 48);

    // === ACT 1C (25s - 37s): GOLDEN WILLOW CATHEDRAL ===
    // Lush drooping golden brocade curtains reflecting on the river
    for (let i = 0; i < 5; i++) {
      push(25.2 + i * 0.32, 4 - i, 'willow', 1, 1.14, 38, 45);
    }
    push(28.5, 2, 'willow', 0, 1.32, 44, 48);
    push(29.1, 1, 'crossette', 4, 1.04, 34, 39);
    push(29.1, 3, 'crossette', 4, 1.04, 34, 39);

    for (let t = 30.6; t < 37.0; t += 1.05) {
      const b1 = Math.floor(rng() * 5);
      const b2 = (b1 + 2) % 5;
      push(t, b1, rng() < 0.5 ? 'willow' : 'chrysanthemum', rng() < 0.6 ? 0 : 6, 1.0 + rng() * 0.25, 33, 45);
      push(t + 0.35, b2, rng() < 0.5 ? 'peony' : 'palm', rng() < 0.5 ? 3 : 2, 0.95 + rng() * 0.2, 31, 42);
    }

    // === ACT 1D (37s - 49.2s): GRAND CONCERT FINALE BARRAGE ===
    // Rapid sweeping volleys building into a dazzling golden & silver sky curtain
    for (let wave = 0; wave < 3; wave++) {
      const baseT = 37.4 + wave * 2.4;
      for (let i = 0; i < 5; i++) {
        const barge = wave % 2 === 0 ? i : 4 - i;
        push(baseT + i * 0.22, barge, i % 2 === 0 ? 'chrysanthemum' : 'willow', wave === 2 ? 7 : 0, 1.1 + wave * 0.08, 34, 46);
      }
    }

    // Final 4.5-second sky-filling golden brocade crescendo
    for (let t = 44.4; t <= 48.2; t += 0.42) {
      const b = Math.floor(rng() * 5);
      const type: ShellType = t > 46.8 ? 'willow' : rng() < 0.5 ? 'chrysanthemum' : 'crossette';
      push(t, b, type, t > 46.5 ? 7 : 0, 1.12 + rng() * 0.28, 33, 48);
    }
    // Simultaneous 5-barge crowning wall of gold
    for (let i = 0; i < 5; i++) {
      push(48.6 + Math.abs(i - 2) * 0.08, i, 'willow', 7, 1.26, 40 + (2 - Math.abs(i - 2)) * 3.2, 43 + (2 - Math.abs(i - 2)) * 3.2);
    }

    this.cues.sort((a, b) => a.time - b.time);
  }

  /** Fast-forward or reset cue pointer when seeking in Preview mode or joining mid-show */
  public syncToShowTime(showSeconds: number): void {
    this.nextCueIndex = 0;
    while (this.nextCueIndex < this.cues.length && this.cues[this.nextCueIndex].time < showSeconds - 0.15) {
      this.nextCueIndex++;
    }
  }

  public clearAll(): void {
    this.shells.length = 0;
    this.activeCount = 0;
    this.alphaArr.fill(0);
    this.geometry.setDrawRange(0, 0);
  }

  public triggerChoreographyAt(showSeconds: number): void {
    while (this.nextCueIndex < this.cues.length && this.cues[this.nextCueIndex].time <= showSeconds) {
      const cue = this.cues[this.nextCueIndex++];
      // Don't spawn stale cues if tab was backgrounded for several seconds
      if (showSeconds - cue.time < 1.8) {
        this.launchCue(cue);
      }
    }
  }

  /** Gentle side-framing celebratory fireworks after drone typography holds in the finale */
  public updateFinaleAccents(dt: number, enabled: boolean): void {
    if (!enabled) return;
    this.ambientTimer -= dt;
    if (this.ambientTimer <= 0) {
      const rng = createRng(this.ambientSeed++);
      this.ambientTimer = 3.4 + rng() * 2.8;
      // Launch strictly from outer left/right barges so center drone text stays clean & readable
      const barge = rng() < 0.5 ? 0 : 4;
      const sidePush = barge === 0 ? -7 : 7;
      this.launchCue({
        time: 0,
        bargeIndex: barge,
        targetXOffset: sidePush + (rng() - 0.5) * 4,
        targetY: 27 + rng() * 14,
        targetZ: -28 - rng() * 12,
        type: rng() < 0.55 ? 'willow' : 'chrysanthemum',
        paletteIndex: rng() < 0.7 ? 0 : 3,
        size: 0.78 + rng() * 0.18,
        seed: Math.floor(rng() * 999999) + 1,
      });
    }
  }

  private launchCue(cue: ScheduledCue): void {
    const startX = BARGE_XS[cue.bargeIndex];
    const targetX = startX + cue.targetXOffset;
    const gravity = 15.5;
    const dy = Math.max(18, cue.targetY - 0.5);
    const flightTime = Math.sqrt((2 * dy) / gravity);
    const vy = gravity * flightTime;
    const vx = (targetX - startX) / flightTime;
    const vz = (cue.targetZ - -20) / flightTime;

    const [c1, c2] = PALETTES[cue.paletteIndex % PALETTES.length];
    this.shells.push({
      pos: new THREE.Vector3(startX, 0.6, -20),
      vel: new THREE.Vector3(vx, vy, vz),
      targetY: cue.targetY,
      type: cue.type,
      primaryColor: new THREE.Color(c1),
      secondaryColor: new THREE.Color(c2),
      size: cue.size,
      trailTimer: 0,
      seed: cue.seed,
    });

    const pan = THREE.MathUtils.clamp(startX / 55, -0.85, 0.85);
    this.callbacks.onLaunch?.(pan);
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

    // Bright central flash spark cluster
    for (let i = 0; i < 16; i++) {
      const sp = 2.0 + rng() * 5.0;
      const th = rng() * Math.PI * 2;
      const ph = Math.acos(2 * rng() - 1);
      this.spawnParticle(
        x, y, z,
        Math.sin(ph) * Math.cos(th) * sp,
        Math.cos(ph) * sp,
        Math.sin(ph) * Math.sin(th) * sp,
        1.0, 0.97, 0.88,
        5.5 * scale,
        0.24 + rng() * 0.14,
        0.92,
        2.0,
        0
      );
    }

    let hasCrackle = false;

    if (shell.type === 'willow') {
      hasCrackle = true;
      const starCount = Math.floor(135 * scale);
      for (let i = 0; i < starCount; i++) {
        const th = rng() * Math.PI * 2;
        const ph = Math.acos(2 * rng() - 1);
        const speed = (14 + rng() * 9.5) * scale;
        const mixT = rng() * 0.35;
        this.spawnParticle(
          x, y, z,
          Math.sin(ph) * Math.cos(th) * speed,
          Math.cos(ph) * speed + 2.5,
          Math.sin(ph) * Math.sin(th) * speed,
          THREE.MathUtils.lerp(c1.r, c2.r, mixT),
          THREE.MathUtils.lerp(c1.g, c2.g, mixT),
          THREE.MathUtils.lerp(c1.b, c2.b, mixT),
          3.4 * scale,
          2.6 + rng() * 1.15,
          0.956,
          7.6,
          1 | 2 // long golden trail + subtle glitter
        );
      }
    } else if (shell.type === 'chrysanthemum') {
      const starCount = Math.floor(165 * scale);
      for (let i = 0; i < starCount; i++) {
        const th = rng() * Math.PI * 2;
        const ph = Math.acos(2 * rng() - 1);
        const speed = (19 + rng() * 4.5) * scale;
        const isCore = i < starCount * 0.25;
        const col = isCore ? c2 : c1;
        const s = isCore ? speed * 0.56 : speed;
        this.spawnParticle(
          x, y, z,
          Math.sin(ph) * Math.cos(th) * s,
          Math.cos(ph) * s,
          Math.sin(ph) * Math.sin(th) * s,
          col.r, col.g, col.b,
          (isCore ? 2.8 : 3.6) * scale,
          1.75 + rng() * 0.65,
          0.952,
          5.2,
          1 // continuous spark trail
        );
      }
    } else if (shell.type === 'peony') {
      const starCount = Math.floor(180 * scale);
      for (let i = 0; i < starCount; i++) {
        const th = rng() * Math.PI * 2;
        const ph = Math.acos(2 * rng() - 1);
        const layer = rng() < 0.3 ? 0.52 : 1.0;
        const speed = (17 + rng() * 5.0) * scale * layer;
        const col = layer < 0.8 ? c2 : c1;
        this.spawnParticle(
          x, y, z,
          Math.sin(ph) * Math.cos(th) * speed,
          Math.cos(ph) * speed,
          Math.sin(ph) * Math.sin(th) * speed,
          col.r, col.g, col.b,
          3.9 * scale,
          1.6 + rng() * 0.55,
          0.955,
          4.8,
          2 // crisp sparkling fade
        );
      }
    } else if (shell.type === 'crossette') {
      hasCrackle = true;
      const starCount = Math.floor(58 * scale);
      for (let i = 0; i < starCount; i++) {
        const th = rng() * Math.PI * 2;
        const ph = Math.acos(2 * rng() - 1);
        const speed = (17 + rng() * 4.5) * scale;
        this.spawnParticle(
          x, y, z,
          Math.sin(ph) * Math.cos(th) * speed,
          Math.cos(ph) * speed,
          Math.sin(ph) * Math.sin(th) * speed,
          c1.r, c1.g, c1.b,
          4.2 * scale,
          0.78 + rng() * 0.25,
          0.958,
          4.6,
          1 | 4 // splits into secondary crossette stars at end of life!
        );
      }
    } else if (shell.type === 'ring') {
      const tiltX = (rng() - 0.5) * 1.1;
      const tiltZ = (rng() - 0.5) * 0.8;
      const rot = new THREE.Euler(tiltX, 0, tiltZ);
      const v = new THREE.Vector3();
      const count = Math.floor(110 * scale);
      for (let ring = 0; ring < 2; ring++) {
        const radiusSpd = (ring === 0 ? 19.5 : 11.5) * scale;
        const col = ring === 0 ? c1 : c2;
        const n = ring === 0 ? count : Math.floor(count * 0.6);
        for (let i = 0; i < n; i++) {
          const ang = (i / n) * Math.PI * 2 + rng() * 0.04;
          v.set(Math.cos(ang) * radiusSpd, Math.sin(ang) * radiusSpd, (rng() - 0.5) * 1.4);
          v.applyEuler(rot);
          this.spawnParticle(
            x, y, z,
            v.x, v.y, v.z,
            col.r, col.g, col.b,
            3.7 * scale,
            1.75 + rng() * 0.4,
            0.955,
            4.2,
            1 | 2
          );
        }
      }
    } else if (shell.type === 'palm') {
      const fronds = 11;
      for (let f = 0; f < fronds; f++) {
        const th = (f / fronds) * Math.PI * 2 + rng() * 0.25;
        const elev = 0.22 + rng() * 0.85;
        const dx = Math.cos(elev) * Math.cos(th);
        const dy = Math.sin(elev);
        const dz = Math.cos(elev) * Math.sin(th);
        for (let k = 0; k < 12; k++) {
          const sp = (9 + k * 1.55) * scale;
          this.spawnParticle(
            x, y, z,
            dx * sp + (rng() - 0.5) * 1.2,
            dy * sp + (rng() - 0.5) * 1.2,
            dz * sp + (rng() - 0.5) * 1.2,
            THREE.MathUtils.lerp(c1.r, c2.r, k / 12),
            THREE.MathUtils.lerp(c1.g, c2.g, k / 12),
            THREE.MathUtils.lerp(c1.b, c2.b, k / 12),
            (4.1 - k * 0.14) * scale,
            1.75 + rng() * 0.5,
            0.952,
            6.8,
            k > 8 ? 1 | 2 : 1
          );
        }
      }
    }

    const pan = THREE.MathUtils.clamp(x / 55, -0.9, 0.9);
    this.callbacks.onBurst?.(shell.pos, c1, 0.85 * scale, hasCrackle, pan);
  }

  public update(dt: number): void {
    const safeDt = Math.min(dt, 0.05);

    // 1. Update rising shells
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const sh = this.shells[i];
      sh.vel.y -= 15.5 * safeDt;
      sh.pos.addScaledVector(sh.vel, safeDt);

      // Rising mortar golden spark tail
      sh.trailTimer += safeDt;
      if (sh.trailTimer >= 0.016) {
        sh.trailTimer = 0;
        this.spawnParticle(
          sh.pos.x + (Math.random() - 0.5) * 0.25,
          sh.pos.y,
          sh.pos.z + (Math.random() - 0.5) * 0.25,
          (Math.random() - 0.5) * 1.8,
          -2.5 - Math.random() * 2.0,
          (Math.random() - 0.5) * 1.8,
          1.0, 0.82, 0.46,
          2.6,
          0.34 + Math.random() * 0.18,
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

    // 2. Update all active particles in-place with swap-remove
    const frameDragScale = safeDt * 60;
    let i = 0;
    while (i < this.activeCount) {
      this.lifeArr[i] += safeDt;
      const life = this.lifeArr[i];
      const maxLife = this.maxLifeArr[i];

      if (life >= maxLife) {
        // Crossette split on expiration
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
            const sp = 5.5 + Math.random() * 3.5;
            this.spawnParticle(
              px, py, pz,
              Math.cos(ang) * sp,
              (Math.random() - 0.35) * sp,
              Math.sin(ang) * sp,
              Math.min(1, r + 0.15), Math.min(1, g + 0.15), Math.min(1, b + 0.15),
              2.6,
              0.62 + Math.random() * 0.28,
              0.94,
              6.2,
              2
            );
          }
        }

        // Swap with last active particle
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

      // Prevent sparks from dipping below the river waterline (extinguish on water)
      if (this.posArr[i3 + 1] < 0.25) {
        this.lifeArr[i] = maxLife;
        this.alphaArr[i] = 0;
        i++;
        continue;
      }

      const progress = life / maxLife;
      let alpha = Math.pow(1.0 - progress, 1.55);

      // Subtle glitter/strobe tail shimmer
      if ((this.flagsArr[i] & 2) !== 0 && progress > 0.42) {
        const flicker = Math.sin(life * 46.0 + i * 1.7);
        alpha *= flicker > -0.15 ? 1.15 : 0.22;
      }
      this.alphaArr[i] = Math.min(1.0, alpha);

      // Emit glowing ember trail droplets behind willow/chrysanthemum/palm stars
      if ((this.flagsArr[i] & 1) !== 0 && progress < 0.82 && Math.random() < 0.42 && this.activeCount < MAX_PARTICLES - 64) {
        this.spawnParticle(
          this.posArr[i3],
          this.posArr[i3 + 1],
          this.posArr[i3 + 2],
          this.velArr[i3] * 0.14 + (Math.random() - 0.5) * 0.6,
          this.velArr[i3 + 1] * 0.14 - 0.5,
          this.velArr[i3 + 2] * 0.14 + (Math.random() - 0.5) * 0.6,
          this.colArr[i3] * 0.92,
          this.colArr[i3 + 1] * 0.82,
          this.colArr[i3 + 2] * 0.68,
          this.sizeArr[i] * 0.58,
          0.26 + Math.random() * 0.24,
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
    this.material.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio, 2);
  };

  public dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    this.geometry.dispose();
    this.material.dispose();
  }
}
