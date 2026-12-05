import type { Rng } from '../../core/rng';
import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { durationFromLimit, levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { CircleNode, RectNode, TextNode } from '../sdk/Stage';

/**
 * RELIE-TOUT / CONNECT DOTS (LinkedIn "Zip"-like) - drag one continuous path
 * from 1, through the numbers in order, to the last number, covering EVERY
 * cell of the grid exactly once.
 *
 * Fairness: the puzzle is built from a random Hamiltonian path (serpentine
 * shuffled by thousands of random "backbite" moves); numbers are placed along
 * it and walls only ever sit on edges the path does not use, so it is always
 * solvable. Harder levels: bigger grid, more numbers, a few walls.
 */
const LEVELS = [
  { size: 5, numbers: 8, walls: 0, time: 22 },
  { size: 5, numbers: 9, walls: 0, time: 22 },
  { size: 6, numbers: 10, walls: 1, time: 27 },
  { size: 6, numbers: 11, walls: 2, time: 27 },
  { size: 7, numbers: 12, walls: 3, time: 33 },
];
const MAX_SIZE = 7;

export interface ZipPuzzle {
  size: number;
  /** Hamiltonian path (cell indices r * size + c) - the stored solution. */
  solution: number[];
  /** Number (1..X) shown on each cell, 0 if none. */
  numbers: number[];
  /** Number of numbered dots X. */
  count: number;
  /** Blocked edges, as "a-b" keys with a < b. */
  walls: Set<string>;
}

export const edgeKey = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);

export function neighbours(n: number, k: number): number[] {
  const r = Math.floor(k / n);
  const c = k % n;
  const out: number[] = [];
  if (r > 0) out.push(k - n);
  if (r < n - 1) out.push(k + n);
  if (c > 0) out.push(k - 1);
  if (c < n - 1) out.push(k + 1);
  return out;
}

export function adjacent(n: number, a: number, b: number): boolean {
  return Math.abs(Math.floor(a / n) - Math.floor(b / n)) + Math.abs((a % n) - (b % n)) === 1;
}

/** Random Hamiltonian path on an n x n grid: serpentine + random backbite moves. */
export function hamiltonianPath(rng: Rng, n: number): number[] {
  let path: number[] = [];
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) path.push(r * n + (r % 2 ? n - 1 - c : c));
  const pos = new Array<number>(n * n);
  const reindex = () => path.forEach((k, i) => (pos[k] = i));
  reindex();
  const moves = 60 * n * n;
  for (let m = 0; m < moves; m++) {
    // Backbite on the tail end (reversing first = backbite on the head end).
    if (rng.chance(0.5)) {
      path.reverse();
      reindex();
    }
    const last = path.length - 1;
    const end = path[last];
    const opts = neighbours(n, end).filter((k) => k !== path[last - 1]);
    const j = pos[rng.pick(opts)];
    // path[0..j] + reverse(path[j+1..last]) keeps a Hamiltonian path.
    let a = j + 1;
    let b = last;
    while (a < b) {
      [path[a], path[b]] = [path[b], path[a]];
      pos[path[a]] = a;
      pos[path[b]] = b;
      a++;
      b--;
    }
  }
  // Random symmetry for extra variety.
  if (rng.chance(0.5)) path = path.map((k) => (k % n) * n + Math.floor(k / n));
  return path;
}

export function generateZip(rng: Rng, size: number, count: number, walls: number): ZipPuzzle {
  const solution = hamiltonianPath(rng, size);
  const total = size * size;
  const numbers = new Array<number>(total).fill(0);
  // Number positions along the path: 0, ..., total - 1, evenly spread + jitter.
  const idx: number[] = [0];
  const step = (total - 1) / (count - 1);
  for (let k = 1; k < count - 1; k++) {
    const base = Math.round(k * step);
    const jitter = Math.floor(step / 3);
    let at = base + rng.int(-jitter, jitter);
    at = Math.max(idx[idx.length - 1] + 1, Math.min(total - 1 - (count - 1 - k), at));
    idx.push(at);
  }
  idx.push(total - 1);
  idx.forEach((at, k) => (numbers[solution[at]] = k + 1));

  // Walls on interior edges the solution does not use (preferably away from the numbers).
  const used = new Set<string>();
  for (let i = 1; i < total; i++) used.add(edgeKey(solution[i - 1], solution[i]));
  const calm: string[] = [];
  const near: string[] = [];
  for (let k = 0; k < total; k++)
    for (const j of neighbours(size, k))
      if (j > k && !used.has(edgeKey(k, j)))
        (numbers[k] || numbers[j] ? near : calm).push(edgeKey(k, j));
  const edges = [...rng.shuffle(calm), ...rng.shuffle(near)];
  const wallSet = new Set<string>(edges.slice(0, walls));
  return { size, solution, numbers, count, walls: wallSet };
}

