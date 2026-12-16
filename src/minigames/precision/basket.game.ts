import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { AvatarNode, CircleNode, PolyNode, RectNode, StageNode, TextNode } from '../sdk/Stage';

/**
 * BASKET - drag back anywhere and release to throw the ball in an arc. The
 * ball bounces on the rim, the backboard and the floor (real little physics,
 * fixed sub-steps). Sink N baskets before time runs out. Higher levels: a
 * narrower rim, no aim guide, and a hoop that drifts around. A make moves the
 * shooter to a new spot; a miss keeps the spot so the player can correct.
 * Swishes only (no rim, no board, no miss) = perfect.
 */
const LEVELS = [
  // Two baskets up to the middle row (rounding keeps 2 until ~0.6), then 3.
  { baskets: 2, time: 10.5, gap: 124, guide: 9, ampX: 0, ampY: 0, speed: 0 },
  { baskets: 2, time: 10.5, gap: 116, guide: 6, ampX: 0, ampY: 55, speed: 1.2 },
  { baskets: 2, time: 10, gap: 110, guide: 3, ampX: 45, ampY: 65, speed: 1.4 },
  { baskets: 3, time: 12.5, gap: 104, guide: 0, ampX: 65, ampY: 80, speed: 1.6 },
  { baskets: 3, time: 12, gap: 98, guide: 0, ampX: 80, ampY: 90, speed: 1.8 },
];

export const GRAVITY = 1700;
export const BALL_R = 28;
export const RIM_R = 7;
/** Launch speed per unit of pull. */
export const POWER = 5.6;
export const MAX_PULL = 250;
export const MIN_PULL = 30;
/** Fixed physics sub-step (s): the flight is exactly reproducible. */
export const SUB = 1 / 240;
const RIM_REST = 0.55;
const BOARD_REST = 0.6;
const FLOOR_REST = 0.5;
/** Backboard: offset from the back rim, height above / below the rim. */
const BOARD_DX = RIM_R + 12;
const BOARD_UP = 140;
const BOARD_DOWN = 24;
const NET_H = 70;
const MAX_FLIGHT = 3.2;
const RELOAD = 0.3;

export interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Touched the rim or the board. */
  touched: boolean;
  scored: boolean;
  floor: number;
  /** Has been above the rim plane right over the hoop (entering from the top). */
  near?: boolean;
}

export interface Hoop {
  /** Rim center. */
  x: number;
  y: number;
  /** Inner distance between the two rim points' centers. */
  gap: number;
}

/** Pushes the ball out of a capsule segment and bounces it. True on contact. */
function collide(
  b: Ball,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  rad: number,
  rest: number,
): boolean {
  const abx = bx - ax;
  const aby = by - ay;
  const l2 = abx * abx + aby * aby;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((b.x - ax) * abx + (b.y - ay) * aby) / l2)) : 0;
  const px = ax + abx * t;
  const py = ay + aby * t;
  const dx = b.x - px;
  const dy = b.y - py;
  const d = Math.hypot(dx, dy);
  const min = BALL_R + rad;
  if (d >= min || d === 0) return false;
  const nx = dx / d;
  const ny = dy / d;
  b.x = px + nx * min;
  b.y = py + ny * min;
  const vn = b.vx * nx + b.vy * ny;
  if (vn < 0) {
    b.vx -= (1 + rest) * vn * nx;
    b.vy -= (1 + rest) * vn * ny;
    b.vx *= 0.94;
    b.vy *= 0.94;
  }
  return true;
}

/**
 * One physics sub-step (pure: used by the game and by the shot predictor).
 * Returns 'score' when the ball drops through the hoop during this step.
 */
