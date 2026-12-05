import type { Rng } from '../../core/rng';
import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { RectNode, StageNode, TextNode } from '../sdk/Stage';

/**
 * SORTIE DE PARKING / CAR ESCAPE - a rush-hour sliding puzzle on a 6x6 lot.
 * Drag cars and trucks along their axis to free the red car through the exit
 * on the right. Every puzzle is generated with a BFS-proven minimal number of
 * moves (one move = one vehicle slid any distance).
 */
const LEVELS = [
  { minMoves: 2, maxMoves: 4, vehicles: 7, time: 15 },
  { minMoves: 3, maxMoves: 5, vehicles: 8, time: 15.5 },
  { minMoves: 4, maxMoves: 6, vehicles: 9, time: 16 },
  { minMoves: 5, maxMoves: 8, vehicles: 10, time: 17 },
  { minMoves: 6, maxMoves: 9, vehicles: 11, time: 18 },
];

export const N = 6;
/** Row of the red car and of the exit. */
export const EXIT_ROW = 2;
/** Red car position when it touches the exit. */
export const GOAL = N - 2;
const MAX_STATES = 25000;
const CELL = 100;

export interface Vehicle {
  horiz: boolean;
  len: number;
  /** Row (horizontal) or column (vertical). */
  fixed: number;
}

export interface Puzzle {
  vehicles: Vehicle[];
  start: number[];
  optimal: number;
  /** Distance (in moves) to the goal of every state of the start's component. */
  dist: Map<number, number>;
}

export function encode(pos: readonly number[]): number {
  let k = 0;
  for (let i = pos.length - 1; i >= 0; i--) k = k * N + pos[i];
  return k;
}

export function decode(key: number, count: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    out.push(key % N);
    key = Math.floor(key / N);
  }
  return out;
}

function occupancy(vs: readonly Vehicle[], pos: readonly number[], skip = -1): Uint8Array {
  const g = new Uint8Array(N * N);
  vs.forEach((v, i) => {
    if (i === skip) return;
    for (let k = 0; k < v.len; k++) {
      const r = v.horiz ? v.fixed : pos[i] + k;
      const c = v.horiz ? pos[i] + k : v.fixed;
      g[r * N + c] = 1;
    }
  });
  return g;
}

/** Free range [min, max] of the start index of vehicle i (others fixed). */
export function slideRange(vs: readonly Vehicle[], pos: readonly number[], i: number): number[] {
  const g = occupancy(vs, pos, i);
  const v = vs[i];
  const free = (p: number) => {
    const r = v.horiz ? v.fixed : p;
    const c = v.horiz ? p : v.fixed;
    return g[r * N + c] === 0;
  };
  let lo = pos[i];
  while (lo > 0 && free(lo - 1)) lo--;
  let hi = pos[i];
  while (hi + v.len < N && free(hi + v.len)) hi++;
  return [lo, hi];
}

export function neighbors(vs: readonly Vehicle[], pos: readonly number[]): number[][] {
  const out: number[][] = [];
  for (let i = 0; i < vs.length; i++) {
    const [lo, hi] = slideRange(vs, pos, i);
    for (let p = lo; p <= hi; p++) {
      if (p === pos[i]) continue;
      const next = pos.slice();
      next[i] = p;
      out.push(next);
    }
  }
  return out;
}

const POW: number[] = [];
for (let i = 0, v = 1; i < 16; i++, v *= N) POW.push(v);

/**
 * Calls `visit` with the key of every state one move away from `key`.
 * Allocation-free hot path of the BFS (one occupancy grid per state).
 */
