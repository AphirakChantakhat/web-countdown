import { DroneTextFormation } from '../config/showConfig';

interface CompactRound {
  l: string[]; // lines
  s?: string; // subtitle
  h?: number; // holdSeconds
  p?: 'g' | 'c' | 'b' | 'r'; // gold | champagne | celestial | roseGold
}

interface CompactPayload {
  r: CompactRound[];
  m?: 0 | 1; // bgmEnabled (0 = off, 1 = on)
}

const PALETTE_TO_SHORT: Record<DroneTextFormation['palette'], CompactRound['p']> = {
  gold: 'g',
  champagne: 'c',
  celestial: 'b',
  roseGold: 'r',
};

const SHORT_TO_PALETTE: Record<string, DroneTextFormation['palette']> = {
  g: 'gold',
  c: 'champagne',
  b: 'celestial',
  r: 'roseGold',
};

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

/**
 * Encodes user's custom drone message rounds into a shareable URL hash (#s=...)
 * with zero database / zero server storage (100% PDPA-safe).
 */
export function buildShareUrl(formations: DroneTextFormation[], bgmEnabled: boolean): string {
  const payload: CompactPayload = {
    r: formations.map((f) => {
      const item: CompactRound = {
        l: f.lines.map((s) => s.trim()).filter(Boolean).slice(0, 4),
        p: PALETTE_TO_SHORT[f.palette],
      };
      if (f.subtitle && f.subtitle.trim()) {
        item.s = f.subtitle.trim();
      }
      if (f.holdSeconds < 9000) {
        item.h = Math.round(f.holdSeconds);
      }
      return item;
    }),
    m: bgmEnabled ? 1 : 0,
  };

  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  const encoded = toBase64Url(bytes);

  const url = new URL(window.location.href);
  url.searchParams.delete('preview');
  url.searchParams.delete('debug');
  url.hash = `s=${encoded}`;
  return url.toString();
}

export interface DecodedShareState {
  formations: DroneTextFormation[];
  bgmEnabled?: boolean;
}

export function readShareStateFromUrl(): DecodedShareState | null {
  try {
    const hash = window.location.hash || '';
    const match = hash.match(/[#&]s=([A-Za-z0-9\-_]+)/);
    if (!match || !match[1]) return null;

    const bytes = fromBase64Url(match[1]);
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json) as Partial<CompactPayload>;
    if (!Array.isArray(parsed.r) || parsed.r.length === 0) return null;

    const formations: DroneTextFormation[] = [];
    for (let i = 0; i < Math.min(parsed.r.length, 20); i++) {
      const raw = parsed.r[i];
      if (!raw || !Array.isArray(raw.l)) continue;
      const lines = raw.l
        .map((x) => String(x).trim().slice(0, 48))
        .filter(Boolean)
        .slice(0, 4);
      if (lines.length === 0) continue;

      const isLast = i === parsed.r.length - 1;
      const hold = isLast ? 99999 : Math.max(4, Math.min(30, Number(raw.h) || 9));
      formations.push({
        lines,
        subtitle: raw.s ? String(raw.s).trim().slice(0, 70) : undefined,
        holdSeconds: hold,
        palette: SHORT_TO_PALETTE[raw.p ?? 'g'] ?? 'gold',
      });
    }

    if (formations.length === 0) return null;
    // Ensure final slide holds indefinitely
    formations[formations.length - 1].holdSeconds = 99999;

    return {
      formations,
      bgmEnabled: parsed.m === 0 ? false : parsed.m === 1 ? true : undefined,
    };
  } catch {
    return null;
  }
}
