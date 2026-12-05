import type { Rng } from '../../core/rng';
import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { durationFromLimit, levelParams, logisticSuccess, MAX_DIFFICULTY } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { CircleNode, RectNode } from '../sdk/Stage';

/**
 * FLUX / FLOW - draw paths between dots of the same color. Paths cannot
 * cross; drawing over another path cuts it. Win when every pair is linked
 * (filling the whole board is not required).
 *
 * Fairness: boards are generated from K random, mutually disjoint
 * self-avoiding walks; only their ends are shown, so a solution always exists.
 * Harder levels: bigger board (up to 8x8), more pairs (up to 7), longer and
 * farther-apart pairs, less time per pair.
 */
const LEVELS = [
  { size: 5, pairs: 3, minLen: 4, minDist: 2, time: 13 },
  { size: 5, pairs: 4, minLen: 4, minDist: 3, time: 14 },
  { size: 6, pairs: 4, minLen: 5, minDist: 3, time: 15 },
  { size: 6, pairs: 5, minLen: 5, minDist: 3, time: 15.5 },
  { size: 7, pairs: 6, minLen: 6, minDist: 4, time: 16 },
];
/** Explicit row for MAX_DIFFICULTY (plain extrapolation would ask for too long paths). */
const HARDEST = { size: 8, pairs: 7, minLen: 6, minDist: 4, time: 17 };

function flowParams(d: number): (typeof LEVELS)[number] {
  if (d <= 1) return levelParams(LEVELS, d);
  const f = (Math.min(d, MAX_DIFFICULTY) - 1) / (MAX_DIFFICULTY - 1);
  const a = LEVELS[LEVELS.length - 1];
  return {
    size: a.size + (HARDEST.size - a.size) * f,
    pairs: a.pairs + (HARDEST.pairs - a.pairs) * f,
    minLen: a.minLen + (HARDEST.minLen - a.minLen) * f,
    minDist: a.minDist + (HARDEST.minDist - a.minDist) * f,
    time: a.time + (HARDEST.time - a.time) * f,
  };
}

/** Pair colors: well separated hues. */
const COLORS = [
  NEON.magenta,
  NEON.cyan,
  NEON.yellow,
  NEON.green,
  NEON.orange,
  NEON.purple,
  NEON.blue,
  NEON.white,
];

export interface FlowBoard {
  size: number;
  /** One solution path per pair (cell indices); the pair's dots are its two ends. */
  solution: number[][];
}

const manhattan = (n: number, a: number, b: number) =>
  Math.abs(Math.floor(a / n) - Math.floor(b / n)) + Math.abs((a % n) - (b % n));

function adj(n: number, k: number): number[] {
  const r = Math.floor(k / n);
  const c = k % n;
  const out: number[] = [];
  if (r > 0) out.push(k - n);
  if (r < n - 1) out.push(k + n);
  if (c > 0) out.push(k - 1);
  if (c < n - 1) out.push(k + 1);
  return out;
}

export function isAdjacent(n: number, a: number, b: number): boolean {
  return manhattan(n, a, b) === 1;
}

export function generateFlow(
  rng: Rng,
  size: number,
  pairs: number,
  minLen: number,
  minDist: number,
): FlowBoard {
  for (let attempt = 0; attempt < 300; attempt++) {
    const used = new Set<number>();
    const solution: number[][] = [];
    for (let k = 0; k < pairs; k++) {
      let found: number[] | null = null;
      for (let tries = 0; tries < 40 && !found; tries++) {
        const free = Array.from({ length: size * size }, (_, i) => i).filter((i) => !used.has(i));
        if (!free.length) break;
        const path = [rng.pick(free)];
        const want = rng.int(minLen, minLen + 4);
        while (path.length < want) {
          const head = path[path.length - 1];
          const opts = adj(size, head).filter((c) => !used.has(c) && !path.includes(c));
          if (!opts.length) break;
          path.push(rng.pick(opts));
        }
        if (path.length >= minLen && manhattan(size, path[0], path[path.length - 1]) >= minDist) {
          found = path;
        }
      }
      if (!found) break;
      for (const c of found) used.add(c);
      solution.push(found);
    }
    if (solution.length === pairs) return { size, solution };
  }
  // Fallback (never needed in practice): straight rows.
  const solution: number[][] = [];
  for (let k = 0; k < pairs; k++) {
    solution.push(Array.from({ length: size }, (_, c) => k * size + c));
  }
  return { size, solution };
}

