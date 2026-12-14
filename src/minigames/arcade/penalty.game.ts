import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { DISTINCT, mix, NEON } from '../sdk/palette';
import type { AvatarNode, CircleNode, PolyNode, RectNode, StageNode, TextNode } from '../sdk/Stage';

/**
 * PENALTY - a shootout seen from behind the spot. Swipe from the ball towards
 * the goal: the swipe direction and length pick where the shot lands (a
 * longer swipe goes higher), a curved swipe bends the ball. The keeper sways
 * on his line, then dives; at higher levels he reacts faster and "reads" the
 * initial heading of the shot (a curved shot fools him). Score N of M.
 *
 * Fairness: the keeper's dive is clamped (KEEPER_RANGE_MAX), so the top
 * corner on the side away from him is always out of his reach.
 */
const LEVELS = [
  {
    shots: 3,
    goals: 2,
    time: 10,
    sway: 0,
    swaySpeed: 0,
    react: 0.37,
    dive: 234,
    range: 47,
    read: 0,
    flight: 0.6,
    guide: 1,
  },
  {
    shots: 3,
    goals: 2,
    time: 10,
    sway: 40,
    swaySpeed: 1.5,
    react: 0.3,
    dive: 324,
    range: 58,
    read: 0.26,
    flight: 0.56,
    guide: 1,
  },
  {
    shots: 4,
    goals: 3,
    time: 12.5,
    sway: 58,
    swaySpeed: 1.9,
    react: 0.24,
    dive: 414,
    range: 70,
    read: 0.44,
    flight: 0.52,
    guide: 0,
  },
  {
    shots: 4,
    goals: 3,
    time: 12,
    sway: 70,
    swaySpeed: 2.2,
    react: 0.2,
    dive: 504,
    range: 77,
    read: 0.57,
    flight: 0.48,
    guide: 0,
  },
  {
    shots: 5,
    goals: 4,
    time: 14,
    sway: 80,
    swaySpeed: 2.5,
    react: 0.17,
    dive: 576,
    range: 83,
    read: 0.69,
    flight: 0.45,
    guide: 0,
  },
];

export const GOAL_W = 540;
export const GOAL_H = 230;
const POST = 16;
const BALL_R = 34;
/** Ball scale when it reaches the goal plane (perspective). */
const FAR = 0.5;
/** Keeper body: capsule half-length and radius; hands reach KL + KR + 18. */
export const KL = 44;
export const KR = 28;
export const HAND_REACH = KL + KR + 18;
const HAND = HAND_REACH;
/** Hard cap of the keeper's lateral dive (keeps the far top corner open). */
export const KEEPER_RANGE_MAX = 90;
const KEEPER_LIFT = 50;
/** Swipe length that sends the ball to mid-goal height. */
const SWIPE_REF = 210;
const MIN_SWIPE = 40;
const RESET = 0.75;

export interface Shot {
  p0x: number;
  p0y: number;
  p1x: number;
  p1y: number;
  p2x: number;
  p2y: number;
  t0: number;
  dur: number;
}

/** Distance from point (px, py) to segment (ax, ay)-(bx, by). */
function distSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const abx = bx - ax;
  const aby = by - ay;
  const l2 = abx * abx + aby * aby;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / l2)) : 0;
  return Math.hypot(px - (ax + abx * t), py - (ay + aby * t));
}

/** Whether a keeper (body center, tilt) stops a ball arriving at (px, py). */
export function keeperCovers(kx: number, ky: number, rot: number, px: number, py: number): boolean {
  const ux = Math.sin(rot);
  const uy = -Math.cos(rot);
  const d = distSeg(px, py, kx - ux * KL, ky - uy * KL, kx + ux * HAND, ky + uy * HAND);
  return d <= KR + BALL_R * FAR * 0.8;
}

function approach(v: number, target: number, maxStep: number): number {
  return Math.abs(target - v) <= maxStep ? target : v + Math.sign(target - v) * maxStep;
}

interface KeeperView {
  body: RectNode;
  shorts: RectNode;
  head: CircleNode;
  eyes: CircleNode[];
  gloves: CircleNode[];
  shadow: CircleNode;
  arms: RectNode[];
  boots: CircleNode[];
}

