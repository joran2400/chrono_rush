import type { Rng } from '../../core/rng';
import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { durationFromLimit, levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { AvatarNode, CircleNode, PolyNode, RectNode } from '../sdk/Stage';

/**
 * MINI-GOLF - drag back (anywhere on screen) and release to shoot the ball,
 * slingshot style: the longer the drag, the stronger the shot. Bounce off the
 * walls, blocks and bumpers and sink it within K shots. Too fast over the
 * hole and the ball skips it.
 *
 * Fairness: the physics is a pure fixed-step function shared by the game and
 * a shot solver. Each generated course is checked: a single shot that sinks
 * the ball must exist (robust to +-2 degrees when found within the search
 * budget, then any exact shot; last resort: an open green), so K >= 2
 * shots always leave room for one miss. Harder levels add blocks, bumpers,
 * a moving blocker, a smaller hole and fewer shots.
 */
const LEVELS = [
  { shots: 3, boxes: 1, discs: 0, moving: 0, hole: 34, onLine: 0, time: 15 },
  { shots: 3, boxes: 1, discs: 1, moving: 0, hole: 31, onLine: 0.5, time: 14 },
  { shots: 2, boxes: 2, discs: 1, moving: 0, hole: 29, onLine: 0.7, time: 13 },
  { shots: 2, boxes: 2, discs: 1, moving: 1, hole: 27, onLine: 0.85, time: 13 },
  { shots: 2, boxes: 2, discs: 2, moving: 1, hole: 25, onLine: 1, time: 12 },
];

export const FIXED_DT = 1 / 60;
export const BALL_R = 17;
const MAX_SPEED = 2000;
const MAX_DRAG = 260;
const CAPTURE_SPEED = 950;
const REST = 0.78;
const FRICTION_LIN = 0.9;
const FRICTION_CONST = 260;
const MAX_SIM_STEPS = 240;
/** Drawn radius of the golfer standing behind the ball. */
const GOLFER_R = 36;
/** Gap between the ball and the golfer standing behind it. */
const GOLFER_GAP = 8;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Moving blocker: x = x + amp * sin(freq * t + phase). */
  amp: number;
  freq: number;
  phase: number;
}

export interface Disc {
  x: number;
  y: number;
  r: number;
}

export interface Course {
  left: number;
  right: number;
  top: number;
  bottom: number;
  holeX: number;
  holeY: number;
  holeR: number;
  boxes: Box[];
  discs: Disc[];
}

