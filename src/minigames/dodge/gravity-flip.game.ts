import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { PolyNode, RectNode, StageNode } from '../sdk/Stage';

/**
 * GRAVITE / GRAVITY FLIP - a cube races through a tunnel on its own. Tap to
 * flip gravity: the cube falls to the ceiling (or back to the floor). Spikes
 * line both sides and saw blades spin in the middle: flip at the right time,
 * never mid-saw. No jump here: you choose WHICH side you live on.
 *
 * Fairness: the course is built around a planned sequence of flips (simulated
 * frame by frame with the real physics). Spikes are cut wherever the planned
 * run would touch them and saws are only kept if the planned run clears them,
 * so the planned run (what the test driver plays) always survives. Every flip
 * has a timing window of `window` seconds or more.
 */
const LEVELS = [
  {
    duration: 6,
    speed: 520,
    holdMin: 0.42,
    holdMax: 0.85,
    window: 0.3,
    saw: 0.2,
    free: 0.35,
    ramp: 0.25,
  },
  {
    duration: 6.5,
    speed: 570,
    holdMin: 0.38,
    holdMax: 0.78,
    window: 0.27,
    saw: 0.32,
    free: 0.28,
    ramp: 0.27,
  },
  {
    duration: 7,
    speed: 620,
    holdMin: 0.33,
    holdMax: 0.7,
    window: 0.24,
    saw: 0.42,
    free: 0.22,
    ramp: 0.3,
  },
  {
    duration: 7.5,
    speed: 670,
    holdMin: 0.28,
    holdMax: 0.6,
    window: 0.2,
    saw: 0.52,
    free: 0.16,
    ramp: 0.32,
  },
  {
    duration: 8,
    speed: 720,
    holdMin: 0.24,
    holdMax: 0.52,
    window: 0.17,
    saw: 0.62,
    free: 0.1,
    ramp: 0.35,
  },
];

const CUBE = 46;
/** Half size of the cube's hitbox (a bit smaller than the drawing). */
const HALF = 18;
const CUBE_X = 170;
/** Time to fall from one side to the other. */
const TRANSIT = 0.28;
const SPIKE_H = 36;
/** Height of the spikes' hitbox (their tips are forgiving). */
const SPIKE_HIT = 24;
const SAW_R = 34;
const SAW_HIT = 27;
/** Spatial safety margin kept around the planned run. */
const PAD = 7;
const DT = 1 / 60;

export interface Strip {
  side: 0 | 1;
  x1: number;
  x2: number;
  node: PolyNode | null;
}

export interface Saw {
  x: number;
  y: number;
  node: PolyNode | null;
  hub: StageNode | null;
}

interface Body {
  y: number;
  vy: number;
  /** +1: gravity pulls to the floor, -1: to the ceiling. */
  g: 1 | -1;
}

export class GravityFlipGame extends MiniGame {
  /** Planned flip times (the driver plays exactly these). */
  plan: number[] = [];
  strips: Strip[] = [];
  saws: Saw[] = [];
  body: Body = { y: 0, vy: 0, g: 1 };
  floorY = 0;
  ceilY = 0;
  private p = LEVELS[0];
  private gravity = 4000;
  private cube!: RectNode;
  private eye!: RectNode;
  private trail: RectNode[] = [];
  private hist: number[] = [];
  private studs: RectNode[] = [];
  private wasLanded = true;

  protected setup(): void {
    const s = this.stage;
    this.p = levelParams(LEVELS, this.difficulty);
    this.timeLimit = this.p.duration;
    const inner = Math.min(400, s.height * 0.36);
    this.ceilY = s.cy - inner / 2;
    this.floorY = s.cy + inner / 2;
    this.gravity = (2 * (inner - CUBE)) / (TRANSIT * TRANSIT);
    this.body = { y: this.rest(1), vy: 0, g: 1 };

    this.buildCourse();
    this.drawTunnel();

    for (let i = 0; i < 4; i++) {
      const t = s.rect(CUBE_X, this.body.y, CUBE * (0.8 - i * 0.14), CUBE * (0.8 - i * 0.14), {
        fill: NEON.green,
        fillAlpha: 0.3 - i * 0.06,
        radius: 8,
      });
      t.setDepth(39);
      this.trail.push(t);
    }
    this.cube = s.rect(CUBE_X, this.body.y, CUBE, CUBE, {
      fill: NEON.green,
      radius: 11,
      shadow: 6,
      shine: true,
    });
    this.cube.setDepth(40).setTag('cube');
    this.eye = s.rect(CUBE_X + 8, this.body.y - 6, 12, 12, {
      fill: mix(NEON.white, NEON.green, 0.15),
      radius: 3,
    });
    this.eye.setDepth(41);
    this.cube.scale = 0;
    s.tween(this.cube, { scale: 1 }, 0.3, 'backOut');

    s.onPointerDown(() => this.flip());
  }

