import { Rng } from '../../core/rng';
import type { MiniGame } from './MiniGame';
import { Stage } from './Stage';
import type { Lang, MiniGameDefinition } from './types';

/**
 * Runs a mini-game without any renderer (tests, simulator sanity checks,
 * sandbox auto-play). Records the emitted result.
 */
export class HeadlessRun {
  readonly stage: Stage;
  readonly game: MiniGame;
  successes: boolean[] = [];
  fails = 0;

  constructor(
    readonly def: MiniGameDefinition,
    difficulty: number,
    seed = 1,
    lang: Lang = 'fr',
    width = 720,
    height = 1100,
  ) {
    this.stage = new Stage(width, height);
    this.game = def.create();
    this.game.init(
      {
        stage: this.stage,
        rng: new Rng(seed),
        lang,
        success: (perfect = false) => this.successes.push(perfect),
        fail: () => this.fails++,
        sfx: () => {},
        haptic: () => {},
      },
      difficulty,
    );
  }

  get emitted(): number {
    return this.successes.length + this.fails;
  }

  step = (dt: number): void => {
    this.game.update(dt);
    this.stage.update(dt);
  };

  /** Advances time in 1/60 s frames. */
  run(seconds: number): void {
    const frames = Math.ceil(seconds * 60);
    for (let i = 0; i < frames && !this.game.finished; i++) this.step(1 / 60);
  }

  solve(): void {
    this.def.testDriver.solve(this.game, this.stage, this.step);
  }

  failIt(): void {
    if (this.def.testDriver.fail) this.def.testDriver.fail(this.game, this.stage, this.step);
    else this.run(this.game.timeLimit + 1);
  }

  destroy(): void {
    this.game.destroy();
  }
}
