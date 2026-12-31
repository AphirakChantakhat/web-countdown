import * as THREE from 'three';

export interface SkyFlash {
  position: THREE.Vector3;
  color: THREE.Color;
  intensity: number;
}

const MAX_FLASHES = 4;

export class WaterfrontScene {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;

  private readonly reflectionCamera: THREE.PerspectiveCamera;
  private readonly reflectionRT: THREE.WebGLRenderTarget;
  private readonly waterMesh: THREE.Mesh;
  private readonly waterMaterial: THREE.ShaderMaterial;
  private readonly skyMaterial: THREE.ShaderMaterial;
  private readonly starMaterial: THREE.ShaderMaterial;
  private readonly skylineLightsMaterial: THREE.ShaderMaterial;

  private readonly flashes: SkyFlash[] = [];
  private readonly flashPosUniform: THREE.Vector3[] = [];
  private readonly flashColorUniform: THREE.Vector3[] = [];
  private readonly flashIntensityUniform: number[] = [];

  private baseCameraPos = new THREE.Vector3(0, 14.5, 92);
  private baseCameraTarget = new THREE.Vector3(0, 23.5, 0);
  private cameraShake = 0;

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    const isMobile = window.innerWidth < 768;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, isMobile ? 1.5 : 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x02040a);

    const aspect = window.innerWidth / Math.max(window.innerHeight, 1);
    this.camera = new THREE.PerspectiveCamera(48, aspect, 0.5, 900);
    this.reflectionCamera = new THREE.PerspectiveCamera(48, aspect, 0.5, 900);
    this.updateCameraFraming(aspect);

    const rtScale = isMobile ? 0.42 : 0.55;
    const rtWidth = Math.max(256, Math.floor(window.innerWidth * rtScale));
    const rtHeight = Math.max(256, Math.floor(window.innerHeight * rtScale));
    this.reflectionRT = new THREE.WebGLRenderTarget(rtWidth, rtHeight, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      depthBuffer: true,
    });

    for (let i = 0; i < MAX_FLASHES; i++) {
      this.flashPosUniform.push(new THREE.Vector3(0, 30, 0));
      this.flashColorUniform.push(new THREE.Vector3(1, 0.85, 0.6));
      this.flashIntensityUniform.push(0);
    }

    this.skyMaterial = this.createNightSky();
    this.starMaterial = this.createStarfield();
    this.skylineLightsMaterial = this.createWaterfrontSkyline();
    const { mesh, material } = this.createWaterPlane();
    this.waterMesh = mesh;
    this.waterMaterial = material;

    window.addEventListener('resize', this.handleResize);
  }

  public addSkyFlash(worldPos: THREE.Vector3, color: THREE.Color, intensity: number): void {
    this.flashes.push({
      position: worldPos.clone(),
      color: color.clone(),
      intensity,
    });
    if (this.flashes.length > MAX_FLASHES * 2) {
      this.flashes.shift();
    }
    this.cameraShake = Math.min(0.65, this.cameraShake + intensity * 0.14);
  }

  public update(dt: number, elapsed: number): void {
    // Decay dynamic firework sky flashes
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      this.flashes[i].intensity *= Math.exp(-dt * 3.1);
      if (this.flashes[i].intensity < 0.01) {
        this.flashes.splice(i, 1);
      }
    }

    let totalFlashEnergy = 0;
    for (let i = 0; i < MAX_FLASHES; i++) {
      const f = this.flashes[this.flashes.length - 1 - i];
      if (f) {
        this.flashPosUniform[i].copy(f.position);
        this.flashColorUniform[i].set(f.color.r, f.color.g, f.color.b);
        this.flashIntensityUniform[i] = f.intensity;
        totalFlashEnergy += f.intensity;
      } else {
        this.flashIntensityUniform[i] = 0;
      }
    }

    // Subtle handheld concert-breeze camera drift + bass boom micro-shake
    this.cameraShake = Math.max(0, this.cameraShake - dt * 1.4);
    const swayX = Math.sin(elapsed * 0.17) * 0.55;
    const swayY = Math.cos(elapsed * 0.23) * 0.28;
    const shakeX = (Math.sin(elapsed * 43.0) * 0.5 + Math.cos(elapsed * 29.0) * 0.5) * this.cameraShake * 0.35;
    const shakeY = (Math.cos(elapsed * 37.0) * 0.5 + Math.sin(elapsed * 53.0) * 0.5) * this.cameraShake * 0.25;

    this.camera.position.set(
      this.baseCameraPos.x + swayX + shakeX,
      this.baseCameraPos.y + swayY + shakeY,
      this.baseCameraPos.z
    );
    this.camera.lookAt(this.baseCameraTarget);

    this.skyMaterial.uniforms.uTime.value = elapsed;
    this.skyMaterial.uniforms.uFlashIntensities.value = this.flashIntensityUniform;
    this.starMaterial.uniforms.uTime.value = elapsed;
    this.skylineLightsMaterial.uniforms.uTime.value = elapsed;
    this.waterMaterial.uniforms.uTime.value = elapsed;
    this.waterMaterial.uniforms.uFlashEnergy.value = Math.min(1.6, totalFlashEnergy);
  }

  public render(): void {
    // Pass 1: Mirror camera across y = 0 for real-time water reflections
    this.reflectionCamera.fov = this.camera.fov;
    this.reflectionCamera.aspect = this.camera.aspect;
    this.reflectionCamera.updateProjectionMatrix();
    this.reflectionCamera.position.set(
      this.camera.position.x,
      -this.camera.position.y,
      this.camera.position.z
    );
    this.reflectionCamera.up.set(0, 1, 0);
    this.reflectionCamera.lookAt(
      this.baseCameraTarget.x,
      -this.baseCameraTarget.y,
      this.baseCameraTarget.z
    );
    this.reflectionCamera.updateMatrixWorld();

    this.waterMesh.visible = false;
    this.renderer.setRenderTarget(this.reflectionRT);
    this.renderer.clear();
    this.renderer.render(this.scene, this.reflectionCamera);

    // Pass 2: Main viewport render with reflective water enabled
    this.waterMesh.visible = true;
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.scene, this.camera);
  }

  private createNightSky(): THREE.ShaderMaterial {
    const geom = new THREE.PlaneGeometry(560, 260);
    const mat = new THREE.ShaderMaterial({
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uFlashPositions: { value: this.flashPosUniform },
        uFlashColors: { value: this.flashColorUniform },
        uFlashIntensities: { value: this.flashIntensityUniform },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uFlashPositions[4];
        uniform vec3 uFlashColors[4];
        uniform float uFlashIntensities[4];

        varying vec2 vUv;
        varying vec3 vWorldPos;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }

        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 4; i++) {
            v += a * noise(p);
            p *= 2.05;
            a *= 0.5;
          }
          return v;
        }

        void main() {
          float h = clamp(vUv.y, 0.0, 1.0);

          // Deep riverside night sky gradient
          vec3 zenith = vec3(0.008, 0.015, 0.038);
          vec3 midSky = vec3(0.020, 0.038, 0.082);
          vec3 horizon = vec3(0.065, 0.085, 0.145);
          vec3 warmGlow = vec3(0.16, 0.11, 0.07);

          vec3 col = mix(horizon, midSky, smoothstep(0.0, 0.36, h));
          col = mix(col, zenith, smoothstep(0.28, 0.92, h));

          // Subtle city horizon light pollution near y = 0
          float cityBand = exp(-h * 9.5) * (0.65 + 0.35 * exp(-pow((vUv.x - 0.5) * 2.2, 2.0)));
          col += warmGlow * cityBand * 0.55;

          // Atmospheric drifting night clouds & light-catching haze
          vec2 cloudUv = vec2(vUv.x * 4.2 + uTime * 0.0045, vUv.y * 2.8);
          float c1 = fbm(cloudUv);
          float c2 = fbm(cloudUv * 1.9 - vec2(uTime * 0.003, 0.0));
          float cloudMask = smoothstep(0.38, 0.82, c1 * 0.65 + c2 * 0.35) * smoothstep(0.02, 0.22, h) * (1.0 - smoothstep(0.65, 0.98, h));
          col += vec3(0.045, 0.06, 0.105) * cloudMask * 0.42;

          // Dynamic illumination from concert firework bursts
          vec2 skyXY = vWorldPos.xy * 0.55;
          for (int i = 0; i < 4; i++) {
            float inten = uFlashIntensities[i];
            if (inten > 0.005) {
              vec2 fp = uFlashPositions[i].xy;
              float dist = length((skyXY - fp) * vec2(0.75, 1.0));
              float glow = exp(-dist * 0.032) * inten;
              float cloudBoost = 1.0 + cloudMask * 1.45;
              col += uFlashColors[i] * glow * 0.28 * cloudBoost;
            }
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    const sky = new THREE.Mesh(geom, mat);
    sky.position.set(0, 118, -195);
    this.scene.add(sky);
    return mat;
  }

  private createStarfield(): THREE.ShaderMaterial {
    const count = 1600;
    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);
    const tints = new Float32Array(count * 3);

    let seed = 25702027;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < count; i++) {
      const x = (rand() - 0.5) * 420;
      const y = 8 + Math.pow(rand(), 0.72) * 165;
      const z = -182 + rand() * 14;
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;

      sizes[i] = 0.8 + Math.pow(rand(), 3.2) * 2.8;
      phases[i] = rand() * Math.PI * 2;

      const temp = rand();
      if (temp < 0.25) {
        tints[i * 3] = 0.78;
        tints[i * 3 + 1] = 0.88;
        tints[i * 3 + 2] = 1.0;
      } else if (temp < 0.8) {
        tints[i * 3] = 0.96;
        tints[i * 3 + 1] = 0.97;
        tints[i * 3 + 2] = 1.0;
      } else {
        tints[i * 3] = 1.0;
        tints[i * 3 + 1] = 0.90;
        tints[i * 3 + 2] = 0.76;
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geom.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geom.setAttribute('aTint', new THREE.BufferAttribute(tints, 3));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
      },
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aPhase;
        attribute vec3 aTint;
        uniform float uTime;
        uniform float uPixelRatio;
        varying vec3 vTint;
        varying float vAlpha;

        void main() {
          vTint = aTint;
          float twinkle = 0.62 + 0.38 * sin(uTime * (0.9 + fract(aPhase) * 1.6) + aPhase * 6.2831);
          float horizonFade = smoothstep(8.0, 34.0, position.y);
          vAlpha = twinkle * horizonFade * 0.85;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPos;
          gl_PointSize = aSize * uPixelRatio * (180.0 / max(-mvPos.z, 1.0));
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vTint;
        varying float vAlpha;

        void main() {
          float d = length(gl_PointCoord - vec2(0.5));
          if (d > 0.5) discard;
          float core = exp(-d * d * 22.0);
          gl_FragColor = vec4(vTint, core * vAlpha);
        }
      `,
    });

    const stars = new THREE.Points(geom, mat);
    this.scene.add(stars);
    return mat;
  }

  private createWaterfrontSkyline(): THREE.ShaderMaterial {
    const group = new THREE.Group();
    const silhouetteMat = new THREE.MeshBasicMaterial({ color: 0x050812 });

    let seed = 10928374;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    // Distant modern riverfront city skyline silhouette along z = -62
    const windowPositions: number[] = [];
    const windowColors: number[] = [];
    const windowPhases: number[] = [];

    for (let x = -155; x <= 155; ) {
      const centerWeight = Math.exp(-Math.pow(x / 72, 2));
      const width = 2.4 + rand() * 5.2;
      const height = 1.8 + rand() * (4.5 + centerWeight * 12.5);
      const depthZ = -62 - rand() * 12;

      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), silhouetteMat);
      mesh.position.set(x + width * 0.5, height * 0.5 - 0.1, depthZ);
      group.add(mesh);

      // Subtle architectural warm window lights
      const cols = Math.max(1, Math.floor(width / 0.85));
      const rows = Math.max(1, Math.floor(height / 1.05));
      for (let r = 1; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (rand() < 0.24) {
            const wx = x + 0.45 + c * ((width - 0.8) / Math.max(cols - 1, 1));
            const wy = r * (height / rows);
            windowPositions.push(wx, wy, depthZ + 0.3);
            const warm = rand();
            if (warm < 0.65) {
              windowColors.push(1.0, 0.84, 0.58);
            } else if (warm < 0.9) {
              windowColors.push(0.82, 0.90, 1.0);
            } else {
              windowColors.push(1.0, 0.65, 0.42);
            }
            windowPhases.push(rand() * 6.28);
          }
        }
      }

      // Occasional rooftop red aviation marker on taller towers
      if (height > 11.5) {
        windowPositions.push(x + width * 0.5, height + 0.35, depthZ + 0.35);
        windowColors.push(1.0, 0.18, 0.18);
        windowPhases.push(-1.0); // negative signals beacon blink
      }

      x += width + rand() * 1.1;
    }

    // Elegant distant waterfront cable-stayed bridge silhouette on the right
    const pylonX = 52;
    const pylon = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 19), silhouetteMat);
    pylon.position.set(pylonX, 9.5, -56);
    group.add(pylon);

    const deck = new THREE.Mesh(new THREE.PlaneGeometry(46, 0.55), silhouetteMat);
    deck.position.set(pylonX, 3.2, -55.8);
    group.add(deck);

    // Bridge warm golden lights along the deck & cables
    for (let i = -22; i <= 22; i += 2.2) {
      windowPositions.push(pylonX + i, 3.55, -55.5);
      windowColors.push(1.0, 0.82, 0.48);
      windowPhases.push(i * 0.2);
    }

    // 7 floating firework launch barges along the mid-river
    const bargeXs = [-56, -38, -19, 0, 19, 38, 56];
    for (const bx of bargeXs) {
      const barge = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 0.42), silhouetteMat);
      barge.position.set(bx, 0.2, -20);
      group.add(barge);

      windowPositions.push(bx - 1.8, 0.45, -19.8, bx + 1.8, 0.45, -19.8);
      windowColors.push(1.0, 0.72, 0.35, 1.0, 0.72, 0.35);
      windowPhases.push(0.5, 1.7);
    }

    const lightsGeom = new THREE.BufferGeometry();
    lightsGeom.setAttribute('position', new THREE.Float32BufferAttribute(windowPositions, 3));
    lightsGeom.setAttribute('aColor', new THREE.Float32BufferAttribute(windowColors, 3));
    lightsGeom.setAttribute('aPhase', new THREE.Float32BufferAttribute(windowPhases, 1));

    const lightsMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aPhase;
        uniform float uTime;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vAlpha;

        void main() {
          vColor = aColor;
          if (aPhase < 0.0) {
            vAlpha = 0.25 + 0.75 * smoothstep(-0.2, 0.8, sin(uTime * 2.4));
          } else {
            vAlpha = 0.55 + 0.25 * sin(uTime * 0.6 + aPhase);
          }
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPos;
          gl_PointSize = (aPhase < 0.0 ? 3.8 : 2.9) * uPixelRatio * (115.0 / max(-mvPos.z, 1.0));
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - vec2(0.5));
          if (d > 0.5) discard;
          float glow = exp(-d * d * 12.0);
          gl_FragColor = vec4(vColor * 1.35, glow * vAlpha);
        }
      `,
    });

    const cityLights = new THREE.Points(lightsGeom, lightsMat);
    group.add(cityLights);

    this.scene.add(group);
    return lightsMat;
  }

  private createWaterPlane(): { mesh: THREE.Mesh; material: THREE.ShaderMaterial } {
    // Extended foreground water plane so tall portrait phones & tablets never expose a black edge below the river
    const geom = new THREE.PlaneGeometry(920, 620, 1, 1);
    geom.rotateX(-Math.PI / 2);

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uReflectionMap: { value: this.reflectionRT.texture },
        uTime: { value: 0 },
        uFlashEnergy: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec4 vClipPos;
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vClipPos = projectionMatrix * viewMatrix * wp;
          gl_Position = vClipPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uReflectionMap;
        uniform float uTime;
        uniform float uFlashEnergy;
        varying vec4 vClipPos;
        varying vec3 vWorldPos;

        float waveNoise(vec2 p) {
          float w = 0.0;
          w += sin(p.x * 1.7 + p.y * 5.2 + uTime * 1.6) * 0.45;
          w += sin(p.x * -2.3 + p.y * 8.4 - uTime * 2.1) * 0.30;
          w += sin(p.x * 4.1 + p.y * 13.5 + uTime * 2.8) * 0.16;
          w += cos(p.x * -0.9 + p.y * 3.1 + uTime * 1.1) * 0.25;
          return w;
        }

        void main() {
          vec2 ndc = (vClipPos.xy / vClipPos.w) * 0.5 + 0.5;
          // Mirror vertical coordinate for reflection RT rendered with flipped camera
          vec2 reflUv = vec2(ndc.x, 1.0 - ndc.y);

          float distZ = clamp((-vWorldPos.z + 180.0) / 310.0, 0.0, 1.0);
          vec2 rippleCoord = vec2(vWorldPos.x * 0.18, vWorldPos.z * 0.42);
          float w1 = waveNoise(rippleCoord);
          float w2 = waveNoise(rippleCoord * 1.85 + vec2(3.1, -1.7));

          // Water wave distortion stronger horizontally for classic riverside reflection ribbons
          float damp = mix(0.014, 0.0045, distZ);
          vec2 offset = vec2(w1 * damp * 1.65, w2 * damp * 0.72);

          vec2 uvA = clamp(reflUv + offset, vec2(0.002), vec2(0.998));
          vec2 uvB = clamp(reflUv + offset * 0.45 + vec2(0.0, 0.004), vec2(0.002), vec2(0.998));
          vec2 uvC = clamp(reflUv - offset * 0.35 + vec2(0.0, -0.004), vec2(0.002), vec2(0.998));

          vec3 refl = texture2D(uReflectionMap, uvA).rgb * 0.52
                    + texture2D(uReflectionMap, uvB).rgb * 0.28
                    + texture2D(uReflectionMap, uvC).rgb * 0.20;

          // Boost bright specular highlights (fireworks, drones, lanterns) shimmering across wave crests
          float luma = dot(refl, vec3(0.299, 0.587, 0.114));
          float shimmer = smoothstep(0.10, 0.78, luma) * (0.85 + 0.55 * abs(w1));
          refl += refl * shimmer * 0.75;

          vec3 deepWater = vec3(0.012, 0.024, 0.048);
          float fresnel = mix(0.58, 0.92, smoothstep(0.0, 0.85, distZ));
          vec3 col = mix(deepWater, refl * (0.92 + uFlashEnergy * 0.16), fresnel);

          // Soft atmospheric mist right along the far shoreline
          float shorelineMist = smoothstep(0.68, 0.99, distZ);
          col = mix(col, vec3(0.052, 0.064, 0.098), shorelineMist * 0.28);

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(0, 0, 55);
    this.scene.add(mesh);

    return { mesh, material: mat };
  }

  private updateCameraFraming(aspect: number): void {
    this.camera.aspect = aspect;
    // Automatically pull camera back smoothly on narrow/portrait phones so drone text & video never clip
    if (aspect < 1.1) {
      const pull = THREE.MathUtils.clamp(1.22 / Math.max(aspect, 0.48), 1.0, 2.05);
      this.baseCameraPos.set(0, 14.5 + (pull - 1) * 4.0, 92 * pull);
      this.baseCameraTarget.set(0, 24.5, 0);
      this.camera.fov = 50;
    } else {
      this.baseCameraPos.set(0, 14.5, 92);
      this.baseCameraTarget.set(0, 23.5, 0);
      this.camera.fov = 48;
    }
    this.camera.updateProjectionMatrix();
  }

  private handleResize = (): void => {
    const w = window.innerWidth;
    const h = Math.max(window.innerHeight, 1);
    const isMobile = w < 768;
    const pr = Math.min(window.devicePixelRatio, isMobile ? 1.5 : 2);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h);
    this.updateCameraFraming(w / h);

    const rtScale = isMobile ? 0.42 : 0.55;
    this.reflectionRT.setSize(
      Math.max(256, Math.floor(w * rtScale)),
      Math.max(256, Math.floor(h * rtScale))
    );
    this.starMaterial.uniforms.uPixelRatio.value = pr;
    this.skylineLightsMaterial.uniforms.uPixelRatio.value = pr;
  };

  public dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    this.reflectionRT.dispose();
    this.renderer.dispose();
  }
}
