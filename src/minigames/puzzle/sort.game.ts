import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { DISTINCT, mix, NEON } from '../sdk/palette';
import { drawShape, type ShapeKind } from '../sdk/shapes';
import type { RectNode, StageNode, TextNode } from '../sdk/Stage';

/**
 * TRI / SORT - drag (or flick) each item into the matching bin, left or right.
 * Easy levels sort by color; harder ones sort by shape while colors lie.
 */
const LEVELS = [
  { items: 6, perItem: 1.6, byShape: 0.3 },
  { items: 7, perItem: 1.4, byShape: 0.6 },
  { items: 8, perItem: 1.25, byShape: 1.0 },
  { items: 10, perItem: 1.1, byShape: 1.0 },
  { items: 12, perItem: 0.95, byShape: 1.0 },
];

interface Item {
  node: StageNode;
  side: -1 | 1;
}

export class SortGame extends MiniGame {
  current: Item | null = null;
  sorted = 0;
  total = 4;
  private dragging = false;
  private dragDX = 0;
  private startX = 0;
  private byShape = false;
  private kinds: [ShapeKind, ShapeKind] = ['circle', 'square'];
  private colors: [number, number] = [NEON.cyan, NEON.magenta];
  private counter!: TextNode;
  private itemY = 0;
  private bins: RectNode[] = [];

  protected setup(): void {
    const p = levelParams(LEVELS, this.difficulty);
    this.total = Math.round(p.items);
    this.timeLimit = this.total * p.perItem + 1.5;
    this.byShape = this.rng.chance(p.byShape);
    // Only clearly distinct silhouettes (a diamond is just a rotated square).
    const shapes = this.rng.shuffle<ShapeKind>(['circle', 'square', 'triangle', 'star', 'cross']);
    this.kinds = [shapes[0], shapes[1]];
    const cols = this.rng.shuffle(DISTINCT.slice(0, 6));
    this.colors = [cols[0], cols[1]];
    const { width, height } = this.stage;
    this.itemY = height * 0.45;

    // Bins: show what goes where.
    for (const side of [-1, 1] as const) {
      const i = side < 0 ? 0 : 1;
      const x = side < 0 ? 110 : width - 110;
      const tint = this.byShape ? NEON.purple : this.colors[i];
      const bin = this.stage.rect(x, height * 0.45, 190, 320, {
        fill: mix(tint, NEON.panel, 0.72),
        stroke: tint,
        strokeWidth: 4,
        strokeAlpha: 0.5,
        radius: 28,
        shadow: 8,
      });
      this.bins.push(bin);
      if (this.byShape)
        drawShape(this.stage, this.kinds[i], x, height * 0.45, 90, { fill: NEON.white, shadow: 4 });
      else
        this.stage.circle(x, height * 0.45, 50, { fill: this.colors[i], shadow: 4, shine: true });
      this.stage.text(x, height * 0.45 + 120, side < 0 ? '◀' : '▶', { size: 40, color: NEON.dim });
    }
    this.counter = this.stage.text(width / 2, 70, '', { size: 44, color: NEON.dim });
    this.stage.onPointerDown((x, y) => {
      if (!this.current) return;
      if (Math.hypot(x - this.current.node.x, y - this.current.node.y) < 140) {
        this.dragging = true;
        this.dragDX = this.current.node.x - x;
        this.startX = x;
      }
    });
    this.stage.onPointerMove((x) => {
      if (this.dragging && this.current) this.current.node.x = x + this.dragDX;
    });
    this.stage.onPointerUp((x) => {
      if (!this.dragging || !this.current) return;
      this.dragging = false;
      const n = this.current.node;
      // Drop in a bin, or a quick flick toward it.
      const flick = x - this.startX;
      if (n.x < width * 0.33 || flick < -90) this.drop(-1);
      else if (n.x > width * 0.67 || flick > 90) this.drop(1);
      else this.stage.tween(n, { x: width / 2 }, 0.12);
    });
    this.next();
  }

  private next(): void {
    this.counter.setText(`${this.sorted} / ${this.total}`);
    const side: -1 | 1 = this.rng.chance(0.5) ? -1 : 1;
    const i = side < 0 ? 0 : 1;
    let kind: ShapeKind;
    let color: number;
    if (this.byShape) {
      kind = this.kinds[i];
      color = this.rng.pick(this.colors); // misleading color
    } else {
      color = this.colors[i];
      kind = this.rng.pick<ShapeKind>(['circle', 'square', 'triangle', 'star', 'hexagon']);
    }
    const node = drawShape(this.stage, kind, this.stage.cx, this.itemY, 130, {
      fill: color,
      shadow: 8,
      shine: true,
    });
    node.setTag('item', { side });
    node.scale = 0.2;
    this.stage.tween(node, { scale: 1 }, 0.18, 'backOut');
    this.current = { node, side };
  }

  protected override step(): void {
    // Gentle idle bob of the item waiting to be sorted.
    if (this.current && !this.dragging)
      this.current.node.y = this.itemY + Math.sin(this.elapsed * 5) * 6;
  }

  private drop(side: -1 | 1): void {
    const item = this.current!;
    this.current = null;
    const target = side < 0 ? 110 : this.stage.width - 110;
    const bin = this.bins[side < 0 ? 0 : 1];
    if (side !== item.side) {
      this.stage.tween(item.node, { x: target }, 0.1);
      bin.setStyle({ fill: mix(NEON.red, NEON.panel, 0.55), stroke: NEON.red, strokeAlpha: 1 });
      this.lose();
      return;
    }
    this.ctx.sfx('pop');
    bin.scale = 1.06;
    this.stage.tween(bin, { scale: 1 }, 0.25, 'backOut');
    this.stage.burst(target, this.itemY, item.node.style.fill ?? NEON.white, 6);
    this.stage.tween(item.node, { x: target, scale: 0.4, alpha: 0 }, 0.14, 'quadIn', () =>
      item.node.destroy(),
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
  stage: import('../sdk/Stage').Stage,
  node: StageNode,
  toX: number,
  step: (dt: number) => void,
) {
  stage.pointerDown(node.x, node.y);
  stage.pointerMove((node.x + toX) / 2, node.y);
  step(1 / 60);
  stage.pointerMove(toX, node.y);
  stage.pointerUp(toX, node.y);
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
        drag(stage, g.current.node, g.current.side < 0 ? 100 : stage.width - 100, step);
      }
    },
    fail(game, stage, step) {
      const g = game as SortGame;
      if (g.current)
        drag(stage, g.current.node, g.current.side < 0 ? stage.width - 100 : 100, step);
    },
  },
});
