import * as THREE from 'three';
import { SHOW_CONFIG } from '../config/showConfig';

export class SkyLanternsEngine {
  private readonly mesh: THREE.InstancedMesh;
  private readonly material: THREE.ShaderMaterial;

  private currentOpacity: number;
  private targetOpacity: number;
  private currentDroneFocus = 0;
  private targetDroneFocus = 0;
  private userScale = 1.0;

  constructor(scene: THREE.Scene) {
    const count = SHOW_CONFIG.lanterns.count;
    this.currentOpacity = SHOW_CONFIG.lanterns.opacityCountdown;
    this.targetOpacity = SHOW_CONFIG.lanterns.opacityCountdown;

    // Camera-facing quad per lantern rendered via instancing + realistic paper-lantern GLSL shader
    const quad = new THREE.PlaneGeometry(1, 1.38);

    const offsets = new Float32Array(count * 3);
    const scales = new Float32Array(count);
    const speeds = new Float32Array(count);
    const phases = new Float32Array(count);
    const warmth = new Float32Array(count);

    let seed = 77257011;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < count; i++) {
      // Spread lanterns across deep multi-layered night sky
      const depthLayer = Math.pow(rand(), 0.78); // more lanterns in mid/far sky for majestic scale
      const z = THREE.MathUtils.lerp(-18, -142, depthLayer);
      const spreadX = THREE.MathUtils.lerp(135, 310, depthLayer);
      const x = (rand() - 0.5) * spreadX;
      const y = 3.0 + rand() * 112.0;

      offsets[i * 3] = x;
      offsets[i * 3 + 1] = y;
      offsets[i * 3 + 2] = z;

      // Subtle size variation; perspective naturally shrinks far lanterns into warm glowing specks
      scales[i] = 1.35 + rand() * 1.15;
      speeds[i] = 0.48 + rand() * 0.72;
      phases[i] = rand() * Math.PI * 2;
      warmth[i] = rand();
    }

