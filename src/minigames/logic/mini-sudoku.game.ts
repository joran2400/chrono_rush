import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { durationFromLimit, levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { Rng } from '../../core/rng';
import type { CircleNode, RectNode, StageNode, TextNode } from '../sdk/Stage';

/**
 * MINI SUDOKU - a 4x4 sudoku (2x2 boxes). Two natural ways to play:
 *  - tap ANY empty cell (it is selected, its row / column / box glow softly),
 *    then tap a digit on the big pad;
 *  - or tap a digit first (it stays "armed"), then tap the cells to fill.
 * A wrong digit shakes the cell red and costs a life (the cell stays empty);
 * running out of lives (or time) is a failure. Digits already placed 4 times
 * are dimmed on the pad. Every puzzle has exactly one solution (checked by a
 * solver while digging holes).
 */
const LEVELS = [
  { empties: 5, time: 20, lives: 3 },
  { empties: 7, time: 19, lives: 3 },
  { empties: 8, time: 18, lives: 2 },
  { empties: 9, time: 16.5, lives: 2 },
  { empties: 10, time: 15, lives: 2 },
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
  x: number;
  y: number;
  bg: RectNode;
  label: TextNode;
  /** True for the digits given at the start. */
  given: boolean;
}

interface PadKey {
  digit: number;
  btn: RectNode;
  label: TextNode;
  ring: CircleNode;
  dimmed: boolean;
}

const sameBox = (a: { r: number; c: number }, b: { r: number; c: number }) =>
  a.r >> 1 === b.r >> 1 && a.c >> 1 === b.c >> 1;

export class MiniSudokuGame extends MiniGame {
  solution: Grid = [];
  puzzle: Grid = [];
  /** Current board (givens + correct entries). */
  board: Grid = [];
  cells: Cell[] = [];
  keys: PadKey[] = [];
  selected: Cell | null = null;
  /** Digit picked on the pad first ("pad then cell" mode), 0 = none. */
  armed = 0;
  lives = 3;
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
    this.paint();
  }

  /** How many times digit d is on the board. */
  used(d: number): number {
    let n = 0;
    for (const row of this.board) for (const v of row) if (v === d) n++;
    return n;
  }

  private build(): void {
    const { stage } = this;
    const gap = 10;
    const boxGap = 22;
    // Fits 720 x 900 and grows on tall screens (cells >= 110, pad keys >= 110).
    const S = Math.max(100, Math.min(136, (stage.width - 170) / N, (stage.height - 400) / 4.2));
    this.cellSize = S;
    const boardW = N * S + 2 * gap + boxGap;
    const padSize = Math.min(132, Math.max(110, S));
    const livesH = 50;
    const total = livesH + 36 + boardW + 70 + padSize;
    const top = Math.max(36, (stage.height - total) / 2);
    const boardTop = top + livesH + 36;
    const left = stage.cx - boardW / 2;
    this.emptyFill = mix(NEON.panel, NEON.bg, 0.35);
    this.givenFill = mix(NEON.panelLight, NEON.white, 0.12);

    // Lives: glossy hearts-like dots in a soft pill.
    stage
      .rect(stage.cx, top + livesH / 2, this.lives * 52 + 40, livesH, {
        fill: mix(NEON.red, NEON.panel, 0.75),
        radius: livesH / 2,
      })
      .setDepth(1);
    for (let i = 0; i < this.lives; i++) {
      const d = stage.circle(stage.cx + (i - (this.lives - 1) / 2) * 52, top + livesH / 2, 15, {
        fill: NEON.red,
        shine: true,
        shadow: 3,
      });
      d.setDepth(2);
      this.lifeDots.push(d);
    }

    // Board panel.
    stage
      .rect(stage.cx, boardTop + boardW / 2, boardW + 40, boardW + 40, {
        fill: mix(NEON.panel, NEON.bg, 0.1),
        radius: 34,
        shadow: 10,
      })
      .setDepth(1);
    const pos = (i: number) => i * (S + gap) + (i >= 2 ? boxGap - gap : 0) + S / 2;
    let k = 0;
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const x = left + pos(c);
        const y = boardTop + pos(r);
        const v = this.puzzle[r][c];
        const bg = stage.rect(x, y, S, S, {
          fill: v ? this.givenFill : this.emptyFill,
          radius: 22,
          shadow: v ? 6 : 0,
          shine: v !== 0,
          stroke: NEON.white,
          strokeWidth: 0,
        });
        bg.setDepth(2);
        bg.hitPadding = gap / 2;
        bg.setTag('cell', { r, c });
        const label = stage.text(x, y, v ? String(v) : '', {
          size: S * 0.52,
          color: NEON.white,
        });
        label.setDepth(4);
        const cell: Cell = { r, c, x, y, bg, label, given: v !== 0 };
        this.cells.push(cell);
        bg.onTap(() => this.tapCell(cell));
        this.popIn([bg, label], k++ * 0.015);
      }
    }

    // Digit pad.
    const padY = boardTop + boardW + 70 + padSize / 2;
    const step = Math.min(padSize + 30, (stage.width - 40) / N);
    for (let d = 1; d <= N; d++) {
      const x = stage.cx + (d - 1 - (N - 1) / 2) * step;
      const ring = stage.circle(x, padY, padSize / 2 + 12, {
        fill: NEON.white,
        fillAlpha: 0.9,
      });
      ring.setDepth(5);
      ring.visible = false;
      const btn = stage.rect(x, padY, padSize, padSize, {
        fill: DIGIT_COLORS[d - 1],
        radius: padSize / 2,
        shadow: 7,
        shine: true,
      });
      btn.setDepth(6);
      btn.hitPadding = 10;
      btn.setTag('pad', { digit: d });
      const label = stage.text(x, padY, String(d), { size: padSize * 0.55, color: NEON.bg });
      label.setDepth(7);
      const key: PadKey = { digit: d, btn, label, ring, dimmed: false };
      btn.onTap(() => this.tapPad(key));
      this.keys.push(key);
      this.popIn([btn, label], 0.2 + d * 0.04);
    }
  }

  private popIn(nodes: StageNode[], delay: number): void {
    for (const n of nodes) {
      n.scale = 0.4;
      n.alpha = 0;
      this.stage.tween(n, { scale: 1, alpha: 1 }, 0.3, 'backOut', undefined, delay);
    }
  }

  /** Recomputes every cell / key style from the state (selection, armed digit). */
  private paint(): void {
    const sel = this.selected;
    for (const cell of this.cells) {
      const v = this.board[cell.r][cell.c];
      let fill: number;
      if (cell.given) fill = this.givenFill;
      else if (v) fill = mix(DIGIT_COLORS[v - 1], NEON.panel, 0.62);
      else fill = this.emptyFill;
      const peer =
        sel && cell !== sel && (cell.r === sel.r || cell.c === sel.c || sameBox(cell, sel));
      const twin = this.armed !== 0 && v === this.armed;
      if (cell === sel) fill = mix(this.emptyFill, NEON.cyan, 0.42);
      else if (twin) fill = mix(fill, DIGIT_COLORS[this.armed - 1], 0.45);
      else if (peer) fill = mix(fill, NEON.cyan, 0.16);
      cell.bg.setStyle({
        fill,
        stroke: NEON.white,
        strokeWidth: cell === sel ? 7 : 0,
      });
    }
    for (const key of this.keys) {
      const full = this.used(key.digit) >= N;
      if (full !== key.dimmed) {
        // Styles (not alpha) so the pop-in tween never undoes the dimming.
        key.dimmed = full;
        const color = DIGIT_COLORS[key.digit - 1];
        key.btn.setStyle(
          full
            ? { fill: mix(color, NEON.panel, 0.8), shine: false, shadow: 0 }
            : { fill: color, shine: true, shadow: 7 },
        );
        key.label.setColor(full ? mix(color, NEON.panel, 0.5) : NEON.bg);
      }
      key.ring.visible = this.armed === key.digit;
    }
  }

  private bump(n: StageNode, to = 1): void {
    n.scale = to * 0.86;
    this.stage.tween(n, { scale: to }, 0.22, 'backOut');
  }

  private tapCell(cell: Cell): void {
    if (this.finished) return;
    if (this.board[cell.r][cell.c] !== 0) {
      // Filled cell: just a little bump, and it drops the selection.
      this.bump(cell.bg);
      if (this.selected) {
        this.stage.tween(this.selected.bg, { scale: 1 }, 0.12);
        this.selected = null;
        this.paint();
      }
      return;
    }
    if (this.armed) {
      this.place(cell, this.armed);
      return;
    }
    this.ctx.sfx('tap');
    this.ctx.haptic('light');
    if (this.selected && this.selected !== cell)
      this.stage.tween(this.selected.bg, { scale: 1 }, 0.12);
    this.selected = cell;
    cell.bg.scale = 0.9;
    this.stage.tween(cell.bg, { scale: 1.06 }, 0.24, 'backOut');
    this.paint();
  }

  private tapPad(key: PadKey): void {
    if (this.finished) return;
    if (this.used(key.digit) >= N) {
      // Digit complete: dimmed, does nothing (no penalty).
      this.bump(key.btn);
      return;
    }
    this.bump(key.btn);
    this.bump(key.label);
    if (this.selected) {
      this.place(this.selected, key.digit);
      return;
    }
    // No cell selected: arm (or disarm) the digit, then tap cells.
    this.ctx.sfx('tap');
    this.armed = this.armed === key.digit ? 0 : key.digit;
    if (this.armed) {
      key.ring.scale = 0.7;
      this.stage.tween(key.ring, { scale: 1 }, 0.25, 'backOut');
    }
    this.paint();
  }

  private place(cell: Cell, d: number): void {
    if (this.solution[cell.r][cell.c] !== d) {
      this.mistake(cell, d);
      return;
    }
    this.board[cell.r][cell.c] = d;
    this.ctx.sfx('pop');
    this.ctx.haptic('light');
    const color = DIGIT_COLORS[d - 1];
    if (this.selected === cell) this.selected = null;
    cell.label.setText(String(d)).setColor(color);
    cell.bg.setStyle({ shadow: 4 });
    cell.bg.scale = 0.6;
    cell.label.scale = 0.4;
    this.stage.tween(cell.bg, { scale: 1 }, 0.28, 'backOut');
    this.stage.tween(cell.label, { scale: 1 }, 0.32, 'backOut');
    this.stage.burst(cell.x, cell.y, color, 8, 220);
    if (this.used(d) >= N && this.armed === d) this.armed = 0;
    this.paint();
    if (this.board.every((row) => row.every((v) => v !== 0))) {
      this.celebrate();
      this.win(this.mistakes === 0 && this.elapsed < this.timeLimit * 0.6);
    }
  }

  private mistake(cell: Cell, d: number): void {
    this.mistakes++;
    const dot = this.lifeDots[this.lives - this.mistakes];
    if (dot) {
      dot.setStyle({ fill: mix(NEON.panelLight, NEON.bg, 0.3), shine: false, shadow: 0 });
      dot.scale = 1.5;
      this.stage.tween(dot, { scale: 0.7 }, 0.3, 'backOut');
      this.stage.burst(dot.x, dot.y, NEON.red, 6, 160);
    }
    const S = this.cellSize;
    const flash = this.stage.rect(cell.x, cell.y, S, S, {
      fill: NEON.red,
      fillAlpha: 0.85,
      radius: 22,
      shine: true,
    });
    flash.setDepth(3);
    const ghost = this.stage.text(cell.x, cell.y, String(d), { size: S * 0.52, color: NEON.white });
    ghost.setDepth(4);
    // Red shake: the cell, its flash and the wrong digit wobble together.
    const wobble = [18, -15, 11, -6, 0];
    const nodes: StageNode[] = [cell.bg, flash, ghost];
    const shakeStep = (i: number): void => {
      if (i >= wobble.length || this.destroyed) return;
      for (const n of nodes) {
        if (n.destroyed) continue;
        this.stage.tween(
          n,
          { x: cell.x + wobble[i] },
          0.05,
          'sineInOut',
          n === cell.bg ? () => shakeStep(i + 1) : undefined,
        );
      }
    };
    shakeStep(0);
    for (const n of [flash, ghost]) {
      this.stage.tween(n, { alpha: 0 }, 0.35, 'quadIn', () => n.destroy(), 0.3);
    }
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
      cell.bg.scale = 1;
      this.stage.tween(cell.bg, { scale: 1.08 }, 0.15, 'quadOut', undefined, i * 0.02);
    });
    const a = this.cells[5];
    const b = this.cells[10];
    this.stage.burst((a.x + b.x) / 2, (a.y + b.y) / 2, NEON.white, 16, 520);
  }
}