export class PenaltyGame extends MiniGame {
  shotsTotal = 3;
  goalsNeeded = 2;
  goals = 0;
  misses = 0;
  shots = 0;
  phase: 'aim' | 'flight' | 'after' = 'aim';
  ballX0 = 0;
  ballY0 = 0;
  goalLine = 0;
  goalTop = 0;
  /** Target = ball + K * swipe. */
  K = 2;
  keeper = { x: 0, y: 0, rot: 0 };
  kBaseY = 0;
  /** Keeper's dive target, active from `at` (game time). */
  dive: { x: number; y: number; rot: number; at: number } | null = null;
  shot: Shot | null = null;
  private p = LEVELS[0];
  private swayPhase = 0;
  private drag: { pts: number[] } | null = null;
  private ball!: CircleNode;
  private patch!: PolyNode;
  private ballShadow!: CircleNode;
  private kv!: KeeperView;
  private trail: CircleNode[] = [];
  private reticle!: CircleNode;
  private reticleDot!: CircleNode;
  private netParts: StageNode[] = [];
  private crowd: CircleNode[] = [];
  private icons: CircleNode[] = [];
  private counter!: TextNode;
  /** The player's hero, the kicker. */
  kicker!: AvatarNode;
  private kickerX = 0;
  private reactFor = 0;
  private reaction: 'happy' | 'sad' = 'happy';

  protected setup(): void {
    this.p = levelParams(LEVELS, this.difficulty);
    this.timeLimit = this.p.time;
    this.shotsTotal = Math.round(this.p.shots);
    this.goalsNeeded = Math.min(this.shotsTotal, Math.round(this.p.goals));
    const { height, cx } = this.stage;
    this.goalLine = Math.round(height * 0.42);
    this.goalTop = this.goalLine - GOAL_H;
    this.ballX0 = cx;
    this.ballY0 = Math.round(height * 0.8);
    this.K = (this.ballY0 - (this.goalLine - GOAL_H / 2)) / SWIPE_REF;
    this.kBaseY = this.goalLine - KL - KR - 2;
    this.swayPhase = this.rng.range(0, Math.PI * 2);
    this.keeper = { x: this.swayX(0), y: this.kBaseY, rot: 0 };
    this.drawScene();
    this.layoutKeeper();
    this.stage.onPointerDown((x, y) => this.down(x, y));
    this.stage.onPointerMove((x, y) => this.move(x, y));
    this.stage.onPointerUp((x, y) => this.up(x, y));
  }

  get canShoot(): boolean {
    return this.phase === 'aim' && !this.finished;
  }

  private get range(): number {
    return Math.min(KEEPER_RANGE_MAX, this.p.range);
  }

  private get read(): number {
    return Math.min(0.9, this.p.read);
  }

  swayX(t: number): number {
    return this.stage.cx + this.p.sway * Math.sin(this.swayPhase + t * this.p.swaySpeed);
  }

  // --- Scene -------------------------------------------------------------------

