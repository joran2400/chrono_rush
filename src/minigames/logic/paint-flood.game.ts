import type { Rng } from '../../core/rng';
import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { durationFromLimit, levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { AvatarNode, CircleNode, RectNode, TextNode } from '../sdk/Stage';

/**
 * PEINTURE / PAINT FLOOD - the paint zone starts in the top-left corner. Tap a
 * paint pot: the whole zone takes that color and swallows every touching cell
 * of the same color. Make the whole board one color within the move budget.
 *
 * Fairness: a beam search plans a solution when the board is generated; the
 * budget is that plan's length plus a slack (always >= 1 move). The test
 * driver plays the plan through the pots. Harder levels: bigger board, more
 * colors, smaller slack, less time.
 */
const LEVELS = [
  { size: 5, colors: 3, slack: 3, time: 16 },
  { size: 5, colors: 4, slack: 2, time: 15.5 },
  { size: 6, colors: 4, slack: 2, time: 15.5 },
  { size: 7, colors: 4, slack: 1, time: 15.5 },
  { size: 7, colors: 5, slack: 1, time: 15 },
];

/** Clamped params: board <= 7x7, 5 colors, at least one spare move. */
export function floodParams(d: number): (typeof LEVELS)[number] {
  const p = levelParams(LEVELS, d);
  return {
    size: Math.min(7, Math.round(p.size)),
    colors: Math.min(5, Math.round(p.colors)),
    slack: Math.max(1, Math.round(p.slack)),
    time: p.time,
  };
}

/** Paint colors, well apart in hue and lightness. */
const PAINTS = [NEON.magenta, NEON.yellow, NEON.cyan, NEON.green, NEON.purple, NEON.orange];

/** Cells of the zone connected to the corner (cell 0), with their BFS distance. */
export function floodZone(grid: ArrayLike<number>, n: number): Map<number, number> {
  const c = grid[0];
  const dist = new Map<number, number>([[0, 0]]);
  const queue = [0];
  for (let q = 0; q < queue.length; q++) {
    const k = queue[q];
    const r = Math.floor(k / n);
    const col = k % n;
    const next = [
      r > 0 ? k - n : -1,
      r < n - 1 ? k + n : -1,
      col > 0 ? k - 1 : -1,
      col < n - 1 ? k + 1 : -1,
    ];
    for (const m of next) {
      if (m >= 0 && grid[m] === c && !dist.has(m)) {
        dist.set(m, (dist.get(k) ?? 0) + 1);
        queue.push(m);
      }
    }
  }
  return dist;
}

/** New grid after painting the corner zone with `color`. */
export function applyPaint(grid: ArrayLike<number>, n: number, color: number): Uint8Array {
  const out = Uint8Array.from(grid as ArrayLike<number>);
  for (const k of floodZone(grid, n).keys()) out[k] = color;
  return out;
}

export function isUniform(grid: ArrayLike<number>): boolean {
  for (let i = 1; i < grid.length; i++) if (grid[i] !== grid[0]) return false;
  return true;
}

/** Beam search: a short sequence of colors that makes the board uniform. */
export function planFlood(grid: ArrayLike<number>, n: number, colors: number, beam = 48): number[] {
  interface Node {
    g: Uint8Array;
    moves: number[];
    score: number;
  }
  const score = (g: Uint8Array): number => {
    const zone = floodZone(g, n);
    const left = new Set<number>();
    for (let i = 0; i < g.length; i++) if (!zone.has(i)) left.add(g[i]);
    return zone.size - 4 * left.size;
  };
  let layer: Node[] = [{ g: Uint8Array.from(grid as ArrayLike<number>), moves: [], score: 0 }];
  for (let depth = 0; depth < n * n; depth++) {
    const next: Node[] = [];
    const seen = new Set<string>();
    for (const node of layer) {
      for (let c = 0; c < colors; c++) {
        if (c === node.g[0]) continue;
        const g = applyPaint(node.g, n, c);
        const moves = [...node.moves, c];
        if (isUniform(g)) return moves;
        const key = g.join('');
        if (seen.has(key)) continue;
        seen.add(key);
        next.push({ g, moves, score: score(g) });
      }
    }
    next.sort((a, b) => b.score - a.score);
    layer = next.slice(0, beam);
  }
  return [];
}

export interface FloodBoard {
  grid: Uint8Array;
  plan: number[];
}

/** Random board (not trivial: the plan needs at least `colors` moves). */
export function generateFlood(rng: Rng, n: number, colors: number): FloodBoard {
  let best: FloodBoard | null = null;
  for (let attempt = 0; attempt < 30; attempt++) {
    const grid = new Uint8Array(n * n);
    for (let i = 0; i < grid.length; i++) grid[i] = rng.int(0, colors - 1);
    if (floodZone(grid, n).size > 3) continue;
    const plan = planFlood(grid, n, colors);
    if (plan.length === 0) continue;
    const board = { grid, plan };
    if (plan.length >= colors) return board;
    if (!best || plan.length > best.plan.length) best = board;
  }
  if (best) return best;
  // Fallback (never seen): stripes, solved by painting each color in turn.
  const grid = new Uint8Array(n * n);
  for (let i = 0; i < grid.length; i++) grid[i] = Math.floor(i / n) % colors;
  return { grid, plan: planFlood(grid, n, colors) };
}

export class PaintFloodGame extends MiniGame {
  n = 5;
  colors = 3;
  grid: Uint8Array = new Uint8Array(0);
  /** Planned solution (color indices) and the move budget. */
  plan: number[] = [];
  budget = 0;
  used = 0;
  private paints: number[] = [];
  private cells: RectNode[] = [];
  private pots: CircleNode[] = [];
  private potRings: CircleNode[] = [];
  private counter!: TextNode;
  private avatar!: AvatarNode;
  private drop!: CircleNode;
  private cell = 80;
  private ox = 0;
  private oy = 0;

  protected setup(): void {
    const p = floodParams(this.difficulty);
    this.n = p.size;
    this.colors = p.colors;
    this.timeLimit = p.time;
    const board = generateFlood(this.rng, this.n, this.colors);
    this.grid = board.grid;
    this.plan = board.plan;
    this.budget = board.plan.length + p.slack;
    this.paints = this.rng.shuffle(PAINTS).slice(0, this.colors);
    this.draw();
    this.refresh(new Map(), true);
  }

  private draw(): void {
    const s = this.stage;
    const n = this.n;
    const W = s.width;
    const H = s.height;
    const top = 210;
    const potsH = 190;
    this.cell = Math.min(96, (W - 80) / n, (H - top - potsH - 30) / n);
    const size = this.cell * n;
    this.ox = W / 2 - size / 2 + this.cell / 2;
    this.oy = top + Math.max(0, (H - top - potsH - size) / 2) + this.cell / 2;

    this.counter = s.text(W / 2, 80, '', { size: 46, color: NEON.white });
    s.rect(W / 2, this.oy - this.cell / 2 + size / 2, size + 28, size + 28, {
      fill: NEON.panel,
      radius: 26,
      shadow: 10,
    });
    for (let k = 0; k < n * n; k++) {
      const c = s.rect(this.cx(k), this.cy(k), this.cell - 7, this.cell - 7, {
        fill: this.paints[this.grid[k]],
        radius: this.cell * 0.2,
        shine: true,
      });
      c.setTag('cell', { index: k });
      c.scale = 0.6;
      s.tween(c, { scale: 1 }, 0.3, 'backOut', undefined, ((k % n) + Math.floor(k / n)) * 0.02);
      this.cells.push(c);
    }
    // The painter pours into the corner from above the board.
    const ax = this.cx(0);
    const ay = this.oy - this.cell / 2 - 14 - 46;
    this.avatar = s.avatar(ax, ay, 40).setDepth(5).setTag('player');
    this.drop = s
      .circle(ax + 34, ay + 34, 11, { fill: this.paints[this.grid[0]], shadow: 3, shine: true })
      .setDepth(6);

    // Paint pots.
    const potR = Math.min(56, (W - 80) / this.colors / 2 - 10);
    const py = H - potsH / 2 - 10;
    for (let c = 0; c < this.colors; c++) {
      const x = W / 2 + (c - (this.colors - 1) / 2) * (potR * 2 + 22);
      const ring = s.circle(x, py, potR + 9, {
        fill: NEON.white,
        fillAlpha: 0,
        stroke: NEON.white,
        strokeWidth: 5,
      });
      const pot = s.circle(x, py, potR, {
        fill: this.paints[c],
        shadow: 7,
        shine: true,
        stroke: mix(this.paints[c], NEON.white, 0.5),
        strokeWidth: 4,
      });
      pot.setTag('pot', { color: c });
      pot.hitPadding = 8;
      pot.onTap(() => this.paint(c));
      this.pots.push(pot);
      this.potRings.push(ring);
    }
  }

  private cx(k: number): number {
    return this.ox + (k % this.n) * this.cell;
  }

  private cy(k: number): number {
    return this.oy + Math.floor(k / this.n) * this.cell;
  }

  /** Updates the counter, the pots and the zone outline; recolors cells. */
  private refresh(fresh: Map<number, number>, instant = false): void {
    const left = this.budget - this.used;
    const fr = `${left} coup${left > 1 ? 's' : ''}`;
    const en = `${left} move${left > 1 ? 's' : ''}`;
    this.counter.setText(this.ctx.lang === 'fr' ? fr : en);
    this.counter.setColor(left <= 1 ? NEON.orange : NEON.white);
    const current = this.grid[0];
    this.pots.forEach((pot, c) => {
      pot.alpha = c === current ? 0.35 : 1;
      this.potRings[c].visible = c === current;
      this.potRings[c].x = pot.x;
    });
    const zone = floodZone(this.grid, this.n);
    this.cells.forEach((cell, k) => {
      const inZone = zone.has(k);
      const apply = () =>
        cell.setStyle({
          fill: this.paints[this.grid[k]],
          stroke: NEON.white,
          strokeWidth: inZone ? 6 : 0,
          strokeAlpha: inZone ? 0.95 : 0,
        });
      const d = zone.get(k);
      if (instant || d === undefined) apply();
      else this.stage.delay(d * 0.025, apply);
      if (fresh.has(k)) {
        this.stage.delay((d ?? 0) * 0.025, () => {
          cell.scale = 1.18;
          this.stage.tween(cell, { scale: 1 }, 0.25, 'backOut');
        });
      }
    });
    this.drop.setFill(this.paints[current]);
  }

  private paint(c: number): void {
    if (this.finished) return;
    if (c === this.grid[0]) {
      this.ctx.sfx('tick');
      const pot = this.pots[c];
      pot.scale = 0.9;
      this.stage.tween(pot, { scale: 1 }, 0.2, 'backOut');
      return;
    }
    const before = floodZone(this.grid, this.n);
    this.grid = applyPaint(this.grid, this.n, c);
    this.used++;
    const after = floodZone(this.grid, this.n);
    const fresh = new Map<number, number>();
    for (const [k, d] of after) if (!before.has(k)) fresh.set(k, d);
    this.ctx.sfx(fresh.size >= 3 ? 'pop' : 'tap');
    this.ctx.haptic('light');
    const pot = this.pots[c];
    pot.scale = 1.2;
    this.stage.tween(pot, { scale: 1 }, 0.3, 'backOut');
    this.drop.y = this.avatar.y + 20;
    this.stage.tween(this.drop, { y: this.avatar.y + 34 }, 0.25, 'backOut');
    this.avatar.mood = fresh.size >= 3 ? 'happy' : 'idle';
    this.refresh(fresh);

    if (isUniform(this.grid)) {
      this.avatar.mood = 'happy';
      this.cells.forEach((cell, k) => {
        const d = (k % this.n) + Math.floor(k / this.n);
        this.stage.tween(cell, { scale: 1.12 }, 0.15, 'quadOut', undefined, d * 0.03);
        this.stage.delay(d * 0.03 + 0.15, () => this.stage.tween(cell, { scale: 1 }, 0.2));
      });
      const mid = (this.n * this.n - 1) / 2;
      this.stage.burst(this.cx(mid), this.cy(mid), this.paints[c], 24, 520);
      this.win(this.used <= this.plan.length);
    } else if (this.used >= this.budget) {
      this.fail();
    }
  }

  private fail(): void {
    this.avatar.mood = 'sad';
    const zone = floodZone(this.grid, this.n);
    this.cells.forEach((cell, k) => {
      if (!zone.has(k)) cell.alpha = 0.45;
    });
    this.lose();
  }

  protected override onTimeout(): void {
    this.fail();
  }
}

export default defineMiniGame({
  id: 'paint-flood',
  name: { fr: 'Inondation', en: 'Paint Flood' },
  category: 'logic',
  instruction: { fr: 'Tout en une couleur !', en: 'Make it one color!' },
  help: {
    fr: 'Touche un pot : la zone du coin prend sa couleur et s’étend. Remplis tout à temps.',
    en: 'Tap a pot: the corner zone takes its color and spreads. Fill the board in time.',
  },
  create: () => new PaintFloodGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.15),
  simulateDuration: (skill, d) => durationFromLimit(skill, floodParams(d).time, 0.45, 0.85),
  testDriver: {
    solve(game, stage, step) {
      const g = game as PaintFloodGame;
      for (const c of g.plan.slice()) {
        if (g.finished) break;
        const pot = stage.find('pot').find((p) => p.data.color === c);
        if (pot) stage.tap(pot);
        step(0.3);
      }
    },
    fail(game, stage, step) {
      // Waste every move swapping between two pots.
      const g = game as PaintFloodGame;
      for (let i = 0; i < 60 && !g.finished; i++) {
        const c = g.grid[0] === 0 ? 1 : 0;
        if (i % 2 === 0) {
          const pot = stage.find('pot').find((p) => p.data.color === c);
          if (pot) stage.tap(pot);
        }
        step(0.1);
      }
      for (let i = 0; i < 2000 && !g.finished; i++) step(1 / 30);
    },
  },
});
