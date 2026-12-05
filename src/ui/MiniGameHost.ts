import type { CharacterDef } from '../core/characters';
import Phaser from 'phaser';
import { getLang } from '../core/i18n';
import { Rng } from '../core/rng';
import type { MiniGame } from '../minigames/sdk/MiniGame';
import { Stage } from '../minigames/sdk/Stage';
import type { HapticKind, MiniGameDefinition, SfxName } from '../minigames/sdk/types';
import { StageRenderer } from './StageRenderer';

export interface HostCallbacks {
  success(perfect: boolean): void;
  fail(): void;
}

export interface Fx {
  sfx(name: SfxName): void;
  haptic(kind: HapticKind): void;
}

export const NO_FX: Fx = { sfx: () => {}, haptic: () => {} };

/**
 * Hosts one mini-game at a time inside a Phaser scene: owns the Stage, its
 * renderer, the input forwarding and the result callbacks (ignoring stale
 * callbacks from a destroyed game). Used by GameScene and SandboxScene.
 */
export class MiniGameHost {
  readonly stage: Stage;
  readonly view: StageRenderer;
  game: MiniGame | null = null;
  def: MiniGameDefinition | null = null;
  inputEnabled = true;
  private token = 0;

  constructor(
    scene: Phaser.Scene,
    parent: Phaser.GameObjects.Container,
    readonly top: number,
    width: number,
    height: number,
    textResolution: number,
    private readonly fx: Fx = NO_FX,
    hero: CharacterDef | null = null,
  ) {
    this.stage = new Stage(width, height);
    const layer = scene.add.container(0, 0);
    parent.add(layer);
    this.view = new StageRenderer(scene, this.stage, layer, textResolution, hero);
    this.view.setBase(0, top);
    // Clip the mini-game to its area (things entering from below must not
    // cover the skip button). Masks work in world space: map the area corners.
    const m = parent.getWorldTransformMatrix();
    const p0 = m.transformPoint(0, top);
    const p1 = m.transformPoint(width, top + height);
    const shape = scene.make.graphics({}, false);
    shape.fillStyle(0xffffff, 1);
    shape.fillRect(p0.x, p0.y, p1.x - p0.x, p1.y - p0.y);
    layer.setMask(shape.createGeometryMask());
  }

  start(def: MiniGameDefinition, difficulty: number, seed: number, cb: HostCallbacks): MiniGame {
    this.stop();
    const token = ++this.token;
    const game = def.create();
    this.game = game;
    this.def = def;
    game.init(
      {
        stage: this.stage,
        rng: new Rng(seed),
        lang: getLang(),
        success: (perfect = false) => {
          if (token === this.token) cb.success(perfect);
        },
        fail: () => {
          if (token === this.token) cb.fail();
        },
        sfx: (n) => this.fx.sfx(n),
        haptic: (k) => this.fx.haptic(k),
      },
      difficulty,
    );
    return game;
  }

  /** Destroys the current game and everything it drew. */
  stop(): void {
    this.token++;
    if (this.game) this.game.destroy();
    this.game = null;
    this.stage.clear();
    this.view.setBase(0, this.top);
  }

  /** Advances the stage animations, and the game logic when `runGame`. */
  /**
   * Advances the game and its stage. Long frames (slow phone, GC pause) are
   * split into <= 1/60 s sub-steps so collisions and timings never depend on
   * the frame rate.
   */
  tick(dt: number, runGame: boolean): void {
    const n = Math.max(1, Math.ceil(dt * 60 - 1e-6));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      if (runGame) this.game?.update(h);
      this.stage.update(h);
    }
  }

  render(dt: number): void {
    this.view.sync(dt);
  }

  /** Pointer in virtual coordinates (root container space). */
  pointer(kind: 'down' | 'move' | 'up', vx: number, vy: number): void {
    const y = vy - this.top;
    if (!this.inputEnabled || !this.game) {
      if (kind === 'up') this.stage.pointerUp(vx, y);
      return;
    }
    if (kind === 'down') {
      if (y < 0 || y > this.stage.height) return;
      this.stage.pointerDown(vx, y);
    } else if (kind === 'move') this.stage.pointerMove(vx, y);
    else this.stage.pointerUp(vx, y);
  }

  /** Plays the current game with its test driver (demo / e2e tests). */
  autoSolve(): boolean {
    if (!this.game || !this.def) return false;
    const step = (dt: number) => this.tick(dt, true);
    this.def.testDriver.solve(this.game, this.stage, step);
    return true;
  }

  destroy(): void {
    this.stop();
    this.view.destroy();
  }
}
