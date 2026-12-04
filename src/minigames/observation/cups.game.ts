import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { NEON } from '../sdk/palette';
import type { CircleNode, PolyNode } from '../sdk/Stage';

/**
 * GOBELETS / SHELL GAME - watch the ball, follow its cup while the cups are
 * shuffled, then tap the right one.
 */
const LEVELS = [
  { cups: 3, swaps: 3, swapTime: 0.45 },
  { cups: 3, swaps: 5, swapTime: 0.36 },
  { cups: 4, swaps: 6, swapTime: 0.3 },
  { cups: 4, swaps: 8, swapTime: 0.25 },
  { cups: 5, swaps: 10, swapTime: 0.21 },
];

const CUP = [-70, -80, 70, -80, 90, 80, -90, 80];

export class CupsGame extends MiniGame {
  cups: PolyNode[] = [];
  /** Index (in `cups`) of the cup hiding the ball. */
  ballCup = 0;
  canPick = false;
  private ball!: CircleNode;
  private slots: number[] = [];
  private cy = 0;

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
    this.ball = this.stage.circle(this.slots[this.ballCup], this.cy + 50, 34 * scale, {
      fill: NEON.yellow,
    });
    for (let i = 0; i < n; i++) {
      const cup = this.stage.poly(this.slots[i], this.cy, CUP, {
        fill: NEON.magenta,
        stroke: NEON.white,
        strokeWidth: 4,
      });
      cup.scale = scale;
      cup.setTag('cup', { index: i });
      cup.onTap(() => this.pick(i));
      this.cups.push(cup);
    }
    // Show the ball: lift its cup, then put it down and shuffle.
    const c = this.cups[this.ballCup];
    this.stage.tween(c, { y: this.cy - 150 }, 0.25, 'quadOut');
    this.stage.delay(showTime - 0.25, () => this.stage.tween(c, { y: this.cy }, 0.2, 'quadIn'));
    this.stage.delay(showTime, () => {
      this.ball.visible = false;
      this.shuffle(swaps, p.swapTime);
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
      this.stage.burst(real.x, this.cy + 50, NEON.yellow, 12);
      this.win(this.elapsed < this.timeLimit - 2.5);
    } else {
      cup.setStyle({ stroke: NEON.red, strokeWidth: 8 });
      this.lose();
    }
  }
}

export default defineMiniGame({
  id: 'cups',
  name: { fr: 'Gobelets', en: 'Shell Game' },
  category: 'observation',
  instruction: { fr: 'Suis la balle !', en: 'Follow the ball!' },
  create: () => new CupsGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 0.95),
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