export interface BallState {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export function boxX(b: Box, t: number): number {
  return b.amp ? b.x + b.amp * Math.sin(b.freq * t + b.phase) : b.x;
}

/**
 * One fixed physics step at time t. Mutates the ball; returns true when the
 * ball drops into the hole.
 */
export function physStep(c: Course, s: BallState, t: number): boolean {
  const dt = FIXED_DT;
  let speed = Math.hypot(s.vx, s.vy);
  // Gentle pull of the hole when the ball rolls slowly over its rim.
  const hx = c.holeX - s.x;
  const hy = c.holeY - s.y;
  const hd = Math.hypot(hx, hy);
  if (hd < c.holeR + BALL_R * 0.6 && speed < CAPTURE_SPEED && hd > 0.01) {
    s.vx += (hx / hd) * 1600 * dt;
    s.vy += (hy / hd) * 1600 * dt;
    speed = Math.hypot(s.vx, s.vy);
  }
  if (speed > 0) {
    const dec = (FRICTION_LIN * speed + FRICTION_CONST) * dt;
    if (speed <= dec || speed < 6) {
      s.vx = 0;
      s.vy = 0;
    } else {
      const k = (speed - dec) / speed;
      s.vx *= k;
      s.vy *= k;
    }
  }
  s.x += s.vx * dt;
  s.y += s.vy * dt;

  if (s.x < c.left + BALL_R) {
    s.x = c.left + BALL_R;
    s.vx = Math.abs(s.vx) * REST;
  } else if (s.x > c.right - BALL_R) {
    s.x = c.right - BALL_R;
    s.vx = -Math.abs(s.vx) * REST;
  }
  if (s.y < c.top + BALL_R) {
    s.y = c.top + BALL_R;
    s.vy = Math.abs(s.vy) * REST;
  } else if (s.y > c.bottom - BALL_R) {
    s.y = c.bottom - BALL_R;
    s.vy = -Math.abs(s.vy) * REST;
  }

  for (const b of c.boxes) {
    const bx = boxX(b, t);
    const px = Math.max(bx - b.w / 2, Math.min(bx + b.w / 2, s.x));
    const py = Math.max(b.y - b.h / 2, Math.min(b.y + b.h / 2, s.y));
    let nx = s.x - px;
    let ny = s.y - py;
    const d = Math.hypot(nx, ny);
    if (d >= BALL_R) continue;
    if (d < 1e-6) {
      // Center inside the box: push out along the shallowest axis.
      const ox = b.w / 2 - Math.abs(s.x - bx);
      const oy = b.h / 2 - Math.abs(s.y - b.y);
      if (ox < oy) {
        nx = Math.sign(s.x - bx) || 1;
        ny = 0;
      } else {
        nx = 0;
        ny = Math.sign(s.y - b.y) || 1;
      }
      s.x = nx ? bx + nx * (b.w / 2 + BALL_R) : s.x;
      s.y = ny ? b.y + ny * (b.h / 2 + BALL_R) : s.y;
    } else {
      nx /= d;
      ny /= d;
      s.x = px + nx * BALL_R;
      s.y = py + ny * BALL_R;
    }
    const bvx = b.amp ? b.amp * b.freq * Math.cos(b.freq * t + b.phase) : 0;
    const rvn = (s.vx - bvx) * nx + s.vy * ny;
    if (rvn < 0) {
      s.vx -= (1 + REST) * rvn * nx;
      s.vy -= (1 + REST) * rvn * ny;
    }
  }

  for (const k of c.discs) {
    const dx = s.x - k.x;
    const dy = s.y - k.y;
    const d = Math.hypot(dx, dy);
    if (d >= k.r + BALL_R || d < 1e-6) continue;
    const nx = dx / d;
    const ny = dy / d;
    s.x = k.x + nx * (k.r + BALL_R);
    s.y = k.y + ny * (k.r + BALL_R);
    const vn = s.vx * nx + s.vy * ny;
    // Bumpers are springy.
    if (vn < 0) {
      s.vx -= 2.05 * vn * nx;
      s.vy -= 2.05 * vn * ny;
    }
  }

  const sp = Math.hypot(s.vx, s.vy);
  return Math.hypot(c.holeX - s.x, c.holeY - s.y) < c.holeR * 0.8 && sp < CAPTURE_SPEED;
}

/** Simulates a shot from (x, y) at step index `step0`. */
export function simulateShot(
  c: Course,
  x: number,
  y: number,
  vx: number,
  vy: number,
  step0: number,
): { sunk: boolean; x: number; y: number } {
  const s = { x, y, vx, vy };
  for (let i = 0; i < MAX_SIM_STEPS; i++) {
    if (physStep(c, s, (step0 + i) * FIXED_DT)) return { sunk: true, x: s.x, y: s.y };
    if (s.vx === 0 && s.vy === 0) break;
  }
  return { sunk: false, x: s.x, y: s.y };
}

const ANGLES = 90;
const POWERS = [0.2, 0.28, 0.36, 0.45, 0.55, 0.65, 0.76, 0.88, 1];

/** Finds a sinking shot (velocity) from (x, y) at step `step0`, or null. */
export function findShot(
  c: Course,
  x: number,
  y: number,
  step0: number,
  robust = false,
  budget = { sims: Infinity },
): { vx: number; vy: number } | null {
  const base = Math.atan2(c.holeY - y, c.holeX - x);
  for (let i = 0; i < ANGLES; i++) {
    // Try angles closest to the direct line first.
    const off = (i % 2 === 0 ? 1 : -1) * Math.ceil(i / 2);
    const a = base + (off * 2 * Math.PI) / ANGLES;
    for (const p of POWERS) {
      const v = p * MAX_SPEED;
      if (budget.sims-- <= 0) return null;
      const sink = (ang: number) =>
        simulateShot(c, x, y, Math.cos(ang) * v, Math.sin(ang) * v, step0).sunk;
      if (!sink(a)) continue;
      if (robust && !(sink(a - 0.035) && sink(a + 0.035))) continue;
      return { vx: Math.cos(a) * v, vy: Math.sin(a) * v };
    }
  }
  return null;
}

interface Params {
  boxes: number;
  discs: number;
  moving: number;
  hole: number;
  onLine: number;
}

function buildCourse(
  rng: Rng,
  p: Params,
  bounds: { left: number; right: number; top: number; bottom: number },
  ball: { x: number; y: number },
): Course {
  const { left, right, top, bottom } = bounds;
  const c: Course = {
    ...bounds,
    holeX: rng.range(left + 90, right - 90),
    holeY: top + rng.range(90, Math.min(220, (bottom - top) * 0.25)),
    holeR: p.hole,
    boxes: [],
    discs: [],
  };
  const yMin = c.holeY + 110;
  const yMax = ball.y - 120;
  const sep = (
    x: number,
    y: number,
    rx: number,
    ry: number,
    ox: number,
    oy: number,
    orx: number,
    ory: number,
    m: number,
  ) => Math.abs(x - ox) > rx + orx + m || Math.abs(y - oy) > ry + ory + m;
  const clearOf = (x: number, y: number, rx: number, ry: number) => {
    if (!sep(x, y, rx, ry, c.holeX, c.holeY, c.holeR, c.holeR, 60)) return false;
    if (!sep(x, y, rx, ry, ball.x, ball.y, BALL_R, BALL_R, 60)) return false;
    const gap = 2 * BALL_R + 24;
    for (const b of c.boxes) {
      const bx = b.amp ? (left + right) / 2 : b.x;
      const bw = b.amp ? (right - left) / 2 : b.w / 2;
      if (!sep(x, y, rx, ry, bx, b.y, bw, b.h / 2, gap)) return false;
    }
    for (const d of c.discs) if (!sep(x, y, rx, ry, d.x, d.y, d.r, d.r, gap)) return false;
    return true;
  };
  // x of the straight line ball -> hole at height y.
  const lineX = (y: number) => ball.x + ((c.holeX - ball.x) * (ball.y - y)) / (ball.y - c.holeY);

  const moving = Math.round(p.moving);
  for (let i = 0; i < moving; i++) {
    const w = 170;
    const y = rng.range(yMin + 40, yMax - 40);
    const amp = (right - left) / 2 - w / 2 - 70;
    const box = { x: (left + right) / 2, y, w, h: 38, amp, freq: rng.range(1.5, 2.2), phase: 0 };
    box.phase = rng.range(0, Math.PI * 2);
    if (clearOf(box.x, y, (right - left) / 2, 19)) c.boxes.push(box);
  }
  for (let i = 0; i < Math.round(p.boxes); i++) {
    for (let k = 0; k < 20; k++) {
      const w = rng.range(130, 230);
      const h = 40;
      const y = rng.range(yMin, yMax);
      const x = rng.chance(p.onLine)
        ? lineX(y) + rng.range(-40, 40)
        : rng.range(left + w / 2 + 50, right - w / 2 - 50);
      const cx = Math.max(left + w / 2 + 50, Math.min(right - w / 2 - 50, x));
      if (clearOf(cx, y, w / 2, h / 2)) {
        c.boxes.push({ x: cx, y, w, h, amp: 0, freq: 0, phase: 0 });
        break;
      }
    }
  }
  for (let i = 0; i < Math.round(p.discs); i++) {
    for (let k = 0; k < 20; k++) {
      const r = rng.range(32, 42);
      const y = rng.range(yMin, yMax);
      const x = rng.chance(p.onLine)
        ? lineX(y) + rng.range(-30, 30)
        : rng.range(left + r + 60, right - r - 60);
      const cx = Math.max(left + r + 60, Math.min(right - r - 60, x));
      if (clearOf(cx, y, r, r)) {
        c.discs.push({ x: cx, y, r });
        break;
      }
    }
  }
  return c;
}

export class MiniGolfGame extends MiniGame {
  course!: Course;
  ball: BallState = { x: 0, y: 0, vx: 0, vy: 0 };
  shotsLeft = 0;
  shots = 0;
  simStep = 0;
  inFlight = false;
  sunk = false;
  /** Whether the generator proved a one-shot solution (tests). */
  verified = false;
  private acc = 0;
  private aiming = false;
  private downX = 0;
  private downY = 0;
  private ballNode!: CircleNode;
  private ballShadow!: CircleNode;
  private aimDots: CircleNode[] = [];
  private powerRing!: CircleNode;
  private boxNodes: RectNode[] = [];
  private discNodes: CircleNode[] = [];
  private flag!: PolyNode;
  private shotIcons: CircleNode[] = [];
  /** The player's hero, the golfer, standing behind the ball (cosmetic). */
  golfer!: AvatarNode;