export function physStep(b: Ball, h: Hoop, groundY: number, dt: number): 'score' | 'floor' | null {
  const prevY = b.y;
  b.vy += GRAVITY * dt;
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  let ev: 'score' | 'floor' | null = null;
  const fx = h.x - h.gap / 2;
  const bx = h.x + h.gap / 2;
  // Above the rim over the hoop (rim points included: a ball bouncing on the
  // front rim then dropping in still counts).
  if (b.y < h.y && b.x > fx - BALL_R - RIM_R && b.x < bx + BALL_R) b.near = true;
  // Score: center inside the rim, below its plane (crossed this step, or pushed
  // in by a rim bounce after crossing just outside), moving down.
  const inside = b.x > fx && b.x < bx;
  const crossed = prevY < h.y && b.y >= h.y;
  const dropped = b.near === true && b.y >= h.y && b.y <= h.y + NET_H * 0.7;
  if (!b.scored && b.vy > 0 && inside && (crossed || dropped)) {
    b.scored = true;
    ev = 'score';
  }
  const boardX = bx + BOARD_DX;
  let hit = collide(b, fx, h.y, fx, h.y, RIM_R, RIM_REST);
  hit = collide(b, bx, h.y, bx, h.y, RIM_R, RIM_REST) || hit;
  hit = collide(b, boardX, h.y - BOARD_UP, boardX, h.y + BOARD_DOWN, 7, BOARD_REST) || hit;
  if (hit && !b.scored) b.touched = true;
  if (b.y + BALL_R >= groundY) {
    b.y = groundY - BALL_R;
    if (b.vy > 0) b.vy = -b.vy * FLOOR_REST;
    b.vx *= 0.8;
    b.floor++;
    if (!ev) ev = 'floor';
  }
  return ev;
}

interface Flight {
  ball: Ball;
  t0: number;
  /** Physics time simulated so far. */
  simT: number;
  over: boolean;
}

interface Part {
  node: StageNode;
  ox: number;
  oy: number;
}

export class BasketGame extends MiniGame {
  needed = 2;
  made = 0;
  shots = 0;
  swishes = 0;
  groundY = 0;
  /** Launch point (above the shooter's head). */
  lx = 0;
  ly = 0;
  baseX = 0;
  baseY = 0;
  gap = 120;
  ready = true;
  flight: Flight | null = null;
  private p = LEVELS[0];
  private ph1 = 0;
  private ph2 = 0;
  private reloadIn = 0;
  private aim: { sx: number; sy: number; px: number; py: number } | null = null;
  private ballNode!: CircleNode;
  private seams: RectNode[] = [];
  private ballShadow!: CircleNode;
  private dots: CircleNode[] = [];
  private knob!: CircleNode;
  private anchor!: CircleNode;
  private hoopParts: Part[] = [];
  private pole!: RectNode;
  private net!: PolyNode;
  private netLines: RectNode[] = [];
  private counter!: TextNode;
  private board!: TextNode;
  private icons: CircleNode[] = [];
  /** The player's hero, the shooter. */
  shooter!: AvatarNode;
  private reactFor = 0;
  private reaction: 'happy' | 'sad' = 'happy';

  protected setup(): void {
    this.p = levelParams(LEVELS, this.difficulty);
    this.timeLimit = this.p.time;
    this.needed = Math.round(this.p.baskets);
    this.gap = this.p.gap;
    const { height } = this.stage;
    this.groundY = Math.round(height * 0.86);
    this.baseY = this.groundY - 440;
    const maxX = 690 - this.gap / 2 - BOARD_DX - 16 - this.p.ampX;
    this.baseX = this.rng.range(Math.min(maxX, 470), maxX);
    this.ph1 = this.rng.range(0, Math.PI * 2);
    this.ph2 = this.rng.range(0, Math.PI * 2);
    this.drawScene();
    this.placeShooter(true);
    this.layoutHoop();
    this.stage.onPointerDown((x, y) => this.down(x, y));
    this.stage.onPointerMove((x, y) => this.move(x, y));
    this.stage.onPointerUp((x, y) => {
      this.move(x, y);
      this.release();
    });
  }

  /** Hoop at game time t. */
  hoopAt(t: number): Hoop {
    return {
      x: this.baseX + this.p.ampX * Math.sin(this.p.speed * t + this.ph1),
      y: this.baseY + this.p.ampY * Math.sin(this.p.speed * 0.83 * t + this.ph2),
      gap: this.gap,
    };
  }

  // --- Scene -------------------------------------------------------------------

