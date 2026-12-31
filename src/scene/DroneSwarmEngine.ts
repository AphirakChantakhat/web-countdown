import * as THREE from 'three';
import { SHOW_CONFIG } from '../config/showConfig';
import { FallbackVideoCanvas } from './FallbackVideoCanvas';
import { SampledFormation, sampleDroneTypography } from './TypographySampler';

// 5,400 drones cleanly factor as BOTH 60x90 (portrait 9:16) AND 90x60 (landscape 16:9)!
const DRONE_COUNT = 5400;

export type DroneMode = 'hidden' | 'launching' | 'video' | 'morph_to_text' | 'text_hold';

export interface DroneSwarmCallbacks {
  onClipChanged?: (clipIndex: number, totalClips: number, isDemo: boolean) => void;
  onPlaylistEnded?: () => void;
  onFormationLocked?: (formationIndex: number) => void;
}

export class DroneSwarmEngine {
  private readonly points: THREE.Points;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;

  private readonly hazeMesh: THREE.Mesh;
  private readonly hazeMaterial: THREE.ShaderMaterial;

  private readonly fallbackVideo: FallbackVideoCanvas;
  private readonly fallbackTexture: THREE.CanvasTexture;

  private videoEls: HTMLVideoElement[] = [];
  private videoTextures: THREE.VideoTexture[] = [];
  private currentClipIdx = 0;
  private usingRealVideos = false;
  private playlistEndedNotified = false;
  private clipCrossfade = 1.0;

  private readonly formations: SampledFormation[] = [];
  private currentFormationIdx = 0;
  private formationHoldTimer = 0;
  private morphProgress = 1.0;
  private isMorphingText = false;

  private mode: DroneMode = 'hidden';
  private launchProgress = 0;
  private videoBlend = 0;
  private clarity = SHOW_CONFIG.droneVideoClarity;
  private globalAlpha = 0;
  private videoAspect = 9 / 16;
  private matrixCols = 60;
  private matrixRows = 90;
  private matrixWidth = 24.8;
  private matrixHeight = 44.1;
  private muted = false;

  private callbacks: DroneSwarmCallbacks;

  private readonly gridPositions = new Float32Array(DRONE_COUNT * 3);
  private readonly gridUvs = new Float32Array(DRONE_COUNT * 2);
  private readonly fromPositions = new Float32Array(DRONE_COUNT * 3);
  private readonly toPositions = new Float32Array(DRONE_COUNT * 3);
  private readonly fromColors = new Float32Array(DRONE_COUNT * 3);
  private readonly toColors = new Float32Array(DRONE_COUNT * 3);
  private readonly fromActive = new Float32Array(DRONE_COUNT);
  private readonly toActive = new Float32Array(DRONE_COUNT);

  private readonly stageCenter = new THREE.Vector3(0, 37.6, -14);

