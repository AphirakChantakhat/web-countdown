import * as THREE from 'three';
import { DroneTextFormation } from '../config/showConfig';

export interface SampledFormation {
  positions: Float32Array;
  colors: Float32Array;
  active: Float32Array;
}

const PALETTE_COLORS: Record<DroneTextFormation['palette'], [THREE.Color, THREE.Color]> = {
  gold: [new THREE.Color(0xffe18d), new THREE.Color(0xfff8e6)],
  champagne: [new THREE.Color(0xfff0d1), new THREE.Color(0xcde6ff)],
  celestial: [new THREE.Color(0xa6d8ff), new THREE.Color(0xfff6e5)],
  roseGold: [new THREE.Color(0xffb5c2), new THREE.Color(0xffe5b8)],
};

function createRng(seedInit: number): () => number {
  let s = seedInit >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Samples high-resolution typography into evenly distributed 3D drone target coordinates
 * so every letter stroke reads crisply in the night sky, while surplus drones form a subtle celestial halo.
 */
export function sampleDroneTypography(
  formation: DroneTextFormation,
  droneCount: number,
  stageCenter = new THREE.Vector3(0, 33.5, -12),
  stageWidth = 74,
  stageHeight = 33
): SampledFormation {
  const canvas = document.createElement('canvas');
  const cw = 1280;
  const ch = 560;
  canvas.width = cw;
  canvas.height = ch;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const positions = new Float32Array(droneCount * 3);
  const colors = new Float32Array(droneCount * 3);
  const active = new Float32Array(droneCount);

  if (!ctx) {
    return { positions, colors, active };
  }

  ctx.clearRect(0, 0, cw, ch);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const lines = formation.lines;
  const hasSub = Boolean(formation.subtitle && formation.subtitle.trim().length > 0);
  const totalMainHeight = hasSub ? ch * 0.72 : ch * 0.84;
  const lineStep = totalMainHeight / Math.max(lines.length, 1);

  // Draw primary lines in red channel (marker for primary LED palette)
  ctx.fillStyle = '#ff0000';
  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    const isNumericYear = /^\d{4}$/.test(line);
    let fontSize = isNumericYear ? Math.min(185, lineStep * 0.96) : Math.min(126, lineStep * 0.74);

    ctx.font = `700 ${fontSize}px "Cinzel", "Plus Jakarta Sans", "Noto Sans Thai", sans-serif`;
    let measured = ctx.measureText(line).width;
    const maxW = cw * 0.9;
    if (measured > maxW) {
      fontSize = Math.floor(fontSize * (maxW / measured));
      ctx.font = `700 ${fontSize}px "Cinzel", "Plus Jakarta Sans", "Noto Sans Thai", sans-serif`;
    }

    const startY = hasSub ? ch * 0.14 : ch * 0.10;
    const y = startY + lineStep * (idx + 0.5);
    ctx.fillText(line, cw * 0.5, y);
  });

  // Draw optional subtitle in green channel (marker for secondary LED tint)
  if (hasSub && formation.subtitle) {
    ctx.fillStyle = '#00ff00';
    let subSize = 44;
    ctx.font = `500 ${subSize}px "Plus Jakarta Sans", "Noto Sans Thai", sans-serif`;
    const subText = formation.subtitle.trim();
    const measured = ctx.measureText(subText).width;
    if (measured > cw * 0.88) {
      subSize = Math.floor(subSize * ((cw * 0.88) / measured));
      ctx.font = `500 ${subSize}px "Plus Jakarta Sans", "Noto Sans Thai", sans-serif`;
    }
    ctx.fillText(subText, cw * 0.5, ch * 0.88);
  }

  const img = ctx.getImageData(0, 0, cw, ch).data;

  // Collect candidate pixels on a crisp grid stride so strokes stay sharp & uniform
  const mainCandidates: Array<{ x: number; y: number }> = [];
  const subCandidates: Array<{ x: number; y: number }> = [];

  const stride = 4;
  for (let py = 0; py < ch; py += stride) {
    for (let px = 0; px < cw; px += stride) {
      const idx = (py * cw + px) * 4;
      const a = img[idx + 3];
      if (a > 120) {
        if (img[idx] > 120) {
          mainCandidates.push({ x: px, y: py });
        } else if (img[idx + 1] > 120) {
          subCandidates.push({ x: px, y: py });
        }
      }
    }
  }

  const rng = createRng(lines.join('').length * 9187 + 2570);
  const shuffle = <T,>(arr: T[]) => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
  };
  shuffle(mainCandidates);
  shuffle(subCandidates);

  const [primaryCol, secondaryCol] = PALETTE_COLORS[formation.palette];

  // Allocate drones proportionally to main text + subtitle, keeping crisp density
  const subQuota = Math.min(subCandidates.length, Math.floor(droneCount * 0.22));
  const mainQuota = Math.min(mainCandidates.length, Math.floor(droneCount * 0.72));
  const textDroneTotal = mainQuota + subQuota;

  const toWorld = (px: number, py: number): [number, number, number] => {
    const nx = px / cw - 0.5;
    const ny = 0.5 - py / ch;
    const wx = stageCenter.x + nx * stageWidth;
    const wy = stageCenter.y + ny * stageHeight;
    // Monumental concave stadium curve facing the viewer
    const wz = stageCenter.z - (nx * nx) * 8.5 + (rng() - 0.5) * 0.28;
    return [wx, wy, wz];
  };

  let cursor = 0;
  for (let i = 0; i < mainQuota && cursor < droneCount; i++, cursor++) {
    const p = mainCandidates[i];
    const [wx, wy, wz] = toWorld(p.x, p.y);
    const c3 = cursor * 3;
    positions[c3] = wx;
    positions[c3 + 1] = wy;
    positions[c3 + 2] = wz;

    const grad = THREE.MathUtils.clamp((wy - (stageCenter.y - 14)) / 28, 0, 1);
    const col = primaryCol.clone().lerp(secondaryCol, grad * 0.55 + rng() * 0.12);
    colors[c3] = col.r;
    colors[c3 + 1] = col.g;
    colors[c3 + 2] = col.b;
    active[cursor] = 1.0;
  }

  for (let i = 0; i < subQuota && cursor < droneCount; i++, cursor++) {
    const p = subCandidates[i];
    const [wx, wy, wz] = toWorld(p.x, p.y);
    const c3 = cursor * 3;
    positions[c3] = wx;
    positions[c3 + 1] = wy;
    positions[c3 + 2] = wz;

    const col = secondaryCol.clone().lerp(primaryCol, 0.25);
    colors[c3] = col.r;
    colors[c3 + 1] = col.g;
    colors[c3 + 2] = col.b;
    active[cursor] = 0.92;
  }

  // Surplus drones gracefully disperse into a subtle framing celestial arch high in the sky
  const surplusCount = Math.max(1, droneCount - textDroneTotal);
  for (let s = 0; cursor < droneCount; s++, cursor++) {
    const t = s / surplusCount;
    const angle = (t - 0.5) * Math.PI * 1.15;
    const radiusX = stageWidth * (0.62 + rng() * 0.28);
    const radiusY = stageHeight * (0.58 + rng() * 0.36);
    const c3 = cursor * 3;
    positions[c3] = stageCenter.x + Math.sin(angle) * radiusX + (rng() - 0.5) * 6;
    positions[c3 + 1] = Math.max(12, stageCenter.y + Math.cos(angle) * radiusY * 0.72 + (rng() - 0.5) * 8);
    positions[c3 + 2] = stageCenter.z - 12 - rng() * 14;

    colors[c3] = secondaryCol.r * 0.9;
    colors[c3 + 1] = secondaryCol.g * 0.9;
    colors[c3 + 2] = secondaryCol.b;
    active[cursor] = 0.16 + rng() * 0.14; // dim subtle ambient perimeter drones
  }

  return { positions, colors, active };
}
