import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { CircleNode, StageNode, TextNode } from '../sdk/Stage';

/**
 * CIBLES / TARGETS - targets pop up: tap the green ones, never the red ones.
 * Reach the quota before the time runs out.
 */
const LEVELS = [
  { quota: 6, life: 1.15, interval: 0.45, red: 0.32, size: 66 },
  { quota: 7, life: 1.0, interval: 0.4, red: 0.38, size: 60 },
  { quota: 8, life: 0.9, interval: 0.36, red: 0.42, size: 56 },
  { quota: 9, life: 0.8, interval: 0.32, red: 0.46, size: 52 },
  { quota: 11, life: 0.7, interval: 0.28, red: 0.5, size: 48 },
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
    const color = good ? NEON.green : NEON.red;
    const node = this.stage.circle(x, y, r, {
      fill: color,
      stroke: NEON.white,
      strokeWidth: 4,
      strokeAlpha: 0.7,
      shadow: 6,
    });
    // Concentric rings (bullseye) on good targets; a cross on red ones, which
    // also keeps them readable for color-blind players.
    const decor: StageNode[] = good
      ? [
          this.stage.circle(x, y, r * 0.66, { fill: mix(NEON.white, color, 0.2) }),
          this.stage.circle(x, y, r * 0.4, { fill: color, shine: true }),
        ]
      : [
          this.stage.circle(x, y, r * 0.72, { fill: mix(color, NEON.bg, 0.25) }),
          this.stage.text(x, y, '✕', { size: r * 1.1, color: NEON.white }),
        ];
    node.data.decor = decor;
    node.setTag(good ? 'good' : 'bad');
    for (const n of [node, ...decor]) {
      n.scale = 0.1;
      this.stage.tween(n, { scale: 1 }, 0.16, 'backOut');
    }
    const t: Target = { node, good, age: 0 };
    node.onTap(() => this.hit(t));
    this.targets.push(t);
  }

  private remove(t: Target): void {
    this.targets.splice(this.targets.indexOf(t), 1);
    for (const n of t.node.data.decor as StageNode[]) n.destroy();
    t.node.destroy();
  }

  private hit(t: Target): void {
    if (this.finished) return;
    if (!t.good) {
      t.node.setStyle({ stroke: NEON.yellow, strokeWidth: 10, strokeAlpha: 1 });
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
      // Fades out over the last 30 % of its life (visual hint, same timing).
      const fade = Math.min(1, Math.max(0, (this.p.life - t.age) / (this.p.life * 0.3)));
      t.node.alpha = 0.35 + 0.65 * fade;
      for (const n of t.node.data.decor as StageNode[]) n.alpha = t.node.alpha;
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
  help: {
    fr: "Touche les cibles vertes avant qu'elles disparaissent. Évite les rouges !",
    en: 'Tap green targets before they vanish. Avoid the red ones!',
  },
  create: () => new TargetsGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.2),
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
