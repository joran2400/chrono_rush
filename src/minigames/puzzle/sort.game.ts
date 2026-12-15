import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { DISTINCT, mix, NEON } from '../sdk/palette';
import { drawShape, type ShapeKind } from '../sdk/shapes';
import type { RectNode, Stage, StageNode, TextNode } from '../sdk/Stage';

/**
 * TRI / SORT - drag (or flick) each item into the matching bin. The first
 * level has two bins (left, right); from the second one on, four bins (left,
 * right, top, bottom). Easy levels sort by color; harder ones sort by shape
 * while colors lie.
 */
const LEVELS = [
  { items: 6, perItem: 1.6, byShape: 0.3, bins: 2 },
  { items: 7, perItem: 1.5, byShape: 0.6, bins: 4 },
  { items: 8, perItem: 1.35, byShape: 1.0, bins: 4 },
  { items: 10, perItem: 1.2, byShape: 1.0, bins: 4 },
  { items: 12, perItem: 1.05, byShape: 1.0, bins: 4 },
];

/** Bin directions, by index: left, right, top, bottom. */
const DIRS = [
  { x: -1, y: 0, arrow: '◀' },
  { x: 1, y: 0, arrow: '▶' },
  { x: 0, y: -1, arrow: '▲' },
  { x: 0, y: 1, arrow: '▼' },
] as const;

/** Item size; flicks longer than FLICK px pick the bin they point at. */
const ITEM_SIZE = 130;
const FLICK = 90;

interface Item {
  node: StageNode;
  /** Index of the right bin (see DIRS). */
  bin: number;
}

export class SortGame extends MiniGame {
  current: Item | null = null;
  sorted = 0;
  total = 4;
  binCount = 2;
  /** Center of the item waiting to be sorted. */
  itemX = 0;
  itemY = 0;
  private dragging = false;
  private dragDX = 0;
  private dragDY = 0;
  private startX = 0;
  private startY = 0;
  private byShape = false;
  private kinds: ShapeKind[] = [];
  private colors: number[] = [];
  private counter!: TextNode;
  private bins: RectNode[] = [];
  /** Distance from the item center to the side / top-bottom bin centers. */
  private hOff = 250;
  private vOff = 300;

  protected setup(): void {
    const p = levelParams(LEVELS, this.difficulty);
    this.total = Math.round(p.items);
    this.timeLimit = this.total * p.perItem + 1.5;
    this.byShape = this.rng.chance(p.byShape);
    this.binCount = p.bins >= 3 ? 4 : 2;
    const n = this.binCount;
    // Only clearly distinct silhouettes (a diamond is just a rotated square).
    const shapes = this.rng.shuffle<ShapeKind>(['circle', 'square', 'triangle', 'star', 'cross']);
    this.kinds = shapes.slice(0, n);
    this.colors = this.rng.shuffle(DISTINCT.slice(0, 6)).slice(0, n);
    const { width, height } = this.stage;
    this.itemX = width / 2;
    this.itemY = n === 4 ? height * 0.52 : height * 0.45;
    this.hOff = width / 2 - 110;
    this.vOff = Math.min(340, height * 0.27);

    // Bins: show what goes where.
    for (let i = 0; i < n; i++) {
      const d = DIRS[i];
      const { x, y } = this.binPos(i);
      const vertical = d.x !== 0;
      const bw = vertical ? 190 : 320;
      const bh = vertical ? (n === 4 ? 280 : 320) : Math.min(190, this.vOff * 0.75);
      const tint = this.byShape ? NEON.purple : this.colors[i];
      const bin = this.stage.rect(x, y, bw, bh, {
        fill: mix(tint, NEON.panel, 0.72),
        stroke: tint,
        strokeWidth: 4,
        strokeAlpha: 0.5,
        radius: 28,
        shadow: 8,
      });
      this.bins.push(bin);
      const size = Math.min(90, bh * 0.55);
      if (this.byShape)
        drawShape(this.stage, this.kinds[i], x, y, size, { fill: NEON.white, shadow: 4 });
      else this.stage.circle(x, y, size * 0.55, { fill: this.colors[i], shadow: 4, shine: true });
      // Arrow pointing outward, beside the symbol.
      const ax = vertical ? x : x + bw / 2 - 48;
      const ay = vertical ? y + bh / 2 - 40 : y;
      this.stage.text(ax, ay, d.arrow, { size: 40, color: NEON.dim });
    }
    this.counter = this.stage.text(width / 2, 70, '', { size: 44, color: NEON.dim });
    this.stage.onPointerDown((x, y) => {
      if (!this.current) return;
      if (Math.hypot(x - this.current.node.x, y - this.current.node.y) < 140) {
        this.dragging = true;
        this.dragDX = this.current.node.x - x;
        this.dragDY = this.current.node.y - y;
        this.startX = x;
        this.startY = y;
      }
    });
    this.stage.onPointerMove((x, y) => {
      if (!this.dragging || !this.current) return;
      this.current.node.x = x + this.dragDX;
      if (this.binCount === 4) this.current.node.y = y + this.dragDY;
    });
    this.stage.onPointerUp((x, y) => {
      if (!this.dragging || !this.current) return;
      this.dragging = false;
      const nd = this.current.node;
      const bin = this.binFor(
        nd.x - this.itemX,
        nd.y - this.itemY,
        x - this.startX,
        y - this.startY,
      );
      if (bin >= 0) this.drop(bin);
      else this.stage.tween(nd, { x: this.itemX, y: this.itemY }, 0.12);
    });
    this.next();
  }

