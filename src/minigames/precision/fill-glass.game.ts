import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { durationFromLimit, levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { AvatarNode, CircleNode, PolyNode, RectNode } from '../sdk/Stage';

/**
 * REMPLIS LE VERRE / FILL THE GLASS - blind pour: the glass is an opaque cup,
 * only the green target zone is drawn on it. Hold anywhere to pour from the
 * tap, release to stop: the stream keeps running a little after release
 * (inertia). One pour only: once the stream stops the cup turns clear and
 * the level is judged (in the zone: win, perfect near its middle). Any
 * overflow is a loss; never pouring times out as a loss.
 * Higher levels: a narrower zone, faster pour that accelerates while held,
 * longer inertia and a glass flaring at the top (the level rises slower).
 */
const LEVELS = [
  // rate: fraction of the glass volume poured per second (before acceleration).
  // tol: half zone height (fraction of the glass height). inertia: stream decay (s).
  // accel: extra rate per second held (x rate, capped at ACCEL_CAP s). flare: top width
  // / bottom width - 1. foam: foam produced per unit poured (0: none, blind play).
  { rate: 0.24, tol: 0.13, inertia: 0.1, accel: 0, flare: 0, foam: 0, time: 8 },
  { rate: 0.26, tol: 0.11, inertia: 0.12, accel: 0.1, flare: 0.15, foam: 0, time: 8 },
  { rate: 0.28, tol: 0.09, inertia: 0.13, accel: 0.2, flare: 0.28, foam: 0, time: 7.5 },
  { rate: 0.3, tol: 0.075, inertia: 0.15, accel: 0.3, flare: 0.4, foam: 0, time: 7.5 },
  { rate: 0.32, tol: 0.06, inertia: 0.17, accel: 0.4, flare: 0.5, foam: 0, time: 7 },
];

/** Seconds of holding after which the pour stops accelerating. */
const ACCEL_CAP = 1.2;
/** Time constant of the stream opening when the player presses (s). */
const OPEN_TAU = 0.05;
/** Under this flow (volume / s) the stream is cut. */
const FLOW_CUT = 0.008;
/** Foam: volume ratio produced per unit poured (x foam param), decay (s), share turning liquid. */
const FOAM_GAIN = 0.5;
const FOAM_TAU = 0.5;
const FOAM_TO_LIQUID = 0.3;
/** Foam left under this volume does not delay the verdict. */
const FOAM_SETTLED = 0.006;
/** Calm time needed before the verdict (s). */
const SETTLE_TIME = 0.3;
/** Fraction of the tolerance counted as "perfect". */
const PERFECT = 0.35;
const WALL = 9;
const SURFACE_SEGMENTS = 14;

interface FlowState {
  vol: number;
  foam: number;
  flow: number;
}

export class FillGlassGame extends MiniGame {
  /** Liquid volume, fraction of the glass volume (0..1). */
  vol = 0;
  /** Foam volume on top of the liquid (same unit). */
  foam = 0;
  /** Current stream flow (volume / s). */
  flow = 0;
  holding = false;
  /** Target liquid height and half band, fractions of the glass height. */
  target = 0.6;
  tol = 0.05;
  p = LEVELS[0];
  private holdT = 0;
  private calmT = 0;
  /** Glass top width / bottom width. */
  private k = 1;
  /** Interior: bottom center (stage), height and half widths (px). */
  private gx = 0;
  private gy = 0;
  private gh = 400;
  private hb = 100;
  private ht = 100;
  private nozzleY = 0;
  private slosh = 0;
  private wavePhase = 0;
  private liquidColor: number = NEON.cyan;
  private liquid!: PolyNode;
  private surface!: PolyNode;
  private foamNode!: PolyNode;
  private stream!: RectNode;
  private splash!: CircleNode;
  private handle!: RectNode;
  private bubbles: { node: CircleNode; u: number; speed: number; phase: number }[] = [];
  private arrows: PolyNode[] = [];
  private avatar!: AvatarNode;
  private arrowPulse = 0;
  /** True until the pour is judged: the liquid is hidden behind the cup. */
  blind = true;
  private poured = false;
  private cover: PolyNode[] = [];

  protected setup(): void {
    const p = levelParams(LEVELS, this.difficulty);
    this.p = p;
    this.timeLimit = p.time;
    this.tol = p.tol;
    this.k = 1 + p.flare;
    const S = this.stage;
    this.gh = Math.round(Math.min(S.height * 0.42, 500));
    this.gy = Math.round(S.height * 0.76);
    this.gx = S.cx + 40;
    this.hb = (230 - p.flare * 70) / 2;
    this.ht = this.hb * this.k;
    this.nozzleY = this.gy - this.gh - Math.min(120, S.height * 0.1);
    const foamMax = p.foam * FOAM_GAIN * FOAM_TAU * p.rate * 2.2;
    const hi = Math.min(0.78, 0.94 - this.tol - foamMax);
    this.target = this.rng.range(0.42, Math.max(0.46, hi));
    const juices = [NEON.cyan, NEON.magenta, NEON.green, NEON.orange, NEON.purple];
    this.liquidColor = p.foam > 0.01 ? mix(NEON.yellow, NEON.orange, 0.35) : this.rng.pick(juices);
    this.drawScene();
    this.stage.onPointerDown(() => {
      // One pour only: once released, the tap stays closed.
      if (this.finished || this.poured) return;
      this.holding = true;
      this.holdT = 0;
      this.ctx.sfx('whoosh');
    });
    this.stage.onPointerUp(() => {
      if (this.holding) this.poured = true;
      this.holding = false;
    });
    this.redrawLiquid();
  }

  // --- Geometry ------------------------------------------------------------------

  /** Interior half width at height fraction h. */
  private half(h: number): number {
    return this.hb + (this.ht - this.hb) * h;
  }

  /** Height fraction reached by a volume fraction v (trapezoid glass). */
  heightOf(v: number): number {
    const c = Math.max(0, v) * ((1 + this.k) / 2);
    const a = (this.k - 1) / 2;
    if (a < 1e-6) return c;
    return (-1 + Math.sqrt(1 + 4 * a * c)) / (2 * a);
  }

  /** Current liquid height (fraction of the glass height). */
  get level(): number {
    return this.heightOf(this.vol);
  }

  private yOf(h: number): number {
    return this.gy - h * this.gh;
  }

  // --- Scene -----------------------------------------------------------------------

  private drawScene(): void {
    const S = this.stage;
    const { width, height, cx } = S;
    const counterY = this.gy + 26;
    // Back wall: soft tiles and a warm lamp glow.
    for (let i = 0; i < 5; i++) {
      S.rect(cx, 120 + i * 150, width + 40, 4, { fill: NEON.panelLight, fillAlpha: 0.35 });
    }
    S.circle(width * 0.18, height * 0.18, 140, { fill: NEON.yellow, fillAlpha: 0.06 });
    S.circle(width * 0.18, height * 0.18, 60, { fill: NEON.yellow, fillAlpha: 0.12 });
    // Counter.
    S.rect(cx, (counterY + height + 60) / 2, width + 40, height + 60 - counterY, {
      fill: mix(NEON.orange, NEON.bg, 0.62),
    });
    S.rect(cx, counterY + 10, width + 40, 22, {
      fill: mix(NEON.orange, NEON.bg, 0.35),
      radius: 10,
      shadow: 6,
      shine: true,
    });

    // Tap: pipe from the right edge, spout above the glass, red handle.
    const pipeY = this.nozzleY - 70;
    const pipeCol = mix(NEON.dim, NEON.white, 0.25);
    S.rect((this.gx + width + 40) / 2, pipeY, width + 40 - this.gx, 34, {
      fill: pipeCol,
      radius: 17,
      shadow: 6,
      shine: true,
    }).setDepth(7);
    S.rect(this.gx, (pipeY + this.nozzleY) / 2, 38, this.nozzleY - pipeY + 10, {
      fill: pipeCol,
      radius: 14,
      shadow: 5,
      shine: true,
    }).setDepth(7);
    S.rect(this.gx, this.nozzleY, 52, 18, {
      fill: mix(NEON.dim, NEON.bg, 0.3),
      radius: 8,
    }).setDepth(7);
    this.handle = S.rect(this.gx + 80, pipeY - 40, 20, 80, {
      fill: NEON.red,
      radius: 10,
      shadow: 4,
      shine: true,
    }).setDepth(8);
    S.circle(this.gx + 80, pipeY - 4, 16, { fill: mix(NEON.red, NEON.bg, 0.3) }).setDepth(8);

    // Stream and splash (sized every frame).
    this.stream = S.rect(this.gx, this.nozzleY, 10, 10, {
      fill: this.liquidColor,
      radius: 6,
    }).setDepth(2);
    this.stream.visible = false;
    this.splash = S.circle(this.gx, this.gy, 20, {
      fill: mix(this.liquidColor, NEON.white, 0.5),
      fillAlpha: 0.7,
    }).setDepth(4);
    this.splash.visible = false;

    // Glass: shadow, back pane, liquid, foam, front rim and highlight.
    const outer = (h: number) => this.half(h) + WALL;
    S.circle(this.gx, counterY + 2, 1, { fill: NEON.bg, fillAlpha: 0.35 }).setDepth(1).scaleX =
      this.hb + 50;
    const glassPts = [
      -outer(0),
      WALL + 4,
      outer(0),
      WALL + 4,
      outer(1.02),
      -this.gh * 1.02,
      -outer(1.02),
      -this.gh * 1.02,
    ];
    S.poly(this.gx, this.gy, glassPts, {
      fill: NEON.white,
      fillAlpha: 0.08,
      shadow: 6,
    }).setDepth(1);
    this.liquid = S.poly(this.gx, this.gy, [], { fill: this.liquidColor }).setDepth(3);
    this.liquid.setTag('liquid');
    this.surface = S.poly(this.gx, this.gy, [], {
      fill: mix(this.liquidColor, NEON.white, 0.45),
    }).setDepth(3);
    this.foamNode = S.poly(this.gx, this.gy, [], {
      fill: mix(NEON.white, NEON.yellow, 0.18),
    }).setDepth(3);
    for (let i = 0; i < 6; i++) {
      const node = S.circle(this.gx, this.gy, this.rng.range(4, 8), {
        fill: NEON.white,
        fillAlpha: 0.45,
      }).setDepth(3);
      node.visible = false;
      this.bubbles.push({
        node,
        u: this.rng.range(-0.75, 0.75),
        speed: this.rng.range(0.25, 0.5),
        phase: this.rng.range(0, 1),
      });
    }
    S.poly(this.gx, this.gy, glassPts, {
      fillAlpha: 0,
      stroke: NEON.white,
      strokeWidth: 6,
      strokeAlpha: 0.7,
    }).setDepth(5);
    // Opaque cup hiding the liquid (blind pour), with a few glaze stripes.
    const cupCol = mix(NEON.panelLight, NEON.purple, 0.25);
    this.cover.push(S.poly(this.gx, this.gy, glassPts, { fill: cupCol }).setDepth(4));
    for (let i = 0; i < 3; i++) {
      const h0 = 0.16 + i * 0.3;
      const h1 = h0 + 0.05;
      this.cover.push(
        S.poly(
          this.gx,
          this.gy,
          [
            -outer(h0),
            -this.gh * h0,
            outer(h0),
            -this.gh * h0,
            outer(h1),
            -this.gh * h1,
            -outer(h1),
            -this.gh * h1,
          ],
          { fill: mix(cupCol, NEON.white, 0.18) },
        ).setDepth(4),
      );
    }
    // Thick glass bottom and a glossy stripe on the left wall.
    S.rect(this.gx, this.gy + WALL / 2 + 2, (this.hb + WALL) * 2, WALL + 6, {
      fill: NEON.white,
      fillAlpha: 0.3,
      radius: 6,
    }).setDepth(5);
    const sx0 = -this.half(0.1) + 16;
    const sx1 = -this.half(0.9) + 16;
    S.poly(
      this.gx,
      this.gy,
      [
        sx0,
        -this.gh * 0.1,
        sx0 + 14,
        -this.gh * 0.1,
        sx1 + 14,
        -this.gh * 0.9,
        sx1,
        -this.gh * 0.9,
      ],
      { fill: NEON.white, fillAlpha: 0.22 },
    ).setDepth(5);

    // Target: band across the glass, line and arrows on both sides.
    const ty = this.yOf(this.target);
    const bw = this.half(this.target) * 2;
    S.rect(this.gx, ty, bw, this.tol * 2 * this.gh, {
      fill: NEON.green,
      fillAlpha: 0.2,
      stroke: NEON.green,
      strokeWidth: 3,
      strokeAlpha: 0.55,
    }).setDepth(6);
    S.rect(this.gx, ty, bw + 2 * WALL + 16, 6, {
      fill: NEON.yellow,
      radius: 3,
    })
      .setDepth(6)
      .setTag('target');
    for (const side of [-1, 1]) {
      const ax = this.gx + side * (this.half(this.target) + WALL + 38);
      const arrow = S.poly(ax, ty, [side * 24, -20, side * -18, 0, side * 24, 20], {
        fill: NEON.yellow,
        shadow: 4,
      }).setDepth(6);
      this.arrows.push(arrow);
    }

    // The hero watches from the counter.
    const avR = 40;
    this.avatar = S.avatar(this.gx - this.hb - WALL - avR - 50, counterY - avR - 2, avR);
    this.avatar.setDepth(8).setTag('player');
  }

  // --- Simulation --------------------------------------------------------------------

  /** One step of the pour model (shared by the game and the solver's prediction). */
  private advance(s: FlowState, dt: number, holding: boolean, holdT: number): void {
    if (holding) {
      const want = this.p.rate * (1 + this.p.accel * Math.min(holdT, ACCEL_CAP));
      s.flow += (want - s.flow) * (1 - Math.exp(-dt / OPEN_TAU));
    } else {
      s.flow *= Math.exp(-dt / Math.max(0.01, this.p.inertia));
      if (s.flow < FLOW_CUT) s.flow = 0;
    }
    const poured = s.flow * dt;
    s.vol += poured;
    if (this.p.foam > 0.001) {
      s.foam += poured * this.p.foam * FOAM_GAIN;
      const gone = s.foam * (1 - Math.exp(-dt / FOAM_TAU));
      s.foam -= gone;
      s.vol += gone * FOAM_TO_LIQUID;
    }
  }

  /**
   * Liquid height once everything settles if the player let go now
   * (the stream dies out, the foam turns partly to liquid). Used by the test driver.
   */
  predictSettled(dt: number): number {
    const s: FlowState = { vol: this.vol, foam: this.foam, flow: this.flow };
    for (let i = 0; i < 2000; i++) {
      this.advance(s, dt, false, 0);
      if (s.flow === 0 && s.foam < FOAM_SETTLED) break;
    }
    return this.heightOf(s.vol + s.foam * FOAM_TO_LIQUID);
  }

  protected override step(dt: number): void {
    if (this.holding) this.holdT += dt;
    const s: FlowState = { vol: this.vol, foam: this.foam, flow: this.flow };
    this.advance(s, dt, this.holding, this.holdT);
    this.vol = s.vol;
    this.foam = s.foam;
    this.flow = s.flow;

    // Slosh: grows with the stream, dies out after.
    const ff = Math.min(1, this.flow / (this.p.rate * 1.5));
    const want = ff * 9 + (this.holding ? 2 : 0);
    this.slosh += (want - this.slosh) * (1 - Math.exp(-dt / (want > this.slosh ? 0.15 : 0.45)));
    this.wavePhase += dt * 9;
    this.arrowPulse += dt;
    this.redrawLiquid();

    if (this.vol + this.foam >= 1) {
      this.overflow();
      return;
    }
    // Verdict once the stream stopped and the foam is (nearly) gone.
    if (!this.holding && this.flow === 0 && this.foam < FOAM_SETTLED) {
      this.calmT += dt;
      if (this.calmT >= SETTLE_TIME) {
        // One pour: judged as soon as it settles.
        if (this.poured) this.judge();
      }
    } else {
      this.calmT = 0;
    }
  }

  protected override onTimeout(): void {
    this.judge();
  }

  private judge(): void {
    if (this.finished) return;
    this.vol += this.foam * FOAM_TO_LIQUID;
    this.foam = 0;
    this.flow = 0;
    this.slosh = 0;
    this.reveal();
    this.redrawLiquid();
    const err = this.level - this.target;
    const y = this.yOf(this.level);
    if (Math.abs(err) <= this.tol) {
      const perfect = Math.abs(err) <= this.tol * PERFECT;
      this.ctx.sfx('pop');
      this.stage.burst(this.gx, y, perfect ? NEON.yellow : NEON.green, perfect ? 16 : 10);
      this.avatar.mood = 'happy';
      this.stage.tween(this.avatar, { y: this.avatar.y - 40 }, 0.2, 'quadOut');
      this.win(perfect);
    } else {
      this.stage.burst(this.gx, y, NEON.red, 8);
      this.avatar.mood = 'sad';
      this.lose();
    }
  }

  /** The cup turns clear: the liquid shows. */
  private reveal(): void {
    if (!this.blind) return;
    this.blind = false;
    for (const c of this.cover) this.stage.tween(c, { alpha: 0 }, 0.25, 'quadOut');
  }

  private overflow(): void {
    this.holding = false;
    this.reveal();
    this.redrawLiquid();
    const top = this.yOf(1);
    for (const side of [-1, 1]) {
      this.stage.burst(this.gx + side * this.ht, top, this.liquidColor, 8);
      const drip = this.stage.rect(this.gx + side * (this.ht + WALL + 6), top + 30, 14, 60, {
        fill: this.liquidColor,
        radius: 7,
      });
      drip.setDepth(6);
      this.stage.tween(drip, { y: this.gy - 20, scaleY: 2 }, 0.4, 'quadIn');
    }
    this.avatar.mood = 'scared';
    this.lose();
  }

  // --- Drawing ---------------------------------------------------------------------------

  private redrawLiquid(): void {
    const h = this.level;
    const hTop = Math.min(1, this.heightOf(this.vol + this.foam));
    const amp = h > 0.004 ? Math.min(this.slosh, h * this.gh * 0.5) : 0;
    const wave = (i: number, a: number, ph: number) =>
      a * Math.sin(this.wavePhase + ph + i * 0.9) * (0.6 + 0.4 * Math.sin(i * 1.7 + ph));

    // Liquid body with a wavy surface.
    const yL = -h * this.gh;
    const hw = this.half(h);
    const pts = [-this.hb, 0, this.hb, 0];
    for (let i = SURFACE_SEGMENTS; i >= 0; i--) {
      const x = -hw + (2 * hw * i) / SURFACE_SEGMENTS;
      pts.push(x, Math.min(0, yL + wave(i, amp, 0)));
    }
    this.liquid.points = pts;
    this.liquid.dirty = true;
    this.liquid.visible = h > 0.002 && !this.blind;

    // Lighter skin on top of the surface.
    const skin: number[] = [];
    for (let i = 0; i <= SURFACE_SEGMENTS; i++) {
      const x = -hw + (2 * hw * i) / SURFACE_SEGMENTS;
      skin.push(x, Math.min(0, yL + wave(i, amp, 0)));
    }
    for (let i = SURFACE_SEGMENTS; i >= 0; i--) {
      const x = -hw + (2 * hw * i) / SURFACE_SEGMENTS;
      skin.push(x, Math.min(0, yL + wave(i, amp, 0) + 7));
    }
    this.surface.points = skin;
    this.surface.dirty = true;
    this.surface.visible = h > 0.02 && !this.blind;

    // Foam: creamy layer with a bumpy top.
    const foamH = (hTop - h) * this.gh;
    this.foamNode.visible = foamH > 2 && !this.blind;
    if (this.foamNode.visible) {
      const yF = -hTop * this.gh;
      const fw = this.half(hTop);
      const fp: number[] = [];
      for (let i = 0; i <= SURFACE_SEGMENTS; i++) {
        const x = -hw + (2 * hw * i) / SURFACE_SEGMENTS;
        fp.push(x, Math.min(0, yL + wave(i, amp, 0)));
      }
      for (let i = SURFACE_SEGMENTS; i >= 0; i--) {
        const x = -fw + (2 * fw * i) / SURFACE_SEGMENTS;
        const bump = Math.abs(Math.sin(i * 1.3 + this.wavePhase * 0.15)) * Math.min(10, foamH);
        fp.push(x, Math.max(-this.gh * 1.02, yF - bump + wave(i, amp * 0.5, 1)));
      }
      this.foamNode.points = fp;
      this.foamNode.dirty = true;
    }

    // Bubbles rising through the liquid.
    for (const b of this.bubbles) {
      const t = (b.phase + this.elapsed * b.speed) % 1;
      const bh = h * t;
      b.node.visible = h > 0.08 && t < 0.92 && !this.blind;
      b.node.x = this.gx + b.u * (this.half(bh) - 14);
      b.node.y = this.yOf(bh) - 6;
    }

    // Stream from the nozzle down to the surface.
    const ff = Math.min(1, this.flow / (this.p.rate * 1.5));
    const surfY = this.yOf(hTop);
    const top = this.nozzleY + 8;
    this.stream.visible = this.flow > 0;
    if (this.stream.visible) {
      this.stream.setSize(8 + 20 * ff, Math.max(4, surfY - top));
      this.stream.y = (top + surfY) / 2;
    }
    this.splash.visible = this.flow > 0 && h > 0.01 && !this.blind;
    this.splash.x = this.gx;
    this.splash.y = surfY;
    this.splash.scaleX = 1 + ff * 1.4;
    this.splash.scaleY = 0.35 + ff * 0.3;

    // Tap handle tilts while pouring.
    this.handle.rotation = this.holding ? 0.7 : 0;

    // Target arrows pulse until the player starts pouring.
    const pulse = !this.holding && !this.poured && this.flow === 0;
    for (const a of this.arrows) a.scale = pulse ? 1 + 0.15 * Math.sin(this.arrowPulse * 10) : 1;

    // The hero worries near the rim.
    if (!this.finished) this.avatar.mood = this.holding ? 'scared' : 'idle';
  }
}

export default defineMiniGame({
  id: 'fill-glass',
  name: { fr: 'Remplis le verre', en: 'Fill the glass' },
  category: 'precision',
  instruction: { fr: "Remplis à l'aveugle !", en: 'Fill it blind!' },
  help: {
    fr: "Maintiens pour verser sans voir l'eau. Relâche quand tu penses atteindre la zone verte.",
    en: 'Hold to pour without seeing the water. Release when you think it reaches the green zone.',
  },
  create: () => new FillGlassGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.1),
  simulateDuration: (skill, d) => durationFromLimit(skill, levelParams(LEVELS, d).time, 0.4, 0.75),
  testDriver: {
    solve(game, stage, step) {
      const g = game as FillGlassGame;
      const dt = 1 / 120;
      for (let i = 0; i < 4000 && !g.finished; i++) {
        const goal = g.target - g.tol * 0.1;
        if (!g.holding && g.flow === 0 && g.vol === 0) {
          stage.pointerDown(stage.cx, stage.cy);
        } else if (g.holding && g.predictSettled(dt) >= goal) {
          stage.pointerUp(stage.cx, stage.cy);
        }
        step(dt);
      }
    },
    fail(game, stage, step) {
      // Keep pouring until it overflows.
      stage.pointerDown(stage.cx, stage.cy);
      for (let i = 0; i < 4000 && !game.finished; i++) step(1 / 60);
    },
  },
});