    quad.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offsets, 3));
    quad.setAttribute('aScale', new THREE.InstancedBufferAttribute(scales, 1));
    quad.setAttribute('aSpeed', new THREE.InstancedBufferAttribute(speeds, 1));
    quad.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
    quad.setAttribute('aWarmth', new THREE.InstancedBufferAttribute(warmth, 1));

    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: {
        uTime: { value: 0 },
        uGlobalOpacity: { value: this.currentOpacity },
        uDroneFocus: { value: 0 },
        uCenterClearing: { value: SHOW_CONFIG.lanterns.centerClearingFactor },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aOffset;
        attribute float aScale;
        attribute float aSpeed;
        attribute float aPhase;
        attribute float aWarmth;

        uniform float uTime;
        uniform float uDroneFocus;
        uniform float uCenterClearing;

        varying vec2 vUv;
        varying float vPhase;
        varying float vWarmth;
        varying float vDepthFade;
        varying float vSpatialMask;

        void main() {
          vUv = uv;
          vPhase = aPhase;
          vWarmth = aWarmth;

          // Continuous slow upward buoyancy + gentle high-altitude night breeze drift
          float riseSpan = 114.0;
          float y = mod(aOffset.y + uTime * aSpeed, riseSpan) + 2.5;
          float windX = sin(uTime * 0.28 + aPhase + y * 0.035) * 2.4 + uTime * 0.14;
          float wrapX = mod(aOffset.x + windX + 165.0, 330.0) - 165.0;
          float z = aOffset.z + cos(uTime * 0.21 + aPhase) * 1.4;

          vec3 center = vec3(wrapX, y, z);

          // Gentle lantern sway tilt in the breeze
          float tilt = sin(uTime * 0.85 + aPhase * 2.0) * 0.09;
          float ct = cos(tilt);
          float st = sin(tilt);
          vec2 tiltedPos = vec2(
            position.x * ct - position.y * st,
            position.x * st + position.y * ct
          ) * aScale;

          // Billboard quad toward camera
          vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          vec3 worldPos = center + camRight * tiltedPos.x + camUp * tiltedPos.y;

          // Smooth fade in near river surface and fade out high in zenith
          float lowFade = smoothstep(2.5, 11.0, y);
          float highFade = 1.0 - smoothstep(96.0, 116.0, y);
          float distFade = mix(1.0, 0.52, clamp((-z - 20.0) / 125.0, 0.0, 1.0));
          vDepthFade = lowFade * highFade * distFade;

          // Spatial clearing mask behind central drone display area (around x=0, y=31)
          // Project lantern center into approximate NDC screen coordinates
          vec4 centerClip = projectionMatrix * viewMatrix * vec4(center, 1.0);
          vec2 centerNdc = centerClip.xy / max(centerClip.w, 0.001);
          vec2 droneBoxDist = abs((centerNdc - vec2(0.0, 0.14)) / vec2(0.68, 0.44));
          float boxMetric = length(droneBoxDist);
          float clearFactor = mix(uCenterClearing, 1.0, smoothstep(0.55, 1.38, boxMetric));
          vSpatialMask = mix(1.0, clearFactor, uDroneFocus);

          gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uGlobalOpacity;

        varying vec2 vUv;
        varying float vPhase;
        varying float vWarmth;
        varying float vDepthFade;
        varying float vSpatialMask;

        void main() {
          // Local coordinates centered on lantern
          vec2 p = vUv * 2.0 - 1.0;

          // Authentic Thai sky lantern (Khom Loy) silhouette:
          // wider gently rounded upper paper body, tapered narrow base ring
          float yNorm = clamp((p.y + 0.72) / 1.44, 0.0, 1.0);
          float halfWidth = mix(0.24, 0.45, smoothstep(0.0, 0.62, yNorm))
                          * mix(1.0, 0.66, smoothstep(0.76, 1.0, yNorm));
          float bodyEdgeX = abs(p.x) / max(halfWidth, 0.01);
          float bodyEdgeY = abs(p.y) / 0.72;

          // Rounded top dome & flat slightly curved opening at bottom
          float domeTop = p.y > 0.35 ? length(vec2(p.x / (halfWidth * 1.05), (p.y - 0.35) / 0.37)) : bodyEdgeX;
          float bodyDist = max(domeTop, bodyEdgeY);
          float bodyMask = 1.0 - smoothstep(0.84, 1.04, bodyDist);

          // Organic candle flame flicker inside the lantern
          float flicker = 0.88
                        + 0.08 * sin(uTime * 6.5 + vPhase * 5.0)
                        + 0.04 * cos(uTime * 11.3 + vPhase * 9.0);

          // Distance from fuel flame near bottom-center of lantern
          float flameDist = length((p - vec2(0.0, -0.44)) * vec2(1.4, 1.15));
          float flameCore = exp(-flameDist * flameDist * 14.0) * flicker;

          // Translucent illuminated mulberry paper gradient (hottest at bottom, soft warm amber at top)
          vec3 colFlame = vec3(1.0, 0.96, 0.82);
          vec3 colMid = mix(vec3(1.0, 0.66, 0.24), vec3(1.0, 0.54, 0.16), vWarmth);
          vec3 colCrown = vec3(0.68, 0.25, 0.06);

          vec3 paperColor = mix(colMid, colCrown, smoothstep(0.25, 0.96, yNorm));
          paperColor = mix(paperColor, colFlame, clamp(flameCore * 1.15, 0.0, 1.0));

          // Soft atmospheric warm glow halo around the lantern
          float haloDist = length(p * vec2(1.05, 0.92));
          float halo = exp(-haloDist * haloDist * 4.4) * 0.38 * flicker;

          vec3 finalColor = paperColor * bodyMask * (0.95 + flameCore * 0.45) + colMid * halo;
          float alpha = clamp(bodyMask * 0.92 + halo * 0.65, 0.0, 1.0);
          alpha *= uGlobalOpacity * vDepthFade * vSpatialMask;

          if (alpha < 0.004) discard;
          gl_FragColor = vec4(finalColor, alpha);
        }
      `,
    });

    this.mesh = new THREE.InstancedMesh(quad, this.material, count);
    this.mesh.frustumCulled = false;

    const identity = new THREE.Matrix4();
    for (let i = 0; i < count; i++) {
      this.mesh.setMatrixAt(i, identity);
    }
    this.mesh.instanceMatrix.needsUpdate = true;

    scene.add(this.mesh);
  }

  public setPhasePreset(phase: 'countdown' | 'fireworks' | 'drone_video' | 'drone_text'): void {
    const cfg = SHOW_CONFIG.lanterns;
    switch (phase) {
      case 'countdown':
        this.targetOpacity = cfg.opacityCountdown;
        this.targetDroneFocus = 0.0;
        break;
      case 'fireworks':
        this.targetOpacity = cfg.opacityFireworks;
        this.targetDroneFocus = 0.0;
        break;
      case 'drone_video':
        this.targetOpacity = cfg.opacityDroneVideo;
        this.targetDroneFocus = 1.0;
        break;
      case 'drone_text':
        this.targetOpacity = cfg.opacityDroneText;
        this.targetDroneFocus = 1.0;
        break;
    }
  }

  public setUserScale(scale: number): void {
    this.userScale = THREE.MathUtils.clamp(scale, 0, 1.4);
  }

  public update(dt: number, elapsed: number): void {
    const lerpRate = 1.0 - Math.exp(-dt * 1.8);
    this.currentOpacity = THREE.MathUtils.lerp(this.currentOpacity, this.targetOpacity, lerpRate);
    this.currentDroneFocus = THREE.MathUtils.lerp(this.currentDroneFocus, this.targetDroneFocus, lerpRate);

    this.material.uniforms.uTime.value = elapsed;
    this.material.uniforms.uGlobalOpacity.value = this.currentOpacity * this.userScale;
    this.material.uniforms.uDroneFocus.value = this.currentDroneFocus;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
