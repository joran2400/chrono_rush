import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { AvatarNode, CircleNode, PolyNode, RectNode, TextNode } from '../sdk/Stage';

/**
 * LE MUR / HOLE IN THE WALL - walls rush at the player's hero down a neon
 * corridor (real perspective). Each wall has one hole: tap a lane to stand in
 * front of it, swipe up to jump through a raised hole, swipe down to duck
 * under a low one. One crash = lost. Higher levels: faster walls, closer
 * together, more jump / duck holes, 4 lanes, no arrow hints.
 *
 * Fairness: walls are at least MIN_GAP s apart, more than a jump or a duck
 * lasts, and a lane change takes ~0.1 s, so every wall can be cleared.
 */
const LEVELS = [
  { walls: 4, approach: 1.7, interval: 1.35, lanes: 3, pose: 0, hint: 1 },
  { walls: 5, approach: 1.5, interval: 1.2, lanes: 3, pose: 0.45, hint: 1 },
  { walls: 6, approach: 1.35, interval: 1.05, lanes: 3, pose: 0.6, hint: 0 },
  { walls: 7, approach: 1.2, interval: 0.95, lanes: 4, pose: 0.7, hint: 0 },
  { walls: 8, approach: 1.05, interval: 0.85, lanes: 4, pose: 0.75, hint: 0 },
];

/** Perspective focal distance and spawn depth (world units). */
const F = 420;
export const D0 = 2600;
/** Wall size (world units = screen pixels at the player's plane). */
export const WW = 720;
const WH = 470;
export const AV_R = 50;
/** Half width of the hero for collisions (forgiving). */
export const AV_HALF = 42;
export const STAND_H = 100;
export const DUCK_H = 55;
export const JUMP_T = 0.6;
export const JUMP_H = 200;
export const DUCK_T = 0.55;
export const MIN_GAP = 0.62;
const MOVE_SPEED = 2600;
const SWIPE = 45;

export type HoleKind = 'stand' | 'duck' | 'jump';
/** Vertical extent [lo, hi] of each hole (world units above the floor). */
export const HOLES: Record<HoleKind, [number, number]> = {
  stand: [0, 150],
  duck: [0, 78],
  jump: [110, 400],
};
const WALL_COLORS = [NEON.cyan, NEON.magenta, NEON.purple, NEON.blue, NEON.orange];

interface WallView {
  left: RectNode;
  right: RectNode;
  top: RectNode;
  bottom: RectNode;
  cap: RectNode;
  frame: RectNode;
  arrow: PolyNode | null;
}

export interface Wall {
  /** Game time at which the wall reaches the hero. */
  at: number;
  lane: number;
  kind: HoleKind;
  passed: boolean;
  color: number;
  view: WallView | null;
}

function approach(v: number, target: number, maxStep: number): number {
  return Math.abs(target - v) <= maxStep ? target : v + Math.sign(target - v) * maxStep;
}

export class HoleWallGame extends MiniGame {
  lanes = 3;
  walls: Wall[] = [];
  passed = 0;
  lane = 1;
  /** Hero lateral position (world units, 0 = center). */
  heroX = 0;
  /** Time since the jump / duck started (-1 = not doing it). */
  jumpT = -1;
  duckT = -1;
  centered = true;
  private happyFor = 0;
  horizonY = 0;
  floorY = 0;
  approachTime = 1.5;
  private p = LEVELS[0];
  private gesture: { x: number; y: number; used: boolean } | null = null;
  hero!: AvatarNode;
  private heroShadow!: CircleNode;
  private stripes: RectNode[] = [];
  private counter!: TextNode;

  protected setup(): void {
    this.p = levelParams(LEVELS, this.difficulty);
    this.lanes = this.p.lanes >= 3.5 ? 4 : 3;
    this.approachTime = Math.max(0.8, this.p.approach);
    const { height } = this.stage;
    this.horizonY = Math.round(height * 0.3);
    this.floorY = Math.round(height * 0.84);
    this.lane = Math.floor((this.lanes - 1) / 2);
    this.heroX = this.laneX(this.lane);
    this.generate();
    const last = this.walls[this.walls.length - 1];
    this.timeLimit = last.at + 1;
    this.drawScene();
    this.layout();
    this.stage.onPointerDown((x, y) => this.down(x, y));
    this.stage.onPointerMove((x, y) => this.move(x, y));
    this.stage.onPointerUp((x, y) => this.up(x, y));
  }

  get laneW(): number {
    return WW / this.lanes;
  }