/** True when `path` solves the puzzle (all cells once, numbers in order, ends on X). */
export function isSolution(p: ZipPuzzle, path: readonly number[]): boolean {
  const total = p.size * p.size;
  if (path.length !== total || new Set(path).size !== total) return false;
  let next = 1;
  for (let i = 0; i < path.length; i++) {
    if (i > 0) {
      if (!adjacent(p.size, path[i - 1], path[i])) return false;
      if (p.walls.has(edgeKey(path[i - 1], path[i]))) return false;
    }
    const v = p.numbers[path[i]];
    if (v) {
      if (v !== next) return false;
      next++;
    }
  }
  return next === p.count + 1 && p.numbers[path[path.length - 1]] === p.count;
}

/** Path color: a warm gradient from violet (start) to orange (end). */
function gradient(t: number): number {
  return t < 0.5
    ? mix(NEON.purple, NEON.magenta, t * 2)
    : mix(NEON.magenta, NEON.orange, (t - 0.5) * 2);
}

export class ConnectDotsGame extends MiniGame {
  puzzle!: ZipPuzzle;
  /** Current path (cell indices), always starting on the "1". */
  path: number[] = [];
  cell = 0;
  ox = 0;
  oy = 0;
  private dragging = false;
  private tiles: RectNode[] = [];
  private segs: RectNode[] = [];
  private dots: CircleNode[] = [];
  private dotCells: number[] = [];
  private headGlow!: CircleNode;
  private counter!: TextNode;

  protected setup(): void {
    const s = this.stage;
    const p = levelParams(LEVELS, this.difficulty);
    const size = Math.min(MAX_SIZE, Math.round(p.size));
    const count = Math.max(8, Math.round(p.numbers));
    this.timeLimit = p.time;
    this.puzzle = generateZip(this.rng, size, count, Math.round(p.walls));
    const total = size * size;

    this.cell = Math.min((s.width - 70) / size, (s.height - 300) / size, 122);
    const w = size * this.cell;
    this.ox = s.cx - w / 2;
    this.oy = Math.max(150, (s.height - w) / 2 + 30);

    this.counter = s.text(s.cx, this.oy - 62, `1 / ${total}`, { size: 34, color: NEON.dim });
    this.counter.setDepth(3);
    s.rect(s.cx, this.oy + w / 2, w + 30, w + 30, {
      fill: mix(NEON.panel, NEON.bg, 0.2),
      radius: 30,
      shadow: 10,
    }).setDepth(1);
    for (let k = 0; k < total; k++) {
      const [x, y] = this.center(k);
      const t = s.rect(x, y, this.cell - 7, this.cell - 7, {
        fill: this.baseFill(),
        radius: this.cell * 0.2,
      });
      t.setDepth(2);
      t.alpha = 0;
      t.scale = 0.6;
      s.tween(t, { scale: 1, alpha: 1 }, 0.3, 'backOut', undefined, (k % size) * 0.02);
      this.tiles.push(t);
    }
    // Walls: thick bars on the shared border of two cells.
    for (const key of this.puzzle.walls) {
      const [a, b] = key.split('-').map(Number);
      const [ax, ay] = this.center(a);
      const [bx, by] = this.center(b);
      const horiz = ay === by;
      const len = this.cell * 0.98;
      s.rect((ax + bx) / 2, (ay + by) / 2, horiz ? 12 : len, horiz ? len : 12, {
        fill: NEON.white,
        radius: 6,
        shadow: 4,
      }).setDepth(30);
    }
    // Path pool: one segment per step (reused).
    const pw = this.cell * 0.42;
    for (let i = 1; i < total; i++) {
      const seg = s.rect(s.cx, this.oy + w / 2, pw, pw, {
        fill: gradient(i / total),
        radius: pw / 2,
      });
      seg.setDepth(10);
      seg.visible = false;
      this.segs.push(seg);
    }
    this.headGlow = s.circle(0, 0, this.cell * 0.34, { fill: NEON.white, fillAlpha: 0.35 });
    this.headGlow.setDepth(11);
    // Numbered dots.
    const r = this.cell * 0.3;
    this.puzzle.numbers.forEach((v, k) => {
      if (!v) return;
      const [x, y] = this.center(k);
      const d = s.circle(x, y, r, {
        fill: NEON.bg,
        stroke: NEON.white,
        strokeWidth: 4,
        shadow: 4,
      });
      d.setDepth(20).setTag('zip-dot', { n: v, cell: k });
      const txt = s.text(x, y, String(v), { size: Math.round(r * 1.05), color: NEON.white });
      txt.setDepth(21);
      d.scale = 0.2;
      s.tween(d, { scale: 1 }, 0.4, 'backOut', undefined, 0.1 + v * 0.03);
      this.dots.push(d);
      this.dotCells.push(k);
    });
    this.path = [this.puzzle.solution[0]];
    this.refresh();

    s.onPointerDown((x, y) => this.down(x, y));
    s.onPointerMove((x, y) => this.move(x, y));
    s.onPointerUp(() => {
      this.dragging = false;
    });
  }

