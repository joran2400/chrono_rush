import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { hsl, mix, NEON } from '../sdk/palette';
import type { AvatarNode, RectNode, TextNode } from '../sdk/Stage';

/**
 * TOUR / STACK - a block slides back and forth: tap to drop it on the tower.
 * The overhang is cut off; miss completely and it's over. Reach the height.
 * The hero rides the sliding block. Blocks come from alternating sides, speed
 * up floor after floor, change pace while sliding (wobble) and are sometimes
 * narrower than the tower (less room for error).
 */
const LEVELS = [
  // ramp: total speed-up from the first to the last floor; wobble: pace change while sliding.
  { floors: 4, speed: 470, width: 240, perfect: 12, ramp: 0.1, wobble: 0, narrow: 0 },
  { floors: 6, speed: 550, width: 220, perfect: 10, ramp: 0.18, wobble: 0.1, narrow: 0.08 },
  // High levels kept gentle: few more floors, slow growth in speed, wide blocks.
  { floors: 7, speed: 590, width: 215, perfect: 10, ramp: 0.2, wobble: 0.12, narrow: 0.1 },
  { floors: 8, speed: 620, width: 210, perfect: 10, ramp: 0.22, wobble: 0.14, narrow: 0.12 },
  { floors: 9, speed: 650, width: 205, perfect: 10, ramp: 0.25, wobble: 0.16, narrow: 0.14 },
];

const BLOCK_H = 56;
const AV_R = 26;
/** Block look: glossy rounded slab with a soft drop shadow. */
const BLOCK_STYLE = { radius: 12, shadow: 6, shine: true } as const;

export class StackGame extends MiniGame {
  floors = 4;
  placed = 0;
  /** The sliding block and the top of the tower. */
  moving!: RectNode;
  top!: RectNode;
  /** Current sliding speed (px/s, before the wobble). */
  speed = 300;
  private p = LEVELS[0];
  private dir = 1;
  private perfectTol = 10;
  private allPerfect = true;
  private blocks: RectNode[] = [];
  private counter!: TextNode;
  private hue = 0;
  private wobblePhase = 0;
  private avatar!: AvatarNode;
  /** Hop of the hero from the tower onto the new sliding block (0..1, 1 = riding). */
  private hop = 1;
  private hopFrom = { x: 0, y: 0 };
  private happyT = 0;

  protected setup(): void {
    const p = levelParams(LEVELS, this.difficulty);
    this.p = p;
    this.floors = Math.round(p.floors);
    this.perfectTol = p.perfect;
    this.timeLimit = this.floors * 1.25 + 2.5;
    this.hue = this.rng.int(0, 359);
    this.dir = this.rng.chance(0.5) ? 1 : -1;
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
    this.avatar = this.stage.avatar(this.moving.x, this.moving.y - BLOCK_H / 2 - AV_R, AV_R);
    this.avatar.setDepth(5).setTag('player');
    this.stage.onPointerDown(() => this.drop());
  }

  private baseY(level: number): number {
    // The tower scrolls so that the active floor stays in view.
    const visible = Math.min(level, 6);
    return this.stage.height - 80 - visible * BLOCK_H;
  }

  private spawnMoving(): void {
    this.counter.setText(`${this.placed} / ${this.floors}`);
    const p = this.p;
    // Blocks alternate sides; some are narrower than the tower.
    this.dir = -this.dir;
    let w = this.top.w;
    if (this.placed > 0 && this.top.w > 90 && this.rng.chance(p.narrow)) w = this.top.w * 0.72;
    this.speed = p.speed * (1 + (p.ramp * this.placed) / this.floors) * this.rng.range(0.9, 1.1);
    this.wobblePhase = this.rng.range(0, Math.PI * 2);
    const x = this.dir > 0 ? w / 2 - 30 : this.stage.width - w / 2 + 30;
    this.moving = this.stage.rect(x, this.top.y - BLOCK_H, w, BLOCK_H, {
      fill: hsl(this.hue + (this.placed + 1) * 18, 0.8, 0.58),
      ...BLOCK_STYLE,
    });
    this.moving.setTag('moving');
    this.moving.setDepth(2);
    if (w < this.top.w) this.moving.setStyle({ stroke: NEON.white, strokeWidth: 3 });
    this.moving.alpha = 0;
    this.stage.tween(this.moving, { alpha: 1 }, 0.15);
  }

  /** Horizontal offset between the sliding block and the top of the tower. */
  get offset(): number {
    return this.moving.x - this.top.x;
  }