  laneX(i: number): number {
    return (i - (this.lanes - 1) / 2) * this.laneW;
  }

  /** Lane under a screen x (at the hero's plane). */
  laneAt(x: number): number {
    const i = Math.floor((x - (this.stage.cx - WW / 2)) / this.laneW);
    return Math.max(0, Math.min(this.lanes - 1, i));
  }

  private generate(): void {
    const n = Math.max(3, Math.round(this.p.walls));
    let t = this.approachTime + 0.5;
    let prevLane = this.lane;
    for (let k = 0; k < n; k++) {
      let lane = this.rng.int(0, this.lanes - 1);
      // The first wall is never in the starting lane (standing still loses).
      if (k === 0 && lane === prevLane)
        lane = (lane + 1 + this.rng.int(0, this.lanes - 2)) % this.lanes;
      const kind: HoleKind =
        k > 0 && this.rng.chance(this.p.pose) ? (this.rng.chance(0.5) ? 'jump' : 'duck') : 'stand';
      this.walls.push({
        at: t,
        lane,
        kind,
        passed: false,
        color: WALL_COLORS[k % WALL_COLORS.length],
        view: null,
      });
      prevLane = lane;
      t += Math.max(MIN_GAP, this.p.interval * this.rng.range(0.92, 1.12));
    }
  }

  // --- Projection ----------------------------------------------------------------

  private scaleAt(d: number): number {
    return F / (F + Math.max(-F * 0.5, d));
  }

  private sx(x: number, s: number): number {
    return this.stage.cx + x * s;
  }

  private sy(y: number, s: number): number {
    return this.horizonY + (this.floorY - this.horizonY) * s - y * s;
  }

  depthOf(w: Wall): number {
    return ((w.at - this.elapsed) / this.approachTime) * D0;
  }

  // --- Scene -------------------------------------------------------------------

  private drawScene(): void {
    const S = this.stage;
    const { width, height, cx } = S;
    const hy = this.horizonY;
    // Void below the horizon, sky gradient above it.
    S.rect(cx, height / 2, width + 40, height + 40, { fill: mix(NEON.bg, 0x000000, 0.3) }).setDepth(
      0,
    );
    const bands = 7;
    for (let i = 0; i < bands; i++) {
      const y0 = (hy * i) / bands;
      S.rect(cx, y0 + hy / bands / 2, width + 40, hy / bands + 1, {
        fill: mix(
          mix(NEON.purple, NEON.bg, 0.85),
          mix(NEON.magenta, NEON.bg, 0.55),
          i / (bands - 1),
        ),
      }).setDepth(0);
    }
    for (let i = 0; i < 14; i++) {
      const h = (i * 37 + 11) % 29;
      S.circle(30 + ((i * 53) % 660), 120 + ((h * 7) % Math.max(40, hy - 150)), 2 + (h % 3), {
        fill: NEON.white,
        fillAlpha: 0.5,
      }).setDepth(0);
    }
    // Synthwave sun setting behind the corridor (its lower half hidden by the void).
    S.circle(cx, hy, 230, { fill: NEON.magenta, fillAlpha: 0.12 }).setDepth(1);
    S.circle(cx, hy - 10, 120, { fill: mix(NEON.orange, NEON.yellow, 0.4), shine: true }).setDepth(
      1,
    );
    for (const [k, dy] of [-60, -36, -16].entries()) {
      S.rect(cx, hy + dy, 260, 6 + k * 3, { fill: mix(NEON.magenta, NEON.bg, 0.55) }).setDepth(1);
    }
    S.rect(cx, (hy + height) / 2 + 10, width + 40, height - hy + 20, {
      fill: mix(NEON.bg, 0x000000, 0.3),
    }).setDepth(1);
    S.rect(cx, hy, width + 40, 3, { fill: NEON.magenta, fillAlpha: 0.6 }).setDepth(1);

    // Floor (perspective trapezoid), lane lines, speed stripes.
    const sTop = this.scaleAt(D0);
    const sBot = (height + 20 - hy) / (this.floorY - hy);
    const yTop = this.sy(0, sTop);
    const half = WW / 2;
    S.poly(
      cx,
      0,
      [-half * sTop, yTop, half * sTop, yTop, half * sBot, height + 20, -half * sBot, height + 20],
      {
        fill: mix(NEON.blue, NEON.bg, 0.72),
      },
    ).setDepth(2);
    for (let i = 0; i <= this.lanes; i++) {
      const X = -half + i * this.laneW;
      const edge = i === 0 || i === this.lanes;
      const w = edge ? 5 : 3;
      S.poly(
        cx,
        0,
        [
          X * sTop - w * sTop,
          yTop,
          X * sTop + w * sTop,
          yTop,
          X * sBot + w * sBot,
          height + 20,
          X * sBot - w * sBot,
          height + 20,
        ],
        { fill: edge ? NEON.magenta : NEON.cyan, fillAlpha: edge ? 0.8 : 0.45 },
      ).setDepth(3);
    }
    for (let k = 0; k < 6; k++) {
      this.stripes.push(S.rect(cx, 0, 10, 4, { fill: NEON.cyan, fillAlpha: 0.22 }).setDepth(3));
    }
    S.rect(cx, yTop, WW * sTop + 40, 4, { fill: NEON.magenta, fillAlpha: 0.9 }).setDepth(3);

    // The hero.
    this.heroShadow = S.circle(cx, this.floorY, AV_R, { fill: 0x000000, fillAlpha: 0.3 }).setDepth(
      200,
    );
    this.heroShadow.scaleY = 0.25;
    this.hero = S.avatar(cx, this.floorY - AV_R, AV_R).setDepth(201);
    this.hero.setTag('hero');

    // HUD: walls cleared.
    S.rect(cx, 62, 220, 80, { fill: NEON.panel, radius: 40, shadow: 5, shine: true }).setDepth(500);
    S.rect(cx - 60, 62, 46, 40, { fill: NEON.cyan, radius: 6 }).setDepth(501);
    S.rect(cx - 60, 68, 18, 28, { fill: NEON.panel, radius: 4 }).setDepth(502);
    this.counter = S.text(cx + 30, 62, '', { size: 40, color: NEON.white }).setDepth(501);
    this.refresh();
  }

