import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { durationFromLimit, levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { Rng } from '../../core/rng';
import type { CircleNode, RectNode, TextNode } from '../sdk/Stage';

/**
 * LIGHTS OUT - tapping a lamp toggles it and its 4 neighbours. Switch every
 * lamp off within the move limit. Boards are built by pressing random cells
 * of a dark board, so they are always solvable in `presses` moves; the move
 * limit is that count plus a small slack. Easy levels keep the presses apart
 * so the crosses can be read at a glance.
 */
const LEVELS = [
  { size: 3, presses: 2, slack: 2, spread: 3, time: 10 },
  { size: 3, presses: 3, slack: 2, spread: 2, time: 11 },
  { size: 4, presses: 3, slack: 2, spread: 2, time: 12 },
  { size: 4, presses: 4, slack: 1, spread: 1, time: 12 },
  { size: 5, presses: 4, slack: 1, spread: 1, time: 13 },
];

/** Cells (indices) toggled by pressing cell k on an n x n board. */
export function crossOf(n: number, k: number): number[] {
  const r = Math.floor(k / n);
  const c = k % n;
  const out = [k];
  if (r > 0) out.push(k - n);
  if (r < n - 1) out.push(k + n);
  if (c > 0) out.push(k - 1);
  if (c < n - 1) out.push(k + 1);
  return out;
}

export function applyPress(lights: boolean[], n: number, k: number): void {
  for (const i of crossOf(n, k)) lights[i] = !lights[i];
}

/** Picks `count` distinct presses, at Manhattan distance >= spread when possible. */
export function pickPresses(rng: Rng, n: number, count: number, spread: number): number[] {
  for (let sp = spread; sp >= 1; sp--) {
    for (let attempt = 0; attempt < 60; attempt++) {
      const out: number[] = [];
      for (const k of rng.shuffle([...Array(n * n).keys()])) {
        const ok = out.every(
          (o) =>
            Math.abs(Math.floor(o / n) - Math.floor(k / n)) + Math.abs((o % n) - (k % n)) >= sp,
        );
        if (ok) out.push(k);
        if (out.length === count) break;
      }
      if (out.length === count) {
        const lights = new Array<boolean>(n * n).fill(false);
        for (const k of out) applyPress(lights, n, k);
        if (lights.some(Boolean)) return out;
      }
    }
  }
  throw new Error('lights-out: cannot build a board');
}

export class LightsOutGame extends MiniGame {
  n = 3;
  lights: boolean[] = [];
  /** A press set that solves the board (the generator's). */
  solution: number[] = [];
  movesLeft = 0;
  moveLimit = 0;
  cells: RectNode[] = [];
  private pips: CircleNode[] = [];
  private counter!: TextNode;
  private offFill = 0;

  protected setup(): void {
    const p = levelParams(LEVELS, this.difficulty);
    this.timeLimit = p.time;
    this.n = Math.round(p.size);
    const presses = Math.min(Math.round(p.presses), this.n * this.n - 1);
    this.solution = pickPresses(this.rng, this.n, presses, Math.round(p.spread));
    this.lights = new Array<boolean>(this.n * this.n).fill(false);
    for (const k of this.solution) applyPress(this.lights, this.n, k);
    this.moveLimit = presses + Math.round(p.slack);
    this.movesLeft = this.moveLimit;
    this.build();
  }

  private build(): void {
    const { stage, n } = this;
    this.offFill = mix(NEON.panel, NEON.bg, 0.25);
    const gap = 14;
    const S = Math.min(170, (stage.width - 120) / n - gap, (stage.height * 0.58) / n - gap);
    const boardW = n * S + (n - 1) * gap;
    const top = Math.max(60, (stage.height - boardW - 150) / 2);
    const boardTop = top + 150;

    // Moves: label + pips.
    this.counter = stage.text(stage.cx, top + 20, '', { size: 34, color: NEON.dim });
    for (let i = 0; i < this.moveLimit; i++) {
      this.pips.push(
        stage.circle(stage.cx + (i - (this.moveLimit - 1) / 2) * 46, top + 80, 15, {
          fill: NEON.cyan,
          shine: true,
          shadow: 3,
        }),
      );
    }
    this.refreshMoves();

    stage.rect(stage.cx, boardTop + boardW / 2, boardW + 44, boardW + 44, {
      fill: mix(NEON.panel, NEON.bg, 0.1),
      radius: 34,
      shadow: 10,
    });
    for (let k = 0; k < n * n; k++) {
      const x = stage.cx - boardW / 2 + (k % n) * (S + gap) + S / 2;
      const y = boardTop + Math.floor(k / n) * (S + gap) + S / 2;
      const cell = stage.rect(x, y, S, S, { radius: S * 0.22 });
      cell.hitPadding = gap / 2;
      cell.setTag('lamp', { index: k });
      cell.onTap(() => this.press(k));
      this.cells.push(cell);
      this.paint(k);
      cell.scale = 0.4;
      cell.alpha = 0;
      stage.tween(cell, { scale: 1, alpha: 1 }, 0.3, 'backOut', undefined, k * 0.02);
    }
  }

  private paint(k: number): void {
    this.cells[k].setStyle(
      this.lights[k]
        ? { fill: NEON.yellow, shine: true, shadow: 8, stroke: NEON.white, strokeWidth: 3 }
        : { fill: this.offFill, shine: false, shadow: 2, strokeWidth: 0 },
    );
  }

  private refreshMoves(): void {
    const word = this.ctx.lang === 'fr' ? 'Coups' : 'Moves';
    this.counter.setText(`${word} : ${this.movesLeft}`);
    this.pips.forEach((p, i) => {
      if (i >= this.movesLeft && p.style.fill === NEON.cyan) {
        p.setStyle({ fill: mix(NEON.panelLight, NEON.bg, 0.3), shine: false });
        p.scale = 1.4;
        this.stage.tween(p, { scale: 0.7 }, 0.25, 'backOut');
      }
    });
  }

  private press(k: number): void {
    if (this.finished || this.movesLeft <= 0) return;
    this.movesLeft--;
    this.ctx.sfx('tap');
    this.ctx.haptic('light');
    for (const i of crossOf(this.n, k)) {
      this.lights[i] = !this.lights[i];
      this.paint(i);
      const c = this.cells[i];
      c.scale = i === k ? 0.8 : 0.9;
      this.stage.tween(c, { scale: 1 }, 0.25, 'backOut');
    }
    this.refreshMoves();
    if (this.lights.every((l) => !l)) {
      for (const c of this.cells) this.stage.burst(c.x, c.y, NEON.yellow, 4, 220);
      this.win(this.moveLimit - this.movesLeft <= this.solution.length);
    } else if (this.movesLeft <= 0) {
      // Show the lamps that were left on.
      this.cells.forEach((c, i) => {
        if (this.lights[i]) c.setStyle({ fill: NEON.red, stroke: NEON.red });
      });
      this.lose();
    }
  }
}

export default defineMiniGame({
  id: 'lights-out',
  name: { fr: 'Extinction', en: 'Lights Out' },
  category: 'logic',
  instruction: { fr: 'Éteins toutes les lumières !', en: 'Turn every light off!' },
  create: () => new LightsOutGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.2),
  simulateDuration: (skill, d) => durationFromLimit(skill, levelParams(LEVELS, d).time, 0.45, 0.85),
  testDriver: {
    solve(game, stage, step) {
      const g = game as LightsOutGame;
      step(0.3);
      const lamps = stage.find('lamp');
      for (const k of g.solution) {
        if (g.finished) break;
        stage.tap(lamps.find((l) => l.data.index === k)!);
        step(0.1);
      }
    },
    fail(game, stage, step) {
      // Waste every move on a lamp whose cross is not the remaining board.
      const g = game as LightsOutGame;
      step(0.3);
      const lamps = stage.find('lamp');
      const k = lamps.findIndex((_, i) => {
        const after = g.lights.slice();
        applyPress(after, g.n, i);
        return after.some(Boolean);
      });
      for (let i = 0; i < 20 && !g.finished; i++) {
        stage.tap(lamps[k]);
        step(0.1);
      }
    },
  },
});
