import { mix, NEON } from '../minigames/sdk/palette';

export const FONT =
  'system-ui, -apple-system, "Segoe UI Variable Display", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

export const COLORS = NEON;

/** 0xRRGGBB -> '#rrggbb' for Phaser text styles. */
export function css(color: number): string {
  return '#' + color.toString(16).padStart(6, '0');
}

/**
 * Resolution for Phaser texts: texts are rasterized, so they must be drawn at
 * least at the final on-screen scale (virtual -> device pixels) to stay sharp.
 */
export function textResolution(scale?: number): number {
  const s =
    scale ?? (typeof window === 'undefined' ? 2 : Math.min(window.devicePixelRatio || 1, 3) * 1.2);
  return Math.min(4, Math.max(2, Math.ceil(s * 1.25)));
}

/** Highest device pixel ratio the canvas renders at (see main.ts). */
export const MAX_DPR = 3;

/** Accent color per mini-game category (intro card, banner, timer). */
export const CATEGORY_COLORS: Record<string, number> = {
  reflex: COLORS.cyan,
  dodge: COLORS.magenta,
  arcade: COLORS.orange,
  logic: COLORS.purple,
  puzzle: COLORS.blue,
  memory: COLORS.green,
  observation: COLORS.yellow,
  quiz: COLORS.purple,
  precision: COLORS.cyan,
  rhythm: COLORS.magenta,
};

/** Difficulty-level ramp: calm green -> yellow -> orange -> red -> magenta -> purple. */
const LEVEL_RAMP = [
  COLORS.green,
  0x9be15d,
  COLORS.yellow,
  COLORS.orange,
  COLORS.red,
  COLORS.magenta,
  COLORS.purple,
];

/** Accent color of a difficulty level (1..levels). */
export function levelColor(level: number, levels: number): number {
  const k = Math.max(0, Math.min(1, (level - 1) / Math.max(1, levels - 1)));
  const x = k * (LEVEL_RAMP.length - 1);
  const i = Math.min(LEVEL_RAMP.length - 2, Math.floor(x));
  return mix(LEVEL_RAMP[i], LEVEL_RAMP[i + 1], x - i);
}