  private drawScene(): void {
    const S = this.stage;
    const { width, height, cx } = S;
    const gl = this.goalLine;
    const gt = this.goalTop;
    // Stands.
    S.rect(cx, gl / 2, width + 40, gl + 20, { fill: mix(NEON.bg, NEON.purple, 0.12) }).setDepth(0);
    for (const sx of [70, width - 70]) {
      S.circle(sx, 40, 160, { fill: NEON.white, fillAlpha: 0.05 }).setDepth(1);
      S.circle(sx, 40, 70, { fill: NEON.white, fillAlpha: 0.08 }).setDepth(1);
    }
    // Crowd: rows of heads (deterministic pattern, not gameplay).
    const crowdBottom = gt + 52;
    for (let row = 0; row < 7; row++) {
      const y = crowdBottom - row * 30;
      if (y < 128) break;
      for (let col = 0; col < 18; col++) {
        const h = (row * 31 + col * 17 + 7) % 23;
        const x = 20 + col * 40 + (row % 2) * 20 + (h % 5) - 2;
        const c = DISTINCT[h % DISTINCT.length];
        const dot = S.circle(x, y + (h % 3) * 2, 12 + (h % 3), {
          fill: mix(c, NEON.bg, 0.42 + row * 0.06),
        }).setDepth(2);
        dot.data = { y0: dot.y };
        this.crowd.push(dot);
      }
    }
    // Advertising boards behind the goal.
    const boardY = (crowdBottom + 14 + gl) / 2;
    const boardH = gl - crowdBottom - 14;
    const boards = 5;
    for (let i = 0; i < boards; i++) {
      const w = width / boards;
      S.rect(w * (i + 0.5), boardY, w - 6, boardH, {
        fill: mix(DISTINCT[(i * 3) % DISTINCT.length], NEON.panel, 0.55),
        radius: 6,
        shine: true,
      }).setDepth(3);
    }

    // Pitch: mowing stripes widening towards the camera.
    const pitchH = height - gl;
    let y = gl;
    const bands = 7;
    let bh = (pitchH * 0.35) / bands;
    const grow = Math.pow((pitchH * 2) / (bh * bands), 1 / (bands - 1));
    for (let i = 0; i < bands && y < height + 10; i++) {
      const h = Math.min(bh, height + 10 - y);
      S.rect(cx, y + h / 2, width + 20, h + 1, {
        fill: mix(NEON.green, NEON.bg, i % 2 === 0 ? 0.42 : 0.5),
      }).setDepth(4);
      y += h;
      bh *= grow;
    }
    if (y < height) {
      S.rect(cx, (y + height) / 2, width + 20, height - y + 2, {
        fill: mix(NEON.green, NEON.bg, 0.46),
      }).setDepth(4);
    }
    // Lines: goal line, 6-yard box, penalty box (perspective trapezoids), spot.
    const line = { fill: NEON.white, fillAlpha: 0, stroke: NEON.white, strokeWidth: 5 };
    S.rect(cx, gl, width + 20, 5, { fill: NEON.white, fillAlpha: 0.85 }).setDepth(5);
    const six = (gl + this.ballY0) * 0.5 - gl;
    S.poly(cx, gl, [-200, 0, 200, 0, 222, six * 0.38, -222, six * 0.38], {
      ...line,
      strokeAlpha: 0.75,
    }).setDepth(5);
    S.poly(cx, gl, [-330, 0, 330, 0, 400, six * 1.25, -400, six * 1.25], {
      ...line,
      strokeAlpha: 0.6,
    }).setDepth(5);
    const spot = S.circle(this.ballX0, this.ballY0 + BALL_R - 4, 14, {
      fill: NEON.white,
      fillAlpha: 0.9,
    }).setDepth(5);
    spot.scaleY = 0.45;

    // Goal: net back, mesh, posts and crossbar.
    const half = GOAL_W / 2;
    this.netParts.push(
      S.rect(cx, gt + GOAL_H / 2 + 4, GOAL_W - 10, GOAL_H - 8, {
        fill: NEON.bg,
        fillAlpha: 0.35,
      }).setDepth(6),
    );
    for (let i = 1; i < 12; i++) {
      const x = cx - half + (GOAL_W * i) / 12;
      this.netParts.push(
        S.rect(x, gt + GOAL_H / 2, 3, GOAL_H, { fill: NEON.white, fillAlpha: 0.22 }).setDepth(7),
      );
    }
    for (let i = 1; i < 6; i++) {
      const yy = gt + (GOAL_H * i) / 6;
      this.netParts.push(
        S.rect(cx, yy, GOAL_W, 3, { fill: NEON.white, fillAlpha: 0.22 }).setDepth(7),
      );
    }
    const post = { fill: NEON.white, shadow: 5, shine: true, radius: POST / 2 };
    S.rect(
      cx - half - POST / 2,
      gl - GOAL_H / 2 + POST / 4,
      POST,
      GOAL_H + POST / 2,
      post,
    ).setDepth(20);
    S.rect(
      cx + half + POST / 2,
      gl - GOAL_H / 2 + POST / 4,
      POST,
      GOAL_H + POST / 2,
      post,
    ).setDepth(20);
    S.rect(cx, gt - POST / 2, GOAL_W + POST * 2, POST, post).setDepth(21);

    // Keeper.
    const shadow = S.circle(0, gl + 2, 46, { fill: 0x000000, fillAlpha: 0.25 }).setDepth(9);
    shadow.scaleY = 0.25;
    const jersey = NEON.yellow;
    const arms = [0, 1].map(() =>
      S.rect(0, 0, 14, 10, { fill: mix(jersey, NEON.orange, 0.3), radius: 7 }).setDepth(10),
    );
    const boots = [0, 1].map(() => S.circle(0, 0, 13, { fill: NEON.bg }).setDepth(10));
    const shorts = S.rect(0, 0, KR * 2 - 6, KL + 14, {
      fill: mix(NEON.blue, NEON.bg, 0.25),
      radius: KR - 4,
      shadow: 3,
    }).setDepth(11);
    const body = S.rect(0, 0, KR * 2 + 6, KL + KR + 12, {
      fill: jersey,
      radius: KR,
      shadow: 4,
      shine: true,
    }).setDepth(12);
    const head = S.circle(0, 0, 23, {
      fill: mix(NEON.orange, NEON.white, 0.45),
      shine: true,
    }).setDepth(13);
    const eyes = [0, 1].map(() => S.circle(0, 0, 4, { fill: NEON.bg }).setDepth(14));
    const gloves = [0, 1].map(() =>
      S.circle(0, 0, 17, { fill: NEON.white, shadow: 3, shine: true }).setDepth(14),
    );
    this.kv = { body, shorts, head, eyes, gloves, shadow, arms, boots };
    body.setTag('keeper');

    // Kicker (the player's hero) and the ball.
    this.kickerX = this.ballX0 - 140;
    this.kicker = S.avatar(this.kickerX, this.ballY0 + 30, 62).setDepth(30);
    this.kicker.setTag('kicker');
    this.ballShadow = S.circle(this.ballX0, this.ballY0 + BALL_R - 2, BALL_R, {
      fill: 0x000000,
      fillAlpha: 0.3,
    }).setDepth(31);
    this.ballShadow.scaleY = 0.3;
    this.ball = S.circle(this.ballX0, this.ballY0, BALL_R, {
      fill: NEON.white,
      shine: true,
      stroke: mix(NEON.dim, NEON.bg, 0.3),
      strokeWidth: 2,
    }).setDepth(32);
    this.ball.setTag('ball');
    this.patch = S.regular(this.ballX0, this.ballY0, 5, 12, { fill: NEON.bg }).setDepth(33);

    // Swipe trail and aim reticle.
    for (let i = 0; i < 8; i++) {
      const d = S.circle(0, 0, 9 - i * 0.6, { fill: NEON.cyan, fillAlpha: 0.75 - i * 0.07 });
      d.setDepth(40);
      d.visible = false;
      this.trail.push(d);
    }
    this.reticle = S.circle(0, 0, 26, {
      fill: NEON.white,
      fillAlpha: 0.08,
      stroke: NEON.cyan,
      strokeWidth: 5,
    }).setDepth(41);
    this.reticleDot = S.circle(0, 0, 6, { fill: NEON.cyan }).setDepth(41);
    this.reticle.visible = this.reticleDot.visible = false;

    // HUD: one ball per shot + goals counter.
    const n = this.shotsTotal;
    const pw = n * 46 + 150;
    S.rect(cx, 62, pw, 80, { fill: NEON.panel, radius: 40, shadow: 5, shine: true }).setDepth(500);
    for (let i = 0; i < n; i++) {
      const ic = S.circle(cx - pw / 2 + 48 + i * 46, 62, 17, {
        fill: NEON.panelLight,
        stroke: NEON.dim,
        strokeWidth: 3,
      }).setDepth(501);
      this.icons.push(ic);
    }
    this.counter = S.text(cx + pw / 2 - 58, 62, '', { size: 38, color: NEON.white }).setDepth(501);
    this.refresh();
  }

