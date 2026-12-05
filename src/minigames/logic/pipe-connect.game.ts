import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { durationFromLimit, levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { Rng } from '../../core/rng';
import type { CircleNode, PolyNode, RectNode } from '../sdk/Stage';

/**
 * TUYAUX / PIPES - tap tiles to rotate them and connect the source (left) to
 * the drain (right). Boards come from a random self-avoiding path, so they
 * are always solvable; the path tiles are then scrambled. Harder levels add
 * decoy pipes on the other cells and a bigger, more winding board.
 * Water colors every pipe connected to the source, live.
 */
const LEVELS = [
  { cols: 4, rows: 4, pathFrac: 0.38, decoys: 0.0, time: 12 },
  { cols: 4, rows: 4, pathFrac: 0.44, decoys: 0.5, time: 12 },
  { cols: 5, rows: 5, pathFrac: 0.36, decoys: 0.7, time: 14 },
  { cols: 5, rows: 5, pathFrac: 0.42, decoys: 1.0, time: 14 },
  { cols: 5, rows: 6, pathFrac: 0.4, decoys: 1.0, time: 15 },
];

// Openings bitmask.
const N = 1;
const E = 2;
const S = 4;
const W = 8;
const DIRS = [
  { bit: N, dr: -1, dc: 0, opp: S },
  { bit: E, dr: 0, dc: 1, opp: W },
  { bit: S, dr: 1, dc: 0, opp: N },
  { bit: W, dr: 0, dc: -1, opp: E },
];

export type PipeKind = 'straight' | 'elbow' | 'tee';
const BASE: Record<PipeKind, number> = { straight: N | S, elbow: N | E, tee: N | E | S };

/** Mask after `rot` clockwise quarter turns. */
export function rotateMask(mask: number, rot: number): number {
  let m = mask;
  for (let i = 0; i < ((rot % 4) + 4) % 4; i++) m = ((m << 1) | (m >> 3)) & 15;
  return m;
}

export interface Tile {
  r: number;
  c: number;
  kind: PipeKind | null;
  rot: number;
  /** Rotation that puts it on the generated path (path tiles only). */
  target: number | null;
}

export interface PipeBoard {
  rows: number;
  cols: number;
  srcRow: number;
  dstRow: number;
  tiles: Tile[];
  path: Array<[number, number]>;
}

export function tileMask(t: Tile): number {
  return t.kind ? rotateMask(BASE[t.kind], t.rot) : 0;
}

/** Cells reached by water from the source (indices), and whether it reaches the drain. */
export function flow(b: PipeBoard): { reached: Set<number>; done: boolean } {
  const reached = new Set<number>();
  const start = b.srcRow * b.cols;
  if (!(tileMask(b.tiles[start]) & W)) return { reached, done: false };
  const queue = [start];
  reached.add(start);
  while (queue.length) {
    const k = queue.shift()!;
    const r = Math.floor(k / b.cols);
    const c = k % b.cols;
    const m = tileMask(b.tiles[k]);
    for (const d of DIRS) {
      if (!(m & d.bit)) continue;
      const nr = r + d.dr;
      const nc = c + d.dc;
      if (nr < 0 || nc < 0 || nr >= b.rows || nc >= b.cols) continue;
      const nk = nr * b.cols + nc;
      if (reached.has(nk) || !(tileMask(b.tiles[nk]) & d.opp)) continue;
      reached.add(nk);
      queue.push(nk);
    }
  }
  const end = b.dstRow * b.cols + b.cols - 1;
  return { reached, done: reached.has(end) && (tileMask(b.tiles[end]) & E) !== 0 };
}

/** Random self-avoiding walk from (srcRow, 0) to (dstRow, cols-1). */
function randomPath(
  rng: Rng,
  rows: number,
  cols: number,
  lo: number,
  hi: number,
): { path: Array<[number, number]>; src: number; dst: number } {
  let best: { path: Array<[number, number]>; src: number; dst: number } | null = null;
  for (let attempt = 0; attempt < 400; attempt++) {
    const src = rng.int(0, rows - 1);
    const dst = rng.int(0, rows - 1);
    const path: Array<[number, number]> = [[src, 0]];
    const seen = new Set([src * cols]);
    let ok = false;
    for (let guard = 0; guard < rows * cols; guard++) {
      const [r, c] = path[path.length - 1];
      if (r === dst && c === cols - 1) {
        ok = true;
        break;
      }
      const options = DIRS.map((d) => [r + d.dr, c + d.dc] as [number, number]).filter(
        ([nr, nc]) => nr >= 0 && nc >= 0 && nr < rows && nc < cols && !seen.has(nr * cols + nc),
      );
      if (!options.length) break;
      const next = rng.pick(options);
      seen.add(next[0] * cols + next[1]);
      path.push(next);
    }
    if (!ok) continue;
    const len = path.length;
    const min = cols + Math.abs(src - dst);
    if (len >= Math.max(lo, min) && len <= Math.max(hi, min)) return { path, src, dst };
    if (!best || Math.abs(len - lo) < Math.abs(best.path.length - lo)) best = { path, src, dst };
  }
  if (best) return best;
  // Fallback (never reached in practice): straight along the source row, then down/up.
  const src = rng.int(0, rows - 1);
  const path: Array<[number, number]> = [];
  for (let c = 0; c < cols; c++) path.push([src, c]);
  return { path, src, dst: src };
}

function dirBetween(a: [number, number], b: [number, number]): number {
  return DIRS.find((d) => a[0] + d.dr === b[0] && a[1] + d.dc === b[1])!.bit;
}

export function generateBoard(
  rng: Rng,
  rows: number,
  cols: number,
  pathFrac: number,
  decoys: number,
): PipeBoard {
  const lo = Math.round(rows * cols * pathFrac);
  const { path, src, dst } = randomPath(rng, rows, cols, lo, lo + 3);
  const tiles: Tile[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) tiles.push({ r, c, kind: null, rot: 0, target: null });
  path.forEach((cell, i) => {
    const inDir = i === 0 ? W : dirBetween(cell, path[i - 1]);
    const outDir = i === path.length - 1 ? E : dirBetween(cell, path[i + 1]);
    const mask = inDir | outDir;
    const kind: PipeKind = mask === (N | S) || mask === (E | W) ? 'straight' : 'elbow';
    let target = 0;
    while (rotateMask(BASE[kind], target) !== mask) target++;
    const t = tiles[cell[0] * cols + cell[1]];
    t.kind = kind;
    t.target = target;
    t.rot = rng.int(0, 3);
  });
  for (const t of tiles) {
    if (t.kind || !rng.chance(decoys)) continue;
    const roll = rng.next();
    t.kind = roll < 0.45 ? 'elbow' : roll < 0.8 ? 'straight' : 'tee';
    t.rot = rng.int(0, 3);
  }
  const board: PipeBoard = { rows, cols, srcRow: src, dstRow: dst, tiles, path };
  // Never start already solved.
  const first = tiles[path[0][0] * cols + path[0][1]];
  while (flow(board).done) first.rot = (first.rot + 1) % 4;
  return board;
}

interface TileView {
  bg: RectNode;
  pipe: PolyNode | null;
  hub: CircleNode | null;
  /** Accumulated visual rotation (quarter turns), never wraps to avoid back-spins. */
  turns: number;
}

export class PipeConnectGame extends MiniGame {
  board!: PipeBoard;
  views: TileView[] = [];
  private dstNode!: CircleNode;
  private dryColor = 0;

  protected setup(): void {
    const p = levelParams(LEVELS, this.difficulty);
    this.timeLimit = p.time;
    this.board = generateBoard(
      this.rng,
      Math.round(p.rows),
      Math.round(p.cols),
      p.pathFrac,
      p.decoys,
    );
    this.build();
    this.refresh();
  }

  private build(): void {
    const { stage, board } = this;
    const gap = 6;
    const sz = Math.min(132, (stage.width - 170) / board.cols, (stage.height * 0.7) / board.rows);

    const w = board.cols * sz;
    const h = board.rows * sz;
    const left = stage.cx - w / 2;
    const top = Math.max(40, (stage.height - h) / 2);
    this.dryColor = mix(NEON.dim, NEON.panelLight, 0.35);
    const a = sz * 0.15;
    const half = sz / 2;
    const shapes: Record<PipeKind, number[]> = {
      straight: [-a, -half, a, -half, a, half, -a, half],
      elbow: [-a, -half, a, -half, a, -a, half, -a, half, a, -a, a],
      tee: [-a, -half, a, -half, a, -a, half, -a, half, a, a, a, a, half, -a, half],
    };

    stage.rect(stage.cx, top + h / 2, w + 30, h + 30, {
      fill: mix(NEON.panel, NEON.bg, 0.1),
      radius: 30,
      shadow: 10,
    });
    const yOf = (r: number) => top + r * sz + sz / 2;
    // Source & drain, with their stubs.
    const srcY = yOf(board.srcRow);
    const dstY = yOf(board.dstRow);
    stage.rect(left - 30, srcY, 60, a * 2, { fill: NEON.cyan });
    stage.rect(left + w + 30, dstY, 60, a * 2, { fill: this.dryColor });
    stage.circle(left - 52, srcY, sz * 0.3, {
      fill: NEON.cyan,
      shine: true,
      shadow: 6,
      stroke: NEON.white,
      strokeWidth: 4,
    });
    this.dstNode = stage.circle(left + w + 52, dstY, sz * 0.3, {
      fill: mix(NEON.panelLight, NEON.bg, 0.2),
      shadow: 6,
      stroke: NEON.green,
      strokeWidth: 6,
    });
    this.dstNode.setTag('drain');

    board.tiles.forEach((t, k) => {
      const x = left + t.c * sz + half;
      const y = yOf(t.r);
      const bg = stage.rect(x, y, sz - gap, sz - gap, {
        fill: t.kind ? mix(NEON.panelLight, NEON.bg, 0.35) : mix(NEON.panel, NEON.bg, 0.4),
        radius: sz * 0.16,
        shadow: t.kind ? 4 : 0,
      });
      bg.hitPadding = gap / 2;
      const view: TileView = { bg, pipe: null, hub: null, turns: t.rot };
      if (t.kind) {
        view.pipe = stage.poly(x, y, shapes[t.kind], { fill: this.dryColor });
        view.pipe.rotation = (t.rot * Math.PI) / 2;
        view.hub = stage.circle(x, y, a * 1.3, { fill: this.dryColor, shine: true });
        bg.setTag('tile', { index: k });
        bg.onTap(() => this.rotate(k));
      }
      this.views.push(view);
      for (const n of [bg, view.pipe, view.hub]) {
        if (!n) continue;
        n.scale = 0.4;
        n.alpha = 0;
        stage.tween(n, { scale: 1, alpha: 1 }, 0.3, 'backOut', undefined, (t.r + t.c) * 0.03);
      }
    });
  }

  private rotate(k: number): void {
    if (this.finished) return;
    const t = this.board.tiles[k];
    const v = this.views[k];
    t.rot = (t.rot + 1) % 4;
    v.turns++;
    this.ctx.sfx('tap');
    this.ctx.haptic('light');
    if (v.pipe) this.stage.tween(v.pipe, { rotation: (v.turns * Math.PI) / 2 }, 0.16, 'backOut');
    v.bg.scale = 0.92;
    this.stage.tween(v.bg, { scale: 1 }, 0.2, 'backOut');
    this.refresh();
  }

  private refresh(): void {
    const { reached, done } = flow(this.board);
    this.views.forEach((v, k) => {
      const wet = reached.has(k);
      const color = wet ? (done ? NEON.green : NEON.cyan) : this.dryColor;
      if (v.pipe && v.pipe.style.fill !== color) {
        v.pipe.setFill(color);
        v.hub!.setFill(color);
      }
    });
    if (done && !this.finished) {
      this.dstNode.setStyle({ fill: NEON.green, shine: true });
      this.dstNode.scale = 0.6;
      this.stage.tween(this.dstNode, { scale: 1.15 }, 0.3, 'backOut');
      this.stage.burst(this.dstNode.x, this.dstNode.y, NEON.green, 14, 360);
      for (const k of reached) {
        const v = this.views[k];
        this.stage.burst(v.bg.x, v.bg.y, NEON.cyan, 3, 160);
      }
      this.win(this.elapsed < this.timeLimit * 0.5);
    }
  }
}

export default defineMiniGame({
  id: 'pipe-connect',
  name: { fr: 'Tuyaux', en: 'Pipes' },
  category: 'logic',
  instruction: { fr: 'Relie la source !', en: 'Connect the pipes!' },
  help: {
    fr: 'Touche les tuyaux pour les tourner et relier la source à la sortie.',
    en: 'Tap pipes to rotate them and connect the source to the drain.',
  },
  create: () => new PipeConnectGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.15),
  simulateDuration: (skill, d) => durationFromLimit(skill, levelParams(LEVELS, d).time, 0.45, 0.85),
  testDriver: {
    solve(game, stage, step) {
      const g = game as PipeConnectGame;
      step(0.4);
      const tiles = stage.find('tile');
      for (const [r, c] of g.board.path) {
        const k = r * g.board.cols + c;
        const t = g.board.tiles[k];
        const node = tiles.find((n) => n.data.index === k)!;
        for (
          let i = 0;
          i < 4 && !g.finished && tileMask(t) !== rotateMask(BASE[t.kind!], t.target!);
          i++
        ) {
          stage.tap(node);
          step(0.05);
        }
        if (g.finished) break;
      }
    },
  },
});
