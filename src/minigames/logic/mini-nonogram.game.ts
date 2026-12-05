import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { durationFromLimit, levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { Rng } from '../../core/rng';
import type { RectNode, TextNode } from '../sdk/Stage';

/**
 * PICROSS - fill the cells so that each row / column matches its clue (the
 * lengths of its runs of filled cells, in order). Pictures are random but
 * always have exactly one solution (checked by an exhaustive solver).
 *
 * Input: tap a cell to toggle it, or slide the finger to paint several cells:
 * the first touched cell decides (fill or erase), every cell entered while
 * dragging gets that same state.
 */
const LEVELS = [
  { size: 4, density: 0.62, time: 13 },
  { size: 4, density: 0.55, time: 12 },
  { size: 5, density: 0.62, time: 17 },
  { size: 5, density: 0.56, time: 16 },
  { size: 5, density: 0.5, time: 15 },
];

/** Run lengths of a line ([0] for an empty line). */
export function runsOf(line: boolean[]): number[] {
  const out: number[] = [];
  let run = 0;
  for (const v of line) {
    if (v) run++;
    else if (run) {
      out.push(run);
      run = 0;
    }
  }
  if (run) out.push(run);
  return out.length ? out : [0];
}

const same = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => v === b[i]);

export interface Clues {
  rows: number[][];
  cols: number[][];
}

export function cluesOf(grid: boolean[][]): Clues {
  const n = grid.length;
  return {
    rows: grid.map(runsOf),
    cols: [...Array(n).keys()].map((c) => runsOf(grid.map((row) => row[c]))),
  };
}

/** Number of grids matching the clues, counting stops at `limit`. */
export function countSolutions(clues: Clues, limit = 2): number {
  const n = clues.rows.length;
  const lines: boolean[][] = [];
  for (let m = 0; m < 1 << n; m++)
    lines.push([...Array(n).keys()].map((i) => ((m >> i) & 1) === 1));
  const cands = clues.rows.map((clue) => lines.filter((l) => same(runsOf(l), clue)));
  const grid: boolean[][] = [];
  let count = 0;
  const rec = (r: number): void => {
    if (count >= limit) return;
    if (r === n) {
      if (clues.cols.every((clue, c) => same(runsOf(grid.map((row) => row[c])), clue))) count++;
      return;
    }
    for (const l of cands[r]) {
      grid.push(l);
      rec(r + 1);
      grid.pop();
    }
  };
  rec(0);
  return count;
}

/** A random picture of size n with a unique solution. */
export function makePicture(rng: Rng, n: number, density: number): boolean[][] {
  for (let attempt = 0; attempt < 3000; attempt++) {
    const g = [...Array(n)].map(() => [...Array(n)].map(() => rng.chance(density)));
    const filled = g.flat().filter(Boolean).length;
    // Not trivial: no empty board, no full board, at most one empty / full line.
    if (filled < n || filled > n * n - 2) continue;
    const c = cluesOf(g);
    const lines = [...c.rows, ...c.cols];
    if (lines.filter((l) => l[0] === n).length > 2) continue;
    if (lines.filter((l) => l[0] === 0).length > 1) continue;
    if (countSolutions(c) === 1) return g;
  }
  // Fallback (unique by construction): a staircase.
  return [...Array(n)].map((_, r) => [...Array(n)].map((__, c) => c <= r));
}

export class MiniNonogramGame extends MiniGame {
  n = 4;
  picture: boolean[][] = [];
  grid: boolean[][] = [];
  clues!: Clues;
  cells: RectNode[][] = [];
  wrongTaps = 0;
  private rowLabels: TextNode[] = [];
  private colLabels: TextNode[] = [];
  private emptyFill = 0;
  private fillColor: number = NEON.cyan;
  /** Board geometry (cell pitch and top-left corner) for drag hit-testing. */
  private pitch = 100;
  private boardLeft = 0;
  private boardTop = 0;
  /** State painted by the current drag (null when not dragging). */
  private paint: boolean | null = null;
  private lastX = 0;
  private lastY = 0;

