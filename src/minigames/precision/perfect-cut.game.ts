import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { DISTINCT, hsl, mix, NEON } from '../sdk/palette';
import type { AvatarNode, RectNode, StageNode, TextNode } from '../sdk/Stage';

/**
 * COUPE PARFAITE / PERFECT CUT - a long layer cake sits on a cutting board and
 * a fraction is shown ("1/3"). A knife sweeps back and forth along the cake:
 * tap once to cut so the LEFT piece is that fraction of the cake. The pieces
 * then slide apart and the achieved percentage is shown against the target.
 * Low levels: 1/2 only, slow sweep, wide tolerance, faint guide ticks.
 * High levels: harder fractions, faster, accelerating and uneven sweep, no
 * guides, tighter tolerance, shorter cake shifted off-center.
 */
const LEVELS = [
  // pool / from: range of FRACTIONS offered; speed in cake lengths per second;
  // accel: speed gain per second (fraction of speed); wobble: uneven pace;
  // tol / perfect: allowed error (fraction of the cake); guide: tick opacity;
  // len: cake length (fraction of the width); shift: max off-center offset (px).
  {
    pool: 1,
    from: 0,
    speed: 0.36,
    accel: 0,
    wobble: 0,
    tol: 0.08,
    perfect: 0.02,
    guide: 0.9,
    len: 0.82,
    shift: 0,
    time: 7,
  },
  {
    pool: 3,
    from: 0,
    speed: 0.46,
    accel: 0.04,
    wobble: 0.1,
    tol: 0.065,
    perfect: 0.017,
    guide: 0.55,
    len: 0.78,
    shift: 20,
    time: 6.5,
  },
  {
    pool: 5,
    from: 1,
    speed: 0.56,
    accel: 0.07,
    wobble: 0.2,
    tol: 0.055,
    perfect: 0.014,
    guide: 0.25,
    len: 0.74,
    shift: 45,
    time: 6,
  },
  {
    pool: 9,
    from: 1,
    speed: 0.66,
    accel: 0.1,
    wobble: 0.3,
    tol: 0.047,
    perfect: 0.012,
    guide: 0,
    len: 0.7,
    shift: 65,
    time: 5.5,
  },
  {
    pool: 13,
    from: 3,
    speed: 0.76,
    accel: 0.12,
    wobble: 0.4,
    tol: 0.04,
    perfect: 0.01,
    guide: 0,
    len: 0.66,
    shift: 85,
    time: 5,
  },
];

/** Target fractions, roughly from easiest to hardest. */
export const FRACTIONS: readonly [number, number][] = [
  [1, 2],
  [1, 3],
  [2, 3],
  [1, 4],
  [3, 4],
  [1, 5],
  [4, 5],
  [2, 5],
  [3, 5],
  [1, 6],
  [5, 6],
  [3, 8],
  [5, 8],
];

/** Sweep range of the knife along the cake. */
const LO = 0.04;
const HI = 0.96;
const CAKE_H = 110;
const BLADE_H = 132;
const SPREAD = 28;

interface Part {
  node: StageNode;
  ox: number;
  oy: number;
}

export class PerfectCutGame extends MiniGame {
  /** Knife position along the cake (0 = left end, 1 = right end). */
  pos = LO;
  /** Target fraction (left piece). */
  target = 0.5;
  num = 1;
  den = 2;
  /** Allowed error and perfect error, as fractions of the cake. */
  tol = 0.08;
  perfectTol = 0.02;
  cut = false;
  /** Cake geometry. */
  x0 = 0;
  len = 500;
  cakeY = 0;
  private p = LEVELS[0];
  private dir = 1;
  private phase = 0;
  private hue = 330;
  private drips: { f: number; r: number }[] = [];
  private sprinkles: { f: number; dy: number; rot: number; color: number }[] = [];
  private cake: StageNode[] = [];
  private knife: Part[] = [];
  private cutLine!: RectNode;
  private chef!: AvatarNode;

