import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { AvatarNode, CircleNode, RectNode } from '../sdk/Stage';

/**
 * GRILLE LASER / LASER GRID - the player token sits on a grid; tap a cell to
 * jump there. Rows and columns light up (with a charging beam showing when
 * they fire), then lasers sweep them. Survive until the end.
 *
 * Fairness: every volley leaves at least one safe cell, two volleys never fire
 * at the same time, and a jump is instant, so a safe cell is always reachable.
 * To keep the player moving, each volley covers the previous volley's safe
 * cells whenever possible.
 */
const LEVELS = [
  { duration: 6.5, grid: 3, lines: 2.6, warn: 0.85, interval: 0.95, ramp: 0.2 },
  { duration: 7, grid: 3, lines: 3.1, warn: 0.82, interval: 0.92, ramp: 0.16 },
  { duration: 7, grid: 3.6, lines: 3.5, warn: 0.8, interval: 0.94, ramp: 0.12 },
  { duration: 7.5, grid: 4, lines: 3.9, warn: 0.79, interval: 0.98, ramp: 0.1 },
  { duration: 8, grid: 4, lines: 4.3, warn: 0.78, interval: 1.02, ramp: 0.08 },
];

/** Shortest warning before a volley fires, even at the top level / end of the ramp. */
const MIN_WARN = 0.7;
const FIRE_TIME = 0.24;
/** Minimum quiet time between two volleys (lets the player jump). */
const MIN_GAP = 0.16;

export interface Volley {
  rows: number[];
  cols: number[];
  warnAt: number;
  fireAt: number;
  endAt: number;
  state: 'pending' | 'warning' | 'firing' | 'done';
  nodes: Array<RectNode | CircleNode>;
  chargers: RectNode[];
  strips: RectNode[];
}

export class LaserGridGame extends MiniGame {
  n = 3;
  cells: RectNode[][] = [];
  row = 1;
  col = 1;
  volleys: Volley[] = [];
  private p = LEVELS[0];
  private cell = 150;
  private left = 0;
  private top = 0;
  /** The player's hero standing on its cell. */
  private player!: AvatarNode;
  private halo!: CircleNode;

  protected setup(): void {
    const s = this.stage;
    this.p = levelParams(LEVELS, this.difficulty);
    this.timeLimit = this.p.duration;
    this.n = Math.round(this.p.grid);
    const size = Math.min(s.width - 170, s.height - 380);
    this.cell = size / this.n;
    this.left = s.cx + 24 - size / 2;
    this.top = s.cy + 20 - size / 2;

    s.rect(s.cx + 24, s.cy + 20, size + 28, size + 28, {
      fill: NEON.panel,
      fillAlpha: 0.7,
      radius: 26,
      shadow: 8,
    }).setDepth(1);
    for (let r = 0; r < this.n; r++) {
      const line: RectNode[] = [];
      for (let c = 0; c < this.n; c++) {
        const cellNode = s.rect(this.cx(c), this.cy(r), this.cell - 12, this.cell - 12, {
          fill: (r + c) % 2 ? NEON.panelLight : mix(NEON.panelLight, NEON.panel, 0.45),
          radius: 16,
        });
        cellNode.setDepth(2).setTag('cell', { row: r, col: c });
        cellNode.hitPadding = 4;
        cellNode.onTap(() => this.moveTo(r, c));
        cellNode.scale = 0.6;
        cellNode.alpha = 0;
        s.tween(cellNode, { scale: 1, alpha: 1 }, 0.25, 'backOut', undefined, (r + c) * 0.03);
        line.push(cellNode);
      }
      this.cells.push(line);
    }
    // Emitters: one per row (left) and per column (top).
    for (let i = 0; i < this.n; i++) {
      s.rect(this.left - 46, this.cy(i), 26, this.cell * 0.5, {
        fill: mix(NEON.panelLight, NEON.white, 0.15),
        radius: 8,
        shadow: 4,
      }).setDepth(3);
      s.rect(this.cx(i), this.top - 46, this.cell * 0.5, 26, {
        fill: mix(NEON.panelLight, NEON.white, 0.15),
        radius: 8,
        shadow: 4,
      }).setDepth(3);
    }

    this.row = Math.floor(this.n / 2);
    this.col = Math.floor(this.n / 2);
    const pr = this.cell * 0.3;
    this.halo = s.circle(this.cx(this.col), this.cy(this.row), pr * 1.4, {
      fill: NEON.cyan,
      fillAlpha: 0.18,
    });
    this.halo.setDepth(40);
    this.player = s.avatar(this.cx(this.col), this.cy(this.row), pr);
    this.player.setDepth(41).setTag('player');
    this.player.scale = 0;
    s.tween(this.player, { scale: 1 }, 0.3, 'backOut');

    this.planVolleys();
  }