/** A digit that is wrong for the cell and still active on the pad (0 if none). */
export function wrongDigitFor(g: MiniSudokuGame, r: number, c: number): number {
  for (let d = 1; d <= N; d++) if (d !== g.solution[r][c] && g.used(d) < N) return d;
  return 0;
}

export default defineMiniGame({
  id: 'mini-sudoku',
  name: { fr: 'Mini Sudoku', en: 'Mini Sudoku' },
  category: 'logic',
  instruction: { fr: 'Complète le sudoku !', en: 'Complete the sudoku!' },
  help: {
    fr: 'Touche une case vide puis un chiffre : 1 à 4 une fois par ligne, colonne, carré.',
    en: 'Tap an empty cell, then a digit: 1-4 once per row, column and box.',
  },
  create: () => new MiniSudokuGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.2),
  simulateDuration: (skill, d) => durationFromLimit(skill, levelParams(LEVELS, d).time, 0.4, 0.75),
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
        const cell = g.cells.find(
          (cl) => g.board[cl.r][cl.c] === 0 && wrongDigitFor(g, cl.r, cl.c),
        );
        if (!cell) break;
        stage.tap(cell.bg);
        step(0.05);
        stage.tap(pad[wrongDigitFor(g, cell.r, cell.c) - 1]);
        step(0.4);
      }
      for (let i = 0; i < 2000 && !g.finished; i++) step(1 / 30);
    },
  },
});