  private drawScene(): void {
    const S = this.stage;
    const { width, height, cx } = S;
    const g = this.groundY;
    // Gym wall, soft spotlights, padded base.
    S.rect(cx, g / 2, width + 40, g + 20, { fill: mix(NEON.purple, NEON.bg, 0.8) }).setDepth(0);
    S.rect(cx, g * 0.3, width + 40, g * 0.6, { fill: mix(NEON.purple, NEON.bg, 0.86) }).setDepth(0);
    for (const x of [130, 360, 590]) {
      S.circle(x, 0, 150, { fill: NEON.white, fillAlpha: 0.04 }).setDepth(1);
      S.circle(x, 0, 60, { fill: NEON.white, fillAlpha: 0.1 }).setDepth(1);
    }
    // Pennants strung across the gym and a faint center logo.
    const py = 150;
    S.rect(cx, py - 8, width + 40, 3, { fill: NEON.dim, fillAlpha: 0.5 }).setDepth(1);
    for (let i = 0; i < 12; i++) {
      S.poly(30 + i * 60, py, [-22, -10, 22, -10, 0, 30], {
        fill: [NEON.magenta, NEON.yellow, NEON.cyan, NEON.green][i % 4],
        fillAlpha: 0.75,
      }).setDepth(1);
    }
    S.circle(cx - 60, g - 690, 110, {
      fill: NEON.white,
      fillAlpha: 0,
      stroke: NEON.white,
      strokeWidth: 6,
      strokeAlpha: 0.06,
    }).setDepth(1);
    // Wall stripes and a scoreboard showing the baskets.
    S.rect(cx, g - 300, width + 40, 26, { fill: NEON.magenta, fillAlpha: 0.22 }).setDepth(1);
    S.rect(cx, g - 274, width + 40, 8, { fill: NEON.cyan, fillAlpha: 0.2 }).setDepth(1);
    const sbY = g - 470;
    S.rect(220, sbY, 200, 118, {
      fill: NEON.bg,
      radius: 16,
      shadow: 6,
      stroke: NEON.panelLight,
      strokeWidth: 5,
    }).setDepth(2);
    S.rect(220, sbY - 92, 6, 70, { fill: NEON.panelLight }).setDepth(1);
    S.text(220, sbY - 34, 'HOME', { size: 20, color: NEON.dim }).setDepth(3);
    this.board = S.text(220, sbY + 18, '00', { size: 54, color: NEON.red }).setDepth(3);
    for (let i = 0; i < 6; i++) {
      S.rect(60 + i * 120, g - 80, 110, 70, {
        fill: mix(NEON.blue, NEON.bg, 0.55),
        radius: 12,
        shine: true,
      }).setDepth(2);
    }
    // Wooden floor with planks and a court line.
    S.rect(cx, (g + height + 20) / 2, width + 40, height - g + 20, {
      fill: mix(NEON.orange, NEON.bg, 0.42),
    }).setDepth(3);
    for (let i = 0; i < 4; i++) {
      const y = g + 12 + i * ((height - g) / 4);
      S.rect(cx, y, width + 40, 3, { fill: NEON.bg, fillAlpha: 0.18 }).setDepth(3);
    }
    S.rect(cx, g + 3, width + 40, 6, { fill: mix(NEON.orange, NEON.white, 0.35) }).setDepth(3);
    S.rect(cx + 40, g + 30, 8, 40, { fill: NEON.white, fillAlpha: 0.7 }).setDepth(3);

    // Hoop: pole, backboard, net, rim (moved together every frame).
    this.pole = S.rect(0, 0, 18, 10, {
      fill: mix(NEON.dim, NEON.bg, 0.4),
      radius: 6,
      shadow: 4,
    }).setDepth(9);
    const part = (node: StageNode, ox: number, oy: number) => this.hoopParts.push({ node, ox, oy });
    const bx = this.gap / 2 + BOARD_DX;
    part(
      S.rect(0, 0, 40, 14, { fill: mix(NEON.dim, NEON.bg, 0.4), radius: 4 }).setDepth(9),
      bx + 24,
      BOARD_DOWN - 30,
    );
    part(
      S.rect(0, 0, 14, BOARD_UP + BOARD_DOWN, {
        fill: NEON.white,
        fillAlpha: 0.92,
        radius: 5,
        shadow: 5,
        shine: true,
      }).setDepth(10),
      bx,
      (BOARD_DOWN - BOARD_UP) / 2,
    );
    part(S.rect(0, 0, 6, 54, { fill: NEON.red, radius: 3 }).setDepth(11), bx - 4, -BOARD_UP * 0.35);
    // Net: outline + criss-cross strands, hanging under the rim.
    const top = this.gap / 2 + 2;
    const bot = this.gap * 0.3;
    this.net = S.poly(0, 0, [-top, 0, top, 0, bot, NET_H, -bot, NET_H], {
      fill: NEON.white,
      fillAlpha: 0.08,
      stroke: NEON.white,
      strokeWidth: 3,
      strokeAlpha: 0.75,
    }).setDepth(12);
    part(this.net, 0, 0);
    for (const k of [-1, 1]) {
      for (const f of [0.35, 0.75]) {
        const x0 = -top + 2 * top * (k < 0 ? f : 1 - f);
        const x1 = -bot + 2 * bot * (k < 0 ? 1 - f : f);
        const len = Math.hypot(x1 - x0, NET_H);
        const r = S.rect(0, 0, 3, len, { fill: NEON.white, fillAlpha: 0.6 }).setDepth(12);
        r.rotation = -Math.atan2(x1 - x0, NET_H);
        this.netLines.push(r);
        part(r, (x0 + x1) / 2, NET_H / 2);
      }
    }
    // Rim bar and the two collision points (front drawn above the ball).
    part(
      S.rect(0, 0, this.gap + RIM_R * 2, 8, { fill: NEON.orange, radius: 4 }).setDepth(13),
      0,
      0,
    );
    part(S.circle(0, 0, RIM_R, { fill: NEON.orange }).setDepth(13), this.gap / 2, 0);
    part(
      S.circle(0, 0, RIM_R + 1, { fill: mix(NEON.orange, NEON.white, 0.2), shine: true }).setDepth(
        60,
      ),
      -this.gap / 2,
      0,
    );
    part(
      S.rect(0, 0, this.gap * 0.5, 7, { fill: NEON.orange, radius: 3, shadow: 3 }).setDepth(60),
      -this.gap * 0.25,
      2,
    );

    // Shooter and ball.
    this.shooter = S.avatar(0, g - 52, 52).setDepth(30);
    this.shooter.setTag('shooter');
    this.ballShadow = S.circle(0, g + 2, BALL_R, { fill: 0x000000, fillAlpha: 0.25 }).setDepth(29);
    this.ballShadow.scaleY = 0.25;
    this.ballNode = S.circle(0, 0, BALL_R, {
      fill: NEON.orange,
      shine: true,
      shadow: 4,
      stroke: mix(NEON.orange, NEON.bg, 0.5),
      strokeWidth: 3,
    }).setDepth(40);
    this.ballNode.setTag('ball');
    const seam = { fill: mix(NEON.orange, NEON.bg, 0.6) };
    this.seams.push(
      S.rect(0, 0, BALL_R * 2 - 4, 3, seam).setDepth(41),
      S.rect(0, 0, 3, BALL_R * 2 - 4, seam).setDepth(41),
    );

    // Aim guide, drag anchor and knob.
    for (let i = 0; i < Math.round(this.p.guide); i++) {
      const d = S.circle(0, 0, 8 - i * 0.4, { fill: NEON.white, fillAlpha: 0.8 - i * 0.06 });
      d.setDepth(50);
      d.visible = false;
      this.dots.push(d);
    }
    this.anchor = S.circle(0, 0, 34, {
      fill: NEON.white,
      fillAlpha: 0.08,
      stroke: NEON.white,
      strokeWidth: 4,
      strokeAlpha: 0.35,
    }).setDepth(70);
    this.knob = S.circle(0, 0, 22, { fill: NEON.cyan, fillAlpha: 0.7, shine: true }).setDepth(71);
    this.anchor.visible = this.knob.visible = false;

    // HUD.
    const pw = this.needed * 44 + 150;
    const hx = 30 + pw / 2;
    S.rect(hx, 62, pw, 80, { fill: NEON.panel, radius: 40, shadow: 5, shine: true }).setDepth(500);
    for (let i = 0; i < this.needed; i++) {
      this.icons.push(
        S.circle(hx - pw / 2 + 46 + i * 44, 62, 16, {
          fill: NEON.panelLight,
          stroke: NEON.orange,
          strokeWidth: 3,
        }).setDepth(501),
      );
    }
    this.counter = S.text(hx + pw / 2 - 56, 62, '', { size: 38, color: NEON.white }).setDepth(501);
    this.refresh();
  }