  protected setup(): void {
    const p = levelParams(LEVELS, this.difficulty);
    this.p = p;
    this.timeLimit = p.time;
    this.tol = p.tol;
    this.perfectTol = p.perfect;
    const S = this.stage;
    const { width, height } = S;

    // Fraction.
    const to = Math.min(FRACTIONS.length, Math.max(1, Math.round(p.pool)));
    const from = Math.min(to - 1, Math.max(0, Math.round(p.from)));
    [this.num, this.den] = FRACTIONS[this.rng.int(from, to - 1)];
    this.target = this.num / this.den;

    // Cake geometry: shorter and off-center on hard levels.
    this.len = Math.round(width * p.len);
    const maxShift = Math.max(0, Math.min(p.shift, (width - this.len) / 2 - 30));
    this.x0 = Math.round(S.cx - this.len / 2 + this.rng.range(-1, 1) * maxShift);
    this.cakeY = Math.round(height * 0.6);
    this.hue = this.rng.pick([330, 345, 20, 280, 160]);

    // Frosting details (stored as fractions so the pieces can be rebuilt).
    for (let f = 0.03; f < 0.98; f += this.rng.range(0.07, 0.12)) {
      this.drips.push({ f, r: this.rng.range(8, 14) });
    }
    for (let i = 0; i < Math.round(this.len / 22); i++) {
      this.sprinkles.push({
        f: this.rng.range(0.03, 0.97),
        dy: this.rng.range(-8, 8),
        rot: this.rng.range(0, Math.PI),
        color: DISTINCT[this.rng.int(0, DISTINCT.length - 1)],
      });
    }

    this.drawScene();
    this.cake = this.buildCake(0, 1);

    // Knife starts at one end of the sweep.
    this.dir = this.rng.chance(0.5) ? 1 : -1;
    this.pos = this.dir > 0 ? LO : HI;
    this.phase = this.rng.range(0, Math.PI * 2);
    this.placeKnife();
    S.onPointerDown(() => this.doCut());
  }

  // --- Scene -------------------------------------------------------------------

  private get top(): number {
    return this.cakeY - CAKE_H / 2;
  }

  private get bottom(): number {
    return this.cakeY + CAKE_H / 2;
  }

  private xAt(f: number): number {
    return this.x0 + f * this.len;
  }