  protected setup(): void {
    const s = this.stage;
    const p = levelParams(LEVELS, this.difficulty);
    this.timeLimit = p.time;
    this.shotsLeft = Math.round(p.shots);
    const bounds = { left: 46, right: s.width - 46, top: 150, bottom: s.height - 60 };
    const start = { x: s.cx + this.rng.range(-140, 140), y: bounds.bottom - 110 };
    this.ball = { x: start.x, y: start.y, vx: 0, vy: 0 };

    const moving = Math.round(p.moving) > 0;
    const phases = moving ? [0, 24, 48, 72, 96, 120, 144, 168] : [0];
    let course: Course | null = null;
    // Bounded generation cost: robust solutions first, then any exact one.
    const robustBudget = { sims: moving ? 0 : 2500 };
    const budget = { sims: 5000 };
    for (let attempt = 0; attempt < 25 && !course; attempt++) {
      const c = buildCourse(this.rng, p, bounds, start);
      const ok = (st: number) =>
        robustBudget.sims > 0
          ? findShot(c, start.x, start.y, st, true, robustBudget)
          : findShot(c, start.x, start.y, st, false, budget);
      if (phases.some(ok)) course = c;
      if (budget.sims <= 0) break;
    }
    this.verified = course !== null;
    if (!course) {
      // Fallback: an open green (a direct putt always exists).
      course = buildCourse(this.rng, { ...p, boxes: 0, discs: 0, moving: 0 }, bounds, start);
      this.verified = findShot(course, start.x, start.y, 0) !== null;
    }
    this.course = course;
    this.draw();

    s.onPointerDown((x, y) => {
      if (!this.canShoot) return;
      this.aiming = true;
      this.downX = x;
      this.downY = y;
    });
    s.onPointerMove((x, y) => {
      if (this.aiming) this.showAim(x, y);
    });
    s.onPointerUp((x, y) => {
      if (!this.aiming) return;
      this.aiming = false;
      this.hideAim();
      const v = this.shotVelocity(x, y);
      if (!this.canShoot || Math.hypot(v.vx, v.vy) < MAX_SPEED * 0.06) {
        this.moveGolfer();
        return;
      }
      // The golfer stays behind the ball, along the shot line.
      this.moveGolfer(v.vx, v.vy, 0.06);
      this.shoot(v.vx, v.vy);
    });
  }