  constructor(scene: THREE.Scene, callbacks: DroneSwarmCallbacks = {}) {
    this.callbacks = callbacks;

    this.fallbackVideo = new FallbackVideoCanvas();
    this.fallbackTexture = new THREE.CanvasTexture(this.fallbackVideo.canvas);
    this.fallbackTexture.minFilter = THREE.LinearFilter;
    this.fallbackTexture.magFilter = THREE.LinearFilter;
    this.fallbackTexture.colorSpace = THREE.SRGBColorSpace;

    const startPositions = new Float32Array(DRONE_COUNT * 3);
    const seeds = new Float32Array(DRONE_COUNT * 3);

    let seed = 25708888;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < DRONE_COUNT; i++) {
      const i3 = i * 3;
      const spread = (rand() - 0.5) * 96;
      startPositions[i3] = spread;
      startPositions[i3 + 1] = 0.65 + rand() * 0.85;
      startPositions[i3 + 2] = -22 - rand() * 16;

      seeds[i3] = rand() * Math.PI * 2;
      seeds[i3 + 1] = rand();
      seeds[i3 + 2] = (rand() - 0.5) * 2.0;

      this.fromColors[i3] = 1.0;
      this.fromColors[i3 + 1] = 0.90;
      this.fromColors[i3 + 2] = 0.66;
      this.toColors[i3] = 1.0;
      this.toColors[i3 + 1] = 0.90;
      this.toColors[i3 + 2] = 0.66;
      this.fromActive[i] = 1.0;
      this.toActive[i] = 1.0;
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.gridPositions, 3));
    this.geometry.setAttribute('aStartPos', new THREE.BufferAttribute(startPositions, 3));
    this.geometry.setAttribute('aFromPos', new THREE.BufferAttribute(this.fromPositions, 3));
    this.geometry.setAttribute('aToPos', new THREE.BufferAttribute(this.toPositions, 3));
    this.geometry.setAttribute('aFromColor', new THREE.BufferAttribute(this.fromColors, 3));
    this.geometry.setAttribute('aToColor', new THREE.BufferAttribute(this.toColors, 3));
    this.geometry.setAttribute('aFromActive', new THREE.BufferAttribute(this.fromActive, 1));
    this.geometry.setAttribute('aToActive', new THREE.BufferAttribute(this.toActive, 1));
    this.geometry.setAttribute('aGridUv', new THREE.BufferAttribute(this.gridUvs, 2));
    this.geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));

    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
        uLaunchProgress: { value: 0 },
        uMorphProgress: { value: 1 },
        uVideoBlend: { value: 0 },
        uGlobalAlpha: { value: 0 },
        uClipFade: { value: 1 },
        uVideoTex: { value: this.fallbackTexture },
        uVideoAspect: { value: 9 / 16 },
        uMatrixAspect: { value: 9 / 16 },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aStartPos;
        attribute vec3 aFromPos;
        attribute vec3 aToPos;
        attribute vec3 aFromColor;
        attribute vec3 aToColor;
        attribute float aFromActive;
        attribute float aToActive;
        attribute vec2 aGridUv;
        attribute vec3 aSeed;

        uniform float uTime;
        uniform float uPixelRatio;
        uniform float uLaunchProgress;
        uniform float uMorphProgress;
        uniform float uVideoBlend;
        uniform float uGlobalAlpha;
        uniform float uClipFade;
        uniform sampler2D uVideoTex;
        uniform float uVideoAspect;
        uniform float uMatrixAspect;

        varying vec3 vColor;
        varying float vAlpha;

        float easeInOutCubic(float t) {
          return t < 0.5 ? 4.0 * t * t * t : 1.0 - pow(-2.0 * t + 2.0, 3.0) / 2.0;
        }

        void main() {
          float stagger = aSeed.y * 0.28;
          float localMorph = clamp((uMorphProgress - stagger) / (1.0 - 0.28), 0.0, 1.0);
          float mEase = easeInOutCubic(localMorph);

          vec3 formedPos = mix(aFromPos, aToPos, mEase);
          float arc = sin(mEase * 3.14159265);
          formedPos.z += arc * (aSeed.z * 7.5 + 3.2);
          formedPos.y += arc * (abs(aSeed.z) * 2.8);
          formedPos.x += arc * sin(aSeed.x) * 3.4;

          float launchDelay = (aGridUv.y * 0.28 + aSeed.y * 0.22);
          float localLaunch = clamp((uLaunchProgress - launchDelay) / 0.5, 0.0, 1.0);
          float lEase = easeInOutCubic(localLaunch);

          vec3 pos = mix(aStartPos, formedPos, lEase);
          float launchArc = sin(lEase * 3.14159265);
          pos.x += launchArc * aSeed.z * 6.5;
          pos.z += launchArc * (4.0 + aSeed.y * 5.0);

          // Realistic quadcopter hover micro-sway in 3D wind
          float hoverAmp = mix(0.22, 0.11, uVideoBlend);
          pos.x += sin(uTime * 1.45 + aSeed.x) * hoverAmp;
          pos.y += cos(uTime * 1.85 + aSeed.x * 1.3) * hoverAmp * 0.85;
          pos.z += sin(uTime * 1.12 + aSeed.x * 0.7) * hoverAmp * 0.9;

          // Aspect-ratio-preserving video sampling (never stretches portrait or landscape faces)
          vec2 fitUv = aGridUv;
          float insideFrame = 1.0;
          if (uVideoAspect < uMatrixAspect - 0.02) {
            float scaleX = uVideoAspect / uMatrixAspect;
            fitUv.x = (aGridUv.x - 0.5) / scaleX + 0.5;
            insideFrame = step(0.0, fitUv.x) * step(fitUv.x, 1.0);
          } else if (uVideoAspect > uMatrixAspect + 0.02) {
            float scaleY = uMatrixAspect / uVideoAspect;
            fitUv.y = (aGridUv.y - 0.5) / scaleY + 0.5;
            insideFrame = step(0.0, fitUv.y) * step(fitUv.y, 1.0);
          }

          vec3 vidSample = texture2D(uVideoTex, clamp(fitUv, 0.0, 1.0)).rgb;
          vec3 vidLed = pow(max(vidSample, vec3(0.0)), vec3(0.84)) * 1.24 + vec3(0.032, 0.030, 0.038);
          float vidLuma = dot(vidLed, vec3(0.299, 0.587, 0.114));

          vec3 outerTint = vec3(0.95, 0.82, 0.58);
          vec3 videoColor = mix(outerTint * 0.4, vidLed, insideFrame) * uClipFade;
          float videoAlpha = mix(0.08, clamp(0.34 + vidLuma * 0.86, 0.28, 1.0), insideFrame) * uClipFade;

          vec3 textCol = mix(aFromColor, aToColor, mEase);
          float textAct = mix(aFromActive, aToActive, mEase);

          vec3 navCol = vec3(1.0, 0.86, 0.56);
          vec3 formedCol = mix(textCol, videoColor, uVideoBlend);
          float formedAlpha = mix(textAct, videoAlpha, uVideoBlend);

          vColor = mix(navCol, formedCol, smoothstep(0.65, 0.98, lEase));

          float ledBreath = 0.93 + 0.07 * sin(uTime * 3.4 + aSeed.x * 4.0);
          float riseFade = smoothstep(0.0, 0.16, localLaunch);
          vAlpha = mix(0.55, formedAlpha, smoothstep(0.55, 0.96, lEase)) * riseFade * uGlobalAlpha * ledBreath;

          vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
          gl_Position = projectionMatrix * mvPos;

          float baseSize = mix(2.75, 2.15, uVideoBlend);
          float activeBoost = mix(0.75, 1.16, clamp(formedAlpha, 0.0, 1.0));
          gl_PointSize = clamp(baseSize * activeBoost * uPixelRatio * (115.0 / max(-mvPos.z, 1.0)), 1.5, 14.5);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;

        void main() {
          if (vAlpha <= 0.005) discard;
          vec2 uv = gl_PointCoord - vec2(0.5);
          float d = length(uv);
          if (d > 0.5) discard;

          float core = exp(-d * d * 42.0);
          float halo = exp(-d * d * 9.8) * 0.50;
          vec3 col = mix(vColor, vec3(1.0), core * 0.38);
          float alpha = clamp((core + halo) * vAlpha, 0.0, 1.0);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);

    // Hybrid atmospheric sky-haze projection mesh (dynamically adapts to portrait or landscape!)
    this.hazeMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: {
        uVideoTex: { value: this.fallbackTexture },
        uOpacity: { value: 0 },
        uVideoAspect: { value: 9 / 16 },
        uMatrixAspect: { value: 9 / 16 },
        uGridDim: { value: new THREE.Vector2(60, 90) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uVideoTex;
        uniform float uOpacity;
        uniform float uVideoAspect;
        uniform float uMatrixAspect;
        uniform vec2 uGridDim;
        varying vec2 vUv;

        void main() {
          if (uOpacity <= 0.004) discard;

          vec2 fitUv = vUv;
          if (uVideoAspect < uMatrixAspect - 0.02) {
            float scaleX = uVideoAspect / uMatrixAspect;
            fitUv.x = (vUv.x - 0.5) / scaleX + 0.5;
          } else if (uVideoAspect > uMatrixAspect + 0.02) {
            float scaleY = uMatrixAspect / uVideoAspect;
            fitUv.y = (vUv.y - 0.5) / scaleY + 0.5;
          }
          if (fitUv.x < 0.0 || fitUv.x > 1.0 || fitUv.y < 0.0 || fitUv.y > 1.0) discard;

          float edgeX = smoothstep(0.0, 0.08, fitUv.x) * smoothstep(1.0, 0.92, fitUv.x);
          float edgeY = smoothstep(0.0, 0.07, fitUv.y) * smoothstep(1.0, 0.93, fitUv.y);
          float feather = edgeX * edgeY;

          vec2 cell = fract(vUv * uGridDim) - 0.5;
          float gridDot = 0.78 + 0.22 * exp(-dot(cell, cell) * 10.0);

          vec3 col = texture2D(uVideoTex, fitUv).rgb * gridDot;
          float luma = dot(col, vec3(0.299, 0.587, 0.114));
          float alpha = feather * uOpacity * smoothstep(0.02, 0.16, luma + 0.14);

          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    this.hazeMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 28, 28), this.hazeMaterial);
    this.hazeMesh.position.copy(this.stageCenter);
    this.hazeMesh.renderOrder = 3;
    scene.add(this.hazeMesh);

    // Initialize portrait 9:16 layout by default (matches countdown-web.mp4!)
    this.applyGridLayout(9 / 16);

    this.buildTypographyFormations();
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        this.buildTypographyFormations();
      });
    }

    // Load configured video playlist directly (no noisy failing HEAD probes)
    if (SHOW_CONFIG.videoPlaylist.length > 0) {
      this.attachVideoSources(SHOW_CONFIG.videoPlaylist);
    }

    window.addEventListener('resize', this.handleResize);
  }

  /**
   * Adapts all 5,400 drones into either a razor-sharp 60x90 portrait aerial matrix (9:16)
   * OR a 90x60 landscape aerial matrix (16:9) depending on the loaded video's real aspect ratio!
   */
  private applyGridLayout(aspect: number): void {
    this.videoAspect = THREE.MathUtils.clamp(aspect, 0.45, 2.4);
    const isPortrait = this.videoAspect < 0.85;

    if (isPortrait) {
      this.matrixCols = 60;
      this.matrixRows = 90;
      this.matrixHeight = 43.2;
      this.matrixWidth = this.matrixHeight * this.videoAspect;
    } else {
      this.matrixCols = 90;
      this.matrixRows = 60;
      this.matrixWidth = 64.0;
      this.matrixHeight = this.matrixWidth / this.videoAspect;
    }

    const matrixAspect = this.matrixWidth / this.matrixHeight;
    let idx = 0;
    for (let row = 0; row < this.matrixRows; row++) {
      for (let col = 0; col < this.matrixCols; col++) {
        const u = (col + 0.5) / this.matrixCols;
        const v = (row + 0.5) / this.matrixRows;
        const nx = u - 0.5;
        const ny = v - 0.5;

        const gx = this.stageCenter.x + nx * this.matrixWidth;
        const gy = this.stageCenter.y + ny * this.matrixHeight;
        const gz = this.stageCenter.z - nx * nx * (isPortrait ? 3.2 : 6.5);

        const i3 = idx * 3;
        this.gridPositions[i3] = gx;
        this.gridPositions[i3 + 1] = gy;
        this.gridPositions[i3 + 2] = gz;

        this.gridUvs[idx * 2] = u;
        this.gridUvs[idx * 2 + 1] = v;
        idx++;
      }
    }

    (this.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aGridUv as THREE.BufferAttribute).needsUpdate = true;

    if (this.mode !== 'morph_to_text' && this.mode !== 'text_hold') {
      this.fromPositions.set(this.gridPositions);
      this.toPositions.set(this.gridPositions);
      (this.geometry.attributes.aFromPos as THREE.BufferAttribute).needsUpdate = true;
      (this.geometry.attributes.aToPos as THREE.BufferAttribute).needsUpdate = true;
    }

    // Rebuild coplanar curved haze mesh to exact fitted dimensions
    const newGeom = new THREE.PlaneGeometry(this.matrixWidth, this.matrixHeight, 28, 28);
    const posAttr = newGeom.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
      const px = posAttr.getX(i);
      const nx = px / Math.max(this.matrixWidth, 0.01);
      posAttr.setZ(i, -nx * nx * (isPortrait ? 3.2 : 6.5) - 0.35);
    }
    posAttr.needsUpdate = true;
    this.hazeMesh.geometry.dispose();
    this.hazeMesh.geometry = newGeom;

    this.material.uniforms.uVideoAspect.value = this.videoAspect;
    this.material.uniforms.uMatrixAspect.value = matrixAspect;
    this.hazeMaterial.uniforms.uVideoAspect.value = this.videoAspect;
    this.hazeMaterial.uniforms.uMatrixAspect.value = matrixAspect;
    this.hazeMaterial.uniforms.uGridDim.value.set(this.matrixCols, this.matrixRows);
  }

  public isPortraitVideo(): boolean {
    return this.videoAspect < 0.85;
  }

  private buildTypographyFormations(): void {
    this.formations.length = 0;
    for (const f of SHOW_CONFIG.droneTextFormations) {
      this.formations.push(sampleDroneTypography(f, DRONE_COUNT));
    }
  }

  public loadLocalFiles(files: File[]): void {
    if (files.length === 0) return;
    const urls = files.map((f) => URL.createObjectURL(f));
    this.attachVideoSources(urls);
    if (this.mode === 'video' || this.mode === 'launching') {
      this.startVideoPlayback(0);
    }
  }

  private attachVideoSources(urls: string[]): void {
    this.cleanupVideos();

    let failedCount = 0;
    this.videoEls = urls.map((url, idx) => {
      const vid = document.createElement('video');
      vid.src = url;
      vid.crossOrigin = 'anonymous';
      vid.playsInline = true;
      vid.preload = 'auto';
      vid.muted = this.muted || SHOW_CONFIG.muteVideoAudio;
      vid.loop = false;

      vid.addEventListener('loadedmetadata', () => {
        this.usingRealVideos = true;
        if (idx === this.currentClipIdx && vid.videoWidth > 0 && vid.videoHeight > 0) {
          this.applyGridLayout(vid.videoWidth / vid.videoHeight);
          this.setActiveTexture(this.videoTextures[idx]);
          this.callbacks.onClipChanged?.(idx, this.videoEls.length, false);
        }
      });

      vid.addEventListener('error', () => {
        failedCount++;
        if (failedCount >= urls.length) {
          this.usingRealVideos = false;
          this.applyGridLayout(16 / 9);
          this.setActiveTexture(this.fallbackTexture);
          this.callbacks.onClipChanged?.(0, 2, true);
        }
      });

      vid.addEventListener('ended', () => {
        this.handleClipEnded(idx);
      });

      vid.load();
      return vid;
    });

    this.videoTextures = this.videoEls.map((vid) => {
      const tex = new THREE.VideoTexture(vid);
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    });

    this.currentClipIdx = 0;
    this.setActiveTexture(this.videoTextures[0]);
  }

  private handleClipEnded(endedIdx: number): void {
    if (this.mode !== 'video') return;
    if (endedIdx !== this.currentClipIdx) return;

    const nextIdx = endedIdx + 1;
    if (nextIdx < this.videoEls.length) {
      this.currentClipIdx = nextIdx;
      this.clipCrossfade = 0.08;
      const nextVid = this.videoEls[nextIdx];
      nextVid.currentTime = 0;
      nextVid.muted = this.muted || SHOW_CONFIG.muteVideoAudio;
      if (nextVid.videoWidth > 0 && nextVid.videoHeight > 0) {
        this.applyGridLayout(nextVid.videoWidth / nextVid.videoHeight);
      }
      this.setActiveTexture(this.videoTextures[nextIdx]);
      nextVid.play().catch(() => {
        nextVid.muted = true;
        nextVid.play().catch(() => undefined);
      });
      this.callbacks.onClipChanged?.(nextIdx, this.videoEls.length, false);
    } else if (!this.playlistEndedNotified) {
      this.playlistEndedNotified = true;
      this.callbacks.onPlaylistEnded?.();
    }
  }

  private setActiveTexture(tex: THREE.Texture): void {
    this.material.uniforms.uVideoTex.value = tex;
    this.hazeMaterial.uniforms.uVideoTex.value = tex;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    for (const v of this.videoEls) {
      v.muted = muted || SHOW_CONFIG.muteVideoAudio;
    }
  }

  public setClarity(val: number): void {
    this.clarity = THREE.MathUtils.clamp(val, 0, 0.85);
  }

  public getMode(): DroneMode {
    return this.mode;
  }

  public isUsingRealVideos(): boolean {
    return this.usingRealVideos;
  }

  public resetHidden(): void {
    this.mode = 'hidden';
    this.launchProgress = 0;
    this.videoBlend = 0;
    this.globalAlpha = 0;
    this.playlistEndedNotified = false;
    this.pauseAllVideos();
    this.snapFormationToGrid();
  }

  public beginLaunch(): void {
    this.mode = 'launching';
    this.launchProgress = 0;
    this.videoBlend = 1.0;
    this.playlistEndedNotified = false;

    if (this.usingRealVideos && this.videoEls[0]) {
      this.currentClipIdx = 0;
      const v = this.videoEls[0];
      if (v.videoWidth > 0 && v.videoHeight > 0) {
        this.applyGridLayout(v.videoWidth / v.videoHeight);
      }
      this.setActiveTexture(this.videoTextures[0]);
      try {
        v.currentTime = 0;
      } catch {
        // Ignore before seekable
      }
    } else {
      this.applyGridLayout(16 / 9);
      this.fallbackVideo.reset();
      this.fallbackVideo.update(0.016);
      this.fallbackTexture.needsUpdate = true;
      this.setActiveTexture(this.fallbackTexture);
    }
    this.snapFormationToGrid();
  }

  public startVideoPlayback(offsetSeconds = 0): void {
    this.mode = 'video';
    this.launchProgress = 1.0;
    this.videoBlend = 1.0;
    this.globalAlpha = 1.0;
    this.clipCrossfade = 1.0;
    this.playlistEndedNotified = false;

    if (this.usingRealVideos && this.videoEls.length > 0) {
      this.pauseAllVideos();
      let rem = Math.max(0, offsetSeconds);
      let targetIdx = 0;
      for (let i = 0; i < this.videoEls.length; i++) {
        const dur =
          Number.isFinite(this.videoEls[i].duration) && this.videoEls[i].duration > 0
            ? this.videoEls[i].duration
            : 46.8;
        if (rem < dur || i === this.videoEls.length - 1) {
          targetIdx = i;
          break;
        }
        rem -= dur;
      }

      this.currentClipIdx = targetIdx;
      const vid = this.videoEls[targetIdx];
      if (vid.videoWidth > 0 && vid.videoHeight > 0) {
        this.applyGridLayout(vid.videoWidth / vid.videoHeight);
      }
      this.snapFormationToGrid();
      this.setActiveTexture(this.videoTextures[targetIdx]);
      vid.muted = this.muted || SHOW_CONFIG.muteVideoAudio;
      try {
        vid.currentTime = Math.min(rem, Math.max(0, (vid.duration || 999) - 0.5));
      } catch {
        // Ignore seek error before metadata ready
      }
      vid.play().catch(() => {
        vid.muted = true;
        vid.play().catch(() => undefined);
      });
      this.callbacks.onClipChanged?.(targetIdx, this.videoEls.length, false);
    } else {
      this.applyGridLayout(16 / 9);
      this.snapFormationToGrid();
      this.fallbackVideo.seekTo(offsetSeconds);
      this.setActiveTexture(this.fallbackTexture);
      this.callbacks.onClipChanged?.(this.fallbackVideo.getCurrentClipIndex(), 2, true);
    }
  }

  public beginTypographySequence(instantTakeoff = false): void {
    this.pauseAllVideos();
    if (this.formations.length === 0) {
      this.buildTypographyFormations();
    }

    if (instantTakeoff) {
      this.launchProgress = 1.0;
      this.globalAlpha = 1.0;
      this.snapFormationToGrid();
    }

    this.mode = 'morph_to_text';
    this.currentFormationIdx = 0;
    this.formationHoldTimer = 0;
    this.triggerMorphToFormation(0, true);
  }

  private snapFormationToGrid(): void {
    this.fromPositions.set(this.gridPositions);
    this.toPositions.set(this.gridPositions);
    this.fromActive.fill(1.0);
    this.toActive.fill(1.0);
    this.morphProgress = 1.0;
    this.isMorphingText = false;
    this.markFormationBuffersDirty();
  }

  private triggerMorphToFormation(index: number, fromVideoGrid: boolean): void {
    const target = this.formations[index % this.formations.length];
    if (!target) return;

    if (fromVideoGrid) {
      this.fromPositions.set(this.gridPositions);
      this.fromActive.fill(1.0);
      for (let i = 0; i < DRONE_COUNT; i++) {
        const i3 = i * 3;
        this.fromColors[i3] = 1.0;
        this.fromColors[i3 + 1] = 0.90;
        this.fromColors[i3 + 2] = 0.72;
      }
    } else {
      this.fromPositions.set(this.toPositions);
      this.fromColors.set(this.toColors);
      this.fromActive.set(this.toActive);
    }

    this.toPositions.set(target.positions);
    this.toColors.set(target.colors);
    this.toActive.set(target.active);
    this.morphProgress = 0.0;
    this.isMorphingText = true;
    this.markFormationBuffersDirty();
  }

  private markFormationBuffersDirty(): void {
    (this.geometry.attributes.aFromPos as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aToPos as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aFromColor as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aToColor as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aFromActive as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aToActive as THREE.BufferAttribute).needsUpdate = true;
  }

  public update(dt: number, elapsed: number): void {
    const safeDt = Math.min(dt, 0.05);

    if (this.mode === 'hidden') {
      this.globalAlpha = THREE.MathUtils.lerp(this.globalAlpha, 0, safeDt * 4);
    } else if (this.mode === 'launching') {
      this.globalAlpha = 1.0;
      this.launchProgress = Math.min(1.0, this.launchProgress + safeDt / SHOW_CONFIG.droneLaunchDuration);
      if (!this.usingRealVideos) {
        this.fallbackVideo.update(safeDt * 0.25);
        this.fallbackTexture.needsUpdate = true;
      }
    } else if (this.mode === 'video') {
      this.globalAlpha = 1.0;
      this.launchProgress = 1.0;
      this.videoBlend = THREE.MathUtils.lerp(this.videoBlend, 1.0, safeDt * 3.5);
      this.clipCrossfade = Math.min(1.0, this.clipCrossfade + safeDt * 1.15);

      if (!this.usingRealVideos) {
        const prevClip = this.fallbackVideo.getCurrentClipIndex();
        const done = this.fallbackVideo.update(safeDt);
        this.fallbackTexture.needsUpdate = true;
        const nextClip = this.fallbackVideo.getCurrentClipIndex();
        if (nextClip !== prevClip) {
          this.callbacks.onClipChanged?.(nextClip, 2, true);
        }
        if (done && !this.playlistEndedNotified) {
          this.playlistEndedNotified = true;
          this.callbacks.onPlaylistEnded?.();
        }
      }
    } else if (this.mode === 'morph_to_text' || this.mode === 'text_hold') {
      this.globalAlpha = 1.0;
      this.launchProgress = 1.0;
      this.videoBlend = Math.max(0, this.videoBlend - safeDt * 0.85);

      if (this.isMorphingText) {
        this.morphProgress = Math.min(1.0, this.morphProgress + safeDt / 4.0);
        if (this.morphProgress >= 1.0) {
          this.isMorphingText = false;
          this.mode = 'text_hold';
          this.formationHoldTimer = 0;
          this.callbacks.onFormationLocked?.(this.currentFormationIdx);
        }
      } else {
        const cfg = SHOW_CONFIG.droneTextFormations[this.currentFormationIdx];
        this.formationHoldTimer += safeDt;
        if (
          cfg &&
          this.currentFormationIdx < SHOW_CONFIG.droneTextFormations.length - 1 &&
          this.formationHoldTimer >= cfg.holdSeconds
        ) {
          this.currentFormationIdx++;
          this.triggerMorphToFormation(this.currentFormationIdx, false);
        }
      }
    }

    this.material.uniforms.uTime.value = elapsed;
    this.material.uniforms.uLaunchProgress.value = this.launchProgress;
    this.material.uniforms.uMorphProgress.value = this.morphProgress;
    this.material.uniforms.uVideoBlend.value = this.videoBlend;
    this.material.uniforms.uGlobalAlpha.value = this.globalAlpha;
    this.material.uniforms.uClipFade.value = this.clipCrossfade;

    const hazeTarget =
      this.mode === 'video'
        ? this.clarity * this.clipCrossfade * this.videoBlend
        : this.mode === 'launching'
          ? this.clarity * Math.max(0, (this.launchProgress - 0.72) / 0.28)
          : 0;
    const curHaze = this.hazeMaterial.uniforms.uOpacity.value as number;
    this.hazeMaterial.uniforms.uOpacity.value = THREE.MathUtils.lerp(curHaze, hazeTarget, 1 - Math.exp(-safeDt * 4.5));
  }

  private pauseAllVideos(): void {
    for (const v of this.videoEls) {
      v.pause();
    }
  }

  private cleanupVideos(): void {
    this.pauseAllVideos();
    for (const tex of this.videoTextures) {
      tex.dispose();
    }
    this.videoTextures = [];
    this.videoEls = [];
  }

  private handleResize = (): void => {
    this.material.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio, 2);
  };

  public dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    this.cleanupVideos();
    this.fallbackTexture.dispose();
    this.geometry.dispose();
    this.material.dispose();
    this.hazeMesh.geometry.dispose();
    this.hazeMaterial.dispose();
  }
}