function expand(
  vs: readonly Vehicle[],
  key: number,
  pos: Int8Array,
  grid: Uint8Array,
  visit: (k: number) => void,
): void {
  let rest = key;
  for (let i = 0; i < vs.length; i++) {
    pos[i] = rest % N;
    rest = Math.floor(rest / N);
  }
  grid.fill(0);
  for (let i = 0; i < vs.length; i++) {
    const v = vs[i];
    for (let k = 0; k < v.len; k++) {
      grid[v.horiz ? v.fixed * N + pos[i] + k : (pos[i] + k) * N + v.fixed] = 1;
    }
  }
  for (let i = 0; i < vs.length; i++) {
    const v = vs[i];
    const p0 = pos[i];
    const cell = (p: number) => (v.horiz ? v.fixed * N + p : p * N + v.fixed);
    for (let p = p0 - 1; p >= 0 && !grid[cell(p)]; p--) visit(key + (p - p0) * POW[i]);
    for (let p = p0 + 1; p + v.len <= N && !grid[cell(p + v.len - 1)]; p++) {
      visit(key + (p - p0) * POW[i]);
    }
  }
}

/**
 * Explores the start's component and returns the moves-to-goal of each state
 * (null if the component is too big or has no goal).
 */
export function solveAll(
  vs: readonly Vehicle[],
  start: readonly number[],
): Map<number, number> | null {
  const pos = new Int8Array(vs.length);
  const grid = new Uint8Array(N * N);
  const k0 = encode(start);
  const seen = new Set<number>([k0]);
  const queue: number[] = [k0];
  let overflow = false;
  for (let qi = 0; qi < queue.length && !overflow; qi++) {
    expand(vs, queue[qi], pos, grid, (k) => {
      if (seen.has(k)) return;
      if (seen.size >= MAX_STATES) overflow = true;
      seen.add(k);
      queue.push(k);
    });
  }
  if (overflow) return null;
  const dist = new Map<number, number>();
  const q2: number[] = [];
  for (const k of queue) {
    if (k % N === GOAL) {
      dist.set(k, 0);
      q2.push(k);
    }
  }
  if (!q2.length) return null;
  for (let qi = 0; qi < q2.length; qi++) {
    const d = dist.get(q2[qi])! + 1;
    expand(vs, q2[qi], pos, grid, (k) => {
      if (!dist.has(k)) {
        dist.set(k, d);
        q2.push(k);
      }
    });
  }
  return dist;
}

/** Random lot: the red car first, then up to `count` other vehicles. */
function randomLot(rng: Rng, count: number): { vs: Vehicle[]; pos: number[] } {
  const vs: Vehicle[] = [{ horiz: true, len: 2, fixed: EXIT_ROW }];
  const pos = [rng.int(0, 2)];
  for (let tries = 0; tries < 300 && vs.length < count + 1; tries++) {
    const horiz = rng.chance(0.5);
    const len = rng.chance(0.3) ? 3 : 2;
    const fixed = rng.int(0, N - 1);
    if (horiz && fixed === EXIT_ROW) continue;
    const p = rng.int(0, N - len);
    const g = occupancy(vs, pos);
    let ok = true;
    for (let k = 0; k < len && ok; k++) {
      const r = horiz ? fixed : p + k;
      const c = horiz ? p + k : fixed;
      if (g[r * N + c]) ok = false;
    }
    if (!ok) continue;
    vs.push({ horiz, len, fixed });
    pos.push(p);
  }
  return { vs, pos };
}

/** Generates a puzzle whose minimal solution is within [minMoves, maxMoves]. */
export function generatePuzzle(
  rng: Rng,
  vehicles: number,
  minMoves: number,
  maxMoves: number,
): Puzzle {
  let best: Puzzle | null = null;
  let bestGap = Infinity;
  for (let attempt = 0; attempt < 400; attempt++) {
    const { vs, pos } = randomLot(rng, vehicles);
    const dist = solveAll(vs, pos);
    if (!dist) continue;
    // Any state of the component may serve as the start: pick a distance in range.
    const want = rng.int(minMoves, maxMoves);
    const byDist = new Map<number, number[]>();
    for (const [k, d] of dist) {
      if (!byDist.has(d)) byDist.set(d, []);
      byDist.get(d)!.push(k);
    }
    const ds = [...byDist.keys()].sort((a, b) => Math.abs(a - want) - Math.abs(b - want) || b - a);
    const d = ds[0];
    const gap = d < minMoves ? minMoves - d : d > maxMoves ? d - maxMoves : 0;
    if (gap < bestGap) {
      const keys = byDist.get(d)!;
      // Deterministic pick (Map order follows the BFS order).
      const start = decode(keys[rng.int(0, keys.length - 1)], vs.length);
      best = { vehicles: vs, start, optimal: d, dist };
      bestGap = gap;
      if (gap === 0) break;
    }
  }
  if (!best) throw new Error('car-escape: no puzzle generated');
  return best;
}

