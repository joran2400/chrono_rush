import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { AvatarNode, CircleNode, PolyNode, RectNode, StageNode } from '../sdk/Stage';

/**
 * EQUILIBRE / BALANCE - a plank rests on a pivot with the hero rolling on it.
 * Drag left / right to tilt the plank: the ball rolls downhill
 * (a = G sin(angle), with friction). Gusts of wind (announced by an arrow a
 * moment before) and a slow drift push the ball; at higher levels the pivot
 * wobbles, the plank is shorter and a second ball joins in. Like a real
 * seesaw, the plank sinks on the side the balls are on (`lean`), so doing
 * nothing always ends with a fall. Survive until the end with every ball on
 * the plank; staying in the green zone most of the time is a perfect.
 *
 * Fairness: near the pivot, the strongest push (gust + drift + wobble) stays
 * well below what a fully tilted plank can counter, so a quick player can
 * always recover.
 */
const LEVELS = [
  // prettier-ignore
  { duration: 7, half: 270, safe: 0.32, lean: 0.24, gust: 150, gustEvery: 1.9, drift: 50, wobble: 0.012, balls: 1 },
  // prettier-ignore
  { duration: 7.5, half: 250, safe: 0.29, lean: 0.28, gust: 190, gustEvery: 1.6, drift: 60, wobble: 0.024, balls: 1 },
  // prettier-ignore
  { duration: 8, half: 230, safe: 0.26, lean: 0.32, gust: 225, gustEvery: 1.35, drift: 70, wobble: 0.034, balls: 1 },
  // prettier-ignore
  { duration: 8.5, half: 215, safe: 0.23, lean: 0.35, gust: 255, gustEvery: 1.15, drift: 78, wobble: 0.044, balls: 2 },
  // prettier-ignore
  { duration: 9, half: 200, safe: 0.2, lean: 0.38, gust: 280, gustEvery: 0.95, drift: 85, wobble: 0.052, balls: 2 },
];

/** Rolling acceleration of a fully vertical plank (virtual units / s^2). */
export const G = 1400;
/** Largest tilt the player can give (radians). */
export const MAX_TILT = 0.5;
/** Tilt per dragged unit (full tilt over ~180 units of drag). */
export const SENS = MAX_TILT / 180;
/** How fast the plank follows the finger (rad / s). */
const TILT_RATE = 3;
/** Velocity damping (1 / s). */
const FRICTION = 0.55;
const BALL_R = 30;
const THICK = 26;
/** Warning time before a gust blows. */
const WARN = 0.5;
/** Share of the time in the green zone needed for a perfect. */
const PERFECT_SHARE = 0.6;

export interface Ball {
  /** Position along the plank, from the pivot (positive = right). */
  s: number;
  v: number;
  node: StageNode;
}

interface Gust {
  /** Time it starts blowing (the arrow shows WARN seconds before). */
  at: number;
  dur: number;
  dir: 1 | -1;
  strength: number;
}

export class BalanceGame extends MiniGame {
  balls: Ball[] = [];
  /** Angle the plank is heading to (set by the drag). */
  targetTilt = 0;
  /** Angle the player set (the plank shown adds the wobble). */
  tilt = 0;
  /** Current push of the wind + drift (units / s^2, positive = rightwards). */
  wind = 0;
  /** Current extra angle from the wobbling pivot. */
  wobbleAngle = 0;
  /** Extra angle from the balls' weight: the plank sinks on their side. */
  lean = 0;
  half = 300;
  safeHalf = 100;
  private p = LEVELS[0];
  private px = 0;
  private py = 0;
  private anchorX = 0;
  private anchorTilt = 0;
  private drift = 0;
  private driftTarget = 0;
  private driftIn = 0;
  private gust: Gust | null = null;
  private nextGust = 1;
  private wobblePhase = 0;
  private inZone = 0;
  private plank!: RectNode;
  private zone!: RectNode;
  private zoneMarks: RectNode[] = [];
  private caps: RectNode[] = [];
  private arrow!: PolyNode;
  private streaks: RectNode[] = [];
  private knob!: CircleNode;
  private railHalf = 210;
  private hero!: AvatarNode;

