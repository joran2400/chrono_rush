/** Shared neon palette: every mini-game draws from it for a coherent look. */
export const NEON = {
  bg: 0x0b0b1a,
  panel: 0x16163a,
  panelLight: 0x24245a,
  white: 0xf4f4ff,
  dim: 0x8a8ab8,
  cyan: 0x22e4ff,
  magenta: 0xff3cac,
  yellow: 0xffe23c,
  green: 0x3cff8f,
  orange: 0xff8a3c,
  red: 0xff3c5a,
  purple: 0xa45cff,
  blue: 0x3c7bff,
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