  get canShoot(): boolean {
    return !this.finished && !this.inFlight && this.shotsLeft > 0;
  }

  /** Velocity of a shot dragged from the press point to (x, y). */
  shotVelocity(x: number, y: number): { vx: number; vy: number } {
    const dx = this.downX - x;
    const dy = this.downY - y;
    const d = Math.hypot(dx, dy);
    if (d < 1e-6) return { vx: 0, vy: 0 };
    const k = (Math.min(d, MAX_DRAG) / MAX_DRAG) * MAX_SPEED;
    return { vx: (dx / d) * k, vy: (dy / d) * k };
  }

  /** Drag vector (from the press point) producing a shot velocity. */
  static dragFor(vx: number, vy: number): { dx: number; dy: number } {
    return { dx: (-vx / MAX_SPEED) * MAX_DRAG, dy: (-vy / MAX_SPEED) * MAX_DRAG };
  }

  private shoot(vx: number, vy: number): void {
    this.ball.vx = vx;
    this.ball.vy = vy;
    this.inFlight = true;
    this.shots++;
    this.shotsLeft--;
    this.ctx.sfx('whoosh');
    this.ctx.haptic('medium');
    const icon = this.shotIcons[this.shotsLeft];
    if (icon) {
      icon.setFill(mix(NEON.dim, NEON.panel, 0.5));
      icon.setStyle({ shine: false });
      icon.scale = 1.4;
      this.stage.tween(icon, { scale: 0.8 }, 0.3, 'backOut');
    }
  }