  protected setup(): void {
    const s = this.stage;
    this.p = levelParams(LEVELS, this.difficulty);
    this.timeLimit = this.p.duration;
    this.half = this.p.half;
    this.safeHalf = this.p.half * this.p.safe;
    this.px = s.cx;
    this.py = s.height * 0.44;
    this.wobblePhase = this.rng.range(0, Math.PI * 2);
    this.nextGust = this.rng.range(0.9, 1.3);
    this.driftTarget = this.rng.range(-1, 1) * this.p.drift;

    this.drawScene();

    const count = Math.min(2, Math.max(1, Math.round(this.p.balls)));
    const offsets = count === 2 ? [-58, 58] : [0];
    const start = this.rng.range(-0.06, 0.06) * this.half;
    offsets.forEach((o, i) => {
      let node: StageNode;
      if (i === 0) {
        this.hero = s.avatar(this.px, this.py, BALL_R);
        node = this.hero;
      } else {
        node = s.circle(this.px, this.py, BALL_R - 2, {
          fill: NEON.yellow,
          shine: true,
          shadow: 5,
          stroke: mix(NEON.yellow, NEON.white, 0.5),
          strokeWidth: 3,
        });
      }
      node.setDepth(30).setTag('ball', { i });
      node.scale = 0;
      s.tween(node, { scale: 1 }, 0.3, 'backOut');
      this.balls.push({ s: start + o, v: 0, node });
    });
    this.layout();

    s.onPointerDown((x) => {
      this.anchorX = x;
      this.anchorTilt = this.targetTilt;
    });
    s.onPointerMove((x) => {
      if (!s.pointerIsDown || this.finished) return;
      const raw = this.anchorTilt + (x - this.anchorX) * SENS;
      this.targetTilt = Math.max(-MAX_TILT, Math.min(MAX_TILT, raw));
      // Past the stop: re-anchor so going back reacts at once.
      if (raw !== this.targetTilt) {
        this.anchorX = x;
        this.anchorTilt = this.targetTilt;
      }
    });
  }

  private drawScene(): void {
    const s = this.stage;
    const top = this.py + THICK / 2;
    // Pivot: a rounded fulcrum standing on a small base.
    s.rect(this.px, top + 128, 300, 24, {
      fill: NEON.panelLight,
      radius: 12,
      shadow: 6,
    }).setDepth(5);
    s.poly(this.px, top, [0, -4, 62, 120, -62, 120], {
      fill: mix(NEON.panelLight, NEON.purple, 0.35),
      shadow: 5,
    }).setDepth(6);
    s.circle(this.px, top + 6, 14, {
      fill: mix(NEON.purple, NEON.white, 0.2),
      shine: true,
    }).setDepth(22);

    // Wind streaks (pooled) and the warning arrow.
    for (let i = 0; i < 7; i++) {
      const st = s.rect(0, this.py - 190 + i * 44, 90 - (i % 3) * 18, 6, {
        fill: NEON.white,
        fillAlpha: 0.55,
        radius: 3,
      });
      st.setDepth(8).setTag('streak', { i });
      st.visible = false;
      this.streaks.push(st);
    }
    this.arrow = s.poly(
      0,
      this.py - 150,
      [-44, -14, 8, -14, 8, -34, 46, 0, 8, 34, 8, 14, -44, 14],
      {
        fill: NEON.cyan,
        shadow: 4,
        stroke: mix(NEON.cyan, NEON.white, 0.5),
        strokeWidth: 3,
      },
    );
    this.arrow.setDepth(40).setTag('gust-arrow');
    this.arrow.visible = false;

    // The plank, its green zone and its red ends.
    this.plank = s.rect(this.px, this.py, this.half * 2 + 24, THICK, {
      fill: mix(NEON.orange, NEON.panelLight, 0.25),
      radius: 12,
      shadow: 7,
      shine: true,
    });
    this.plank.setDepth(20).setTag('plank');
    this.zone = s.rect(this.px, this.py, this.safeHalf * 2, 9, {
      fill: NEON.green,
      fillAlpha: 0.85,
      radius: 4,
    });
    this.zone.setDepth(21).setTag('zone');
    for (let i = 0; i < 2; i++) {
      this.zoneMarks.push(s.rect(0, 0, 5, 20, { fill: NEON.green, radius: 2 }).setDepth(21));
      this.caps.push(
        s.rect(0, 0, 18, THICK + 8, { fill: NEON.red, radius: 7, shine: true }).setDepth(21),
      );
    }

    // Drag rail: shows the current tilt under the finger area.
    const railY = s.height - 140;
    this.railHalf = Math.min(220, s.width * 0.3);
    s.rect(s.cx, railY, this.railHalf * 2, 14, { fill: NEON.panelLight, radius: 7 }).setDepth(10);
    s.rect(s.cx, railY, 4, 26, { fill: NEON.dim, radius: 2 }).setDepth(10);
    for (const dir of [-1, 1]) {
      s.poly(
        s.cx + dir * (this.railHalf + 38),
        railY,
        [-dir * 12, -18, dir * 14, 0, -dir * 12, 18],
        {
          fill: NEON.dim,
        },
      ).setDepth(10);
    }
    this.knob = s.circle(s.cx, railY, 26, {
      fill: NEON.cyan,
      shine: true,
      shadow: 5,
      stroke: mix(NEON.cyan, NEON.white, 0.5),
      strokeWidth: 3,
    });
    this.knob.setDepth(11).setTag('knob');
  }