  protected setup(): void {
    const p = levelParams(LEVELS, this.difficulty);
    this.timeLimit = p.time;
    this.n = Math.round(p.size);
    this.picture = makePicture(this.rng, this.n, p.density);
    this.clues = cluesOf(this.picture);
    this.grid = this.picture.map((row) => row.map(() => false));
    this.fillColor = this.rng.pick([NEON.cyan, NEON.magenta, NEON.green, NEON.orange]);
    this.build();

    // A cell's tap handler (run first) starts the paint; this records where.
    this.stage.onPointerDown((x, y) => {
      this.lastX = x;
      this.lastY = y;
    });
    this.stage.onPointerMove((x, y) => {
      if (this.paint === null || !this.stage.pointerIsDown || this.finished) return;
      // Sample the finger path so a fast swipe does not skip cells.
      const d = Math.hypot(x - this.lastX, y - this.lastY);
      const steps = Math.max(1, Math.ceil(d / (this.pitch * 0.25)));
      for (let i = 1; i <= steps && !this.finished; i++) {
        const hit = this.cellAt(
          this.lastX + ((x - this.lastX) * i) / steps,
          this.lastY + ((y - this.lastY) * i) / steps,
        );
        if (hit && this.grid[hit[0]][hit[1]] !== this.paint) {
          this.setCell(hit[0], hit[1], this.paint);
        }
      }
      this.lastX = x;
      this.lastY = y;
    });
    this.stage.onPointerUp(() => {
      this.paint = null;
    });
  }

  /** First touched cell: decides whether this press fills or erases. */
  private startPaint(r: number, c: number): void {
    if (this.finished) return;
    this.paint = !this.grid[r][c];
    this.setCell(r, c, this.paint);
  }

  /** Cell [row, col] under a point (inside the drawn square, gaps excluded), or null. */
  cellAt(x: number, y: number): [number, number] | null {
    const fc = (x - this.boardLeft) / this.pitch;
    const fr = (y - this.boardTop) / this.pitch;
    const c = Math.floor(fc);
    const r = Math.floor(fr);
    if (r < 0 || c < 0 || r >= this.n || c >= this.n) return null;
    // A small dead band in the gaps keeps diagonal drags from catching corners.
    const margin = 0.04;
    if (fc - c < margin || fc - c > 1 - margin || fr - r < margin || fr - r > 1 - margin) {
      return null;
    }
    return [r, c];
  }

  private build(): void {
    const { stage, n } = this;
    this.emptyFill = mix(NEON.panel, NEON.bg, 0.3);
    const gap = 8;
    const clueW = n >= 5 ? 130 : 110;
    const clueH = n >= 5 ? 130 : 110;
    const S = Math.min(130, (stage.width - 70 - clueW) / n, (stage.height * 0.62) / n);
    const boardW = n * S;
    const totalW = clueW + boardW;
    const left = stage.cx - totalW / 2 + clueW;
    const top = Math.max(40 + clueH, (stage.height - boardW - clueH) / 2 + clueH);
    const lineH = 40;
    this.pitch = S;
    this.boardLeft = left;
    this.boardTop = top;

    stage.rect(
      left + boardW / 2 - clueW / 2,
      top + boardW / 2 - clueH / 2,
      totalW + 34,
      boardW + clueH + 34,
      {
        fill: mix(NEON.panel, NEON.bg, 0.1),
        radius: 32,
        shadow: 10,
      },
    );
    // Clue bands.
    for (let i = 0; i < n; i++) {
      const band = i % 2 === 0 ? 0.0 : 0.06;
      stage.rect(left - clueW / 2 - 4, top + i * S + S / 2, clueW - 8, S - gap, {
        fill: mix(NEON.panelLight, NEON.bg, 0.45 - band),
        radius: 14,
      });
      stage.rect(left + i * S + S / 2, top - clueH / 2 - 4, S - gap, clueH - 8, {
        fill: mix(NEON.panelLight, NEON.bg, 0.45 - band),
        radius: 14,
      });
    }
    for (let r = 0; r < n; r++) {
      this.rowLabels.push(
        stage.text(left - clueW / 2 - 4, top + r * S + S / 2, this.clues.rows[r].join(' '), {
          size: 34,
          color: NEON.white,
        }),
      );
    }
    for (let c = 0; c < n; c++) {
      const lines = this.clues.cols[c];
      this.colLabels.push(
        stage.text(left + c * S + S / 2, top - 14 - (lines.length * lineH) / 2, lines.join('\n'), {
          size: 34,
          color: NEON.white,
        }),
      );
    }

    for (let r = 0; r < n; r++) {
      this.cells.push([]);
      for (let c = 0; c < n; c++) {
        const cell = stage.rect(left + c * S + S / 2, top + r * S + S / 2, S - gap, S - gap, {
          fill: this.emptyFill,
          radius: S * 0.18,
        });
        cell.hitPadding = gap / 2;
        cell.setTag('cell', { r, c });
        cell.onTap(() => this.startPaint(r, c));
        this.cells[r].push(cell);
        cell.scale = 0.4;
        cell.alpha = 0;
        stage.tween(cell, { scale: 1, alpha: 1 }, 0.3, 'backOut', undefined, (r + c) * 0.03);
      }
    }
    this.refreshClues();
  }

