import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { CircleNode, PolyNode, StageNode } from '../sdk/Stage';

/**
 * GOBELETS / SHELL GAME - watch the ball, follow its cup while the cups are
 * shuffled, then tap the right one.
 */
const LEVELS = [
  { cups: 3, swaps: 6, swapTime: 0.32 },
  { cups: 4, swaps: 7, swapTime: 0.28 },
  { cups: 4, swaps: 9, swapTime: 0.24 },
  { cups: 5, swaps: 10, swapTime: 0.2 },
  { cups: 5, swaps: 13, swapTime: 0.17 },
];

const CUP = [-70, -80, 70, -80, 90, 80, -90, 80];
/** Light reflection stripe on the left side of a cup (local coords). */
const GLINT = [-52, -66, -36, -66, -50, 62, -68, 62];
const CUP_COLOR = NEON.magenta;

/** Cosmetic parts glued to a cup: rim, band and glint. */
interface CupDecor {
  rim: StageNode;
  band: StageNode;
  glint: StageNode;
}

export class CupsGame extends MiniGame {
  cups: PolyNode[] = [];
  /** Index (in `cups`) of the cup hiding the ball. */
  ballCup = 0;
  canPick = false;
  private ball!: CircleNode;
  private slots: number[] = [];
  private cy = 0;
  private decor: CupDecor[] = [];

  protected setup(): void {
    const p = levelParams(LEVELS, this.difficulty);
    const n = Math.round(p.cups);
    const swaps = Math.round(p.swaps);
    const showTime = 1.0;
    this.timeLimit = showTime + swaps * p.swapTime + 4;
    this.cy = this.stage.cy;
    const spacing = Math.min(200, (this.stage.width - 80) / n);
    this.slots = Array.from({ length: n }, (_, i) => this.stage.cx + (i - (n - 1) / 2) * spacing);
    const scale = Math.min(1, spacing / 200);
    this.ballCup = this.rng.int(0, n - 1);
    // Table top under the cups.
    this.stage.rect(this.stage.cx, this.cy + 80 * scale + 22, this.stage.width - 40, 44, {
      fill: NEON.panelLight,
      radius: 22,
      shadow: 8,
      shine: true,
    });
    this.ball = this.stage.circle(this.slots[this.ballCup], this.cy + 50, 34 * scale, {
      fill: NEON.yellow,
      shadow: 5,
      shine: true,
    });
    for (let i = 0; i < n; i++) {
      const cup = this.stage.poly(this.slots[i], this.cy, CUP, {
        fill: CUP_COLOR,
        shadow: 7,
        stroke: mix(CUP_COLOR, NEON.white, 0.35),
        strokeWidth: 3,
      });
      cup.scale = scale * 0.5;
      this.stage.tween(cup, { scale }, 0.3, 'backOut', undefined, i * 0.04);
      cup.setTag('cup', { index: i });
      cup.onTap(() => this.pick(i));
      this.cups.push(cup);
    }
    for (let i = 0; i < n; i++) {
      this.decor.push({
        band: this.stage.rect(0, 0, 150, 18, { fill: mix(CUP_COLOR, NEON.white, 0.3), radius: 9 }),
        rim: this.stage.rect(0, 0, 196, 22, {
          fill: mix(CUP_COLOR, NEON.bg, 0.3),
          radius: 11,
          shine: true,
        }),
        glint: this.stage.poly(0, 0, GLINT, { fill: NEON.white, fillAlpha: 0.28 }),
      });
    }
    this.syncDecor();
    // Stage timer (fires once per stage update) rather than step(): it keeps
    // following the cups after the result too.
    this.stage.every(0.001, () => this.syncDecor());
    // Show the ball: lift its cup, then put it down and shuffle.
    const c = this.cups[this.ballCup];
    this.stage.tween(c, { y: this.cy - 150 }, 0.25, 'quadOut');
    this.stage.delay(showTime - 0.25, () => this.stage.tween(c, { y: this.cy }, 0.2, 'quadIn'));
    this.stage.delay(showTime, () => {
      this.ball.visible = false;
      this.shuffle(swaps, p.swapTime);
    });
  }