  private refresh(): void {
    this.counter.setText(`${this.made}/${this.needed}`);
    this.board.setText(String(this.made * 2).padStart(2, '0'));
    this.icons.forEach((ic, i) => {
      if (i < this.made) ic.setStyle({ fill: NEON.orange, stroke: NEON.white });
    });
  }

  private placeShooter(first: boolean): void {
    const x = this.rng.range(100, 230);
    this.lx = x + 30;
    this.ly = this.groundY - 165;
    if (first) this.shooter.x = x;
    else this.stage.tween(this.shooter, { x }, 0.25, 'quadOut');
    this.holdBall();
  }

  private holdBall(): void {
    const b = this.ballNode;
    b.x = this.lx;
    b.y = this.ly;
    b.alpha = 1;
    this.ballShadow.alpha = 1;
    this.ballShadow.x = this.lx;
    this.ballShadow.scaleX = 0.6;
    this.layoutSeams();
  }

  private layoutSeams(): void {
    const b = this.ballNode;
    for (const s of this.seams) {
      s.x = b.x;
      s.y = b.y;
      s.alpha = b.alpha;
      s.rotation = b.rotation;
    }
  }

  private layoutHoop(): void {
    const h = this.hoopAt(this.elapsed);
    for (const part of this.hoopParts) {
      part.node.x = h.x + part.ox;
      part.node.y = h.y + part.oy;
    }
    const px = h.x + h.gap / 2 + BOARD_DX + 44;
    const top = h.y + BOARD_DOWN - 30;
    this.pole.x = px;
    this.pole.setSize(18, this.groundY - top);
    this.pole.y = (top + this.groundY) / 2;
  }