  private setCell(r: number, c: number, on: boolean): void {
    if (this.finished || this.grid[r][c] === on) return;
    this.grid[r][c] = on;
    if (on && !this.picture[r][c]) this.wrongTaps++;
    const cell = this.cells[r][c];
    this.ctx.sfx(on ? 'pop' : 'tap');
    this.ctx.haptic('light');
    cell.setStyle(
      on
        ? { fill: this.fillColor, shine: true, shadow: 5 }
        : { fill: this.emptyFill, shine: false, shadow: 0 },
    );
    cell.scale = on ? 0.7 : 0.9;
    this.stage.tween(cell, { scale: 1 }, 0.22, 'backOut');
    this.refreshClues();
    const c2 = cluesOf(this.grid);
    const solved =
      this.clues.rows.every((cl, i) => same(cl, c2.rows[i])) &&
      this.clues.cols.every((cl, i) => same(cl, c2.cols[i]));
    if (solved) {
      this.cells.forEach((row, rr) =>
        row.forEach((n, cc) => {
          if (!this.grid[rr][cc]) {
            this.stage.tween(n, { alpha: 0.25 }, 0.3);
            return;
          }
          this.stage.tween(n, { scale: 1.1 }, 0.18, 'backOut', undefined, (rr + cc) * 0.03);
          this.stage.burst(n.x, n.y, this.fillColor, 3, 200);
        }),
      );
      this.win(this.wrongTaps === 0 && this.elapsed < this.timeLimit * 0.6);
    }
  }

  /** A clue turns green when its line matches; dims a line that has too many cells. */
  private refreshClues(): void {
    const c = cluesOf(this.grid);
    const color = (target: number[], now: number[], line: boolean[]) => {
      if (same(target, now)) return NEON.green;
      const filled = line.filter(Boolean).length;
      const need = target.reduce((a, b) => a + b, 0);
      return filled > need ? NEON.red : NEON.white;
    };
    this.rowLabels.forEach((t, i) =>
      t.setColor(color(this.clues.rows[i], c.rows[i], this.grid[i])),
    );
    this.colLabels.forEach((t, i) =>
      t.setColor(
        color(
          this.clues.cols[i],
          c.cols[i],
          this.grid.map((row) => row[i]),
        ),
      ),
    );
  }
}

export default defineMiniGame({
  id: 'mini-nonogram',
  name: { fr: 'Picross', en: 'Picross' },
  category: 'logic',
  instruction: { fr: 'Remplis selon les indices !', en: 'Fill cells to match clues!' },
  help: {
    fr: 'Les nombres indiquent les blocs de cases pleines par ligne et colonne.',
    en: 'Numbers give the runs of filled cells in each row and column.',
  },
  create: () => new MiniNonogramGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.3),
  simulateDuration: (skill, d) => durationFromLimit(skill, levelParams(LEVELS, d).time, 0.5, 0.88),
  testDriver: {
    solve(game, stage, step) {
      const g = game as MiniNonogramGame;
      step(0.4);
      for (const node of stage.find('cell')) {
        if (g.finished) break;
        const { r, c } = node.data as { r: number; c: number };
        if (g.picture[r][c] !== g.grid[r][c]) {
          stage.tap(node);
          step(0.05);
        }
      }
    },
  },
});
