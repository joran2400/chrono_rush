import type { Rng } from '../../core/rng';
import type { MiniGame } from './MiniGame';
import type { Stage } from './Stage';

export type Lang = 'fr' | 'en';
export type Localized = Record<Lang, string>;

export type Category =
  | 'reflex'
  | 'dodge'
  | 'arcade'
  | 'puzzle'
  | 'logic'
  | 'memory'
  | 'observation'
  | 'quiz'
  | 'precision'
  | 'rhythm';

export type SfxName =
  'tap' | 'good' | 'bad' | 'pop' | 'tick' | 'whoosh' | 'note1' | 'note2' | 'note3' | 'note4';
export type HapticKind = 'light' | 'medium' | 'heavy';

/**
 * Everything a mini-game may know about the world. It deliberately has no
 * access to the chrono, the score or the network.
 */
export interface MiniGameContext {
  stage: Stage;
  rng: Rng;
  lang: Lang;
  /** Report a win. `perfect` grants a small bonus (no mistake, fast...). */
  success(perfect?: boolean): void;
  fail(): void;
  /** Optional feedback hooks (no-ops in tests). */
  sfx(name: SfxName): void;
  haptic(kind: HapticKind): void;
}

/**
 * Drives a mini-game through its real inputs (stage taps / pointer events),
 * used by the generic contract tests, the Playwright smoke test and the demo.
 * `step(dt)` advances both the game and the stage.
 */
export interface TestDriver {
  solve(game: MiniGame, stage: Stage, step: (dt: number) => void): void;
  /** Optional: default is to let the time run out. */
  fail?(game: MiniGame, stage: Stage, step: (dt: number) => void): void;
}

export interface MiniGameDefinition {
  /** Unique, kebab-case, stable (used in saves & analytics). */
  id: string;
  name: Localized;
  category: Category;
  /** Shown 1 s before the start. 6 words max. */
  instruction: Localized;
  /**
   * One-sentence explanation of how to play (shown under the instruction
   * during the intro). 18 words max.
   */
  help: Localized;
  /** Relative selection frequency (default 1). */
  weight?: number;
  create(): MiniGame;
  /**
   * Balance profile for the simulator: probability that a player of `skill`
   * (0 = beginner, 1 = flawless) wins one attempt at `difficulty` (0..1).
   */
  simulateSuccessRate(skill: number, difficulty: number): number;
  /** Seconds an attempt lasts (until success or failure) for this player. */
  simulateDuration(skill: number, difficulty: number): number;
  /** Probability that a success is "perfect". Default: success^4. */
  simulatePerfectRate?(skill: number, difficulty: number): number;
  testDriver: TestDriver;
}