  // --- Aiming ------------------------------------------------------------------

  pull(): { x: number; y: number } {
    if (!this.aim) return { x: 0, y: 0 };
    let x = this.aim.sx - this.aim.px;
    let y = this.aim.sy - this.aim.py;
    const len = Math.hypot(x, y);
    if (len > MAX_PULL) {
      x *= MAX_PULL / len;
      y *= MAX_PULL / len;
    }
    return { x, y };
  }

  private down(x: number, y: number): void {
    if (this.finished) return;
    this.aim = { sx: x, sy: y, px: x, py: y };
    this.anchor.x = x;
    this.anchor.y = y;
    this.anchor.visible = true;
    this.anchor.scale = 0.5;
    this.stage.tween(this.anchor, { scale: 1 }, 0.2, 'backOut');
    this.move(x, y);
  }

  private move(x: number, y: number): void {
    if (!this.aim || this.finished) return;
    this.aim.px = x;
    this.aim.py = y;
    const p = this.pull();
    this.knob.visible = true;
    this.knob.x = this.aim.sx - p.x;
    this.knob.y = this.aim.sy - p.y;
    this.drawAim();
  }

  private drawAim(): void {
    const p = this.pull();
    const show = !!this.aim && this.ready && Math.hypot(p.x, p.y) >= MIN_PULL;
    if (this.ready && !this.flight) {
      // The ball is pulled back a little in the shooter's hands.
      const k = this.aim ? 0.1 : 0;
      this.ballNode.x = this.lx - p.x * k;
      this.ballNode.y = this.ly - p.y * k;
      this.layoutSeams();
    }
    this.dots.forEach((d, i) => {
      d.visible = show;
      if (!show) return;
      const t = (i + 1) * 0.07;
      d.x = this.lx + p.x * POWER * t;
      d.y = this.ly + p.y * POWER * t + 0.5 * GRAVITY * t * t;
    });
  }

  private release(): void {
    if (!this.aim || this.finished) return;
    const p = this.pull();
    this.aim = null;
    this.anchor.visible = this.knob.visible = false;
    for (const d of this.dots) d.visible = false;
    if (Math.hypot(p.x, p.y) >= MIN_PULL && this.ready) this.shoot(p.x * POWER, p.y * POWER);
    else this.drawAim();
  }

