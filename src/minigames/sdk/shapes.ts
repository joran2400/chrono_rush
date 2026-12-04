import type { ShapeStyle, Stage, StageNode } from './Stage';

export const SHAPES = [
  'circle',
  'square',
  'triangle',
  'diamond',
  'pentagon',
  'hexagon',
  'star',
  'cross',
] as const;
export type ShapeKind = (typeof SHAPES)[number];

/** Draws a named geometric shape of roughly `size` diameter. */
export function drawShape(
  stage: Stage,
  kind: ShapeKind,
  x: number,
  y: number,
  size: number,
  style: ShapeStyle,
): StageNode {
  const r = size / 2;
  switch (kind) {
    case 'circle':
      return stage.circle(x, y, r, style);
    case 'square':
      return stage.rect(x, y, size * 0.85, size * 0.85, { radius: size * 0.08, ...style });
    case 'triangle':
      return stage.regular(x, y + r * 0.15, 3, r * 1.1, style);
    case 'diamond':
      return stage.regular(x, y, 4, r, style);
    case 'pentagon':
      return stage.regular(x, y, 5, r, style);
    case 'hexagon':
      return stage.regular(x, y, 6, r, style);
    case 'star':
      return stage.star(x, y, 5, r * 1.05, r * 0.45, style);
    case 'cross': {
      const a = r * 0.34;
      const b = r;
      return stage.poly(
        x,
        y,
        [-a, -b, a, -b, a, -a, b, -a, b, a, a, a, a, b, -a, b, -a, a, -b, a, -b, -a, -a, -a],
        style,
      );
    }
  }
}