  protected override step(dt: number): void {
    const m = this.moving;
    this.wobblePhase += dt * 4.2;
    const v = this.speed * (1 + this.p.wobble * Math.sin(this.wobblePhase));
    m.x += this.dir * v * dt;
    const half = m.w / 2;
    if (m.x > this.stage.width - half + 40) this.dir = -1;
    if (m.x < half - 40) this.dir = 1;
    this.placeAvatar(dt);
  }

  private placeAvatar(dt: number): void {
    const a = this.avatar;
    const tx = this.moving.x;
    const ty = this.moving.y - BLOCK_H / 2 - AV_R;
    if (this.hop < 1) {
      this.hop = Math.min(1, this.hop + dt / 0.22);
      const k = this.hop;
      a.x = this.hopFrom.x + (tx - this.hopFrom.x) * k;
      a.y = this.hopFrom.y + (ty - this.hopFrom.y) * k - Math.sin(Math.PI * k) * 60;
    } else {
      a.x = tx;
      a.y = ty;
    }
    this.happyT -= dt;
    const edge = Math.abs(this.offset) > this.top.w * 0.6;
    a.mood = this.happyT > 0 ? 'happy' : this.top.w < 80 || edge ? 'scared' : 'idle';
  }

  private drop(): void {
    if (this.finished) return;
    const m = this.moving;
    const t = this.top;
    const perfect = Math.abs(this.offset) <= this.perfectTol;
    if (perfect) {
      m.x = t.x;
      this.ctx.sfx('pop');
      this.stage.burst(m.x, m.y, NEON.yellow, 10);
      m.setStyle({ stroke: NEON.white, strokeWidth: 4, strokeAlpha: 0.8 });
      this.happyT = 0.5;
    } else {
      this.allPerfect = false;
      this.ctx.sfx('tap');
    }
    // Part of the sliding block resting on the tower.
    const l = Math.max(m.x - m.w / 2, t.x - t.w / 2);
    const r = Math.min(m.x + m.w / 2, t.x + t.w / 2);
    const overlap = r - l;
    if (overlap <= 0) {
      m.setFill(mix(m.style.fill ?? NEON.red, NEON.red, 0.6));
      const fall = { y: this.stage.height + 100, rotation: this.dir * 1.2 };
      this.stage.tween(m, fall, 0.5, 'quadIn');
      this.avatar.mood = 'sad';
      this.stage.tween(this.avatar, { ...fall, x: this.avatar.x + this.dir * 60 }, 0.6, 'quadIn');
      this.lose();
      return;
    }
    // Cut the overhang(s): the falling pieces tumble away.
    for (const [a, b] of [
      [m.x - m.w / 2, l],
      [r, m.x + m.w / 2],
    ]) {
      if (b - a < 1) continue;
      const side = a < l ? -1 : 1;
      const cut = this.stage.rect((a + b) / 2, m.y, b - a, BLOCK_H, {
        fill: m.style.fill,
        ...BLOCK_STYLE,
      });
      this.stage.tween(
        cut,
        { y: this.stage.height + 120, rotation: side * 1.4, alpha: 0.2 },
        0.6,
        'quadIn',
        () => cut.destroy(),
      );
    }
    m.x = (l + r) / 2;
    m.setSize(overlap, BLOCK_H);
    this.blocks.push(m);
    this.top = m;
    // Landing squash (visual only).
    m.scaleY = 0.8;
    this.stage.tween(m, { scaleY: 1 }, 0.25, 'backOut');
    this.placed++;
    if (this.placed >= this.floors) {
      this.counter.setText(`${this.placed} / ${this.floors}`);
      this.avatar.mood = 'happy';
      this.stage.tween(this.avatar, { y: this.avatar.y - 50 }, 0.25, 'quadOut');
      this.stage.burst(m.x, m.y - 40, NEON.green, 16);
      this.win(this.allPerfect);
      return;
    }
    this.hopFrom = { x: m.x, y: m.y - BLOCK_H / 2 - AV_R };
    this.hop = 0;
    // Scroll the tower down when it gets tall.
    if (this.placed >= 6) {
      for (const b of this.blocks) this.stage.tween(b, { y: b.y + BLOCK_H }, 0.15);
      this.hopFrom.y += BLOCK_H;
    }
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
    fr: 'Touche pour poser le bloc pile sur la tour. Le débord est coupé.',
    en: 'Tap to drop the block right on the tower. The overhang is cut off.',
  },
  create: () => new StackGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.3),
  simulateDuration: (skill, d) => Math.round(levelParams(LEVELS, d).floors) * (1 - 0.4 * skill),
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