  cx(c: number): number {
    return this.left + (c + 0.5) * this.cell;
  }

  cy(r: number): number {
    return this.top + (r + 0.5) * this.cell;
  }

  /** Cells not crossed by a volley. */
  safeCells(v: Pick<Volley, 'rows' | 'cols'>): Array<[number, number]> {
    const out: Array<[number, number]> = [];
    for (let r = 0; r < this.n; r++) {
      for (let c = 0; c < this.n; c++) {
        if (!v.rows.includes(r) && !v.cols.includes(c)) out.push([r, c]);
      }
    }
    return out;
  }

  private planVolleys(): void {
    const n = this.n;
    let t = 0.45;
    let prevSafe: Array<[number, number]> = [[this.row, this.col]];
    let prevEnd = 0;
    while (t < this.timeLimit) {
      const sf = 1 + this.p.ramp * (t / this.timeLimit);
      const lines = Math.min(
        2 * n - 2,
        Math.max(1, Math.floor(this.p.lines + this.rng.next() * 0.999)),
      );
      let best: { rows: number[]; cols: number[] } | null = null;
      for (let k = 0; k < 40; k++) {
        const nr = this.rng.int(Math.max(0, lines - (n - 1)), Math.min(n - 1, lines));
        const rows = this.rng.shuffle([...Array(n).keys()]).slice(0, nr);
        const cols = this.rng.shuffle([...Array(n).keys()]).slice(0, lines - nr);
        best = { rows, cols };
        const covers = prevSafe.every(([r, c]) => rows.includes(r) || cols.includes(c));
        if (covers) break;
      }
      const v = best!;
      const warn = Math.max(MIN_WARN, this.p.warn / sf);
      const fireAt = Math.max(t + warn, prevEnd + MIN_GAP);
      this.volleys.push({
        rows: v.rows,
        cols: v.cols,
        warnAt: fireAt - warn,
        fireAt,
        endAt: fireAt + FIRE_TIME,
        state: 'pending',
        nodes: [],
        chargers: [],
        strips: [],
      });
      prevEnd = fireAt + FIRE_TIME;
      prevSafe = this.safeCells(v);
      t += this.p.interval / sf;
    }
  }

  private moveTo(r: number, c: number): void {
    if (this.finished || (r === this.row && c === this.col)) return;
    this.row = r;
    this.col = c;
    this.ctx.sfx('tap');
    this.stage.tween(this.player, { x: this.cx(c), y: this.cy(r) }, 0.09, 'cubicOut');
    this.stage.tween(this.halo, { x: this.cx(c), y: this.cy(r) }, 0.12, 'cubicOut');
    this.player.scaleX = 1.25;
    this.player.scaleY = 0.8;
    this.stage.tween(this.player, { scaleX: 1, scaleY: 1 }, 0.2, 'backOut');
  }

  private lineRects(v: Volley, cb: (x: number, y: number, w: number, h: number) => void): void {
    const size = this.cell * this.n;
    const midX = this.left + size / 2 - 23;
    const midY = this.top + size / 2 - 23;
    for (const r of v.rows) cb(midX, this.cy(r), size + 46, this.cell);
    for (const c of v.cols) cb(this.cx(c), midY, this.cell, size + 46);
  }

  private startWarning(v: Volley): void {
    const s = this.stage;
    v.state = 'warning';
    this.ctx.sfx('tick');
    this.lineRects(v, (x, y, w, h) => {
      const horiz = w > h;
      const strip = s.rect(x, y, w, h, {
        fill: NEON.red,
        fillAlpha: 0.22,
        radius: 14,
      });
      strip.setDepth(10);
      v.strips.push(strip);
      // Charging core: grows until the volley fires.
      const core = s.rect(x, y, horiz ? w : 8, horiz ? 8 : h, {
        fill: mix(NEON.red, NEON.white, 0.35),
        radius: 4,
      });
      core.setDepth(11);
      if (horiz) core.scaleX = 0.05;
      else core.scaleY = 0.05;
      s.tween(core, horiz ? { scaleX: 1 } : { scaleY: 1 }, v.fireAt - this.elapsed, 'linear');
      v.chargers.push(core);
      v.nodes.push(strip, core);
    });
  }

  private fire(v: Volley): void {
    const s = this.stage;
    v.state = 'firing';
    for (const n of v.nodes) n.destroy();
    v.nodes = [];
    v.strips = [];
    v.chargers = [];
    this.ctx.sfx('whoosh');
    this.ctx.haptic('light');
    s.shake(5);
    this.lineRects(v, (x, y, w, h) => {
      const horiz = w > h;
      const beam = s.rect(x, y, w, h, {
        fill: mix(NEON.red, NEON.magenta, 0.3),
        radius: 18,
        shine: true,
      });
      beam.setDepth(30);
      if (horiz) beam.scaleY = 0.15;
      else beam.scaleX = 0.15;
      s.tween(beam, horiz ? { scaleY: 0.78 } : { scaleX: 0.78 }, 0.07, 'backOut');
      const core = s.rect(x, y, horiz ? w : h * 0.18, horiz ? h * 0.18 : h, {
        fill: NEON.white,
        radius: 8,
      });
      core.setDepth(31);
      v.nodes.push(beam, core);
      s.burst(horiz ? this.left - 46 : x, horiz ? y : this.top - 46, NEON.red, 5, 200);
    });
  }