// --- Game ----------------------------------------------------------------------

interface Part {
  node: StageNode;
  dx: number;
  dy: number;
}

export interface Car {
  index: number;
  v: Vehicle;
  /** Visual position (cells, float) of the start index along the axis. */
  vis: number;
  body: RectNode;
  parts: Part[];
}

const COLORS = [NEON.cyan, NEON.yellow, NEON.green, NEON.orange, NEON.purple, NEON.blue];

export class CarEscapeGame extends MiniGame {
  puzzle!: Puzzle;
  pos: number[] = [];
  cars: Car[] = [];
  moves = 0;
  x0 = 0;
  y0 = 0;
  private drag: { car: Car; px: number; py: number; from: number; lo: number; hi: number } | null =
    null;
  private pending: Car | null = null;
  private counter!: TextNode;
  private exiting = false;

  protected setup(): void {
    const p = levelParams(LEVELS, this.difficulty);
    this.timeLimit = p.time;
    this.puzzle = generatePuzzle(
      this.rng,
      Math.round(p.vehicles),
      Math.round(p.minMoves),
      Math.round(p.maxMoves),
    );
    this.pos = this.puzzle.start.slice();
    this.x0 = this.stage.cx - (N * CELL) / 2;
    this.y0 = Math.round(Math.max(170, this.stage.height * 0.53 - (N * CELL) / 2));
    this.drawLot();
    this.puzzle.vehicles.forEach((v, i) => this.cars.push(this.makeCar(i, v)));
    this.stage.onPointerDown((x, y) => this.down(x, y));
    this.stage.onPointerMove((x, y) => this.move(x, y));
    this.stage.onPointerUp(() => this.up());
  }

  /** Remaining optimal moves from the current position. */
  get remaining(): number {
    return this.puzzle.dist.get(encode(this.pos)) ?? -1;
  }