  private draw(): void {
    const s = this.stage;
    const c = this.course;
    const w = c.right - c.left;
    const h = c.bottom - c.top;
    const cx = (c.left + c.right) / 2;
    const cy = (c.top + c.bottom) / 2;
    s.rect(cx, cy, w + 40, h + 40, {
      fill: mix(NEON.green, NEON.bg, 0.55),
      radius: 44,
      shadow: 10,
    }).setDepth(1);
    s.rect(cx, cy, w, h, { fill: mix(NEON.green, NEON.panel, 0.45), radius: 30 }).setDepth(2);
    // Mown stripes.
    const stripes = 6;
    for (let i = 0; i < stripes; i += 2) {
      s.rect(cx, c.top + (i + 0.5) * (h / stripes), w - 20, h / stripes, {
        fill: NEON.white,
        fillAlpha: 0.04,
        radius: 14,
      }).setDepth(3);
    }
    // Hole, rim and flag.
    s.circle(c.holeX, c.holeY, c.holeR + 10, {
      fill: mix(NEON.green, NEON.white, 0.35),
      fillAlpha: 0.45,
    }).setDepth(4);
    s.circle(c.holeX, c.holeY, c.holeR, { fill: mix(NEON.bg, 0x000000, 0.3), shadow: 2 })
      .setDepth(5)
      .setTag('hole');
    s.rect(c.holeX, c.holeY - 50, 8, 100, { fill: NEON.white, radius: 4 }).setDepth(50);
    this.flag = s.poly(c.holeX + 4, c.holeY - 86, [0, -14, 52, 2, 0, 18], {
      fill: NEON.magenta,
      shadow: 3,
    });
    this.flag.setDepth(51);

    for (const b of c.boxes) {
      const n = s.rect(boxX(b, 0), b.y, b.w, b.h, {
        fill: b.amp ? NEON.orange : mix(NEON.purple, NEON.white, 0.1),
        radius: b.h / 2 - 2,
        shadow: 6,
        shine: true,
      });
      n.setDepth(20).setTag('block');
      n.scale = 0.3;
      s.tween(n, { scale: 1 }, 0.35, 'backOut');
      this.boxNodes.push(n);
    }
    for (const d of c.discs) {
      s.circle(d.x, d.y, d.r + 8, { fill: NEON.magenta, fillAlpha: 0.25 }).setDepth(20);
      const n = s.circle(d.x, d.y, d.r, { fill: NEON.magenta, shadow: 6, shine: true });
      n.setDepth(21).setTag('bumper');
      n.scale = 0.3;
      s.tween(n, { scale: 1 }, 0.35, 'backOut');
      this.discNodes.push(n);
    }

    for (let i = 0; i < 6; i++) {
      const d = s.circle(0, 0, 9 - i, { fill: NEON.white, fillAlpha: 0.85 - i * 0.1 });
      d.setDepth(40);
      d.visible = false;
      this.aimDots.push(d);
    }
    this.powerRing = s.circle(0, 0, BALL_R + 14, {
      fill: NEON.white,
      fillAlpha: 0,
      stroke: NEON.green,
      strokeWidth: 6,
    });
    this.powerRing.setDepth(41);
    this.powerRing.visible = false;

    this.ballShadow = s.circle(this.ball.x, this.ball.y + 5, BALL_R, {
      fill: 0x000000,
      fillAlpha: 0.25,
    });
    this.ballShadow.setDepth(44);
    this.ballNode = s.circle(this.ball.x, this.ball.y, BALL_R, {
      fill: NEON.white,
      shine: true,
    });
    this.ballNode.setDepth(45).setTag('ball');
    this.ballNode.scale = 0.2;
    s.tween(this.ballNode, { scale: 1 }, 0.35, 'backOut');
    const gp = this.golferSpot();
    this.golfer = s.avatar(gp.x, gp.y, GOLFER_R);
    this.golfer.setDepth(43).setTag('golfer');
    this.golfer.scale = 0.2;
    s.tween(this.golfer, { scale: 1 }, 0.35, 'backOut');

    for (let i = 0; i < this.shotsLeft; i++) {
      const icon = s.circle(60 + i * 52, 80, 18, { fill: NEON.white, shine: true, shadow: 4 });
      icon.setDepth(100);
      this.shotIcons.push(icon);
    }
  }

