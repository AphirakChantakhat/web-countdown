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
 * Samples high-resolution English or Thai typography into evenly distributed 3D drone coordinates.
 * Uses generous vertical padding so Thai upper/lower vowels and tone marks never clip.
 */
export function sampleDroneTypography(
  formation: DroneTextFormation,
  droneCount: number,
  stageCenter = new THREE.Vector3(0, 35.5, -12),
  stageWidth = 74,
  stageHeight = 34
): SampledFormation {
  const canvas = document.createElement('canvas');
  const cw = 1344;
  const ch = 620;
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

  const lines = formation.lines.filter((l) => l.trim().length > 0);
  const hasSub = Boolean(formation.subtitle && formation.subtitle.trim().length > 0);

  // Generous vertical margins so Thai tone marks / vowels sit cleanly inside canvas
  const topMargin = ch * 0.14;
  const mainAreaHeight = hasSub ? ch * 0.64 : ch * 0.74;
  const lineStep = mainAreaHeight / Math.max(lines.length, 1);

  const containsThai = (s: string) => /[\u0E00-\u0E7F]/.test(s);

  // Primary lines in red channel
  ctx.fillStyle = '#ff0000';
  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    const isNumericYear = /^\d{4}$/.test(line);
    const isThai = containsThai(line);

    let fontSize = isNumericYear
      ? Math.min(182, lineStep * 0.92)
      : isThai
        ? Math.min(108, lineStep * 0.64)
        : Math.min(126, lineStep * 0.72);

    const fontFamily = isThai
      ? '"Noto Sans Thai", "Plus Jakarta Sans", sans-serif'
      : '"Cinzel", "Plus Jakarta Sans", "Noto Sans Thai", sans-serif';
    const weight = isThai ? '600' : '700';

    ctx.font = `${weight} ${fontSize}px ${fontFamily}`;
    const measured = ctx.measureText(line).width;
    const maxW = cw * 0.88;
    if (measured > maxW) {
      fontSize = Math.floor(fontSize * (maxW / measured));
      ctx.font = `${weight} ${fontSize}px ${fontFamily}`;
    }

    const y = topMargin + lineStep * (idx + 0.5);
    ctx.fillText(line, cw * 0.5, y);
  });

  // Optional subtitle line in green channel
  if (hasSub && formation.subtitle) {
    ctx.fillStyle = '#00ff00';
    const subText = formation.subtitle.trim();
    const isThai = containsThai(subText);
    let subSize = isThai ? 42 : 44;
    const subFamily = isThai
      ? '"Noto Sans Thai", "Plus Jakarta Sans", sans-serif'
      : '"Plus Jakarta Sans", "Noto Sans Thai", sans-serif';

    ctx.font = `500 ${subSize}px ${subFamily}`;
    const measured = ctx.measureText(subText).width;
    if (measured > cw * 0.88) {
      subSize = Math.floor(subSize * ((cw * 0.88) / measured));
      ctx.font = `500 ${subSize}px ${subFamily}`;
    }
    ctx.fillText(subText, cw * 0.5, ch * 0.87);
  }

  const img = ctx.getImageData(0, 0, cw, ch).data;

  const mainCandidates: Array<{ x: number; y: number }> = [];
  const subCandidates: Array<{ x: number; y: number }> = [];

  const stride = 4;
  for (let py = 0; py < ch; py += stride) {
    for (let px = 0; px < cw; px += stride) {
      const idx = (py * cw + px) * 4;
      const a = img[idx + 3];
      if (a > 115) {
        if (img[idx] > 115) {
          mainCandidates.push({ x: px, y: py });
        } else if (img[idx + 1] > 115) {
          subCandidates.push({ x: px, y: py });
        }
      }
    }
  }

  const rng = createRng(lines.join('').length * 9187 + (formation.subtitle?.length ?? 0) * 313 + 2570);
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

  const subQuota = Math.min(subCandidates.length, Math.floor(droneCount * 0.22));
  const mainQuota = Math.min(mainCandidates.length, Math.floor(droneCount * 0.74));
  const textDroneTotal = mainQuota + subQuota;

  const toWorld = (px: number, py: number): [number, number, number] => {
    const nx = px / cw - 0.5;
    const ny = 0.5 - py / ch;
    const wx = stageCenter.x + nx * stageWidth;
    const wy = stageCenter.y + ny * stageHeight;
    const wz = stageCenter.z - nx * nx * 8.5 + (rng() - 0.5) * 0.26;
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
    active[cursor] = 0.94;
  }

  // Surplus drones disperse into a subtle framing celestial arch far around the text
  const surplusCount = Math.max(1, droneCount - textDroneTotal);
  for (let s = 0; cursor < droneCount; s++, cursor++) {
    const t = s / surplusCount;
    const angle = (t - 0.5) * Math.PI * 1.15;
    const radiusX = stageWidth * (0.62 + rng() * 0.28);
    const radiusY = stageHeight * (0.58 + rng() * 0.36);
    const c3 = cursor * 3;
    positions[c3] = stageCenter.x + Math.sin(angle) * radiusX + (rng() - 0.5) * 6;
    positions[c3 + 1] = Math.max(13, stageCenter.y + Math.cos(angle) * radiusY * 0.72 + (rng() - 0.5) * 8);
    positions[c3 + 2] = stageCenter.z - 12 - rng() * 14;

    colors[c3] = secondaryCol.r * 0.9;
    colors[c3 + 1] = secondaryCol.g * 0.9;
    colors[c3 + 2] = secondaryCol.b;
    active[cursor] = 0.16 + rng() * 0.14;
  }

  return { positions, colors, active };
}
