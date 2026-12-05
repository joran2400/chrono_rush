import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { durationFromLimit, levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { Rng } from '../../core/rng';
import type { CircleNode, RectNode, StageNode, TextNode } from '../sdk/Stage';

/**
 * MINI SUDOKU - a 4x4 sudoku (2x2 boxes). Select an empty cell (the next one
 * is auto-selected), pick its digit on the pad. A wrong digit costs a life;
 * running out of lives (or time) is a failure. Every puzzle has exactly one
 * solution (checked by a solver while digging holes).
 */
const LEVELS = [
  { empties: 6, time: 13, lives: 2 },
  { empties: 8, time: 14, lives: 2 },
  { empties: 9, time: 14, lives: 1 },
  { empties: 10, time: 14, lives: 1 },
  { empties: 11, time: 15, lives: 1 },
];

const N = 4;
/** One color per digit, shared by the grid and the pad. */
const DIGIT_COLORS = [NEON.cyan, NEON.magenta, NEON.yellow, NEON.green];

export type Grid = number[][];

/** A random valid 4x4 solution: a base Latin pattern shuffled by sudoku symmetries. */
export function randomSolution(rng: Rng): Grid {
  let g: Grid = [];
  for (let r = 0; r < N; r++) {
    g.push([]);
    for (let c = 0; c < N; c++) g[r].push((((r % 2) * 2 + Math.floor(r / 2) + c) % N) + 1);
  }
  const digits = rng.shuffle([1, 2, 3, 4]);
  g = g.map((row) => row.map((v) => digits[v - 1]));
  // Row order: swap bands and rows inside bands; same for columns.
  const order = (): number[] => {
    const bands = rng.chance(0.5) ? [0, 1] : [1, 0];
    const out: number[] = [];
    for (const b of bands) out.push(...(rng.chance(0.5) ? [b * 2, b * 2 + 1] : [b * 2 + 1, b * 2]));
    return out;
  };
  const rows = order();
  const cols = order();
  g = rows.map((r) => cols.map((c) => g[r][c]));
  if (rng.chance(0.5)) g = g.map((row, r) => row.map((_, c) => g[c][r]));
  return g;
}

function canPlace(g: Grid, r: number, c: number, v: number): boolean {
  for (let i = 0; i < N; i++) if (g[r][i] === v || g[i][c] === v) return false;
  const br = r - (r % 2);
  const bc = c - (c % 2);
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) if (g[br + i][bc + j] === v) return false;
  return true;
}

/** Number of solutions of a puzzle (0 = empty cell), stops counting at `limit`. */
export function countSolutions(puzzle: Grid, limit = 2): number {
  const g = puzzle.map((row) => row.slice());
  let count = 0;
  const rec = (k: number): void => {
    if (count >= limit) return;
    if (k === N * N) {
      count++;
      return;
    }
    const r = Math.floor(k / N);
    const c = k % N;
    if (g[r][c] !== 0) return rec(k + 1);
    for (let v = 1; v <= N; v++) {
      if (!canPlace(g, r, c, v)) continue;
      g[r][c] = v;
      rec(k + 1);
      g[r][c] = 0;
    }
  };
  rec(0);
  return count;
}

/** Digs `empties` holes in the solution while keeping a unique solution (best effort). */
export function makePuzzle(rng: Rng, solution: Grid, empties: number): Grid {
  let best: Grid = solution.map((row) => row.slice());
  let bestHoles = 0;
  for (let attempt = 0; attempt < 40 && bestHoles < empties; attempt++) {
    const g = solution.map((row) => row.slice());
    let holes = 0;
    for (const k of rng.shuffle([...Array(N * N).keys()])) {
      if (holes >= empties) break;
      const r = Math.floor(k / N);
      const c = k % N;
      const keep = g[r][c];
      g[r][c] = 0;
      if (countSolutions(g) === 1) holes++;
      else g[r][c] = keep;
    }
    if (holes > bestHoles) {
      best = g;
      bestHoles = holes;
    }
  }
  return best;
}

interface Cell {
  r: number;
  c: number;
  bg: RectNode;
  label: TextNode;
}

export class MiniSudokuGame extends MiniGame {
  solution: Grid = [];
  puzzle: Grid = [];
  /** Current board (givens + correct entries). */
  board: Grid = [];
  cells: Cell[] = [];
  pad: RectNode[] = [];
  selected: Cell | null = null;
  lives = 1;
  mistakes = 0;
  private lifeDots: CircleNode[] = [];
  private cellSize = 120;
  private emptyFill = 0;
  private givenFill = 0;