  // --- Flight ------------------------------------------------------------------

  /** Outcome of a throw released now with velocity (vx, vy), using the real physics. */
  predict(vx: number, vy: number): 'swish' | 'score' | 'miss' {
    const b: Ball = { x: this.lx, y: this.ly, vx, vy, touched: false, scored: false, floor: 0 };
    const t0 = this.elapsed;
    let simT = 0;
    while (simT < MAX_FLIGHT) {
      const ev = physStep(b, this.hoopAt(t0 + simT), this.groundY, SUB);
      simT += SUB;
      if (ev === 'score') return b.touched ? 'score' : 'swish';
      if (ev === 'floor' || b.x > this.stage.width + 80 || b.x < -80) return 'miss';
    }
    return 'miss';
  }

  private shoot(vx: number, vy: number): void {
    this.ready = false;
    this.shots++;
    this.ctx.sfx('whoosh');
    this.ctx.haptic('light');
    this.flight = {
      ball: { x: this.lx, y: this.ly, vx, vy, touched: false, scored: false, floor: 0 },
      t0: this.elapsed,
      simT: 0,
      over: false,
    };
    this.shooter.scaleY = 0.85;
    this.stage.tween(this.shooter, { scaleY: 1 }, 0.3, 'backOut');
  }

  private scored(f: Flight): void {
    const S = this.stage;
    this.made++;
    const swish = !f.ball.touched;
    if (swish) this.swishes++;
    this.react('happy');
    this.ctx.sfx(swish ? 'good' : 'pop');
    this.ctx.haptic(swish ? 'medium' : 'light');
    const h = this.hoopAt(this.elapsed);
    S.burst(h.x, h.y + 30, swish ? NEON.yellow : NEON.orange, swish ? 14 : 9, 300);
    this.net.scaleY = 1.35;
    S.tween(this.net, { scaleY: 1 }, 0.4, 'backOut');
    for (const l of this.netLines) {
      l.alpha = 0.3;
      S.tween(l, { alpha: 1 }, 0.4, 'quadOut');
    }
    const label = S.text(h.x - 60, h.y - 70, swish ? 'SWISH!' : '+1', {
      size: swish ? 50 : 44,
      color: swish ? NEON.yellow : NEON.white,
    }).setDepth(600);
    label.x = Math.max(110, Math.min(S.width - 110, label.x));
    label.scale = 0.4;
    S.tween(label, { scale: 1, y: h.y - 120 }, 0.3, 'backOut');
    S.tween(label, { alpha: 0 }, 0.25, 'quadIn', () => label.destroy(), 0.45);
    this.refresh();
    const ic = this.icons[this.made - 1];
    if (ic) {
      ic.scale = 1.5;
      S.tween(ic, { scale: 1 }, 0.3, 'backOut');
    }
    if (this.made >= this.needed) {
      this.win(this.swishes === this.made && this.shots === this.made);
    }
  }

  private endFlight(f: Flight): void {
    f.over = true;
    const made = f.ball.scored;
    if (!made) {
      this.react('sad');
      this.ctx.sfx('bad');
    }
    this.stage.tween(this.ballNode, { alpha: 0 }, 0.2, 'quadOut', () => {
      if (this.finished) return;
      this.flight = null;
      if (made) this.placeShooter(false);
      else this.holdBall();
      this.reloadIn = RELOAD;
      this.ballNode.alpha = 0;
      this.stage.tween(this.ballNode, { alpha: 1 }, 0.2, 'quadOut');
    });
  }

  private react(mood: 'happy' | 'sad'): void {
    this.reaction = mood;
    this.reactFor = 0.7;
    this.shooter.mood = mood;
  }