  /** Stage point at distance `along` from the pivot and `up` above the plank's axis. */
  private at(along: number, up: number, angle: number): [number, number] {
    const c = Math.cos(angle);
    const sn = Math.sin(angle);
    return [this.px + along * c + up * sn, this.py + along * sn - up * c];
  }

  private layout(): void {
    const a = this.tilt + this.wobbleAngle + this.lean;
    this.plank.rotation = a;
    const [zx, zy] = this.at(0, THICK / 2 - 3, a);
    this.zone.x = zx;
    this.zone.y = zy;
    this.zone.rotation = a;
    [-1, 1].forEach((dir, i) => {
      const [mx, my] = this.at(dir * this.safeHalf, THICK / 2 + 2, a);
      this.zoneMarks[i].x = mx;
      this.zoneMarks[i].y = my;
      this.zoneMarks[i].rotation = a;
      const [cx, cy] = this.at(dir * (this.half + 6), 0, a);
      this.caps[i].x = cx;
      this.caps[i].y = cy;
      this.caps[i].rotation = a;
    });
    for (const b of this.balls) {
      const [bx, by] = this.at(b.s, THICK / 2 + BALL_R, a);
      b.node.x = bx;
      b.node.y = by;
      b.node.rotation = b.s / BALL_R;
    }
    this.knob.x = this.stage.cx + (this.tilt / MAX_TILT) * this.railHalf;
  }

  /** Wind force of the current gust (0 when calm), smooth in and out. */
  private gustForce(t: number): number {
    const g = this.gust;
    if (!g || t < g.at || t > g.at + g.dur) return 0;
    return g.dir * g.strength * Math.sin((Math.PI * (t - g.at)) / g.dur);
  }

  protected override step(dt: number): void {
    const t = this.elapsed;
    const p = this.p;

    // Plank follows the finger at a capped speed; the pivot wobbles.
    const d = this.targetTilt - this.tilt;
    const max = TILT_RATE * dt;
    this.tilt += Math.abs(d) <= max ? d : Math.sign(d) * max;
    this.wobbleAngle =
      p.wobble * (Math.sin(t * 2.3 + this.wobblePhase) * 0.7 + Math.sin(t * 5.1) * 0.3);
    // Seesaw: the balls' weight sinks the plank on their side (unstable).
    const mean = this.balls.reduce((acc, b) => acc + b.s, 0) / this.balls.length;
    this.lean = (p.lean * mean) / this.half;

    // Slow drift, changing direction now and then.
    this.driftIn -= dt;
    if (this.driftIn <= 0) {
      this.driftIn = this.rng.range(0.8, 1.4);
      this.driftTarget = this.rng.range(-1, 1) * p.drift;
    }
    this.drift += (this.driftTarget - this.drift) * Math.min(1, dt * 2);

    // Gusts: announced, then blowing.
    if (!this.gust && t >= this.nextGust - WARN && this.nextGust < this.timeLimit - 0.3) {
      this.gust = {
        at: this.nextGust,
        dur: this.rng.range(0.6, 1),
        dir: this.rng.chance(0.5) ? 1 : -1,
        strength: p.gust * this.rng.range(0.85, 1.15),
      };
      this.arrow.visible = true;
      this.arrow.scaleX = this.gust.dir;
      this.arrow.x = this.gust.dir === 1 ? 70 : this.stage.width - 70;
      this.ctx.sfx('whoosh');
    }
    this.wind = this.drift + this.gustForce(t);
    this.drawWind(t);
    if (this.gust && t > this.gust.at + this.gust.dur) {
      this.nextGust = t + p.gustEvery * this.rng.range(0.7, 1.3);
      this.gust = null;
      this.arrow.visible = false;
      for (const st of this.streaks) st.visible = false;
    }

    // Rolling.
    const a = this.tilt + this.wobbleAngle + this.lean;
    const damp = Math.exp(-FRICTION * dt);
    let edge = false;
    let sum = 0;
    for (const b of this.balls) {
      b.v = (b.v + (G * Math.sin(a) + this.wind) * dt) * damp;
      b.s += b.v * dt;
      sum += b.s;
      if (Math.abs(b.s) > this.half * 0.72) edge = true;
    }
    // In the zone = the ball (or the middle of the pair) is over the green strip.
    const allIn = Math.abs(sum / this.balls.length) <= this.safeHalf;
    if (allIn) this.inZone += dt;
    this.layout();
    this.zone.setFill(NEON.green, allIn ? 0.95 : 0.55);
    this.hero.mood = edge ? 'scared' : allIn ? 'happy' : 'idle';

    const off = this.balls.find((b) => Math.abs(b.s) > this.half);
    if (off) this.fall(off);
  }