  private refresh(): void {
    this.counter.setText(`${this.goals}/${this.goalsNeeded}`);
  }

  private layoutKeeper(): void {
    const { x, y, rot } = this.keeper;
    // u: along the body (feet -> head), w: across it.
    const ux = Math.sin(rot);
    const uy = -Math.cos(rot);
    const wx = -uy;
    const wy = ux;
    const at = (a: number, b: number) => ({ x: x + ux * a + wx * b, y: y + uy * a + wy * b });
    const v = this.kv;
    const put = (n: StageNode, a: number, b = 0) => {
      const q = at(a, b);
      n.x = q.x;
      n.y = q.y;
      n.rotation = rot;
    };
    put(v.body, 16);
    put(v.shorts, -KL * 0.62);
    put(v.head, KL + KR + 4);
    for (const [i, side] of [-1, 1].entries()) {
      put(v.eyes[i], KL + KR + 6, side * 8);
      put(v.boots[i], -(KL + KR - 12), side * 14);
      put(v.gloves[i], HAND - 6, side * 40);
      // Arm from the shoulder to the glove.
      const sh = at(KL + 2, side * 24);
      const gl = at(HAND - 6, side * 40);
      const arm = v.arms[i];
      arm.x = (sh.x + gl.x) / 2;
      arm.y = (sh.y + gl.y) / 2;
      arm.setSize(14, Math.hypot(gl.x - sh.x, gl.y - sh.y) + 10);
      arm.rotation = Math.atan2(gl.y - sh.y, gl.x - sh.x) - Math.PI / 2;
    }
    v.shadow.x = x;
    const air = Math.max(0, this.kBaseY - y) + Math.abs(Math.sin(rot)) * 20;
    v.shadow.scaleX = Math.max(0.5, 1 - air / 200) * (1 + Math.abs(Math.sin(rot)));
  }