  private refresh(): void {
    this.counter.setText(`${this.passed}/${this.walls.length}`);
  }

  private makeWall(w: Wall): WallView {
    const S = this.stage;
    const fill = mix(w.color, NEON.bg, 0.3);
    const piece = () => S.rect(0, 0, 1, 1, { fill, shadow: 0 });
    const v: WallView = {
      left: piece(),
      right: piece(),
      top: piece(),
      bottom: piece(),
      cap: S.rect(0, 0, 1, 1, { fill: mix(w.color, NEON.white, 0.35) }),
      frame: S.rect(0, 0, 1, 1, {
        fill: NEON.white,
        fillAlpha: 0.06,
        stroke: NEON.white,
        strokeWidth: 5,
        radius: 10,
      }),
      arrow: null,
    };
    if (this.p.hint >= 0.5 && w.kind !== 'stand') {
      const dir = w.kind === 'jump' ? -1 : 1;
      v.arrow = S.poly(
        0,
        0,
        [
          0,
          40 * dir,
          -40,
          -10 * dir,
          -16,
          -10 * dir,
          -16,
          -40 * dir,
          16,
          -40 * dir,
          16,
          -10 * dir,
          40,
          -10 * dir,
        ],
        {
          fill: NEON.yellow,
          fillAlpha: 0.9,
        },
      );
    }
    v.bottom.visible = HOLES[w.kind][0] > 0;
    return v;
  }

  private viewNodes(v: WallView): Array<RectNode | PolyNode> {
    const out: Array<RectNode | PolyNode> = [v.left, v.right, v.top, v.bottom, v.cap, v.frame];
    if (v.arrow) out.push(v.arrow);
    return out;
  }

  private layoutWall(w: Wall, d: number): void {
    const v = w.view!;
    const s = this.scaleAt(d);
    const hx = this.laneX(w.lane);
    const hw = this.laneW * 0.42;
    const [lo, hi] = HOLES[w.kind];
    const half = WW / 2;
    const rect = (n: RectNode, x0: number, x1: number, y0: number, y1: number) => {
      const X0 = this.sx(x0, s);
      const X1 = this.sx(x1, s);
      const Y0 = this.sy(y1, s);
      const Y1 = this.sy(y0, s);
      n.x = (X0 + X1) / 2;
      n.y = (Y0 + Y1) / 2;
      n.setSize(Math.max(0.5, X1 - X0), Math.max(0.5, Y1 - Y0));
    };
    rect(v.left, -half, hx - hw, 0, WH);
    rect(v.right, hx + hw, half, 0, WH);
    rect(v.top, hx - hw, hx + hw, hi, WH);
    if (v.bottom.visible) rect(v.bottom, hx - hw, hx + hw, 0, lo);
    rect(v.cap, -half, half, WH, WH + 18);
    rect(v.frame, hx - hw, hx + hw, lo, hi);
    v.frame.setStyle({ radius: 10 * s, strokeWidth: Math.max(2, 5 * s) });
    if (v.arrow) {
      v.arrow.x = this.sx(hx, s);
      v.arrow.y = this.sy((lo + Math.min(hi, lo + 160)) / 2, s);
      v.arrow.scale = s;
    }
    // Fade in from the horizon.
    const alpha = Math.min(1, (D0 - d) / (D0 * 0.2));
    const depth = 100 - d / 100;
    for (const n of this.viewNodes(v)) {
      n.alpha = Math.max(0, alpha);
      n.setDepth(depth);
    }
    v.cap.setDepth(depth + 0.01);
    v.frame.setDepth(depth + 0.02);
    v.arrow?.setDepth(depth + 0.03);
  }