  private drawWind(t: number): void {
    const g = this.gust;
    if (!g) return;
    const blowing = t >= g.at;
    // Arrow pulses during the warning, then stays bright.
    this.arrow.alpha = blowing ? 1 : 0.5 + 0.5 * Math.abs(Math.sin(t * 14));
    const w = this.stage.width + 200;
    for (const st of this.streaks) {
      st.visible = blowing;
      if (!blowing) continue;
      const i = st.data.i as number;
      const run = ((t - g.at) * 1100 + i * 173) % w;
      st.x = g.dir === 1 ? run - 100 : this.stage.width + 100 - run;
      st.alpha = Math.min(1, Math.abs(this.gustForce(t)) / Math.max(1, g.strength) + 0.2);
    }
  }

  private fall(b: Ball): void {
    const s = this.stage;
    const dir = Math.sign(b.s) || 1;
    this.hero.mood = 'sad';
    s.burst(b.node.x, b.node.y, NEON.red, 10);
    s.tween(b.node, { x: b.node.x + dir * 90, y: s.height + 80, rotation: dir * 6 }, 0.7, 'quadIn');
    this.lose();
  }

  protected override onTimeout(): void {
    for (const b of this.balls) this.stage.burst(b.node.x, b.node.y, NEON.yellow, 10);
    this.hero.mood = 'happy';
    this.arrow.visible = false;
    this.win(this.inZone >= PERFECT_SHARE * this.timeLimit);
  }
}

export default defineMiniGame({
  id: 'balance',
  name: { fr: 'Équilibre', en: 'Balance' },
  category: 'arcade',
  instruction: { fr: 'Garde la bille sur le plateau', en: 'Keep the ball on board' },
  help: {
    fr: 'Glisse à gauche ou à droite pour pencher le plateau. Attention au vent !',
    en: 'Drag left or right to tilt the plank. Watch out for the wind!',
  },
  create: () => new BalanceGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.4),
  // Survival game: a win always lasts the full duration.
  simulateDuration: (skill, d) =>
    levelParams(LEVELS, d).duration * (0.55 + 0.45 * logisticSuccess(skill, d, 1.4)),
  simulatePerfectRate: (skill, d) => logisticSuccess(skill, d, 1.5),
  testDriver: {
    // A PD controller steering the balls back to the pivot, through real drags.
    solve(game, stage, step) {
      const g = game as BalanceGame;
      const x0 = stage.cx;
      const y = stage.height - 140;
      stage.pointerDown(x0, y);
      for (let i = 0; i < 3000 && !g.finished; i++) {
        const n = g.balls.length;
        const s = g.balls.reduce((acc, b) => acc + b.s, 0) / n;
        const v = g.balls.reduce((acc, b) => acc + b.v, 0) / n;
        const want = -16 * s - 8 * v - g.wind;
        const sin = Math.max(-1, Math.min(1, want / G));
        const tilt = Math.max(
          -MAX_TILT,
          Math.min(MAX_TILT, Math.asin(sin) - g.wobbleAngle - g.lean),
        );
        stage.pointerMove(x0 + tilt / SENS, y);
        step(1 / 60);
      }
      stage.pointerUp(x0, y);
    },
    // Tilt all the way to the right and hold: the ball rolls off.
    fail(game, stage, step) {
      const y = stage.height - 140;
      stage.pointerDown(stage.cx, y);
      stage.pointerMove(stage.cx + 400, y);
      for (let i = 0; i < 3000 && !game.finished; i++) step(1 / 60);
      stage.pointerUp(stage.cx + 400, y);
    },
  },
});
