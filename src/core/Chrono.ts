/**
 * Survival chrono. `remaining` is what the player sees; `survived` is the
 * real playing time, i.e. the score. Pure logic: driven by tick(dt).
 */
export class Chrono {
  remaining: number;
  survived = 0;
  paused = false;

  constructor(
    start: number,
    readonly maxTime: number,
  ) {
    this.remaining = start;
  }

  get expired(): boolean {
    return this.remaining <= 0;
  }

  /**
   * Advances time. `speed` > 1 makes the chrono drain faster (late-game wall)
   * but the score still counts real seconds. Returns true when it just hit 0.
   */
  tick(dt: number, speed = 1): boolean {
    if (this.paused || this.expired || dt <= 0) return false;
    const drain = dt * speed;
    if (drain >= this.remaining) {
      // Only count the real time actually survived before reaching 0.
      this.survived += this.remaining / speed;
      this.remaining = 0;
      return true;
    }
    this.remaining -= drain;
    this.survived += dt;
    return false;
  }

  /**
   * Adds time, capped at `maxTime` (`capped` false: no cap, e.g. a boss
   * reward). Time already above the cap is never taken back. Returns the
   * seconds really added.
   */
  add(seconds: number, capped = true): number {
    const before = this.remaining;
    const target = this.remaining + seconds;
    this.remaining = capped ? Math.max(before, Math.min(this.maxTime, target)) : target;
    return this.remaining - before;
  }

  /** Removes time; returns true if the chrono reached 0. */
  subtract(seconds: number): boolean {
    this.remaining = Math.max(0, this.remaining - seconds);
    return this.expired;
  }
}
