/**
 * TEMPLATE — copy this file to src/minigames/<category>/<your-id>.game.ts.
 * Files in _template/ are NOT registered (excluded from the registry glob),
 * but they are type-checked, so this template always matches the current API.
 *
 * Example game: "tap the bubble N times before time runs out".
 */
import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { durationFromLimit, levelParams, logisticSuccess } from '../sdk/params';
import { NEON } from '../sdk/palette';
import type { CircleNode } from '../sdk/Stage';

// 1. Five (or more) difficulty levels, as parameter rows. difficulty 0 -> row 0,
//    difficulty 1 -> last row, values are interpolated in between.
const LEVELS = [
  { taps: 3, radius: 110, time: 5 },
  { taps: 4, radius: 95, time: 5 },
  { taps: 5, radius: 80, time: 5 },
  { taps: 6, radius: 65, time: 4.5 },
  { taps: 7, radius: 55, time: 4 },
];

// 2. The game itself. Build everything in setup(), animate in step(dt).
export class TemplateGame extends MiniGame {
  left = 0;
  bubble!: CircleNode;

  protected setup(): void {
    const p = levelParams(LEVELS, this.difficulty);
    this.timeLimit = p.time; // running out of time = fail (override onTimeout() to change)
    this.left = Math.round(p.taps);
    this.bubble = this.stage.circle(this.stage.cx, this.stage.cy, p.radius, { fill: NEON.cyan });
    this.bubble.setTag('bubble'); // tags let the test driver find nodes
    this.bubble.onTap(() => {
      this.ctx.sfx('pop');
      this.left--;
      this.stage.burst(this.bubble.x, this.bubble.y, NEON.cyan, 6);
      if (this.left <= 0) this.win(this.elapsed < this.timeLimit / 2);
      else this.moveBubble();
    });
  }

  private moveBubble(): void {
    const r = 120;
    this.stage.tween(
      this.bubble,
      { x: this.rng.range(r, this.stage.width - r), y: this.rng.range(r, this.stage.height - r) },
      0.12,
    );
  }

  protected override step(_dt: number): void {
    // per-frame logic (movement, collisions...) goes here
  }
}

// 3. The definition: metadata, simulation profile and test driver.
export default defineMiniGame({
  id: 'template-bubble',
  name: { fr: 'Bulle', en: 'Bubble' },
  category: 'reflex',
  instruction: { fr: 'Touche la bulle !', en: 'Tap the bubble!' },
  help: {
    fr: 'Touche la bulle plusieurs fois avant la fin du temps.',
    en: 'Tap the bubble several times before time runs out.',
  }, // 6 words max
  create: () => new TemplateGame(),
  // Probability that a player of `skill` (0..1) wins at `difficulty` (0..1).
  // hardness > 1 = harder than average.
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 0.9),
  simulateDuration: (skill, d) => durationFromLimit(skill, levelParams(LEVELS, d).time),
  testDriver: {
    // Win through real inputs.
    solve(game, stage, step) {
      for (let i = 0; i < 20 && !game.finished; i++) {
        stage.tap(stage.find('bubble')[0]);
        step(0.2);
      }
    },
    // Optional: default is "let the time run out".
  },
});