  protected setup(): void {
    const p = levelParams(LEVELS, this.difficulty);
    this.timeLimit = p.time;
    this.lives = Math.round(p.lives);
    this.solution = randomSolution(this.rng);
    this.puzzle = makePuzzle(this.rng, this.solution, Math.round(p.empties));
    this.board = this.puzzle.map((row) => row.slice());
    this.build();
    this.selectNext(-1);
  }

  private build(): void {
    const { stage } = this;
    const S = Math.min(128, (stage.width - 150) / N);
    this.cellSize = S;
    const gap = 8;
    const boxGap = 16;
    const boardW = N * S + 2 * gap + boxGap;
    const padSize = Math.min(128, S);
    const total = 56 + boardW + 56 + padSize;
    const top = Math.max(40, (stage.height - total) / 2);
    const boardTop = top + 56;
    const left = stage.cx - boardW / 2;
    this.emptyFill = mix(NEON.panel, NEON.bg, 0.45);
    this.givenFill = mix(NEON.panelLight, NEON.white, 0.1);

    // Lives.
    for (let i = 0; i < this.lives; i++) {
      const d = stage.circle(stage.cx + (i - (this.lives - 1) / 2) * 44, top + 14, 13, {
        fill: NEON.red,
        shine: true,
        shadow: 3,
      });
      this.lifeDots.push(d);
    }

    // Board panel.
    stage.rect(stage.cx, boardTop + boardW / 2, boardW + 36, boardW + 36, {
      fill: mix(NEON.panel, NEON.bg, 0.15),
      radius: 30,
      shadow: 10,
    });
    const pos = (i: number) => i * (S + gap) + (i >= 2 ? boxGap - gap : 0) + S / 2;
    let k = 0;
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const x = left + pos(c);
        const y = boardTop + pos(r);
        const v = this.puzzle[r][c];
        const bg = stage.rect(x, y, S, S, {
          fill: v ? this.givenFill : this.emptyFill,
          radius: 18,
          shadow: v ? 5 : 0,
          shine: v !== 0,
          stroke: NEON.white,
          strokeWidth: 0,
        });
        bg.hitPadding = gap / 2;
        bg.setTag('cell', { r, c });
        const label = stage.text(x, y, v ? String(v) : '', {
          size: S * 0.5,
          color: NEON.white,
        });
        const cell: Cell = { r, c, bg, label };
        this.cells.push(cell);
        bg.onTap(() => this.tapCell(cell));
        this.popIn([bg, label], k++ * 0.015);
      }
    }

    // Digit pad.
    const padTop = boardTop + boardW + 56 + padSize / 2;
    const step = Math.min(padSize + 24, (stage.width - 40) / N);
    for (let d = 1; d <= N; d++) {
      const x = stage.cx + (d - 1 - (N - 1) / 2) * step;
      const btn = stage.rect(x, padTop, padSize, padSize, {
        fill: DIGIT_COLORS[d - 1],
        radius: padSize / 2,
        shadow: 7,
        shine: true,
      });
      btn.setTag('pad', { digit: d });
      const t = stage.text(x, padTop, String(d), { size: padSize * 0.5, color: NEON.bg });
      btn.onTap(() => this.tapPad(d, btn, t));
      this.popIn([btn, t], 0.2 + d * 0.04);
    }
  }

  private popIn(nodes: StageNode[], delay: number): void {
    for (const n of nodes) {
      n.scale = 0.4;
      n.alpha = 0;
      this.stage.tween(n, { scale: 1, alpha: 1 }, 0.3, 'backOut', undefined, delay);
    }
  }

  private cellAt(r: number, c: number): Cell {
    return this.cells[r * N + c];
  }

  private select(cell: Cell | null): void {
    if (this.selected) {
      this.selected.bg.setStyle({ strokeWidth: 0, fill: this.emptyFill });
      this.stage.tween(this.selected.bg, { scale: 1 }, 0.12);
    }
    this.selected = cell;
    if (cell) {
      cell.bg.setStyle({ strokeWidth: 6, fill: mix(this.emptyFill, NEON.cyan, 0.22) });
      cell.bg.scale = 0.9;
      this.stage.tween(cell.bg, { scale: 1.04 }, 0.22, 'backOut');
    }
  }

  /** Selects the next empty cell after index `from` (reading order, wrapping). */
  private selectNext(from: number): void {
    for (let i = 1; i <= N * N; i++) {
      const k = (from + i + N * N) % (N * N);
      const r = Math.floor(k / N);
      const c = k % N;
      if (this.board[r][c] === 0) {
        this.select(this.cellAt(r, c));
        return;
      }
    }
    this.select(null);
  }

  private tapCell(cell: Cell): void {
    if (this.finished) return;
    if (this.board[cell.r][cell.c] !== 0) {
      cell.bg.scale = 0.92;
      this.stage.tween(cell.bg, { scale: 1 }, 0.2, 'backOut');
      return;
    }
    this.ctx.sfx('tap');
    this.select(cell);
  }

  private tapPad(d: number, btn: RectNode, label: TextNode): void {
    if (this.finished) return;
    btn.scale = 0.85;
    label.scale = 0.85;
    this.stage.tween(btn, { scale: 1 }, 0.2, 'backOut');
    this.stage.tween(label, { scale: 1 }, 0.2, 'backOut');
    const cell = this.selected;
    if (!cell) return;
    if (this.solution[cell.r][cell.c] !== d) {
      this.mistake(cell, d);
      return;
    }
    this.board[cell.r][cell.c] = d;
    this.ctx.sfx('pop');
    this.ctx.haptic('light');
    const color = DIGIT_COLORS[d - 1];
    this.selected = null;
    cell.bg.setStyle({ fill: color, strokeWidth: 0, shine: true, shadow: 5 });
    cell.label.setText(String(d)).setColor(NEON.bg);
    cell.bg.scale = 0.6;
    cell.label.scale = 0.6;
    this.stage.tween(cell.bg, { scale: 1 }, 0.25, 'backOut');
    this.stage.tween(cell.label, { scale: 1 }, 0.25, 'backOut');
    this.stage.burst(cell.bg.x, cell.bg.y, color, 6, 200);
    if (this.board.every((row) => row.every((v) => v !== 0))) {
      this.celebrate();
      this.win(this.mistakes === 0 && this.elapsed < this.timeLimit * 0.6);
    } else {
      this.selectNext(cell.r * N + cell.c);
    }
  }

  private mistake(cell: Cell, d: number): void {
    this.mistakes++;
    const dot = this.lifeDots[this.lives - this.mistakes];
    if (dot) {
      dot.setStyle({ fill: mix(NEON.panelLight, NEON.bg, 0.3), shine: false });
      this.stage.tween(dot, { scale: 0.6 }, 0.2, 'backOut');
    }
    const flash = this.stage.rect(cell.bg.x, cell.bg.y, this.cellSize, this.cellSize, {
      fill: NEON.red,
      fillAlpha: 0.75,
      radius: 18,
    });
    const ghost = this.stage.text(cell.bg.x, cell.bg.y, String(d), {
      size: this.cellSize * 0.5,
      color: NEON.white,
    });
    for (const n of [flash, ghost])
      this.stage.tween(n, { alpha: 0 }, 0.45, 'quadIn', () => n.destroy(), 0.15);
    if (this.mistakes >= this.lives) {
      this.lose();
      return;
    }
    this.ctx.sfx('bad');
    this.ctx.haptic('medium');
    this.stage.shake(8);
  }

  private celebrate(): void {
    this.cells.forEach((cell, i) => {
      this.stage.tween(cell.bg, { scale: 1.08 }, 0.15, 'quadOut', undefined, i * 0.02);
    });
    const mid = this.cells[5].bg;
    const mid2 = this.cells[10].bg;
    this.stage.burst((mid.x + mid2.x) / 2, (mid.y + mid2.y) / 2, NEON.white, 16, 520);
  }
}

export default defineMiniGame({
  id: 'mini-sudoku',
  name: { fr: 'Mini Sudoku', en: 'Mini Sudoku' },
  category: 'logic',
  instruction: { fr: 'Complète le sudoku !', en: 'Complete the sudoku!' },
  create: () => new MiniSudokuGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.25),
  simulateDuration: (skill, d) => durationFromLimit(skill, levelParams(LEVELS, d).time, 0.5, 0.88),
  testDriver: {
    solve(game, stage, step) {
      const g = game as MiniSudokuGame;
      step(0.4);
      const pad = stage.find('pad');
      for (const node of stage.find('cell')) {
        if (g.finished) break;
        const { r, c } = node.data as { r: number; c: number };
        if (g.board[r][c] !== 0) continue;
        stage.tap(node);
        step(0.05);
        stage.tap(pad[g.solution[r][c] - 1]);
        step(0.05);
      }
    },
    fail(game, stage, step) {
      const g = game as MiniSudokuGame;
      step(0.4);
      const pad = stage.find('pad');
      for (let i = 0; i < 10 && !g.finished; i++) {
        const cell = g.selected!;
        stage.tap(pad[g.solution[cell.r][cell.c] % N]);
        step(0.05);
      }
    },
  },
});