  /** Glues each cup's cosmetic parts to it (cups move through tweens). */
  private syncDecor(): void {
    this.cups.forEach((cup, i) => {
      const d = this.decor[i];
      const k = cup.scaleX;
      d.rim.x = d.band.x = d.glint.x = cup.x;
      d.rim.y = cup.y + 80 * k;
      d.band.y = cup.y - 30 * k;
      d.glint.y = cup.y;
      d.rim.scale = d.band.scale = d.glint.scale = k;
    });
  }

  private shuffle(left: number, t: number): void {
    if (left <= 0) {
      this.canPick = true;
      return;
    }
    const n = this.cups.length;
    const a = this.rng.int(0, n - 1);
    let b = this.rng.int(0, n - 2);
    if (b >= a) b++;
    const ca = this.cups[a];
    const cb = this.cups[b];
    const xa = ca.x;
    const xb = cb.x;
    // Arc motion: one cup passes above, the other below.
    this.stage.tween(ca, { x: xb }, t, 'sineInOut');
    this.stage.tween(cb, { x: xa }, t, 'sineInOut');
    this.stage.tween(ca, { y: this.cy - 60 }, t / 2, 'quadOut', () =>
      this.stage.tween(ca, { y: this.cy }, t / 2, 'quadIn'),
    );
    this.stage.tween(cb, { y: this.cy + 60 }, t / 2, 'quadOut', () =>
      this.stage.tween(cb, { y: this.cy }, t / 2, 'quadIn'),
    );
    this.ctx.sfx('whoosh');
    this.stage.delay(t + 0.02, () => this.shuffle(left - 1, t));
  }

  private pick(i: number): void {
    if (!this.canPick || this.finished) return;
    this.canPick = false;
    const cup = this.cups[i];
    const real = this.cups[this.ballCup];
    this.ball.x = real.x;
    this.ball.visible = true;
    this.stage.tween(real, { y: this.cy - 150 }, 0.2);
    if (i === this.ballCup) {
      this.stage.burst(real.x, this.cy + 50, NEON.yellow, 14);
      real.setStyle({ stroke: NEON.green, strokeWidth: 8, strokeAlpha: 1 });
      this.win(this.elapsed < this.timeLimit - 2.5);
    } else {
      cup.setStyle({ stroke: NEON.red, strokeWidth: 8, fill: mix(CUP_COLOR, NEON.red, 0.5) });
      this.lose();
    }
  }
}

export default defineMiniGame({
  id: 'cups',
  name: { fr: 'Gobelets', en: 'Shell Game' },
  category: 'observation',
  instruction: { fr: 'Suis la balle !', en: 'Follow the ball!' },
  help: {
    fr: 'Suis le gobelet qui cache la balle pendant le mélange, puis touche-le.',
    en: 'Follow the cup hiding the ball while shuffled, then tap it.',
  },
  create: () => new CupsGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.15),
  simulateDuration: (skill, d) => {
    const p = levelParams(LEVELS, d);
    return 1.0 + Math.round(p.swaps) * p.swapTime + 1.2 - 0.6 * skill;
  },
  testDriver: {
    solve(game, stage, step) {
      const g = game as CupsGame;
      for (let i = 0; i < 2000 && !g.canPick; i++) step(1 / 60);
      stage.tap(g.cups[g.ballCup]);
      step(0.1);
    },
    fail(game, stage, step) {
      const g = game as CupsGame;
      for (let i = 0; i < 2000 && !g.canPick; i++) step(1 / 60);
      stage.tap(g.cups[(g.ballCup + 1) % g.cups.length]);
      step(0.1);
    },
  },
});