  // --- Input -------------------------------------------------------------------

  private down(x: number, y: number): void {
    if (!this.canShoot || y < this.goalLine + 40) return;
    this.drag = { pts: [x, y] };
  }

  private move(x: number, y: number): void {
    if (!this.drag || this.finished) return;
    const pts = this.drag.pts;
    pts.push(x, y);
    if (pts.length > 120) pts.splice(2, 2);
    this.drawAim();
  }

  private up(x: number, y: number): void {
    if (!this.drag) return;
    const pts = this.drag.pts;
    pts.push(x, y);
    this.drag = null;
    this.hideAim();
    if (!this.canShoot) return;
    const aim = this.aimFrom(pts);
    if (aim) this.kick(aim);
  }

  /** Target point and curve from a swipe path (null = not a valid swipe). */
  private aimFrom(pts: number[]): { x: number; y: number; curve: number } | null {
    const n = pts.length;
    const dx = pts[n - 2] - pts[0];
    const dy = pts[n - 1] - pts[1];
    const len = Math.hypot(dx, dy);
    if (len < MIN_SWIPE || dy > -20) return null;
    // Signed bulge of the path relative to its chord = curve.
    const nx = -dy / len;
    const ny = dx / len;
    let dev = 0;
    for (let i = 2; i < n - 2; i += 2) {
      const d = (pts[i] - pts[0]) * nx + (pts[i + 1] - pts[1]) * ny;
      if (Math.abs(d) > Math.abs(dev)) dev = d;
    }
    let ty = this.ballY0 + dy * this.K;
    const rg = BALL_R * FAR;
    ty = Math.min(ty, this.goalLine - rg);
    return {
      x: this.ballX0 + dx * this.K,
      y: ty,
      curve: Math.max(-150, Math.min(150, -dev * 1.6)),
    };
  }

  private drawAim(): void {
    if (!this.drag) return;
    const pts = this.drag.pts;
    const n = pts.length / 2;
    this.trail.forEach((d, i) => {
      const k = n - 1 - i * 2;
      d.visible = k >= 0;
      if (k >= 0) {
        d.x = pts[k * 2];
        d.y = pts[k * 2 + 1];
      }
    });
    const aim = this.p.guide >= 0.5 ? this.aimFrom(pts) : null;
    this.reticle.visible = this.reticleDot.visible = !!aim;
    if (aim) {
      this.reticle.x = this.reticleDot.x = aim.x;
      this.reticle.y = this.reticleDot.y = aim.y;
    }
  }

  private hideAim(): void {
    for (const d of this.trail) d.visible = false;
    this.reticle.visible = this.reticleDot.visible = false;
  }

  // --- Shot --------------------------------------------------------------------