  private baseFill(): number {
    return mix(NEON.panelLight, NEON.panel, 0.45);
  }

  center(k: number): [number, number] {
    const n = this.puzzle.size;
    return [this.ox + ((k % n) + 0.5) * this.cell, this.oy + (Math.floor(k / n) + 0.5) * this.cell];
  }

  cellAt(x: number, y: number): number {
    const n = this.puzzle.size;
    const c = Math.floor((x - this.ox) / this.cell);
    const r = Math.floor((y - this.oy) / this.cell);
    if (c < 0 || r < 0 || c >= n || r >= n) return -1;
    return r * n + c;
  }

  /** Next number the path must reach. */
  get nextNumber(): number {
    let next = 1;
    for (const k of this.path) if (this.puzzle.numbers[k] === next) next++;
    return next;
  }

  private down(x: number, y: number): void {
    if (this.finished) return;
    const c = this.cellAt(x, y);
    if (c < 0) return;
    const at = this.path.indexOf(c);
    if (at >= 0) {
      // Grab the path anywhere: it is cut back to that cell.
      if (at < this.path.length - 1) {
        this.path = this.path.slice(0, at + 1);
        this.ctx.sfx('tick');
        this.refresh();
      }
      this.dragging = true;
      return;
    }
    if (adjacent(this.puzzle.size, this.path[this.path.length - 1], c)) {
      this.dragging = true;
      this.move(x, y);
    }
  }

  private move(x: number, y: number): void {
    if (!this.dragging || this.finished) return;
    const target = this.cellAt(x, y);
    if (target < 0) return;
    const n = this.puzzle.size;
    let changed = false;
    for (let guard = 0; guard < 2 * n; guard++) {
      const head = this.path[this.path.length - 1];
      if (head === target) break;
      const dr = Math.floor(target / n) - Math.floor(head / n);
      const dc = (target % n) - (head % n);
      const next = Math.abs(dc) >= Math.abs(dr) ? head + Math.sign(dc) : head + Math.sign(dr) * n;
      if (!this.extend(next)) break;
      changed = true;
    }
    if (changed) this.refresh();
  }

  /** Tries to move the path end onto `c` (adjacent to it). */
  private extend(c: number): boolean {
    const at = this.path.indexOf(c);
    if (at >= 0) {
      // Back onto the path: undo up to that cell.
      this.path = this.path.slice(0, at + 1);
      this.ctx.sfx('tick');
      return true;
    }
    const head = this.path[this.path.length - 1];
    const pz = this.puzzle;
    if (pz.walls.has(edgeKey(head, c))) return false;
    // The last number ends the path.
    if (pz.numbers[head] === pz.count) return false;
    const v = pz.numbers[c];
    if (v && v !== this.nextNumber) return false;
    this.path.push(c);
    if (v) {
      this.ctx.sfx('pop');
      this.ctx.haptic('light');
    } else this.ctx.sfx('tap');
    return true;
  }