  private drawScene(): void {
    const S = this.stage;
    const { width, height, cx } = S;
    // Kitchen table and soft spotlight.
    S.rect(cx, (this.bottom + height) / 2 + 20, width + 40, height - this.bottom + 40, {
      fill: mix(NEON.purple, NEON.bg, 0.72),
    }).setDepth(1);
    S.circle(cx, this.cakeY, Math.min(360, width * 0.5), {
      fill: NEON.panelLight,
      fillAlpha: 0.35,
    }).setDepth(2);

    // Target card: stacked fraction + mini cake hint.
    const cardY = Math.round(Math.max(130, height * 0.16));
    S.rect(cx, cardY, 360, 168, {
      fill: NEON.panel,
      radius: 36,
      shadow: 8,
      shine: true,
      stroke: NEON.yellow,
      strokeWidth: 4,
      strokeAlpha: 0.6,
    }).setDepth(500);
    const fx = cx - 80;
    S.text(fx, cardY - 40, String(this.num), { size: 64, color: NEON.yellow }).setDepth(501);
    S.rect(fx, cardY, 74, 9, { fill: NEON.yellow, radius: 4 }).setDepth(501);
    S.text(fx, cardY + 42, String(this.den), { size: 64, color: NEON.yellow }).setDepth(501);
    const mw = 140;
    const mx = cx + 70;
    S.rect(mx, cardY, mw, 44, {
      fill: NEON.white,
      fillAlpha: 0.15,
      radius: 12,
    }).setDepth(501);
    const fw = mw * this.target;
    S.rect(mx - mw / 2 + fw / 2, cardY, fw, 44, {
      fill: hsl(this.hue, 0.75, 0.68),
      radius: 12,
      shine: true,
    }).setDepth(502);
    for (let k = 1; k < this.den; k++) {
      S.rect(mx - mw / 2 + (mw * k) / this.den, cardY, 3, 44, {
        fill: NEON.bg,
        fillAlpha: 0.5,
      }).setDepth(503);
    }

    // Cutting board.
    const boardW = this.len + 100;
    const bx = this.x0 + this.len / 2;
    const by = this.bottom + 16;
    S.rect(bx, by, boardW, 40, {
      fill: mix(NEON.orange, NEON.bg, 0.38),
      radius: 18,
      shadow: 9,
      shine: true,
    }).setDepth(10);
    for (const [dx, dy, w] of [
      [-0.3, -6, 0.22],
      [0.12, 5, 0.3],
      [0.35, -3, 0.14],
    ]) {
      S.rect(bx + dx * boardW, by + dy, w * boardW, 3, {
        fill: mix(NEON.orange, NEON.bg, 0.6),
        radius: 2,
      }).setDepth(11);
    }
    S.circle(bx + boardW / 2 - 26, by, 7, { fill: mix(NEON.orange, NEON.bg, 0.7) }).setDepth(11);

    // Guide ticks (low levels only).
    if (this.p.guide > 0.04) {
      for (let k = 1; k < this.den; k++) {
        const x = this.xAt(k / this.den);
        S.rect(x, this.top - 22, 5, 22, {
          fill: NEON.white,
          fillAlpha: this.p.guide * 0.7,
          radius: 2,
        }).setDepth(25);
        S.rect(x, this.bottom + 16, 4, 30, {
          fill: NEON.white,
          fillAlpha: this.p.guide * 0.45,
          radius: 2,
        }).setDepth(12);
      }
    }

    // Knife: blade (tip at 0,0), shine, bolster, handle, rivets.
    const blade = mix(NEON.dim, NEON.white, 0.55);
    const add = (node: StageNode, ox: number, oy: number) => {
      this.knife.push({ node, ox, oy });
    };
    add(
      S.poly(0, 0, [-18, -BLADE_H, 14, -BLADE_H, 14, -34, 1, 0, -9, -24, -18, -70], {
        fill: blade,
        shadow: 5,
      }).setDepth(40),
      0,
      0,
    );
    add(
      S.poly(0, 0, [6, -BLADE_H + 6, 11, -BLADE_H + 6, 11, -38, 6, -30], {
        fill: NEON.white,
        fillAlpha: 0.7,
      }).setDepth(41),
      0,
      0,
    );
    add(
      S.rect(0, 0, 40, 14, { fill: mix(NEON.dim, NEON.bg, 0.2), radius: 5 }).setDepth(42),
      -2,
      -BLADE_H - 6,
    );
    add(
      S.rect(0, 0, 30, 84, {
        fill: mix(NEON.red, NEON.bg, 0.35),
        radius: 12,
        shadow: 5,
        shine: true,
      }).setDepth(42),
      -2,
      -BLADE_H - 52,
    );
    for (const oy of [-BLADE_H - 34, -BLADE_H - 72]) {
      add(S.circle(0, 0, 5, { fill: mix(NEON.yellow, NEON.white, 0.4) }).setDepth(43), -2, oy);
    }
    this.cutLine = S.rect(0, this.cakeY, 4, CAKE_H + 26, {
      fill: NEON.white,
      fillAlpha: 0.45,
      radius: 2,
    }).setDepth(30);
    this.cutLine.setTag('cut-line');

    // The hero, as the pastry chef.
    this.chef = S.avatar(96, Math.round(height - 100), 46);
    this.chef.setDepth(60).setTag('chef');
  }

