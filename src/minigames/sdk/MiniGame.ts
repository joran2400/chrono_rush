import type { Rng } from '../../core/rng';
import type { Stage } from './Stage';
import type { MiniGameContext } from './types';
import { MAX_DIFFICULTY } from './params';

export type MiniGameResult = { success: true; perfect: boolean } | { success: false };

/**
 * Base class of every mini-game. Subclasses implement `setup()` (build the
 * scene from `this.difficulty`) and optionally `step(dt)`.
 *
 * Lifecycle: init(ctx, difficulty) -> update(dt)* -> destroy().
 * The result is emitted exactly once through ctx.success / ctx.fail.
 * Each game has its own time limit: by default running out of time is a
 * failure; survival games override onTimeout() to win instead.
 */
export abstract class MiniGame {
  protected ctx!: MiniGameContext;
  protected stage!: Stage;
  protected rng!: Rng;
  difficulty = 0;
  elapsed = 0;
  /** Seconds allowed for this attempt (set in setup()). */
  timeLimit = 10;
  result: MiniGameResult | null = null;
  destroyed = false;

  init(ctx: MiniGameContext, difficulty: number): void {
    this.ctx = ctx;
    this.stage = ctx.stage;
    this.rng = ctx.rng;
    this.difficulty = Math.min(MAX_DIFFICULTY, Math.max(0, difficulty));
    this.setup();
  }

  protected abstract setup(): void;

  /** Per-frame logic (seconds). Not called once the game is finished. */
  protected step(_dt: number): void {}

  update(dt: number): void {
    if (this.destroyed || this.result) return;
    this.elapsed += dt;
    this.step(dt);
    if (!this.result && this.elapsed >= this.timeLimit) this.onTimeout();
  }

  /** Remaining fraction of the time limit, for the timer bar (1 -> 0). */
  get timeLeftRatio(): number {
    return Math.max(0, 1 - this.elapsed / this.timeLimit);
  }

  get finished(): boolean {
    return this.result !== null;
  }

  protected onTimeout(): void {
    this.lose();
  }

  protected win(perfect = false): void {
    if (this.result) return;
    this.result = { success: true, perfect };
    this.ctx.sfx('good');
    this.ctx.haptic('light');
    this.ctx.success(perfect);
  }

  protected lose(): void {
    if (this.result) return;
    this.result = { success: false };
    this.ctx.sfx('bad');
    this.ctx.haptic('heavy');
    this.stage.shake(14);
    this.ctx.fail();
  }

  /** Releases everything. Subclasses overriding it must call super.destroy(). */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.stage.clear();
  }
}