  private dropWall(w: Wall): void {
    if (!w.view) return;
    for (const n of this.viewNodes(w.view)) n.destroy();
    w.view = null;
  }

  // --- Hero ------------------------------------------------------------------------

  /** Hero vertical extent [lo, hi] right now. */
  heroSpan(): [number, number] {
    if (this.jumpT >= 0 && this.jumpT < JUMP_T) {
      const u = this.jumpT / JUMP_T;
      const y = 4 * JUMP_H * u * (1 - u);
      return [y, y + STAND_H];
    }
    if (this.duckT >= 0 && this.duckT < DUCK_T) return [0, DUCK_H];
    return [0, STAND_H];
  }

  get jumping(): boolean {
    return this.jumpT >= 0 && this.jumpT < JUMP_T;
  }

  get ducking(): boolean {
    return this.duckT >= 0 && this.duckT < DUCK_T;
  }

  private goLane(i: number): void {
    if (i === this.lane) return;
    this.lane = Math.max(0, Math.min(this.lanes - 1, i));
    this.ctx.sfx('tap');
  }

  private jump(): void {
    if (this.jumping) return;
    this.duckT = -1;
    this.jumpT = 0;
    this.ctx.sfx('whoosh');
    this.ctx.haptic('light');
  }

  private duck(): void {
    if (this.jumping || this.ducking) return;
    this.duckT = 0;
    this.ctx.sfx('tap');
    this.ctx.haptic('light');
  }

  private down(x: number, y: number): void {
    if (this.finished) return;
    this.gesture = { x, y, used: false };
  }

