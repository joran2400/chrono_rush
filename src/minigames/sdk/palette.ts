/**
 * Shared palette (modern, vibrant but soft): every mini-game draws from it for
 * a coherent look. The name NEON is historical.
 */
export const NEON = {
  bg: 0x0f1226,
  panel: 0x1e2244,
  panelLight: 0x2c3263,
  white: 0xf6f7fc,
  dim: 0x9198c4,
  cyan: 0x3fd4f4,
  magenta: 0xff5fa2,
  yellow: 0xffc84a,
  green: 0x3ddc97,
  orange: 0xff9452,
  red: 0xff5a6b,
  purple: 0x8f7cff,
  blue: 0x4f8cff,
} as const;

/** Distinct colors for things that must be told apart. */
export const DISTINCT = [
  NEON.cyan,
  NEON.magenta,
  NEON.yellow,
  NEON.green,
  NEON.orange,
  NEON.purple,
  NEON.blue,
  NEON.red,
];

/** Mixes two colors (t = 0 -> a, 1 -> b). */
export function mix(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 255,
    ag = (a >> 8) & 255,
    ab = a & 255;
  const br = (b >> 16) & 255,
    bg = (b >> 8) & 255,
    bb = b & 255;
  const r = Math.round(ar + (br - ar) * t);
  const g = Math.round(ag + (bg - ag) * t);
  const bl = Math.round(ab + (bb - ab) * t);
  return (r << 16) | (g << 8) | bl;
}

/** HSL (h in degrees, s/l in 0..1) to 0xRRGGBB. */
export function hsl(h: number, s: number, l: number): number {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return (Math.round(f(0) * 255) << 16) | (Math.round(f(8) * 255) << 8) | Math.round(f(4) * 255);
}