  private drawLot(): void {
    const S = this.stage;
    const size = N * CELL;
    const cx = this.x0 + size / 2;
    const cy = this.y0 + size / 2;
    S.rect(cx, cy, size + 40, size + 40, {
      fill: mix(NEON.panel, NEON.purple, 0.25),
      radius: 40,
      shadow: 10,
      shine: true,
    }).setDepth(1);
    const exitY = this.y0 + (EXIT_ROW + 0.5) * CELL;
    // Exit lane through the right wall, with green chevrons.
    S.rect(this.x0 + size + 40, exitY, 100, CELL - 8, {
      fill: mix(NEON.green, NEON.panel, 0.6),
      radius: 20,
    }).setDepth(2);
    for (const k of [0, 1]) {
      S.poly(this.x0 + size + 34 + k * 30, exitY, [-10, -20, 8, 0, -10, 20, -2, 0], {
        fill: NEON.green,
        fillAlpha: 0.9,
      }).setDepth(3);
    }
    const asphalt = mix(NEON.bg, NEON.panel, 0.55);
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        S.rect(this.x0 + (c + 0.5) * CELL, this.y0 + (r + 0.5) * CELL, CELL - 8, CELL - 8, {
          fill: r === EXIT_ROW ? mix(asphalt, NEON.red, 0.08) : asphalt,
          radius: 16,
        }).setDepth(4);
      }
    }
    // HUD: moves counter.
    S.rect(S.cx, 62, 250, 80, { fill: NEON.panel, radius: 40, shadow: 5, shine: true }).setDepth(
      500,
    );
    S.rect(S.cx - 76, 62, 50, 30, { fill: NEON.red, radius: 10, shine: true }).setDepth(501);
    this.counter = S.text(S.cx + 24, 62, '0', { size: 40, color: NEON.white }).setDepth(501);
  }

  private makeCar(index: number, v: Vehicle): Car {
    const S = this.stage;
    const red = index === 0;
    const color = red ? NEON.red : COLORS[(index * 5) % COLORS.length];
    const facing = red ? 1 : this.rng.chance(0.5) ? 1 : -1;
    const L = v.len * CELL - 16;
    const W = CELL - 24;
    const depth = 10 + index;
    const parts: Part[] = [];
    // (along, across, sizeAlong, sizeAcross) -> node in the vehicle's frame.
    const add = <T extends StageNode>(
      make: (w: number, h: number) => T,
      a: number,
      b: number,
      sa: number,
      sb: number,
      d: number,
    ): T => {
      const node = v.horiz ? make(sa, sb) : make(sb, sa);
      node.setDepth(depth + d);
      parts.push(v.horiz ? { node, dx: a * facing, dy: b } : { node, dx: b, dy: a * facing });
      return node;
    };
    const rect =
      (fill: number, radius: number, extra = {}) =>
      (w: number, h: number) =>
        S.rect(0, 0, w, h, { fill, radius, ...extra });
    const tire = mix(NEON.bg, NEON.white, 0.05);
    const axles = v.len === 3 ? [-0.36, 0, 0.36] : [-0.3, 0.3];
    for (const k of axles) add(rect(tire, 6), k * L, 0, 22, W + 14, 0);
    const body = add(rect(color, 22, { shadow: 6, shine: true }), 0, 0, L, W, 0.1);
    const glass = mix(NEON.bg, NEON.cyan, 0.4);
    const light = mix(NEON.yellow, NEON.white, 0.6);
    if (v.len === 2) {
      add(rect(glass, 9), L * 0.17, 0, L * 0.15, W * 0.76, 0.2);
      add(rect(mix(color, NEON.white, 0.28), 12), -L * 0.05, 0, L * 0.3, W * 0.7, 0.2);
      add(rect(glass, 7), -L * 0.29, 0, L * 0.09, W * 0.66, 0.2);
    } else {
      add(rect(mix(color, NEON.white, 0.15), 14), L * 0.35, 0, L * 0.26, W * 0.9, 0.2);
      add(rect(glass, 7), L * 0.42, 0, L * 0.07, W * 0.74, 0.3);
      add(rect(mix(color, NEON.white, 0.45), 14), -L * 0.15, 0, L * 0.62, W * 0.9, 0.2);
      add(rect(mix(color, NEON.bg, 0.15), 3), -L * 0.15, 0, L * 0.5, 8, 0.3);
    }
    for (const s of [-1, 1]) {
      add(
        (w, h) => S.circle(0, 0, Math.min(w, h) / 2, { fill: light }),
        L / 2 - 8,
        s * W * 0.3,
        14,
        14,
        0.3,
      );
    }
    body.hitPadding = 4;
    const car: Car = { index, v, vis: this.pos[index], body, parts };
    body.setTag(red ? 'red-car' : 'car', { index });
    body.onTap(() => {
      this.pending = car;
    });
    this.place(car);
    // Pop-in.
    for (const p of parts) {
      p.node.alpha = 0;
      this.stage.tween(p.node, { alpha: 1 }, 0.2, 'quadOut', undefined, index * 0.03);
    }
    return car;
  }

  /** Center of the vehicle for a (float) start index. */
  centerOf(car: Car, at = car.vis): { x: number; y: number } {
    const v = car.v;
    const along = (at + v.len / 2) * CELL;
    const across = (v.fixed + 0.5) * CELL;
    return v.horiz
      ? { x: this.x0 + along, y: this.y0 + across }
      : { x: this.x0 + across, y: this.y0 + along };
  }

  private place(car: Car): void {
    const c = this.centerOf(car);
    for (const p of car.parts) {
      p.node.x = c.x + p.dx;
      p.node.y = c.y + p.dy;
    }
  }

  private down(x: number, y: number): void {
    const car = this.pending;
    this.pending = null;
    if (!car || this.finished || this.exiting) return;
    const [lo, hi] = slideRange(this.puzzle.vehicles, this.pos, car.index);
    this.drag = { car, px: x, py: y, from: this.pos[car.index], lo, hi };
    this.ctx.sfx('tap');
    for (const p of car.parts) p.node.depth += 50;
  }

  private move(x: number, y: number): void {
    const d = this.drag;
    if (!d) return;
    const delta = (d.car.v.horiz ? x - d.px : y - d.py) / CELL;
    d.car.vis = Math.max(d.lo, Math.min(d.hi, d.from + delta));
    this.place(d.car);
  }

  private up(): void {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    for (const p of d.car.parts) p.node.depth -= 50;
    const to = Math.round(d.car.vis);
    if (to === d.from) return;
    this.pos[d.car.index] = to;
    this.moves++;
    this.counter.setText(String(this.moves));
    this.counter.scale = 1.3;
    this.stage.tween(this.counter, { scale: 1 }, 0.2, 'backOut');
    this.ctx.haptic('light');
    if (d.car.index === 0 && to === GOAL) this.escape(d.car);
  }

  private escape(car: Car): void {
    this.exiting = true;
    this.ctx.sfx('whoosh');
    const c = this.centerOf(car, GOAL);
    this.stage.burst(c.x + CELL, c.y, NEON.green, 12, 340);
    // The red car drives out through the exit (stage tweens outlive the result).
    for (const p of car.parts) {
      const x = c.x + p.dx + this.stage.width;
      this.stage.tween(p.node, { x }, 0.6, 'quadIn', undefined, 0.08);
    }
    this.win(this.moves <= this.puzzle.optimal);
  }

  protected override step(dt: number): void {
    const k = Math.min(1, dt * 22);
    for (const car of this.cars) {
      if (this.drag?.car === car) continue;
      const target = this.pos[car.index];
      if (Math.abs(car.vis - target) > 0.001) {
        car.vis += (target - car.vis) * k;
        this.place(car);
      }
    }
  }

  override destroy(): void {
    this.drag = null;
    super.destroy();
  }
}

