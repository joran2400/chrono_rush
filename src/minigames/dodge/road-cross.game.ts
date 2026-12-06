import type { Rng } from '../../core/rng';
import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { durationFromLimit, levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { AvatarNode, RectNode, StageNode } from '../sdk/Stage';

/**
 * TRAVERSÉE / ROAD CROSS - the hero waits at the bottom of a busy road. Each
 * tap hops one lane forward (never back). Cars and trucks loop in both
 * directions at different speeds; grass strips are safe. Reach the finish line.
 *
 * Fairness: the traffic is periodic and fully known in advance. A planner
 * (breadth-first over lanes x time, 1/60 s steps) checks that the crossing is
 * possible with every car widened by the timing window `tol` (so each tap may
 * come `tol` s early or late), with both lanes counted as occupied during the
 * whole hop and a reaction delay before the first hop. Boards whose plan
 * arrives too late are regenerated. The test driver plays the plan.
 */
const LEVELS = [
  { lanes: 4, speed: 170, density: 2, gap: 1.1, tol: 0.14, time: 9 },
  { lanes: 5, speed: 210, density: 2.4, gap: 0.95, tol: 0.12, time: 9 },
  { lanes: 6, speed: 250, density: 2.7, gap: 0.85, tol: 0.1, time: 9.5 },
  { lanes: 8, speed: 290, density: 3, gap: 0.75, tol: 0.09, time: 10 },
  { lanes: 9, speed: 330, density: 3.3, gap: 0.65, tol: 0.08, time: 10 },
];

/** Hop duration (s), planner time step, reaction delay before the first hop. */
export const HOP = 0.14;
export const DT = 1 / 60;
const HOP_STEPS = Math.ceil(HOP / DT);
const REACT = 0.35;
/** Spare time the plan must leave before the time limit. */
const SPARE = 2;
/** Avatar collision width / car length, in lane heights. */
const AW = 0.5;
const CAR_L = 1.45;
const TRUCK_L = 2.4;

export interface Car {
  w: number;
  off: number;
  color: number;
  truck: boolean;
  nodes: StageNode[];
}

export interface Lane {
  /** 'road' lanes have cars; 'grass' / 'start' / 'goal' are safe. */
  kind: 'road' | 'grass' | 'start' | 'goal';
  dir: number;
  v: number;
  cars: Car[];
}

export interface Course {
  lanes: Lane[];
  /** Hop times (s) found by the planner, one per lane to climb. */
  plan: number[];
  /** Loop length of the traffic (virtual units) and the horizontal offset of the loop. */
  loop: number;
  extra: number;
}

const CAR_COLORS = [NEON.magenta, NEON.cyan, NEON.yellow, NEON.orange, NEON.purple, NEON.blue];

/** Car centre x at time t. */
export function carX(lane: Lane, car: Car, t: number, loop: number, extra: number): number {
  const u = car.off + lane.dir * lane.v * t;
  return (((u % loop) + loop) % loop) - extra;
}

/** True when a car (widened by `margin` on each side) covers the column x = cx. */
export function laneBlocked(
  lane: Lane,
  t: number,
  cx: number,
  halfAvatar: number,
  margin: number,
  loop: number,
  extra: number,
): boolean {
  if (lane.kind !== 'road') return false;
  for (const car of lane.cars) {
    if (Math.abs(carX(lane, car, t, loop, extra) - cx) < car.w / 2 + halfAvatar + margin)
      return true;
  }
  return false;
}

/**
 * Earliest crossing: hop times, or null. Lanes are occupied with margin
 * `v * (tol + DT) + 4` on each side of every car.
 */
export function planCrossing(
  c: Omit<Course, 'plan'>,
  cx: number,
  laneH: number,
  tol: number,
  horizon: number,
): number[] | null {
  const steps = Math.ceil(horizon / DT);
  const R = c.lanes.length;
  const half = (AW * laneH) / 2;
  const safe: boolean[][] = c.lanes.map((lane) => {
    const m = lane.v * (tol + DT) + 4;
    const row: boolean[] = [];
    for (let s = 0; s <= steps + HOP_STEPS; s++)
      row.push(!laneBlocked(lane, s * DT, cx, half, m, c.loop, c.extra));
    return row;
  });
  const safeSpan = (r: number, a: number, b: number) => {
    for (let s = a; s <= b; s++) if (!safe[r][s]) return false;
    return true;
  };
  // parent[r][s]: how (r, s) was reached: -1 none, 0 wait, 1 hop.
  const parent: Int8Array[] = c.lanes.map(() => new Int8Array(steps + HOP_STEPS + 1).fill(-1));
  parent[0][0] = 0;
  const first = Math.ceil(REACT / DT);
  for (let s = 0; s < steps; s++) {
    for (let r = R - 2; r >= 0; r--) {
      if (parent[r][s] < 0) continue;
      if (safe[r][s + 1] && parent[r][s + 1] < 0) parent[r][s + 1] = 0;
      if (s >= first && parent[r + 1][s + HOP_STEPS] < 0) {
        if (safeSpan(r, s, s + HOP_STEPS) && safeSpan(r + 1, s, s + HOP_STEPS))
          parent[r + 1][s + HOP_STEPS] = 1;
      }
    }
    if (parent[R - 1][s] >= 0) {
      // Walk back.
      const plan: number[] = [];
      let r = R - 1;
      let k = s;
      while (r > 0) {
        if (parent[r][k] === 1) {
          k -= HOP_STEPS;
          r--;
          plan.push(k * DT);
        } else k--;
      }
      return plan.reverse();
    }
  }
  return null;
}

export function laneHeight(H: number, rows: number): number {
  return Math.min(96, (H - 170) / rows);
}

/** Builds lanes and traffic; `cx` / `W` / `H` are the stage geometry. */
export function generateCourse(
  rng: Rng,
  p: (typeof LEVELS)[number],
  W: number,
  H: number,
): Course & { laneH: number } {
  const roads = Math.round(p.lanes);
  let best: (Course & { laneH: number }) | null = null;
  for (let attempt = 0; attempt < 40; attempt++) {
    const easier = attempt >= 20 ? 0.75 : 1;
    // Safe grass strips every 3 or 4 roads.
    const kinds: Lane['kind'][] = ['start'];
    let run = 0;
    let nextStrip = rng.int(3, 4);
    for (let i = 0; i < roads; i++) {
      if (run >= nextStrip && roads - i >= 2) {
        kinds.push('grass');
        run = 0;
        nextStrip = rng.int(3, 4);
      }
      kinds.push('road');
      run++;
    }
    kinds.push('goal');
    const laneH = laneHeight(H, kinds.length);
    const extra = TRUCK_L * laneH;
    const loop = W + 2 * extra;
    let dir = rng.chance(0.5) ? 1 : -1;
    const lanes: Lane[] = kinds.map((kind) => {
      if (kind !== 'road') return { kind, dir: 1, v: 0, cars: [] };
      dir = rng.chance(0.7) ? -dir : dir;
      const v = p.speed * rng.range(0.75, 1.3) * easier;
      const gapPx = v * p.gap + AW * laneH + 2 * v * p.tol;
      const lens: number[] = [];
      const want = Math.max(1, Math.round(p.density * easier + rng.range(-0.5, 0.5)));
      for (let i = 0; i < want; i++) {
        const len = (rng.chance(0.3) ? TRUCK_L : CAR_L) * laneH;
        const used = lens.reduce((a, b) => a + b + gapPx, 0);
        if (used + len + gapPx > loop) break;
        lens.push(len);
      }
      // Spread the cars around the loop with random extra spacing.
      const free = loop - lens.reduce((a, b) => a + b + gapPx, 0);
      const cuts = lens.map(() => rng.range(0, 1));
      const sum = cuts.reduce((a, b) => a + b, 0) || 1;
      let x = rng.range(0, loop);
      const cars = lens.map((w, i) => {
        const car: Car = {
          w,
          off: x + w / 2,
          color: rng.pick(CAR_COLORS),
          truck: w > CAR_L * laneH + 1,
          nodes: [],
        };
        x += w + gapPx + (free * cuts[i]) / sum;
        return car;
      });
      return { kind, dir, v, cars };
    });
    const course = { lanes, loop, extra };
    const plan = planCrossing(course, W / 2, laneH, p.tol, p.time - SPARE);
    if (plan) return { ...course, plan, laneH };
    if (!best) best = { ...course, plan: [], laneH };
  }
  // Fallback (never seen in tests): empty roads.
  const b = best as Course & { laneH: number };
  for (const lane of b.lanes) lane.cars = [];
  b.plan = b.lanes.slice(1).map((_, i) => REACT + i * (HOP_STEPS + 2) * DT);
  return b;
}

export class RoadCrossGame extends MiniGame {
  course!: Course & { laneH: number };
  tol = 0.1;
  /** Current lane, hop progress (0 = standing) and buffered taps. */
  row = 0;
  hopping = false;
  hops = 0;
  private hopT = 0;
  private pending = 0;
  private t = 0;
  private laneH = 80;
  private bottom = 0;
  private avatar!: AvatarNode;
  private shadow!: RectNode;
  private avR = 30;

  protected setup(): void {
    const p = levelParams(LEVELS, this.difficulty);
    const s = this.stage;
    this.tol = p.tol;
    this.timeLimit = p.time;
    this.course = generateCourse(this.rng, p, s.width, s.height);
    this.laneH = this.course.laneH;
    const total = this.course.lanes.length * this.laneH;
    this.bottom = Math.min(s.height - 30, (s.height + total) / 2 + 40) - this.laneH / 2;
    this.avR = this.laneH * 0.38;
    this.draw();
    s.onPointerDown(() => {
      if (!this.finished) this.pending = Math.min(2, this.pending + 1);
    });
    this.layout();
  }

  rowY(r: number): number {
    return this.bottom - r * this.laneH;
  }

  // --- Drawing ------------------------------------------------------------------

  private draw(): void {
    const s = this.stage;
    const W = s.width;
    const lh = this.laneH;
    const lanes = this.course.lanes;
    lanes.forEach((lane, r) => {
      const y = this.rowY(r);
      if (lane.kind === 'road') {
        s.rect(W / 2, y, W, lh, { fill: mix(NEON.panel, NEON.bg, 0.35) });
        if (lanes[r + 1]?.kind === 'road') {
          for (let k = 0; k < 6; k++) {
            s.rect((k + 0.5) * (W / 6), y - lh / 2, W / 14, 5, {
              fill: NEON.white,
              fillAlpha: 0.35,
              radius: 2,
            });
          }
        }
      } else if (lane.kind === 'goal') {
        const n = 12;
        const sq = W / n;
        s.rect(W / 2, y, W, lh, { fill: mix(NEON.green, NEON.bg, 0.45) });
        for (let j = 0; j < 2; j++) {
          for (let k = 0; k < n; k++) {
            if ((k + j) % 2) continue;
            s.rect((k + 0.5) * sq, y + lh / 2 - 7 - j * 14, sq, 14, {
              fill: NEON.white,
              fillAlpha: 0.8,
            });
          }
        }
        s.rect(W - 100, y - 4, 8, lh * 0.8, { fill: NEON.white, radius: 4, shadow: 3 });
        s.poly(W - 96, y - lh * 0.22, [0, -lh * 0.18, lh * 0.5, 0, 0, lh * 0.18], {
          fill: NEON.green,
          shadow: 3,
        });
      } else {
        s.rect(W / 2, y, W, lh, {
          fill: mix(NEON.green, NEON.bg, lane.kind === 'start' ? 0.5 : 0.55),
        });
        for (let k = 0; k < 5; k++) {
          const fx = this.rng.range(30, W - 30);
          if (Math.abs(fx - W / 2) < lh) continue;
          s.circle(fx, y + this.rng.range(-lh / 4, lh / 4), 6, {
            fill: this.rng.pick([NEON.yellow, NEON.magenta, NEON.white]),
            fillAlpha: 0.8,
          });
        }
      }
      // Curb shading at the edge of every lane.
      s.rect(W / 2, y + lh / 2 - 2, W, 4, { fill: 0x000000, fillAlpha: 0.18 });
    });
    for (const lane of lanes) {
      for (const car of lane.cars) this.drawCar(lane, car);
    }
    this.shadow = s.rect(W / 2, this.rowY(0) + this.avR * 0.9, this.avR * 1.5, 12, {
      fill: 0x000000,
      fillAlpha: 0.3,
      radius: 6,
    });
    this.shadow.setDepth(19);
    this.avatar = s
      .avatar(W / 2, this.rowY(0), this.avR)
      .setDepth(20)
      .setTag('player');
    this.avatar.scale = 0.4;
    s.tween(this.avatar, { scale: 1 }, 0.3, 'backOut');
  }

  private drawCar(lane: Lane, car: Car): void {
    const s = this.stage;
    const h = this.laneH * 0.66;
    const front = lane.dir;
    const body = s.rect(0, 0, car.w, h, {
      fill: car.truck ? mix(NEON.white, NEON.dim, 0.35) : car.color,
      radius: h * 0.3,
      shadow: 6,
      shine: true,
    });
    body.data.dx = 0;
    // Cab (truck) or windshield (car), towards the front.
    const capW = car.truck ? this.laneH * 0.7 : car.w * 0.3;
    const cab = s.rect(0, 0, capW, car.truck ? h : h * 0.7, {
      fill: car.truck ? car.color : mix(NEON.cyan, NEON.bg, 0.45),
      radius: h * 0.25,
      shine: car.truck,
    });
    cab.data.dx = front * (car.w / 2 - capW / 2 - (car.truck ? 0 : car.w * 0.12));
    const lights = s.rect(0, 0, 6, h * 0.75, { fill: NEON.yellow, radius: 3 });
    lights.data.dx = front * (car.w / 2 - 4);
    car.nodes.push(body, cab, lights);
    for (const n of car.nodes) n.setDepth(10).setTag(car.truck ? 'truck' : 'car');
  }

  private layout(): void {
    const { loop, extra } = this.course;
    this.course.lanes.forEach((lane, r) => {
      const y = this.rowY(r);
      for (const car of lane.cars) {
        const x = carX(lane, car, this.t, loop, extra);
        for (const n of car.nodes) {
          n.x = x + (n.data.dx as number);
          n.y = y;
        }
      }
    });
  }

  // --- Logic --------------------------------------------------------------------

  /** Continuous lane coordinate of the avatar. */
  get rho(): number {
    return this.row + (this.hopping ? Math.min(1, this.hopT / HOP) : 0);
  }

  private hit(): boolean {
    const cx = this.stage.cx;
    const half = (AW * this.laneH) / 2;
    const rho = this.rho;
    const { loop, extra } = this.course;
    for (const r of [Math.floor(rho), Math.ceil(rho)]) {
      const lane = this.course.lanes[r];
      if (!lane || Math.abs(rho - r) >= 0.55) continue;
      for (const car of lane.cars) {
        if (Math.abs(carX(lane, car, this.t, loop, extra) - cx) < car.w / 2 - 6 + half) return true;
      }
    }
    return false;
  }

  protected override step(dt: number): void {
    this.t += dt;
    if (!this.hopping && this.pending > 0) {
      this.pending--;
      this.hopping = true;
      this.hopT = 0;
      this.hops++;
      this.ctx.sfx('tap');
    }
    if (this.hopping) {
      this.hopT += dt;
      if (this.hopT >= HOP) {
        this.hopping = false;
        this.row++;
        this.avatar.scaleX = 1.2;
        this.avatar.scaleY = 0.85;
        this.stage.tween(this.avatar, { scaleX: 1, scaleY: 1 }, 0.18, 'backOut');
      }
    }
    this.layout();
    this.placeAvatar();
    if (this.hit()) return this.squash();
    if (this.row >= this.course.lanes.length - 1) {
      this.avatar.mood = 'happy';
      this.stage.burst(this.avatar.x, this.avatar.y, NEON.green, 20);
      this.stage.tween(this.avatar, { y: this.avatar.y - 30 }, 0.2, 'quadOut');
      this.win(this.elapsed < this.timeLimit * 0.6);
    }
  }

  private placeAvatar(): void {
    const k = this.hopping ? Math.min(1, this.hopT / HOP) : 0;
    const y = this.rowY(this.row) - k * this.laneH;
    const lift = Math.sin(Math.PI * k) * this.laneH * 0.35;
    this.avatar.y = y - lift;
    this.shadow.y = y + this.avR * 0.9;
    this.shadow.scaleX = 1 - 0.3 * Math.sin(Math.PI * k);
    // Scared when a car is about to cross the column in this lane or the next.
    const cx = this.stage.cx;
    const { loop, extra } = this.course;
    let near = false;
    for (const r of [this.row, this.row + 1]) {
      const lane = this.course.lanes[r];
      if (lane && laneBlocked(lane, this.t + 0.35, cx, 0, 0, loop, extra)) near = true;
    }
    if (!this.finished) this.avatar.mood = near ? 'scared' : 'idle';
  }

  private squash(): void {
    const a = this.avatar;
    a.mood = 'sad';
    this.stage.tween(a, { scaleX: 1.6, scaleY: 0.35 }, 0.12, 'quadOut');
    this.stage.burst(a.x, a.y, NEON.red, 14);
    this.lose();
  }
}

export default defineMiniGame({
  id: 'road-cross',
  name: { fr: 'Traversée', en: 'Road Cross' },
  category: 'dodge',
  instruction: { fr: 'Touche pour traverser !', en: 'Tap to hop across!' },
  help: {
    fr: 'Chaque toucher avance d’une voie. Attends un trou entre les voitures, puis fonce !',
    en: 'Each tap hops one lane forward. Wait for a gap between cars, then go!',
  },
  create: () => new RoadCrossGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.05),
  simulateDuration: (skill, d) => durationFromLimit(skill, levelParams(LEVELS, d).time, 0.4, 0.75),
  testDriver: {
    solve(game, stage, step) {
      const g = game as RoadCrossGame;
      const plan = g.course.plan;
      let k = 0;
      for (let i = 0; i < 20000 && !g.finished; i++) {
        if (k < plan.length && g.elapsed >= plan[k] - 1e-9) {
          stage.pointerDown(stage.cx, stage.cy);
          stage.pointerUp(stage.cx, stage.cy);
          k++;
        }
        step(1 / 240);
      }
    },
    fail(game, stage, step) {
      // Hop right in front of the next car.
      const g = game as RoadCrossGame;
      const { loop, extra, laneH } = g.course;
      for (let i = 0; i < 20000 && !g.finished; i++) {
        const next = g.course.lanes[g.row + 1];
        const t = g.elapsed + 0.08;
        if (
          !g.hopping &&
          next &&
          (next.kind !== 'road' || laneBlocked(next, t, stage.cx, (AW * laneH) / 2, 0, loop, extra))
        ) {
          stage.pointerDown(stage.cx, stage.cy);
          stage.pointerUp(stage.cx, stage.cy);
        }
        step(1 / 240);
      }
    },
  },
});
