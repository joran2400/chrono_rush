import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { hsl, mix, NEON } from '../sdk/palette';
import type { RectNode, TextNode } from '../sdk/Stage';

/**
 * TOUR / STACK - a block slides back and forth: tap to drop it on the tower.
 * The overhang is cut off; miss completely and it's over. Reach the height.
 */
const LEVELS = [
  { floors: 5, speed: 450, width: 230, perfect: 11 },
  { floors: 6, speed: 520, width: 210, perfect: 10 },
  { floors: 7, speed: 590, width: 195, perfect: 9 },
  { floors: 8, speed: 670, width: 180, perfect: 8 },
  { floors: 9, speed: 750, width: 165, perfect: 7 },
];

const BLOCK_H = 56;
/** Block look: glossy rounded slab with a soft drop shadow. */
const BLOCK_STYLE = { radius: 12, shadow: 6, shine: true } as const;

export class StackGame extends MiniGame {
  floors = 4;
  placed = 0;
  /** The sliding block and the top of the tower. */
  moving!: RectNode;
  top!: RectNode;
  private dir = 1;
  private speed = 300;
  private perfectTol = 10;
  private allPerfect = true;
  private blocks: RectNode[] = [];
  private counter!: TextNode;
  private hue = 0;

  protected setup(): void {
    const p = levelParams(LEVELS, this.difficulty);
    this.floors = Math.round(p.floors);
    this.speed = p.speed;
    this.perfectTol = p.perfect;
    this.timeLimit = this.floors * 2.4 + 2;
    this.hue = this.rng.int(0, 359);
    // Pedestal under the tower (scrolls with it).
    const pedestal = this.stage.rect(
      this.stage.cx,
      this.baseY(0) + BLOCK_H / 2 + 22,
      p.width + 140,
      44,
      {
        fill: NEON.panelLight,
        radius: 22,
        shadow: 8,
      },
    );
    this.blocks.push(pedestal);
    const base = this.stage.rect(this.stage.cx, this.baseY(0), p.width, BLOCK_H, {
      fill: hsl(this.hue, 0.8, 0.55),
      ...BLOCK_STYLE,
    });
    this.blocks.push(base);
    this.top = base;
    this.counter = this.stage.text(this.stage.cx, 60, '', { size: 46, color: NEON.dim });
    this.spawnMoving();
    this.stage.onPointerDown(() => this.drop());
  }

  private baseY(level: number): number {
    // The tower scrolls so that the active floor stays in view.
    const visible = Math.min(level, 6);
    return this.stage.height - 80 - visible * BLOCK_H;
  }

  private spawnMoving(): void {
    this.counter.setText(`${this.placed} / ${this.floors}`);
    const w = this.top.w;
    this.dir = this.rng.chance(0.5) ? 1 : -1;
    const x = this.dir > 0 ? w / 2 : this.stage.width - w / 2;
    this.moving = this.stage.rect(x, this.top.y - BLOCK_H, w, BLOCK_H, {
      fill: hsl(this.hue + (this.placed + 1) * 18, 0.8, 0.58),
      ...BLOCK_STYLE,
    });
    this.moving.setTag('moving');
    this.moving.alpha = 0;
    this.stage.tween(this.moving, { alpha: 1 }, 0.15);
  }

  /** Horizontal offset between the sliding block and the top of the tower. */
  get offset(): number {
    return this.moving.x - this.top.x;
  }

  protected override step(dt: number): void {
    const m = this.moving;
    m.x += this.dir * this.speed * dt;
    const half = m.w / 2;
    if (m.x > this.stage.width - half + 40) this.dir = -1;
    if (m.x < half - 40) this.dir = 1;
  }

  private drop(): void {
    if (this.finished) return;
    const m = this.moving;
    let off = this.offset;
    if (Math.abs(off) <= this.perfectTol) {
      off = 0;
      m.x = this.top.x;
      this.ctx.sfx('pop');
      this.stage.burst(m.x, m.y, NEON.yellow, 10);
      m.setStyle({ stroke: NEON.white, strokeWidth: 4, strokeAlpha: 0.8 });
    } else {
      this.allPerfect = false;
      this.ctx.sfx('tap');
    }
    const overlap = this.top.w - Math.abs(off);
    if (overlap <= 0) {
      m.setFill(mix(m.style.fill ?? NEON.red, NEON.red, 0.6));
      this.stage.tween(m, { y: this.stage.height + 100, rotation: this.dir * 1.2 }, 0.5, 'quadIn');
      this.lose();
      return;
    }
    // Cut the overhang: the falling piece tumbles away.
    if (off !== 0) {
      const cutW = Math.abs(off);
      const side = Math.sign(off);
      const cut = this.stage.rect(
        this.top.x + side * (this.top.w / 2 + cutW / 2),
        m.y,
        cutW,
        BLOCK_H,
        { fill: m.style.fill, ...BLOCK_STYLE },
      );
      this.stage.tween(
        cut,
        { y: this.stage.height + 120, rotation: side * 1.4, alpha: 0.2 },
        0.6,
        'quadIn',
        () => cut.destroy(),
      );
      m.x = this.top.x + off / 2;
      m.setSize(overlap, BLOCK_H);
    }
    this.blocks.push(m);
    this.top = m;
    // Landing squash (visual only).
    m.scaleY = 0.8;
    this.stage.tween(m, { scaleY: 1 }, 0.25, 'backOut');
    this.placed++;
    if (this.placed >= this.floors) {
      this.counter.setText(`${this.placed} / ${this.floors}`);
      this.win(this.allPerfect);
      return;
    }
    // Scroll the tower down when it gets tall.
    if (this.placed >= 6)
      for (const b of this.blocks) this.stage.tween(b, { y: b.y + BLOCK_H }, 0.15);
    this.spawnMoving();
    if (this.placed >= 6) this.moving.y += BLOCK_H;
  }
}

export default defineMiniGame({
  id: 'stack',
  name: { fr: 'Tour', en: 'Stack' },
  category: 'precision',
  instruction: { fr: 'Empile les blocs !', en: 'Stack the blocks!' },
  help: {
    fr: 'Touche pour poser le bloc qui glisse pile sur la tour.',
    en: 'Tap to drop the sliding block right on top of the tower.',
  },
  create: () => new StackGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.2),
  simulateDuration: (skill, d) => Math.round(levelParams(LEVELS, d).floors) * (1.3 - 0.5 * skill),
  testDriver: {
    solve(game, stage, step) {
      const g = game as StackGame;
      for (let i = 0; i < 6000 && !g.finished; i++) {
        if (Math.abs(g.offset) < 6) {
          stage.pointerDown(0, 0);
          step(0.2);
        }
        step(1 / 240);
      }
    },
    fail(game, stage, step) {
      const g = game as StackGame;
      for (let i = 0; i < 6000 && !g.finished; i++) {
        if (Math.abs(g.offset) > g.top.w + 5) stage.pointerDown(0, 0);
        step(1 / 240);
      }
    },
  },
});
