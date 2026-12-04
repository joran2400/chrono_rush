import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { DISTINCT, NEON } from '../sdk/palette';
import { drawShape, type ShapeKind } from '../sdk/shapes';
import type { StageNode, TextNode } from '../sdk/Stage';

/**
 * TRI / SORT - drag (or flick) each item into the matching bin, left or right.
 * Easy levels sort by color; harder ones sort by shape while colors lie.
 */
const LEVELS = [
  { items: 4, perItem: 2.2, byShape: 0.0 },
  { items: 5, perItem: 1.9, byShape: 0.0 },
  { items: 6, perItem: 1.6, byShape: 0.5 },
  { items: 8, perItem: 1.35, byShape: 1.0 },
  { items: 10, perItem: 1.15, byShape: 1.0 },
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
      this.stage.rect(x, height * 0.45, 190, 320, {
        fill: NEON.panel,
        stroke: this.byShape ? NEON.white : this.colors[i],
        strokeWidth: 6,
        radius: 24,
      });
      if (this.byShape)
        drawShape(this.stage, this.kinds[i], x, height * 0.45, 90, { fill: NEON.white });
      else this.stage.circle(x, height * 0.45, 50, { fill: this.colors[i] });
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
      stroke: NEON.white,
      strokeWidth: 4,
    });
    node.setTag('item', { side });
    node.scale = 0.2;
    this.stage.tween(node, { scale: 1 }, 0.12, 'backOut');
    this.current = { node, side };
  }

  private drop(side: -1 | 1): void {
    const item = this.current!;
    this.current = null;
    const target = side < 0 ? 110 : this.stage.width - 110;
    if (side !== item.side) {
      this.stage.tween(item.node, { x: target }, 0.1);
      this.lose();
      return;
    }
    this.ctx.sfx('pop');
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
  create: () => new SortGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 0.95),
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