export class FlowGame extends MiniGame {
  board!: FlowBoard;
  /** Pair index of the dot on each cell, -1 if none. */
  dots: number[] = [];
  /** Current drawn path of each pair (cell indices, starting from a dot). */
  paths: number[][] = [];
  cell = 0;
  ox = 0;
  oy = 0;
  private active = -1;
  private tiles: RectNode[] = [];
  private dotNodes: CircleNode[][] = [];
  private pathNodes: RectNode[] = [];
  private linked: boolean[] = [];

  protected setup(): void {
    const s = this.stage;
    const p = flowParams(this.difficulty);
    const size = Math.round(p.size);
    const pairs = Math.round(p.pairs);
    this.timeLimit = p.time;
    this.board = generateFlow(this.rng, size, pairs, Math.round(p.minLen), Math.round(p.minDist));
    this.dots = Array<number>(size * size).fill(-1);
    this.board.solution.forEach((path, k) => {
      this.dots[path[0]] = k;
      this.dots[path[path.length - 1]] = k;
    });
    this.paths = this.board.solution.map(() => []);
    this.linked = this.board.solution.map(() => false);

    this.cell = Math.min((s.width - 60) / size, (s.height - 300) / size, 130);
    const w = size * this.cell;
    this.ox = s.cx - w / 2;
    this.oy = Math.max(150, (s.height - w) / 2 + 20);

    s.rect(s.cx, this.oy + w / 2, w + 32, w + 32, {
      fill: mix(NEON.panel, NEON.bg, 0.2),
      radius: 32,
      shadow: 10,
    }).setDepth(1);
    for (let k = 0; k < size * size; k++) {
      const [x, y] = this.center(k);
      const t = s.rect(x, y, this.cell - 8, this.cell - 8, {
        fill: this.baseFill(),
        radius: this.cell * 0.2,
      });
      t.setDepth(2);
      t.scale = 0.5;
      t.alpha = 0;
      s.tween(t, { scale: 1, alpha: 1 }, 0.3, 'backOut', undefined, (k % size) * 0.02);
      this.tiles.push(t);
    }
    this.board.solution.forEach((path, k) => {
      const color = this.color(k);
      const nodes: CircleNode[] = [];
      for (const c of [path[0], path[path.length - 1]]) {
        const [x, y] = this.center(c);
        const halo = s.circle(x, y, this.cell * 0.4, { fill: color, fillAlpha: 0.22 });
        halo.setDepth(20);
        const d = s.circle(x, y, this.cell * 0.3, { fill: color, shadow: 6, shine: true });
        d.setDepth(21).setTag('dot', { pair: k, cell: c });
        d.scale = 0.2;
        s.tween(d, { scale: 1 }, 0.4, 'backOut', undefined, 0.15 + k * 0.06);
        nodes.push(halo, d);
      }
      this.dotNodes.push(nodes);
    });

    s.onPointerDown((x, y) => this.down(x, y));
    s.onPointerMove((x, y) => this.move(x, y));
    s.onPointerUp(() => {
      this.active = -1;
    });
  }

  private baseFill(): number {
    return mix(NEON.panelLight, NEON.panel, 0.5);
  }

  color(k: number): number {
    return COLORS[k % COLORS.length];
  }

  center(k: number): [number, number] {
    const n = this.board.size;
    return [this.ox + ((k % n) + 0.5) * this.cell, this.oy + (Math.floor(k / n) + 0.5) * this.cell];
  }

  cellAt(x: number, y: number): number {
    const n = this.board.size;
    const c = Math.floor((x - this.ox) / this.cell);
    const r = Math.floor((y - this.oy) / this.cell);
    if (c < 0 || r < 0 || c >= n || r >= n) return -1;
    return r * n + c;
  }

  /** Pair whose drawn path covers the cell, -1 if none. */
  owner(c: number): number {
    return this.paths.findIndex((p) => p.includes(c));
  }

  isComplete(k: number): boolean {
    const p = this.paths[k];
    return p.length >= 2 && this.dots[p[0]] === k && this.dots[p[p.length - 1]] === k;
  }

  private down(x: number, y: number): void {
    if (this.finished) return;
    const c = this.cellAt(x, y);
    if (c < 0) return;
    if (this.dots[c] >= 0) {
      const k = this.dots[c];
      this.paths[k] = [c];
      this.active = k;
      this.ctx.sfx('tap');
      this.refresh();
      return;
    }
    const k = this.owner(c);
    if (k >= 0) {
      this.paths[k] = this.paths[k].slice(0, this.paths[k].indexOf(c) + 1);
      this.active = k;
      this.refresh();
    }
  }