  private kick(aim: { x: number; y: number; curve: number }): void {
    const p0x = this.ballX0;
    const p0y = this.ballY0;
    const dx = aim.x - p0x;
    const dy = aim.y - p0y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const p1x = (p0x + aim.x) / 2 + nx * aim.curve;
    const p1y = (p0y + aim.y) / 2 + ny * aim.curve;
    this.shot = {
      p0x,
      p0y,
      p1x,
      p1y,
      p2x: aim.x,
      p2y: aim.y,
      t0: this.elapsed,
      dur: this.p.flight,
    };
    this.phase = 'flight';
    this.shots++;
    this.ctx.sfx('whoosh');
    this.ctx.haptic('medium');
    this.stage.tween(this.kicker, { x: this.ballX0 - 80 }, 0.08, 'quadOut', () =>
      this.stage.tween(this.kicker, { x: this.kickerX }, 0.3, 'quadOut'),
    );
    this.planDive(p1x, p1y);
  }

  /** The keeper commits to a point: the shot's initial heading (read) or a guess. */
  private planDive(p1x: number, p1y: number): void {
    const s = this.shot!;
    const { cx } = this.stage;
    const half = GOAL_W / 2;
    let gx: number;
    let gy: number;
    if (this.rng.chance(this.read)) {
      // Initial heading extended to the goal plane (= target for a straight shot).
      gx = s.p0x + 2 * (p1x - s.p0x) + this.rng.range(-20, 20);
      gy = s.p0y + 2 * (p1y - s.p0y) + this.rng.range(-20, 20);
    } else {
      gx = cx + this.rng.range(-half + 30, half - 30);
      gy = this.rng.range(this.goalTop + 40, this.goalLine - 20);
    }
    gx = Math.max(cx - half, Math.min(cx + half, gx));
    gy = Math.max(this.goalTop, Math.min(this.goalLine - 10, gy));
    const kx0 = this.keeper.x;
    const rot = Math.max(-1.5, Math.min(1.5, Math.atan2(gx - kx0, this.kBaseY - gy)));
    const ux = Math.sin(rot);
    const uy = -Math.cos(rot);
    let tx = gx - ux * (HAND - 8);
    let ty = gy - uy * (HAND - 8);
    tx = Math.max(kx0 - this.range, Math.min(kx0 + this.range, tx));
    ty = Math.max(this.kBaseY - KEEPER_LIFT, Math.min(this.goalLine - KR, ty));
    this.dive = { x: tx, y: ty, rot, at: this.elapsed + this.p.react };
  }

  private bezier(s: Shot, u: number): { x: number; y: number } {
    const a = (1 - u) * (1 - u);
    const b = 2 * u * (1 - u);
    const c = u * u;
    return {
      x: a * s.p0x + b * s.p1x + c * s.p2x,
      y: a * s.p0y + b * s.p1y + c * s.p2y,
    };
  }

  private placeBall(x: number, y: number, scale: number, u: number): void {
    this.ball.x = this.patch.x = x;
    this.ball.y = this.patch.y = y;
    this.ball.scale = this.patch.scale = scale;
    this.ballShadow.x = x;
    this.ballShadow.y = this.ballY0 + BALL_R - 2 + (this.goalLine + 4 - this.ballY0 - BALL_R) * u;
    this.ballShadow.scaleX = scale;
    this.ballShadow.scaleY = scale * 0.3;
  }

  private resolve(s: Shot): void {
    const { cx } = this.stage;
    const rg = BALL_R * FAR;
    const half = GOAL_W / 2;
    const ax = Math.abs(s.p2x - cx);
    const inside = ax <= half - rg && s.p2y >= this.goalTop + rg;
    const out = ax > half + POST + rg || s.p2y < this.goalTop - POST - rg;
    this.phase = 'after';
    let outcome: 'goal' | 'save' | 'post' | 'out';
    if (!inside) outcome = out ? 'out' : 'post';
    else if (keeperCovers(this.keeper.x, this.keeper.y, this.keeper.rot, s.p2x, s.p2y))
      outcome = 'save';
    else outcome = 'goal';
    const icon = this.icons[this.shots - 1];
    if (outcome === 'goal') {
      this.goals++;
      icon?.setStyle({ fill: NEON.green, stroke: NEON.white });
      this.celebrate(s);
    } else {
      this.misses++;
      icon?.setStyle({ fill: NEON.red, stroke: NEON.white });
      this.missFx(s, outcome);
    }
    if (icon) {
      icon.scale = 1.5;
      this.stage.tween(icon, { scale: 1 }, 0.3, 'backOut');
    }
    this.refresh();
    if (this.goals >= this.goalsNeeded) {
      this.win(this.misses === 0);
      return;
    }
    if (this.misses > this.shotsTotal - this.goalsNeeded) {
      this.stage.delay(0.45, () => this.lose());
      return;
    }
    this.stage.delay(RESET, () => this.nextBall());
  }