  private endVolley(v: Volley): void {
    v.state = 'done';
    for (const n of v.nodes) {
      this.stage.tween(n, { alpha: 0 }, 0.14, 'quadOut', () => n.destroy());
    }
    v.nodes = [];
    // Survived: a little sparkle.
    this.stage.burst(this.player.x, this.player.y, NEON.cyan, 4, 140);
  }

  protected override step(_dt: number): void {
    const t = this.elapsed;
    this.halo.scale = 1 + 0.12 * Math.sin(t * 9);
    // Scared while standing in a line that is about to fire.
    this.player.mood = this.volleys.some(
      (v) => v.state === 'warning' && (v.rows.includes(this.row) || v.cols.includes(this.col)),
    )
      ? 'scared'
      : 'idle';
    for (const v of this.volleys) {
      if (v.state === 'pending' && t >= v.warnAt) this.startWarning(v);
      if (v.state === 'warning') {
        // Blinks faster and faster as the volley gets close.
        const k = (t - v.warnAt) / Math.max(0.01, v.fireAt - v.warnAt);
        const blink = 0.45 + 0.55 * Math.abs(Math.sin((t - v.warnAt) * (9 + 22 * k)));
        for (const strip of v.strips) strip.alpha = blink;
        if (t >= v.fireAt) this.fire(v);
      }
      if (v.state === 'firing') {
        if (v.rows.includes(this.row) || v.cols.includes(this.col)) {
          this.stage.burst(this.player.x, this.player.y, NEON.cyan, 18);
          this.stage.burst(this.player.x, this.player.y, NEON.red, 8);
          this.halo.visible = false;
          this.player.mood = 'sad';
          this.player.setDepth(40);
          this.stage.tween(this.player, { scale: 0.75, rotation: 0.5 }, 0.4, 'quadOut');
          this.lose();
          return;
        }
        if (t >= v.endAt) this.endVolley(v);
      }
    }
  }

  protected override onTimeout(): void {
    this.stage.burst(this.player.x, this.player.y, NEON.green, 12);
    this.player.mood = 'happy';
    this.win(true);
  }
}

/** Next volley that has not finished firing. */
function nextVolley(g: LaserGridGame): Volley | undefined {
  return g.volleys.find((v) => v.state !== 'done' && g.elapsed < v.endAt);
}

export default defineMiniGame({
  id: 'laser-grid',
  name: { fr: 'Grille laser', en: 'Laser Grid' },
  category: 'dodge',
  instruction: { fr: 'Fuis les lasers !', en: 'Escape the lasers!' },
  help: {
    fr: "Touche une case pour t'y placer avant que les lasers clignotants tirent.",
    en: 'Tap a cell to move there before the blinking lasers fire.',
  },
  create: () => new LaserGridGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.1),
  simulateDuration: (skill, d) =>
    levelParams(LEVELS, d).duration * (0.5 + 0.5 * logisticSuccess(skill, d, 1.1)),
  simulatePerfectRate: (skill, d) => logisticSuccess(skill, d, 1.1),
  testDriver: {
    solve(game, stage, step) {
      const g = game as LaserGridGame;
      for (let i = 0; i < 3000 && !g.finished; i++) {
        const v = nextVolley(g);
        if (v && v.state !== 'pending') {
          const safe = g.safeCells(v);
          const here = safe.some(([r, c]) => r === g.row && c === g.col);
          if (!here) {
            // Prefer a cell that is also safe for the volley after.
            const after = g.volleys[g.volleys.indexOf(v) + 1];
            const both = after
              ? safe.filter(([r, c]) => g.safeCells(after).some(([a, b]) => a === r && b === c))
              : [];
            const [r, c] = (both.length ? both : safe)[0];
            stage.tap(g.cells[r][c]);
          }
        }
        step(1 / 60);
      }
    },
    fail(game, stage, step) {
      const g = game as LaserGridGame;
      for (let i = 0; i < 3000 && !g.finished; i++) {
        const v = nextVolley(g);
        if (v && v.state !== 'pending') {
          const r = v.rows.length ? v.rows[0] : 0;
          const c = v.cols.length ? v.cols[0] : 0;
          if (g.row !== r || g.col !== c) stage.tap(g.cells[r][c]);
        }
        step(1 / 60);
      }
    },
  },
});