  private move(x: number, y: number): void {
    if (this.active < 0 || this.finished) return;
    const target = this.cellAt(x, y);
    if (target < 0) return;
    const n = this.board.size;
    let changed = false;
    for (let guard = 0; guard < 2 * n; guard++) {
      const path = this.paths[this.active];
      const head = path[path.length - 1];
      if (head === target) break;
      const dr = Math.floor(target / n) - Math.floor(head / n);
      const dc = (target % n) - (head % n);
      const next = Math.abs(dc) >= Math.abs(dr) ? head + Math.sign(dc) : head + Math.sign(dr) * n;
      if (!this.extend(this.active, next)) break;
      changed = true;
    }
    if (changed) this.refresh();
  }

  /** Tries to push `c` (adjacent to the head) on path k. */
  private extend(k: number, c: number): boolean {
    const path = this.paths[k];
    const at = path.indexOf(c);
    if (at >= 0) {
      this.paths[k] = path.slice(0, at + 1);
      return true;
    }
    if (this.isComplete(k)) return false;
    if (this.dots[c] >= 0 && this.dots[c] !== k) return false;
    const other = this.owner(c);
    if (other >= 0) {
      // Drawing over another path cuts it.
      this.paths[other] = this.paths[other].slice(0, this.paths[other].indexOf(c));
    }
    path.push(c);
    if (this.dots[c] === k) {
      this.ctx.sfx('good');
      this.ctx.haptic('light');
    }
    return true;
  }

  private refresh(): void {
    const s = this.stage;
    for (const nd of this.pathNodes) nd.destroy();
    this.pathNodes = [];
    this.tiles.forEach((t) => {
      if (t.style.fill !== this.baseFill()) t.setFill(this.baseFill());
    });
    const pw = this.cell * 0.34;
    this.paths.forEach((path, k) => {
      const col = this.color(k);
      for (const c of path) this.tiles[c].setFill(mix(col, NEON.panel, 0.72));
      for (let i = 1; i < path.length; i++) {
        const [ax, ay] = this.center(path[i - 1]);
        const [bx, by] = this.center(path[i]);
        const horiz = ay === by;
        const len = this.cell + pw;
        const seg = s.rect((ax + bx) / 2, (ay + by) / 2, horiz ? len : pw, horiz ? pw : len, {
          fill: col,
          radius: pw / 2,
          shadow: 3,
        });
        seg.setDepth(10);
        this.pathNodes.push(seg);
      }
      const done = this.isComplete(k);
      if (done && !this.linked[k]) {
        for (const nd of this.dotNodes[k]) {
          nd.scale = 1.35;
          s.tween(nd, { scale: 1 }, 0.35, 'backOut');
        }
        const [ex, ey] = this.center(path[path.length - 1]);
        s.burst(ex, ey, col, 10, 260);
      }
      this.linked[k] = done;
    });
    if (this.linked.every(Boolean)) {
      for (const t of this.tiles) {
        t.scale = 0.9;
        s.tween(t, { scale: 1 }, 0.3, 'backOut');
      }
      this.win(this.elapsed < this.timeLimit * 0.5);
    }
  }
}

export default defineMiniGame({
  id: 'flow',
  name: { fr: 'Flux', en: 'Flow' },
  category: 'logic',
  instruction: { fr: 'Relie les couleurs !', en: 'Link the colors!' },
  help: {
    fr: 'Trace un chemin entre chaque paire de points de même couleur, sans croisement.',
    en: 'Draw a path between each pair of same-colored dots, without crossing.',
  },
  create: () => new FlowGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.4),
  simulateDuration: (skill, d) => durationFromLimit(skill, flowParams(d).time, 0.45, 0.85),
  testDriver: {
    solve(game, stage, step) {
      const g = game as FlowGame;
      step(0.3);
      for (const path of g.board.solution) {
        const [x0, y0] = g.center(path[0]);
        stage.pointerDown(x0, y0);
        for (const c of path.slice(1)) {
          const [x, y] = g.center(c);
          stage.pointerMove(x, y);
          step(1 / 30);
        }
        const [xe, ye] = g.center(path[path.length - 1]);
        stage.pointerUp(xe, ye);
        step(0.1);
        if (g.finished) break;
      }
    },
  },
});