  /** Center of bin i. */
  binPos(i: number): { x: number; y: number } {
    const d = DIRS[i];
    return { x: this.itemX + d.x * this.hOff, y: this.itemY + d.y * this.vOff };
  }

  /**
   * Bin chosen by a drop: the item dragged far enough toward a bin, or a
   * quick flick toward it. -1 = back to the center.
   */
  private binFor(ox: number, oy: number, fx: number, fy: number): number {
    const four = this.binCount === 4;
    const pick = (dx: number, dy: number) =>
      !four || Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? 0 : 1) : dy < 0 ? 2 : 3;
    const far = Math.abs(ox) > this.hOff * 0.45 || (four && Math.abs(oy) > this.vOff * 0.45);
    if (far) return pick(ox / this.hOff, oy / this.vOff);
    const flick = four ? Math.hypot(fx, fy) : Math.abs(fx);
    if (flick > FLICK) return pick(fx, fy);
    return -1;
  }

  private next(): void {
    this.counter.setText(`${this.sorted} / ${this.total}`);
    const bin = this.rng.int(0, this.binCount - 1);
    let kind: ShapeKind;
    let color: number;
    if (this.byShape) {
      kind = this.kinds[bin];
      color = this.rng.pick(this.colors); // misleading color
    } else {
      color = this.colors[bin];
      kind = this.rng.pick<ShapeKind>(['circle', 'square', 'triangle', 'star', 'hexagon']);
    }
    const node = drawShape(this.stage, kind, this.itemX, this.itemY, ITEM_SIZE, {
      fill: color,
      shadow: 8,
      shine: true,
    });
    node.setTag('item', { bin });
    node.scale = 0.2;
    this.stage.tween(node, { scale: 1 }, 0.18, 'backOut');
    this.current = { node, bin };
  }

  protected override step(): void {
    // Gentle idle bob of the item waiting to be sorted.
    if (this.current && !this.dragging)
      this.current.node.y = this.itemY + Math.sin(this.elapsed * 5) * 6;
  }

  private drop(binIdx: number): void {
    const item = this.current!;
    this.current = null;
    const target = this.binPos(binIdx);
    const bin = this.bins[binIdx];
    if (binIdx !== item.bin) {
      this.stage.tween(item.node, { x: target.x, y: target.y }, 0.1);
      bin.setStyle({ fill: mix(NEON.red, NEON.panel, 0.55), stroke: NEON.red, strokeAlpha: 1 });
      this.lose();
      return;
    }
    this.ctx.sfx('pop');
    bin.scale = 1.06;
    this.stage.tween(bin, { scale: 1 }, 0.25, 'backOut');
    this.stage.burst(target.x, target.y, item.node.style.fill ?? NEON.white, 6);
    this.stage.tween(
      item.node,
      { x: target.x, y: target.y, scale: 0.4, alpha: 0 },
      0.14,
      'quadIn',
      () => item.node.destroy(),
    );
    this.sorted++;
    if (this.sorted >= this.total) {
      this.counter.setText(`${this.sorted} / ${this.total}`);
      this.win(this.elapsed < this.timeLimit * 0.6);
    } else {
      this.next();
    }
  }
}

function drag(
  stage: Stage,
  node: StageNode,
  to: { x: number; y: number },
  step: (dt: number) => void,
) {
  stage.pointerDown(node.x, node.y);
  stage.pointerMove((node.x + to.x) / 2, (node.y + to.y) / 2);
  step(1 / 60);
  stage.pointerMove(to.x, to.y);
  stage.pointerUp(to.x, to.y);
  step(0.05);
}

export default defineMiniGame({
  id: 'sort',
  name: { fr: 'Tri', en: 'Sort' },
  category: 'puzzle',
  instruction: { fr: 'Range dans le bon bac !', en: 'Sort into the right bin!' },
  help: {
    fr: 'Fais glisser chaque objet dans le bac de la bonne couleur ou forme.',
    en: 'Drag each item into the bin with the matching color or shape.',
  },
  create: () => new SortGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.15),
  simulateDuration: (skill, d) => {
    const p = levelParams(LEVELS, d);
    return Math.round(p.items) * p.perItem * (0.65 - 0.3 * skill);
  },
  testDriver: {
    solve(game, stage, step) {
      const g = game as SortGame;
      for (let i = 0; i < 50 && !g.finished && g.current; i++) {
        drag(stage, g.current.node, g.binPos(g.current.bin), step);
      }
    },
    fail(game, stage, step) {
      const g = game as SortGame;
      if (g.current) drag(stage, g.current.node, g.binPos((g.current.bin + 1) % g.binCount), step);
    },
  },
});