  /** Builds the cake segment between fractions a and b. */
  private buildCake(a: number, b: number): StageNode[] {
    const S = this.stage;
    const xa = this.xAt(a);
    const xb = this.xAt(b);
    const w = xb - xa;
    const x = (xa + xb) / 2;
    const out: StageNode[] = [];
    const frost = hsl(this.hue, 0.75, 0.7);
    out.push(
      S.rect(x, this.cakeY, w, CAKE_H, {
        fill: mix(NEON.yellow, NEON.orange, 0.25),
        radius: 14,
        shadow: 7,
      }).setDepth(20),
    );
    out.push(
      S.rect(x, this.cakeY + CAKE_H * 0.08, w, CAKE_H * 0.11, {
        fill: mix(NEON.red, NEON.magenta, 0.3),
      }).setDepth(21),
    );
    for (const dy of [-0.08, 0.27]) {
      out.push(
        S.rect(x, this.cakeY + CAKE_H * dy, w, CAKE_H * 0.07, {
          fill: mix(NEON.white, NEON.yellow, 0.2),
        }).setDepth(21),
      );
    }
    out.push(
      S.rect(x, this.top + CAKE_H * 0.14, w + 4, CAKE_H * 0.3, {
        fill: frost,
        radius: 14,
        shine: true,
      }).setDepth(22),
    );
    for (const d of this.drips) {
      if (d.f - a < 0.025 || b - d.f < 0.025) continue;
      out.push(
        S.circle(this.xAt(d.f), this.top + CAKE_H * 0.29, d.r, { fill: frost }).setDepth(22),
      );
    }
    for (const s of this.sprinkles) {
      if (s.f - a < 0.02 || b - s.f < 0.02) continue;
      const n = S.rect(this.xAt(s.f), this.top + CAKE_H * 0.12 + s.dy, 14, 5, {
        fill: s.color,
        radius: 2,
      }).setDepth(23);
      n.rotation = s.rot;
      out.push(n);
    }
    return out;
  }

  private placeKnife(dy = 0): void {
    const x = this.xAt(this.pos);
    const y = this.top - 10 + dy;
    for (const k of this.knife) {
      k.node.x = x + k.ox;
      k.node.y = y + k.oy;
    }
    this.cutLine.x = x;
  }

  // --- Logic -------------------------------------------------------------------

  /** Current knife speed (cake lengths per second). */
  private speedNow(): number {
    const p = this.p;
    return p.speed * (1 + p.accel * this.elapsed) * (1 + p.wobble * Math.sin(this.phase));
  }

  protected override step(dt: number): void {
    this.chef.mood = this.timeLeftRatio < 0.25 ? 'scared' : 'idle';
    if (this.cut) return;
    this.phase += dt * 3.3;
    this.pos += this.dir * this.speedNow() * dt;
    if (this.pos >= HI) {
      this.pos = HI - (this.pos - HI);
      this.dir = -1;
    } else if (this.pos <= LO) {
      this.pos = LO + (LO - this.pos);
      this.dir = 1;
    }
    this.placeKnife();
  }

