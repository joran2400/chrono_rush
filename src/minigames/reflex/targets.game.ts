import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { NEON } from '../sdk/palette';
import type { CircleNode, StageNode, TextNode } from '../sdk/Stage';

/**
 * CIBLES / TARGETS - targets pop up: tap the green ones, never the red ones.
 * Reach the quota before the time runs out.
 */
const LEVELS = [
  { quota: 4, life: 1.7, interval: 0.6, red: 0.2, size: 80 },
  { quota: 5, life: 1.4, interval: 0.5, red: 0.28, size: 72 },
  { quota: 6, life: 1.2, interval: 0.45, red: 0.34, size: 64 },
  { quota: 8, life: 1.0, interval: 0.38, red: 0.4, size: 56 },
  { quota: 10, life: 0.8, interval: 0.32, red: 0.45, size: 50 },
];

interface Target {
  node: CircleNode;
  good: boolean;
  age: number;
}

export class TargetsGame extends MiniGame {
  score = 0;
  quota = 4;
  targets: Target[] = [];
  private p = LEVELS[0];
  private spawnIn = 0.2;
  private counter!: TextNode;
  private missedGreens = 0;

  protected setup(): void {
    this.p = levelParams(LEVELS, this.difficulty);
    this.quota = Math.round(this.p.quota);
    // Enough time to see ~2x the needed greens.
    this.timeLimit = ((this.quota * this.p.interval) / (1 - this.p.red)) * 2 + 2;
    this.counter = this.stage.text(this.stage.cx, 60, '', { size: 48, color: NEON.green });
    this.refresh();
  }

  private refresh(): void {
    this.counter.setText(`${this.score} / ${this.quota}`);
  }

  private spawn(): void {
    const r = this.p.size;
    const good = !this.rng.chance(this.p.red);
    let x = 0;
    let y = 0;
    // Avoid overlapping existing targets.
    for (let tries = 0; tries < 20; tries++) {
      x = this.rng.range(r + 20, this.stage.width - r - 20);
      y = this.rng.range(140 + r, this.stage.height - r - 20);
      if (this.targets.every((t) => Math.hypot(t.node.x - x, t.node.y - y) > r * 2.4)) break;
    }
    const node = this.stage.circle(x, y, r, {
      fill: good ? NEON.green : NEON.red,
      stroke: NEON.white,
      strokeWidth: good ? 0 : 6,
    });
    if (!good) {
      // A cross on red targets: readable for color-blind players.
      const cross = this.stage.text(x, y, '✕', { size: r * 1.1, color: NEON.white });
      node.data.cross = cross;
    }
    node.setTag(good ? 'good' : 'bad');
    node.scale = 0.1;
    this.stage.tween(node, { scale: 1 }, 0.12, 'backOut');
    const t: Target = { node, good, age: 0 };
    node.onTap(() => this.hit(t));
    this.targets.push(t);
  }

  private remove(t: Target): void {
    this.targets.splice(this.targets.indexOf(t), 1);
    (t.node.data.cross as StageNode | undefined)?.destroy();
    t.node.destroy();
  }

  private hit(t: Target): void {
    if (this.finished) return;
    if (!t.good) {
      t.node.setStyle({ stroke: NEON.yellow, strokeWidth: 10 });
      this.lose();
      return;
    }
    this.ctx.sfx('pop');
    this.stage.burst(t.node.x, t.node.y, NEON.green, 8);
    this.remove(t);
    this.score++;
    this.refresh();
    if (this.score >= this.quota) this.win(this.missedGreens === 0);
  }

  protected override step(dt: number): void {
    this.spawnIn -= dt;
    if (this.spawnIn <= 0) {
      this.spawn();
      this.spawnIn = this.p.interval;
    }
    for (const t of this.targets.slice()) {
      t.age += dt;
      if (t.age > this.p.life) {
        if (t.good) this.missedGreens++;
        this.remove(t);
      }
    }
  }
}

export default defineMiniGame({
  id: 'targets',
  name: { fr: 'Cibles', en: 'Targets' },
  category: 'reflex',
  instruction: { fr: 'Les vertes, pas les rouges !', en: 'Green ones, never red!' },
  create: () => new TargetsGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.0),
  simulateDuration: (skill, d) => {
    const p = levelParams(LEVELS, d);
    return ((p.quota * p.interval) / (1 - p.red)) * (1.15 + 0.4 * (1 - skill));
  },
  testDriver: {
    solve(game, stage, step) {
      const g = game as TargetsGame;
      for (let i = 0; i < 2000 && !g.finished; i++) {
        const good = stage.find('good')[0];
        if (good) stage.tap(good);
        step(1 / 30);
      }
    },
    fail(game, stage, step) {
      const g = game as TargetsGame;
      for (let i = 0; i < 4000 && !g.finished; i++) {
        const bad = stage.find('bad')[0];
        if (bad) stage.tap(bad);
        step(1 / 30);
      }
    },
  },
});