  private celebrate(s: Shot): void {
    const S = this.stage;
    this.react('happy');
    this.ctx.sfx('good');
    this.ctx.haptic('medium');
    S.burst(s.p2x, s.p2y, NEON.yellow, 14, 340);
    S.burst(s.p2x, s.p2y, NEON.white, 8, 220);
    S.tween(this.ball, { y: s.p2y + 10, scale: FAR * 0.85 }, 0.25, 'quadOut');
    S.tween(this.patch, { y: s.p2y + 10, scale: FAR * 0.85 }, 0.25, 'quadOut');
    for (const n of this.netParts) {
      n.scaleY = 1.06;
      n.scaleX = 0.97;
      S.tween(n, { scaleX: 1, scaleY: 1 }, 0.4, 'backOut');
    }
    for (const c of this.crowd) {
      const y0 = c.data.y0 as number;
      S.tween(c, { y: y0 - 10 - (c.id % 3) * 4 }, 0.15, 'quadOut', () =>
        S.tween(c, { y: y0 }, 0.3, 'quadIn'),
      );
    }
    const label = S.text(s.p2x, s.p2y - 60, 'GOAL!', { size: 64, color: NEON.yellow }).setDepth(
      600,
    );
    label.x = Math.max(140, Math.min(S.width - 140, label.x));
    label.scale = 0.3;
    S.tween(label, { scale: 1, y: s.p2y - 90 }, 0.3, 'backOut');
    S.tween(label, { alpha: 0 }, 0.25, 'quadIn', () => label.destroy(), 0.45);
  }

  private missFx(s: Shot, outcome: 'save' | 'post' | 'out'): void {
    const S = this.stage;
    this.react('sad');
    this.ctx.sfx(outcome === 'post' ? 'tick' : 'bad');
    this.ctx.haptic(outcome === 'post' ? 'heavy' : 'light');
    let tx: number;
    let ty: number;
    let sc: number;
    if (outcome === 'save') {
      tx = s.p2x + (s.p2x < this.keeper.x ? -1 : 1) * 170;
      ty = this.goalLine + 70;
      sc = 0.65;
      S.burst(s.p2x, s.p2y, NEON.white, 10, 260);
    } else if (outcome === 'post') {
      tx = s.p2x + (this.stage.cx - s.p2x) * 0.3;
      ty = this.goalLine + 160;
      sc = 0.8;
      S.burst(s.p2x, s.p2y, NEON.dim, 8, 200);
      S.shake(8);
    } else {
      tx = s.p2x + (s.p2x - s.p0x) * 0.25;
      ty = s.p2y - 70;
      sc = FAR * 0.7;
    }
    S.tween(this.ball, { x: tx, y: ty, scale: sc, alpha: 0 }, 0.5, 'quadOut');
    S.tween(this.patch, { x: tx, y: ty, scale: sc, alpha: 0 }, 0.5, 'quadOut');
    S.tween(this.ballShadow, { alpha: 0 }, 0.3, 'quadOut');
  }

  private nextBall(): void {
    if (this.finished) return;
    this.shot = null;
    this.dive = null;
    this.phase = 'aim';
    this.placeBall(this.ballX0, this.ballY0, 1, 0);
    this.patch.rotation = 0;
    for (const n of [this.ball, this.patch, this.ballShadow]) {
      n.alpha = 0;
      this.stage.tween(n, { alpha: 1 }, 0.2, 'quadOut');
    }
    this.ball.scale = this.patch.scale = 0.6;
    this.stage.tween(this.ball, { scale: 1 }, 0.25, 'backOut');
    this.stage.tween(this.patch, { scale: 1 }, 0.25, 'backOut');
    this.ctx.sfx('pop');
  }