  private doCut(): void {
    if (this.finished || this.cut) return;
    this.cut = true;
    const S = this.stage;
    const at = this.pos;
    const err = Math.abs(at - this.target);
    const ok = err <= this.tol;
    const perfect = err <= this.perfectTol;
    this.ctx.sfx('whoosh');

    // Knife slices down, cake splits in two and the pieces slide apart.
    for (const k of this.knife) {
      S.tween(k.node, { y: k.node.y + CAKE_H + 8 }, 0.08, 'quadIn');
      S.tween(k.node, { alpha: 0 }, 0.25, 'quadOut', undefined, 0.15);
    }
    this.cutLine.visible = false;
    for (const n of this.cake) n.destroy();
    const left = this.buildCake(0, at);
    const right = this.buildCake(at, 1);
    this.cake = [...left, ...right];
    for (const n of left) S.tween(n, { x: n.x - SPREAD }, 0.28, 'backOut');
    for (const n of right) S.tween(n, { x: n.x + SPREAD }, 0.28, 'backOut');
    const cx = this.xAt(at);
    S.burst(cx, this.top + 10, mix(NEON.white, NEON.yellow, 0.3), 8, 220);

    // Where it should have been.
    const tx = this.xAt(this.target);
    const mark = S.rect(tx, this.cakeY, 5, CAKE_H + 40, {
      fill: NEON.yellow,
      fillAlpha: 0.85,
      radius: 2,
    }).setDepth(31);
    const arrow = S.poly(tx, this.top - 34, [-16, -14, 16, -14, 0, 10], {
      fill: NEON.yellow,
    }).setDepth(31);
    mark.alpha = arrow.alpha = 0;
    S.tween(mark, { alpha: 1 }, 0.2, 'quadOut', undefined, 0.12);
    S.tween(arrow, { alpha: 1 }, 0.2, 'quadOut', undefined, 0.12);

    // Achieved vs target percentage.
    const ry = Math.round(Math.min(this.stage.height - 210, this.bottom + 120));
    const got = S.text(S.cx, ry, `${Math.round(at * 100)}%`, {
      size: 84,
      color: ok ? NEON.green : NEON.red,
    }).setDepth(600);
    got.setTag('result');
    got.scale = 0.4;
    S.tween(got, { scale: 1 }, 0.3, 'backOut');
    const want: TextNode = S.text(S.cx + 18, ry + 70, `${Math.round(this.target * 100)}%`, {
      size: 40,
      color: NEON.yellow,
    }).setDepth(600);
    for (const [r, c] of [
      [16, NEON.yellow],
      [10, NEON.panel],
      [5, NEON.yellow],
    ] as const) {
      S.circle(S.cx - 58, ry + 70, r, { fill: c }).setDepth(600);
    }
    want.alpha = 0;
    S.tween(want, { alpha: 1 }, 0.2, 'quadOut', undefined, 0.1);
    if (perfect) {
      const star = S.star(S.cx + 130, ry - 20, 5, 40, 17, {
        fill: NEON.yellow,
        shine: true,
      }).setDepth(601);
      star.scale = 0.3;
      S.tween(star, { scale: 1 }, 0.3, 'backOut');
    }

    this.chef.mood = ok ? 'happy' : 'sad';
    if (ok) this.win(perfect);
    else this.lose();
  }

  protected override onTimeout(): void {
    this.chef.mood = 'sad';
    super.onTimeout();
  }
}

export default defineMiniGame({
  id: 'perfect-cut',
  name: { fr: 'Coupe parfaite', en: 'Perfect cut' },
  category: 'precision',
  instruction: { fr: 'Coupe pile au bon endroit !', en: 'Cut at the exact spot!' },
  help: {
    fr: 'Touche quand le couteau passe à la fraction demandée : la part de gauche doit correspondre.',
    en: 'Tap when the knife reaches the fraction shown: the left piece must match it.',
  },
  create: () => new PerfectCutGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.15),
  simulateDuration: (skill, d) => {
    const p = levelParams(LEVELS, d);
    // Time for the knife to reach the target once, plus reaction / hesitation.
    return Math.min(p.time, 0.6 / p.speed + 0.6 + 1.2 * (1 - skill));
  },
  testDriver: {
    solve(game, stage, step) {
      const g = game as PerfectCutGame;
      for (let i = 0; i < 20000 && !g.finished; i++) {
        if (Math.abs(g.pos - g.target) <= g.tol * 0.3) {
          stage.pointerDown(stage.cx, stage.cy);
          stage.pointerUp(stage.cx, stage.cy);
        } else step(1 / 480);
      }
      for (let i = 0; i < 30; i++) step(1 / 60);
    },
    fail(game, stage, step) {
      const g = game as PerfectCutGame;
      for (let i = 0; i < 20000 && !g.finished; i++) {
        if (Math.abs(g.pos - g.target) > 0.2) {
          stage.pointerDown(stage.cx, stage.cy);
          stage.pointerUp(stage.cx, stage.cy);
        } else step(1 / 120);
      }
    },
  },
});