  /**
   * Where the golfer stands: behind the ball, on the opposite side of the shot
   * direction (dx, dy). Without a direction (not aiming), the shot is assumed
   * to go straight at the hole.
   */
  golferSpot(dx?: number, dy?: number): { x: number; y: number } {
    const c = this.course;
    let ux = dx ?? c.holeX - this.ball.x;
    let uy = dy ?? c.holeY - this.ball.y;
    const len = Math.hypot(ux, uy);
    if (len < 1e-6) {
      ux = 0;
      uy = -1;
    } else {
      ux /= len;
      uy /= len;
    }
    const d = BALL_R + GOLFER_R + GOLFER_GAP;
    const s = this.stage;
    const x = Math.min(s.width - GOLFER_R, Math.max(GOLFER_R, this.ball.x - ux * d));
    const y = Math.min(s.height - GOLFER_R, Math.max(c.top, this.ball.y - uy * d));
    return { x, y };
  }

  /** Walks the golfer behind the ball for a shot toward (dx, dy) (default: the hole). */
  private moveGolfer(dx?: number, dy?: number, duration = 0.3): void {
    const gp = this.golferSpot(dx, dy);
    this.stage.tween(this.golfer, { x: gp.x, y: gp.y }, duration, 'quadOut');
  }

  private showAim(x: number, y: number): void {
    const v = this.shotVelocity(x, y);
    const sp = Math.hypot(v.vx, v.vy);
    const show = sp > MAX_SPEED * 0.06;
    const pw = sp / MAX_SPEED;
    this.aimDots.forEach((d, i) => {
      d.visible = show;
      if (!show) return;
      const dist = BALL_R + 26 + i * (18 + 34 * pw);
      d.x = this.ball.x + (v.vx / sp) * dist;
      d.y = this.ball.y + (v.vy / sp) * dist;
    });
    this.powerRing.visible = show;
    this.powerRing.x = this.ball.x;
    this.powerRing.y = this.ball.y;
    this.powerRing.scale = 1 + pw * 0.6;
    this.powerRing.setStyle({ stroke: mix(NEON.green, NEON.red, pw) });
    // The golfer circles the ball to stay behind it, facing the shot.
    if (show) this.moveGolfer(v.vx, v.vy, 0.08);
  }

  private hideAim(): void {
    for (const d of this.aimDots) d.visible = false;
    this.powerRing.visible = false;
  }