  /** Resting y of the cube's centre on the floor (g = 1) or the ceiling. */
  private rest(g: 1 | -1): number {
    return g === 1 ? this.floorY - CUBE / 2 : this.ceilY + CUBE / 2;
  }

  /** World distance travelled at time t (speed ramps up). */
  worldX(t: number): number {
    const T = this.timeLimit;
    const v = this.p.speed;
    const tt = Math.min(t, T);
    return (
      v * (tt + (this.p.ramp * tt * tt) / (2 * T)) + (t > T ? v * (1 + this.p.ramp) * (t - T) : 0)
    );
  }

  private physics(b: Body, dt: number): void {
    b.vy += b.g * this.gravity * dt;
    b.y += b.vy * dt;
    const lo = this.rest(-1);
    const hi = this.rest(1);
    if (b.y >= hi) {
      b.y = hi;
      b.vy = Math.min(0, b.vy);
    } else if (b.y <= lo) {
      b.y = lo;
      b.vy = Math.max(0, b.vy);
    }
  }

  private buildCourse(): void {
    const T = this.timeLimit;
    // 1. Planned flips.
    let f = this.rng.range(0.85, 1.05);
    while (f < T + 0.5) {
      this.plan.push(f);
      const sf = 1 + this.p.ramp * Math.min(1, f / T);
      f += TRANSIT + this.rng.range(this.p.holdMin, this.p.holdMax) / Math.sqrt(sf);
    }
    // 2. Simulate the planned run exactly like the game loop does.
    const frames: Array<{ x: number; y: number }> = [];
    const b: Body = { y: this.rest(1), vy: 0, g: 1 };
    let e = 0;
    let k = 0;
    while (e < T + 0.6) {
      if (k < this.plan.length && e >= this.plan[k] - 1e-9) {
        b.g = b.g === 1 ? -1 : 1;
        k++;
      }
      e += DT;
      this.physics(b, DT);
      frames.push({ x: this.worldX(e), y: b.y });
    }
    // 3. Forbidden x ranges per side (where the planned cube is close to it).
    const forbidden: Array<Array<[number, number]>> = [[], []];
    for (const fr of frames) {
      const nearFloor = fr.y + HALF > this.floorY - SPIKE_HIT - PAD;
      const nearCeil = fr.y - HALF < this.ceilY + SPIKE_HIT + PAD;
      const span: [number, number] = [fr.x - HALF - PAD - 4, fr.x + HALF + PAD + 4];
      if (nearFloor) forbidden[0].push(span);
      if (nearCeil) forbidden[1].push(span);
    }
    // 4. Spike strips: while the plan holds one side, spike the other side.
    const holds: Array<{ from: number; to: number; side: 0 | 1 }> = [];
    holds.push({ from: 0, to: this.plan[0], side: 0 });
    for (let i = 0; i < this.plan.length; i++) {
      holds.push({
        from: this.plan[i],
        to: i + 1 < this.plan.length ? this.plan[i + 1] : T + 1,
        side: (i % 2 === 0 ? 1 : 0) as 0 | 1,
      });
    }
    const w = this.p.window + 0.09;
    for (const h of holds) {
      const u = this.rng.range(0.3, 0.7);
      let a = w * u;
      const bb = w * (1 - u);
      if (this.rng.chance(this.p.free)) a += this.rng.range(0.12, 0.3);
      const t1 = Math.max(0.55, h.from + a);
      const t2 = h.to + TRANSIT - bb;
      if (t2 - t1 < 0.08) continue;
      const side: 0 | 1 = h.side === 0 ? 1 : 0;
      for (const [x1, x2] of subtract(
        [this.worldX(t1) + HALF, this.worldX(t2) - HALF],
        forbidden[side],
      )) {
        if (x2 - x1 >= 40) this.strips.push({ side, x1, x2, node: null });
      }
    }
    // 5. Saw blades in the middle of long holds: punish panic flips.
    for (const h of holds.slice(1)) {
      const land = h.from + TRANSIT;
      if (h.to - land < 0.32 || !this.rng.chance(this.p.saw)) continue;
      const tm = this.rng.range(land + 0.1, h.to - 0.1);
      const inner = this.floorY - this.ceilY;
      const sy = (this.floorY + this.ceilY) / 2 + this.rng.range(-0.08, 0.08) * inner;
      const sx = this.worldX(tm);
      const clear = frames.every((fr) => boxCircleDist(fr.x, fr.y, HALF, sx, sy) > SAW_HIT + PAD);
      if (clear) this.saws.push({ x: sx, y: sy, node: null, hub: null });
    }
  }