  protected override step(dt: number): void {
    this.reactFor -= dt;
    this.shooter.mood =
      this.reactFor > 0 ? this.reaction : this.timeLeftRatio < 0.25 ? 'scared' : 'idle';
    this.layoutHoop();
    if (!this.ready && !this.flight) {
      this.reloadIn -= dt;
      if (this.reloadIn <= 0) {
        this.ready = true;
        this.drawAim();
      }
    }
    const f = this.flight;
    if (f && !f.over) {
      const b = f.ball;
      while (f.simT + SUB <= this.elapsed - f.t0 + 1e-9 && !f.over) {
        const prevFloor = b.floor;
        const ev = physStep(b, this.hoopAt(f.t0 + f.simT), this.groundY, SUB);
        f.simT += SUB;
        if (ev === 'score') {
          this.scored(f);
          if (this.finished) break;
        }
        if (b.floor > prevFloor && Math.abs(b.vy) > 200) {
          this.ctx.sfx('tick');
        }
        const gone = b.x > this.stage.width + 80 || b.x < -80;
        if (gone || f.simT >= MAX_FLIGHT || (b.floor > 0 && !b.scored) || b.floor > 1) {
          this.endFlight(f);
        }
      }
      const n = this.ballNode;
      n.x = Math.max(-60, Math.min(this.stage.width + 60, b.x));
      n.y = b.y;
      n.rotation += dt * b.vx * 0.012;
      this.ballShadow.x = n.x;
      const air = Math.max(0, this.groundY - BALL_R - b.y);
      this.ballShadow.scaleX = Math.max(0.3, 1 - air / 600);
      // Behind the front rim while dropping through the hoop.
      n.setDepth(b.scored ? 14 : 40);
      this.layoutSeams();
      for (const s of this.seams) s.setDepth(n.depth + 0.5);
    }
  }

  protected override onTimeout(): void {
    this.shooter.mood = 'sad';
    super.onTimeout();
  }
}

/** Driver helper: the most comfortable throw that the real physics predicts as a make. */
export function solveThrow(g: BasketGame): { x: number; y: number } | null {
  let best: { x: number; y: number } | null = null;
  let bestScore = Infinity;
  for (let tau = 0.55; tau <= 1.5; tau += 0.025) {
    const h = g.hoopAt(g.elapsed + tau);
    for (const dy of [-4, 2, 8]) {
      const vx = (h.x - g.lx) / tau;
      const vy = (h.y + dy - g.ly - 0.5 * GRAVITY * tau * tau) / tau;
      // Must be coming down at the hoop.
      if (vy + GRAVITY * tau < 250) continue;
      const px = vx / POWER;
      const py = vy / POWER;
      const len = Math.hypot(px, py);
      if (len > MAX_PULL - 2 || len < MIN_PULL + 4) continue;
      const out = g.predict(px * POWER, py * POWER);
      if (out === 'miss') continue;
      const score = (out === 'swish' ? 0 : 1000) + Math.abs(len - 190);
      if (score < bestScore) {
        bestScore = score;
        best = { x: px, y: py };
      }
    }
  }
  return best;
}

export default defineMiniGame({
  id: 'basket',
  name: { fr: 'Panier', en: 'Basket' },
  category: 'precision',
  instruction: { fr: 'Tire en arrière, marque !', en: 'Pull back, sink the shot!' },
  help: {
    fr: 'Tire vers l’arrière puis relâche pour lancer le ballon en cloche dans le panier.',
    en: 'Drag back and release to lob the ball into the hoop. Watch it move!',
  },
  create: () => new BasketGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.2),
  simulateDuration: (skill, d) => levelParams(LEVELS, d).time * (0.85 - 0.3 * skill),
  testDriver: {
    solve(game, stage, step) {
      const g = game as BasketGame;
      for (let i = 0; i < 3000 && !g.finished; i++) {
        if (g.ready && !g.flight) {
          const p = solveThrow(g);
          if (p) {
            const sx = stage.cx;
            const sy = stage.height * 0.5;
            stage.pointerDown(sx, sy);
            stage.pointerMove(sx - p.x, sy - p.y);
            stage.pointerUp(sx - p.x, sy - p.y);
          }
        }
        step(1 / 60);
      }
    },
    fail(game, stage, step) {
      const g = game as BasketGame;
      // Throw flat and short, into the floor.
      for (let i = 0; i < 3000 && !g.finished; i++) {
        if (g.ready && !g.flight) {
          stage.pointerDown(300, 500);
          stage.pointerMove(260, 470);
          stage.pointerUp(260, 470);
        }
        step(1 / 60);
      }
    },
  },
});