  protected override step(dt: number): void {
    const s = this.stage;
    const c = this.course;
    this.acc += dt;
    while (this.acc >= FIXED_DT - 1e-9 && !this.finished) {
      this.acc -= FIXED_DT;
      const bvx = this.ball.vx;
      const bvy = this.ball.vy;
      const sunk = physStep(c, this.ball, this.simStep * FIXED_DT);
      this.simStep++;
      // Bounce feedback.
      if (
        Math.sign(bvx) !== Math.sign(this.ball.vx) ||
        Math.sign(bvy) !== Math.sign(this.ball.vy)
      ) {
        if (Math.hypot(this.ball.vx, this.ball.vy) > 200) this.ctx.sfx('tap');
      }
      if (sunk) {
        this.sink();
        return;
      }
      if (this.inFlight && this.ball.vx === 0 && this.ball.vy === 0) {
        this.inFlight = false;
        if (this.shotsLeft <= 0) {
          this.ballNode.setFill(mix(NEON.white, NEON.red, 0.5));
          this.golfer.mood = 'sad';
          this.lose();
          return;
        }
        this.ctx.sfx('tick');
        // The golfer walks behind the ball, lined up with the hole.
        this.moveGolfer();
      }
    }
    const t = this.simStep * FIXED_DT;
    c.boxes.forEach((b, i) => {
      if (b.amp) this.boxNodes[i].x = boxX(b, t);
    });
    this.ballNode.x = this.ball.x;
    this.ballNode.y = this.ball.y;
    this.ballShadow.x = this.ball.x + 3;
    this.ballShadow.y = this.ball.y + 5;
    this.flag.scaleX = 0.85 + 0.15 * Math.sin(this.elapsed * 7);
    // Golfer's face: nervous while the last ball rolls (or time runs low).
    const nervous =
      (this.inFlight && this.shotsLeft === 0) || (!this.inFlight && this.timeLeftRatio < 0.2);
    this.golfer.mood = nervous ? 'scared' : 'idle';
    if (this.aiming && !s.pointerIsDown) {
      this.aiming = false;
      this.hideAim();
      this.moveGolfer();
    }
  }

  private sink(): void {
    const s = this.stage;
    const c = this.course;
    this.sunk = true;
    this.ballNode.x = this.ball.x;
    this.ballNode.y = this.ball.y;
    s.tween(this.ballNode, { x: c.holeX, y: c.holeY, scale: 0.55 }, 0.2, 'quadIn');
    this.ballShadow.visible = false;
    s.burst(c.holeX, c.holeY, NEON.yellow, 16, 360);
    s.burst(c.holeX, c.holeY, NEON.white, 8, 220);
    this.flag.scale = 1.4;
    s.tween(this.flag, { scale: 1 }, 0.4, 'backOut');
    this.golfer.mood = 'happy';
    this.win(this.shots === 1);
  }

  protected override onTimeout(): void {
    this.golfer.mood = 'sad';
    super.onTimeout();
  }
}

export default defineMiniGame({
  id: 'mini-golf',
  name: { fr: 'Mini-golf', en: 'Mini Golf' },
  category: 'precision',
  instruction: { fr: 'Tire, vise le trou !', en: 'Pull back, sink it!' },
  help: {
    fr: 'Tire vers l’arrière puis lâche pour frapper la balle et la mettre dans le trou.',
    en: 'Pull back and release to shoot the ball into the hole.',
  },
  create: () => new MiniGolfGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.2),
  simulateDuration: (skill, d) => durationFromLimit(skill, levelParams(LEVELS, d).time, 0.3, 0.7),
  testDriver: {
    solve(game, stage, step) {
      const g = game as MiniGolfGame;
      for (let i = 0; i < 1200 && !g.finished; i++) {
        if (g.canShoot) {
          const shot = findShot(g.course, g.ball.x, g.ball.y, g.simStep);
          if (shot) {
            const { dx, dy } = MiniGolfGame.dragFor(shot.vx, shot.vy);
            stage.pointerDown(g.ball.x, g.ball.y);
            stage.pointerMove(g.ball.x + dx, g.ball.y + dy);
            stage.pointerUp(g.ball.x + dx, g.ball.y + dy);
          }
        }
        for (let k = 0; k < 6 && !g.finished; k++) step(1 / 60);
      }
    },
    fail(game, stage, step) {
      const g = game as MiniGolfGame;
      for (let i = 0; i < 1200 && !g.finished; i++) {
        if (g.canShoot) {
          // Weak taps away from the hole.
          const a = Math.atan2(g.course.holeY - g.ball.y, g.course.holeX - g.ball.x);
          const d = MAX_DRAG * 0.15;
          stage.pointerDown(g.ball.x, g.ball.y);
          stage.pointerMove(g.ball.x + Math.cos(a) * d, g.ball.y + Math.sin(a) * d);
          stage.pointerUp(g.ball.x + Math.cos(a) * d, g.ball.y + Math.sin(a) * d);
        }
        step(1 / 60);
      }
    },
  },
});