  private drawTunnel(): void {
    const s = this.stage;
    const inner = this.floorY - this.ceilY;
    s.rect(s.cx, s.cy, s.width, inner, { fill: NEON.panel, fillAlpha: 0.55 }).setDepth(1);
    for (const [y, dir] of [
      [this.floorY, 1],
      [this.ceilY, -1],
    ] as const) {
      s.rect(s.cx, y + dir * 28, s.width + 40, 56, {
        fill: NEON.panelLight,
        radius: 14,
        shadow: dir === 1 ? 6 : 0,
      }).setDepth(5);
      s.rect(s.cx, y + dir * 3, s.width + 40, 6, {
        fill: mix(NEON.purple, NEON.panelLight, 0.4),
        radius: 3,
      }).setDepth(6);
      for (let i = 0; i < 7; i++) {
        const stud = s.rect(0, y + dir * 32, 46, 10, {
          fill: mix(NEON.panelLight, NEON.white, 0.12),
          radius: 5,
        });
        stud.setDepth(6).setTag('stud', { i });
        this.studs.push(stud);
      }
    }
  }

  private flip(): void {
    if (this.finished) return;
    this.body.g = this.body.g === 1 ? -1 : 1;
    this.ctx.sfx('whoosh');
    this.stage.burst(CUBE_X, this.body.y + (this.body.g === 1 ? -HALF : HALF), NEON.green, 4, 160);
    this.stage.tween(this.cube, { rotation: this.cube.rotation + Math.PI }, 0.24, 'cubicOut');
  }

  /** Screen x of a world x. */
  private sx(wx: number): number {
    return CUBE_X + wx - this.worldX(this.elapsed);
  }

  private makeStrip(st: Strip): PolyNode {
    const w = st.x2 - st.x1;
    const n = Math.max(1, Math.round(w / 34));
    const tw = w / n;
    const dir = st.side === 0 ? -1 : 1;
    const pts = [-w / 2, -dir * 4];
    for (let i = 0; i < n; i++) {
      pts.push(-w / 2 + (i + 0.5) * tw, dir * SPIKE_H, -w / 2 + (i + 1) * tw, 0);
    }
    pts.push(w / 2, -dir * 4);
    const node = this.stage.poly(0, st.side === 0 ? this.floorY : this.ceilY, pts, {
      fill: mix(NEON.red, NEON.magenta, st.side === 0 ? 0.15 : 0.45),
      shadow: st.side === 0 ? 4 : 0,
    });
    node.setDepth(20).setTag('spikes');
    return node;
  }

