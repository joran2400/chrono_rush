import Phaser from 'phaser';
import { canvasScale } from './theme';

/**
 * Phaser re-triangulates every vector path of a Graphics object on every
 * frame. Drawings that rarely change (a hero's body, its face in a given mood)
 * are rasterized once into a shared texture and shown as a plain image.
 */
export interface BakeBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Texture holding `graphics` drawn at `res` texels per local unit, created on
 * first use and shared by every caller passing the same `key`. Returns the key.
 */
export function bakeTexture(
  scene: Phaser.Scene,
  key: string,
  graphics: readonly Phaser.GameObjects.Graphics[],
  b: BakeBounds,
  res: number,
): string {
  if (scene.textures.exists(key)) return key;
  const tex = scene.textures.addDynamicTexture(key, Math.ceil(b.w * res), Math.ceil(b.h * res));
  if (!tex) return key;
  for (const g of graphics) {
    const { x, y, scaleX, scaleY, visible } = g;
    g.setScale(res).setVisible(true);
    tex.draw(g, -b.x * res, -b.y * res);
    g.setPosition(x, y).setScale(scaleX, scaleY).setVisible(visible);
  }
  return key;
}

/**
 * Texels per local unit for a drawing shown at `localScale` (its own scale
 * times its parents'), with a margin for zoom animations. Stepped so that
 * close sizes share textures.
 */
export function bakeResolution(localScale: number): number {
  const r = localScale * canvasScale() * 1.5;
  return Math.min(4, Math.max(1, Math.ceil(r * 2) / 2));
}
