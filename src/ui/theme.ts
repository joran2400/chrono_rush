import { NEON } from '../minigames/sdk/palette';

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