  private move(x: number, y: number): void {
    const g = this.gesture;
    if (!g || g.used || this.finished) return;
    const dx = x - g.x;
    const dy = y - g.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE) return;
    g.used = true;
    if (Math.abs(dy) > Math.abs(dx)) {
      if (dy < 0) this.jump();
      else this.duck();
    } else this.goLane(this.lane + Math.sign(dx));
  }

  private up(x: number, y: number): void {
    const g = this.gesture;
    if (!g || this.finished) return;
    this.move(x, y);
    if (!g.used) this.goLane(this.laneAt(g.x));
    this.gesture = null;
  }

  // --- Loop ------------------------------------------------------------------------

  private layout(): void {
    const { cx } = this.stage;
    const [lo] = this.heroSpan();
    const squash = this.ducking ? DUCK_H / STAND_H : 1;
    this.hero.x = cx + this.heroX;
    this.hero.scaleY = squash;
    this.hero.scaleX = this.ducking ? 1.15 : 1;
    this.hero.y = this.floorY - lo - AV_R * squash;
    this.heroShadow.x = this.hero.x;
    this.heroShadow.scaleX = Math.max(0.4, 1 - lo / 400);
    this.heroShadow.alpha = Math.max(0.3, 1 - lo / 300);
    // Speed stripes on the floor.
    const v = D0 / this.approachTime;
    this.stripes.forEach((st, k) => {
      const d = ((((k * D0) / 6 - this.elapsed * v) % D0) + D0) % D0;
      const s = this.scaleAt(d);
      st.x = cx;
      st.y = this.sy(0, s);
      st.setSize(WW * s, Math.max(1, 8 * s));
      st.alpha = Math.min(1, (D0 - d) / (D0 * 0.3));
    });
    for (const w of this.walls) {
      if (w.passed) continue;
      const d = this.depthOf(w);
      if (d > D0) continue;
      if (!w.view) w.view = this.makeWall(w);
      this.layoutWall(w, d);
    }
  }

  private check(w: Wall): void {
    const hx = this.laneX(w.lane);
    const hw = this.laneW * 0.42;
    const [lo, hi] = HOLES[w.kind];
    const [a, b] = this.heroSpan();
    const fitsX = this.heroX - AV_HALF >= hx - hw && this.heroX + AV_HALF <= hx + hw;
    const fitsY = a >= lo && b <= hi;
    if (!fitsX || !fitsY) {
      this.crash(w);
      return;
    }
    w.passed = true;
    this.passed++;
    let clean = true;
    if (w.kind === 'jump') clean = Math.abs(this.jumpT / JUMP_T - 0.5) < 0.2;
    if (w.kind === 'duck') clean = Math.abs(this.duckT / DUCK_T - 0.5) < 0.3;
    if (!clean) this.centered = false;
    this.dropWall(w);
    this.refresh();
    this.ctx.sfx(clean && w.kind !== 'stand' ? 'good' : 'pop');
    this.ctx.haptic('light');
    this.stage.burst(this.hero.x, this.hero.y, w.color, 10, 300);
    this.counter.scale = 1.35;
    this.stage.tween(this.counter, { scale: 1 }, 0.25, 'backOut');
    this.happyFor = 0.35;
    if (this.passed >= this.walls.length) this.win(this.centered);
  }

  private crash(w: Wall): void {
    const v = w.view;
    if (v) {
      for (const n of [v.left, v.right, v.top, v.bottom]) n.setFill(mix(NEON.red, NEON.bg, 0.25));
      this.layoutWall(w, 0);
    }
    this.hero.mood = 'sad';
    this.stage.burst(this.hero.x, this.hero.y, NEON.red, 14, 360);
    this.lose();
  }

  protected override step(dt: number): void {
    if (this.jumpT >= 0) this.jumpT += dt;
    if (this.duckT >= 0) this.duckT += dt;
    if (this.jumpT >= JUMP_T) this.jumpT = -1;
    if (this.duckT >= DUCK_T) this.duckT = -1;
    this.heroX = approach(this.heroX, this.laneX(this.lane), MOVE_SPEED * dt);
    for (const w of this.walls) {
      if (w.passed) continue;
      if (this.elapsed >= w.at) {
        this.check(w);
        if (this.finished) break;
      }
      break;
    }
    if (!this.finished) {
      this.happyFor -= dt;
      const next = this.walls.find((w) => !w.passed);
      const close = !!next && next.at - this.elapsed < 0.3;
      this.hero.mood = close ? 'scared' : this.happyFor > 0 ? 'happy' : 'idle';
    }
    this.layout();
  }

  protected override onTimeout(): void {
    // Every wall is behind: survived.
    this.win(this.centered);
  }
}

export default defineMiniGame({
  id: 'hole-wall',
  name: { fr: 'Le mur', en: 'Hole in the wall' },
  category: 'dodge',
  instruction: { fr: 'Passe par le trou !', en: 'Fit through the hole!' },
  help: {
    fr: 'Touche une voie pour t’y placer, glisse vers le haut pour sauter, vers le bas pour te baisser.',
    en: 'Tap a lane to move there, swipe up to jump, swipe down to duck.',
  },
  create: () => new HoleWallGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.1),
  simulateDuration: (skill, d) => {
    const p = levelParams(LEVELS, d);
    const full = p.approach + 0.5 + (p.walls - 1) * p.interval;
    return full * (0.7 + 0.3 * skill);
  },
  testDriver: {
    solve(game, stage, step) {
      const g = game as HoleWallGame;
      for (let i = 0; i < 2000 && !g.finished; i++) {
        const w = g.walls.find((x) => !x.passed);
        if (w) {
          const tta = w.at - g.elapsed;
          if (g.lane !== w.lane) {
            const x = stage.cx + g.laneX(w.lane);
            stage.pointerDown(x, g.floorY - 60);
            stage.pointerUp(x, g.floorY - 60);
          } else if (w.kind === 'jump' && !g.jumping && tta <= JUMP_T / 2 + 1 / 120) {
            stage.pointerDown(stage.cx, stage.height * 0.6);
            stage.pointerMove(stage.cx, stage.height * 0.6 - 80);
            stage.pointerUp(stage.cx, stage.height * 0.6 - 80);
          } else if (w.kind === 'duck' && !g.ducking && tta <= DUCK_T / 2 + 1 / 120) {
            stage.pointerDown(stage.cx, stage.height * 0.5);
            stage.pointerMove(stage.cx, stage.height * 0.5 + 80);
            stage.pointerUp(stage.cx, stage.height * 0.5 + 80);
          }
        }
        step(1 / 60);
      }
    },
  },
});