  private react(mood: 'happy' | 'sad'): void {
    this.reaction = mood;
    this.reactFor = 0.8;
    this.kicker.mood = mood;
  }

  protected override step(dt: number): void {
    const t = this.elapsed;
    const k = this.keeper;
    if (this.phase === 'aim') {
      // Back on the line, swaying.
      k.x = approach(k.x, this.swayX(t), 900 * dt);
      k.y = approach(k.y, this.kBaseY, 600 * dt);
      k.rot = approach(k.rot, 0, 8 * dt);
    } else if (this.dive && t >= this.dive.at) {
      const dx = this.dive.x - k.x;
      const dy = this.dive.y - k.y;
      const d = Math.hypot(dx, dy);
      const stepLen = this.p.dive * dt;
      if (d <= stepLen) {
        k.x = this.dive.x;
        k.y = this.dive.y;
      } else {
        k.x += (dx / d) * stepLen;
        k.y += (dy / d) * stepLen;
      }
      k.rot = approach(k.rot, this.dive.rot, 10 * dt);
    }
    this.layoutKeeper();

    const s = this.shot;
    if (this.phase === 'flight' && s) {
      const u = Math.min(1, (t - s.t0) / s.dur);
      const at = this.bezier(s, u);
      this.placeBall(at.x, at.y, 1 - (1 - FAR) * u, u);
      this.patch.rotation += dt * 14 * (s.p2x >= s.p0x ? 1 : -1);
      if (u >= 1) this.resolve(s);
    }

    this.reactFor -= dt;
    this.kicker.mood =
      this.reactFor > 0 ? this.reaction : this.timeLeftRatio < 0.25 ? 'scared' : 'idle';
  }

  protected override onTimeout(): void {
    this.kicker.mood = 'sad';
    super.onTimeout();
  }
}

/** Swipe (from the ball) that lands a straight shot on (tx, ty). */
export function swipeFor(g: PenaltyGame, tx: number, ty: number): { dx: number; dy: number } {
  return { dx: (tx - g.ballX0) / g.K, dy: (ty - g.ballY0) / g.K };
}

/** Driver target: the top corner on the side away from the keeper. */
export function openCorner(g: PenaltyGame, cx: number, inset = 46): { x: number; y: number } {
  const side = g.keeper.x <= cx ? 1 : -1;
  return { x: cx + side * (GOAL_W / 2 - inset), y: g.goalTop + inset };
}

export default defineMiniGame({
  id: 'penalty',
  name: { fr: 'Tirs au but', en: 'Penalty' },
  category: 'arcade',
  instruction: { fr: 'Glisse pour tirer, marque !', en: 'Swipe to shoot and score!' },
  help: {
    fr: 'Glisse depuis le ballon vers le but : plus long = plus haut, courbe = effet.',
    en: 'Swipe from the ball towards the goal: longer goes higher, a curved swipe bends it.',
  },
  create: () => new PenaltyGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.15),
  simulateDuration: (skill, d) => levelParams(LEVELS, d).time * (0.8 - 0.3 * skill),
  testDriver: {
    solve(game, stage, step) {
      const g = game as PenaltyGame;
      for (let i = 0; i < 3000 && !g.finished; i++) {
        if (g.canShoot && i % 20 === 10) {
          const c = openCorner(g, stage.cx);
          const v = swipeFor(g, c.x, c.y);
          stage.pointerDown(g.ballX0, g.ballY0);
          stage.pointerMove(g.ballX0 + v.dx / 2, g.ballY0 + v.dy / 2);
          stage.pointerUp(g.ballX0 + v.dx, g.ballY0 + v.dy);
        }
        step(1 / 60);
      }
    },
    fail(game, stage, step) {
      const g = game as PenaltyGame;
      // Blast every shot over the bar.
      for (let i = 0; i < 3000 && !g.finished; i++) {
        if (g.canShoot) {
          stage.pointerDown(g.ballX0, g.ballY0);
          stage.pointerUp(g.ballX0, g.ballY0 - 600);
        }
        step(1 / 60);
      }
    },
  },
});