/** Driver helper: the next optimal move as (car index, new start index). */
export function nextMove(g: CarEscapeGame): [number, number] | null {
  const d = g.remaining;
  if (d <= 0) return null;
  for (const nb of neighbors(g.puzzle.vehicles, g.pos)) {
    if (g.puzzle.dist.get(encode(nb)) === d - 1) {
      const i = nb.findIndex((p, k) => p !== g.pos[k]);
      return [i, nb[i]];
    }
  }
  return null;
}

export default defineMiniGame({
  id: 'car-escape',
  name: { fr: 'Sortie de parking', en: 'Car Escape' },
  category: 'puzzle',
  instruction: { fr: 'Libère la voiture rouge !', en: 'Free the red car!' },
  help: {
    fr: 'Fais glisser les véhicules dans leur sens pour ouvrir la sortie à la voiture rouge.',
    en: 'Slide the vehicles along their lanes to clear the exit for the red car.',
  },
  create: () => new CarEscapeGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.25),
  simulateDuration: (skill, d) => levelParams(LEVELS, d).time * (0.85 - 0.35 * skill),
  testDriver: {
    solve(game, stage, step) {
      const g = game as CarEscapeGame;
      for (let i = 0; i < 200 && !g.finished; i++) {
        const mv = nextMove(g);
        if (mv) {
          const car = g.cars[mv[0]];
          const from = g.centerOf(car, g.pos[mv[0]]);
          const to = g.centerOf(car, mv[1]);
          stage.pointerDown(from.x, from.y);
          stage.pointerMove((from.x + to.x) / 2, (from.y + to.y) / 2);
          stage.pointerMove(to.x, to.y);
          stage.pointerUp(to.x, to.y);
        }
        for (let f = 0; f < 9 && !g.finished; f++) step(1 / 60);
      }
    },
  },
});
