import { NEON } from '../minigames/sdk/palette';

export const FONT = '"Segoe UI", Roboto, "Helvetica Neue", Arial, system-ui, sans-serif';

export const COLORS = NEON;

/** 0xRRGGBB -> '#rrggbb' for Phaser text styles. */
export function css(color: number): string {
  return '#' + color.toString(16).padStart(6, '0');
}