  private refresh(): void {
    const s = this.stage;
    const pz = this.puzzle;
    const total = pz.size * pz.size;
    const inPath = new Set(this.path);
    this.tiles.forEach((t, k) => {
      const i = this.path.indexOf(k);
      const fill = i >= 0 ? mix(gradient(i / total), NEON.panel, 0.7) : this.baseFill();
      if (t.style.fill !== fill) t.setFill(fill);
    });
    const pw = this.cell * 0.42;
    this.segs.forEach((seg, j) => {
      const i = j + 1;
      if (i >= this.path.length) {
        seg.visible = false;
        return;
      }
      const [ax, ay] = this.center(this.path[i - 1]);
      const [bx, by] = this.center(this.path[i]);
      const horiz = ay === by;
      const len = this.cell + pw;
      seg.visible = true;
      seg.x = (ax + bx) / 2;
      seg.y = (ay + by) / 2;
      seg.setSize(horiz ? len : pw, horiz ? pw : len);
      const fill = gradient(i / total);
      if (seg.style.fill !== fill) seg.setFill(fill);
    });
    const [hx, hy] = this.center(this.path[this.path.length - 1]);
    this.headGlow.x = hx;
    this.headGlow.y = hy;
    const next = this.nextNumber;
    this.dots.forEach((d, i) => {
      const k = this.dotCells[i];
      const v = pz.numbers[k];
      const reached = inPath.has(k);
      const fill = reached ? gradient(this.path.indexOf(k) / total) : NEON.bg;
      const stroke = reached ? NEON.white : v === next ? NEON.yellow : NEON.white;
      if (d.style.fill !== fill || d.style.stroke !== stroke) d.setStyle({ fill, stroke });
    });
    this.counter.setText(`${this.path.length} / ${total}`);
    if (isSolution(pz, this.path)) {
      this.headGlow.visible = false;
      this.counter.setColor(NEON.green);
      this.tiles.forEach((t, k) => {
        t.scale = 0.88;
        s.tween(t, { scale: 1 }, 0.3, 'backOut', undefined, this.path.indexOf(k) * 0.006);
      });
      s.burst(hx, hy, NEON.orange, 14, 300);
      this.win(this.elapsed < this.timeLimit * 0.5);
    } else if (this.path.length === total) {
      this.counter.setColor(NEON.red);
    } else this.counter.setColor(NEON.dim);
  }

  protected override step(): void {
    if (this.headGlow.visible) this.headGlow.scale = 1 + 0.14 * Math.sin(this.elapsed * 8);
  }
}

export default defineMiniGame({
  id: 'connect-dots',
  name: { fr: 'Relie-tout', en: 'Connect Dots' },
  category: 'logic',
  instruction: { fr: 'Relie 1, 2, 3… partout !', en: 'Link 1, 2, 3… fill all!' },
  help: {
    fr: 'Trace un seul chemin qui suit les nombres dans l’ordre et passe par toutes les cases.',
    en: 'Draw one path through the numbers in order that covers every single cell.',
  },
  create: () => new ConnectDotsGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.2),
  simulateDuration: (skill, d) => durationFromLimit(skill, levelParams(LEVELS, d).time, 0.4, 0.8),
  testDriver: {
    solve(game, stage, step) {
      const g = game as ConnectDotsGame;
      step(0.3);
      const sol = g.puzzle.solution;
      const [x0, y0] = g.center(sol[0]);
      stage.pointerDown(x0, y0);
      for (const c of sol.slice(1)) {
        const [x, y] = g.center(c);
        stage.pointerMove(x, y);
        step(1 / 30);
        if (g.finished) break;
      }
      const [xe, ye] = g.center(sol[sol.length - 1]);
      stage.pointerUp(xe, ye);
      step(0.1);
    },
  },
});
