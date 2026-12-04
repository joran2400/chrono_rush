import Phaser from 'phaser';

/** Design resolution: every scene is laid out in these virtual units. */
export const DESIGN_W = 720;
export const DESIGN_H = 1280;

export interface Layout {
  /** Virtual -> canvas pixels. */
  s: number;
  /** Visible virtual width (>= 720) and height (>= 1280). */
  vw: number;
  vh: number;
  /** Safe-area insets (notch, home indicator) in virtual units. */
  safeTop: number;
  safeBottom: number;
}

function cssInset(name: string): number {
  if (typeof document === 'undefined') return 0;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name);
  return parseFloat(v) || 0;
}

export function computeLayout(scene: Phaser.Scene): Layout {
  const W = scene.scale.width;
  const H = scene.scale.height;
  const s = Math.min(W / DESIGN_W, H / DESIGN_H);
  const dpr = W / Math.max(1, window.innerWidth);
  return {
    s,
    vw: W / s,
    vh: H / s,
    safeTop: (cssInset('--sat') * dpr) / s,
    safeBottom: (cssInset('--sab') * dpr) / s,
  };
}

/** A container scaled to virtual units: place children with virtual coords. */
export function createRoot(scene: Phaser.Scene, layout: Layout): Phaser.GameObjects.Container {
  return scene.add.container(0, 0).setScale(layout.s);
}