  protected override step(dt: number): void {
    const s = this.stage;
    const t = this.elapsed;
    const b = this.body;
    this.physics(b, dt);
    const landed = b.y === this.rest(b.g);
    if (landed && !this.wasLanded) {
      // Landing squash + dust.
      this.cube.scaleX = 1.2;
      this.cube.scaleY = 0.8;
      s.tween(this.cube, { scaleX: 1, scaleY: 1 }, 0.2, 'backOut');
      s.burst(CUBE_X, b.y + b.g * HALF, NEON.green, 3, 120);
    }
    this.wasLanded = landed;
    this.cube.y = b.y;
    const c = Math.cos(this.cube.rotation);
    const si = Math.sin(this.cube.rotation);
    this.eye.x = CUBE_X + 8 * c + 6 * si;
    this.eye.y = b.y + 8 * si - 6 * c;
    this.eye.rotation = this.cube.rotation;
    this.hist.unshift(b.y);
    if (this.hist.length > 13) this.hist.pop();
    this.trail.forEach((n, i) => {
      n.x = CUBE_X - (i + 1) * 16;
      n.y = this.hist[Math.min(this.hist.length - 1, (i + 1) * 3)];
      n.rotation = this.cube.rotation;
    });

    // Scrolling studs give the feeling of speed.
    const wx = this.worldX(t);
    const gap = (s.width + 100) / 7;
    for (const st of this.studs) {
      const i = st.data.i as number;
      st.x = ((((i * gap - wx * 1.0) % (gap * 7)) + gap * 7) % (gap * 7)) - 50;
    }

    for (const st of this.strips) {
      const x1 = this.sx(st.x1);
      const x2 = this.sx(st.x2);
      if (!st.node && x1 < s.width + 80 && x2 > -80) st.node = this.makeStrip(st);
      if (st.node) {
        st.node.x = (x1 + x2) / 2;
        if (x2 < -80) {
          st.node.destroy();
          st.node = null;
          continue;
        }
      }
      // Collision against the spikes' hitbox.
      if (CUBE_X + HALF > x1 && CUBE_X - HALF < x2) {
        const hit =
          st.side === 0
            ? b.y + HALF > this.floorY - SPIKE_HIT
            : b.y - HALF < this.ceilY + SPIKE_HIT;
        if (hit) return this.crash();
      }
    }
    for (const saw of this.saws) {
      const x = this.sx(saw.x);
      if (!saw.node && x < s.width + 80 && x > -80) {
        saw.node = s.star(x, saw.y, 9, SAW_R, SAW_R * 0.72, {
          fill: mix(NEON.orange, NEON.yellow, 0.25),
          shadow: 5,
        });
        saw.node.setDepth(25).setTag('saw');
        saw.hub = s.circle(x, saw.y, 10, { fill: mix(NEON.orange, NEON.bg, 0.3), shine: true });
        saw.hub.setDepth(26);
      }
      if (saw.node && saw.hub) {
        saw.node.x = saw.hub.x = x;
        saw.node.rotation -= dt * 9;
        if (x < -80) {
          saw.node.destroy();
          saw.hub.destroy();
          saw.node = saw.hub = null;
          continue;
        }
      }
      if (boxCircleDist(CUBE_X, b.y, HALF, x, saw.y) < SAW_HIT) return this.crash();
    }
  }

  private crash(): void {
    this.stage.burst(CUBE_X, this.body.y, NEON.green, 18);
    this.stage.burst(CUBE_X, this.body.y, NEON.red, 8);
    this.cube.visible = this.eye.visible = false;
    for (const n of this.trail) n.visible = false;
    this.lose();
  }

  protected override onTimeout(): void {
    this.stage.burst(CUBE_X, this.body.y, NEON.yellow, 12);
    this.win(true);
  }
}

/** Distance between an axis-aligned square (centre, half size) and a point. */
function boxCircleDist(bx: number, by: number, half: number, cx: number, cy: number): number {
  const dx = Math.max(0, Math.abs(cx - bx) - half);
  const dy = Math.max(0, Math.abs(cy - by) - half);
  return Math.hypot(dx, dy);
}

/** [a, b] minus a union of ranges, as sorted pieces. */
function subtract(range: [number, number], cuts: Array<[number, number]>): Array<[number, number]> {
  let pieces: Array<[number, number]> = range[1] > range[0] ? [range] : [];
  for (const [c1, c2] of cuts) {
    if (c2 < range[0] || c1 > range[1]) continue;
    const next: Array<[number, number]> = [];
    for (const [p1, p2] of pieces) {
      if (c2 <= p1 || c1 >= p2) next.push([p1, p2]);
      else {
        if (c1 > p1) next.push([p1, c1]);
        if (c2 < p2) next.push([c2, p2]);
      }
    }
    pieces = next;
  }
  return pieces;
}

export default defineMiniGame({
  id: 'gravity-flip',
  name: { fr: 'Gravité', en: 'Gravity Flip' },
  category: 'dodge',
  instruction: { fr: 'Touche pour inverser la gravité !', en: 'Tap to flip gravity!' },
  help: {
    fr: 'Touche pour inverser la gravité et éviter les pics et les scies.',
    en: 'Tap to flip gravity and avoid the spikes and saws.',
  },
  create: () => new GravityFlipGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.2),
  simulateDuration: (skill, d) =>
    levelParams(LEVELS, d).duration * (0.5 + 0.5 * logisticSuccess(skill, d, 1.2)),
  simulatePerfectRate: (skill, d) => logisticSuccess(skill, d, 1.2),
  testDriver: {
    solve(game, stage, step) {
      const g = game as GravityFlipGame;
      let k = 0;
      for (let i = 0; i < 3000 && !g.finished; i++) {
        if (k < g.plan.length && g.elapsed >= g.plan[k] - 1e-9) {
          stage.pointerDown(stage.cx, stage.height - 60);
          stage.pointerUp(stage.cx, stage.height - 60);
          k++;
        }
        step(1 / 60);
      }
    },
    // Default fail (never tap): the first floor spikes get the cube.
  },
});
