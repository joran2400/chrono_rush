import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { PolyNode, RectNode, StageNode } from '../sdk/Stage';

/**
 * CARREFOUR / TRAFFIC - cars drive into a crossroads from 2 to 4 directions.
 * Tap a car to stop it, tap again to let it go. Survive without any crash
 * until the end (running out of time is a WIN). A stopped driver loses
 * patience and eventually starts again on their own.
 */
const LEVELS = [
  { dirs: 2, interval: 0.72, approach: 1.55, patience: 3.4, time: 7 },
  { dirs: 2, interval: 0.6, approach: 1.4, patience: 3.0, time: 7.5 },
  { dirs: 3, interval: 0.52, approach: 1.25, patience: 2.7, time: 8 },
  { dirs: 4, interval: 0.46, approach: 1.1, patience: 2.4, time: 8.5 },
  { dirs: 4, interval: 0.4, approach: 0.95, patience: 2.1, time: 9 },
];

export const CAR_L = 104;
export const CAR_W = 58;
export const ROAD = 180;
export const ACCEL = 1400;
export const DECEL = 2600;
const LANE = ROAD / 4;
/** Minimal bumper-to-bumper gap kept automatically between cars of one lane. */
const QUEUE_GAP = 14;

/** 0 = from the left (east-bound), 1 = from the top, 2 = from the right, 3 = from the bottom. */
const HEADINGS = [
  { hx: 1, hy: 0 },
  { hx: 0, hy: 1 },
  { hx: -1, hy: 0 },
  { hx: 0, hy: -1 },
];

const CAR_COLORS = [
  NEON.cyan,
  NEON.magenta,
  NEON.yellow,
  NEON.green,
  NEON.orange,
  NEON.purple,
  NEON.blue,
];

interface Part {
  node: StageNode;
  lx: number;
  ly: number;
}

export interface Car {
  dir: number;
  /** 0 = horizontal road, 1 = vertical road. */
  axis: number;
  s: number;
  v: number;
  vMax: number;
  stopped: boolean;
  patience: number;
  entryS: number;
  exitS: number;
  endS: number;
  x: number;
  y: number;
  body: RectNode;
  parts: Part[];
  tails: StageNode[];
  badge: PolyNode;
  pie: PolyNode;
  warned: boolean;
}

function pie(r: number, frac: number): number[] {
  const pts = [0, 0];
  const n = Math.max(2, Math.ceil(24 * frac));
  for (let i = 0; i <= n; i++) {
    const a = -Math.PI / 2 + (i / n) * frac * Math.PI * 2;
    pts.push(Math.cos(a) * r, Math.sin(a) * r);
  }
  return pts;
}

export class TrafficGame extends MiniGame {
  cars: Car[] = [];
  dirs: number[] = [];
  /** Center of the crossroads. */
  cy = 0;
  patienceMax = 3;
  private p = LEVELS[0];
  private spawnIn = 0.15;
  private colorIndex = 0;
  private depthCounter = 200;
  private impatient = 0;

  protected setup(): void {
    this.p = levelParams(LEVELS, this.difficulty);
    this.timeLimit = this.p.time;
    this.patienceMax = this.p.patience;
    this.cy = Math.round(this.stage.height * 0.52);
    const n = Math.round(this.p.dirs);
    // Always at least one horizontal and one vertical flow.
    const h = this.rng.pick([0, 2]);
    const v = this.rng.pick([1, 3]);
    this.dirs = n >= 4 ? [0, 1, 2, 3] : n === 3 ? [h, v, (h + 2) % 4] : [h, v];
    this.colorIndex = this.rng.int(0, CAR_COLORS.length - 1);
    this.drawScene();
  }

  private drawScene(): void {
    const { width, height, cx } = this.stage;
    const cy = this.cy;
    const ground = mix(NEON.bg, NEON.purple, 0.12);
    this.stage.rect(cx, height / 2, width, height, { fill: ground });
    // City blocks with a few trees.
    const blockFill = mix(NEON.panel, NEON.purple, 0.25);
    const gx = (width - ROAD) / 2 - 36;
    const gyTop = cy - ROAD / 2 - 36;
    const gyBot = height - cy - ROAD / 2 - 36;
    for (const [sx, sy, bh] of [
      [-1, -1, gyTop],
      [1, -1, gyTop],
      [-1, 1, gyBot],
      [1, 1, gyBot],
    ] as const) {
      const bx = cx + sx * (ROAD / 2 + 18 + gx / 2);
      const by = cy + sy * (ROAD / 2 + 18 + bh / 2);
      this.stage.rect(bx, by, gx, bh, { fill: blockFill, radius: 28, shadow: 8, shine: true });
      this.stage.circle(bx - (sx * gx) / 5, cy + sy * (ROAD / 2 + 80), 34, {
        fill: mix(NEON.green, NEON.bg, 0.25),
        shadow: 8,
        shine: true,
      });
    }
    const asphalt = mix(NEON.bg, NEON.white, 0.1);
    this.stage.rect(cx, cy, width, ROAD, { fill: asphalt });
    this.stage.rect(cx, height / 2, ROAD, height, { fill: asphalt });
    // Dashed center lines (outside of the box).
    const dash = { fill: NEON.white, fillAlpha: 0.35, radius: 3 };
    for (let x = 30; x < width; x += 84) {
      if (Math.abs(x - cx) > ROAD / 2 + 50) this.stage.rect(x, cy, 44, 6, dash);
    }
    for (let y = 30; y < height; y += 84) {
      if (Math.abs(y - cy) > ROAD / 2 + 50) this.stage.rect(cx, y, 6, 44, dash);
    }
    // Zebra crossings.
    const zebra = { fill: NEON.white, fillAlpha: 0.22, radius: 3 };
    for (const k of [-1, 0, 1]) {
      for (const side of [-1, 1]) {
        this.stage.rect(cx + side * (ROAD / 2 + 22), cy + k * 52, 26, 34, zebra);
        this.stage.rect(cx + k * 52, cy + side * (ROAD / 2 + 22), 34, 26, zebra);
      }
    }
  }

  private laneGeom(dir: number): { x0: number; y0: number; near: number; length: number } {
    const { width, height, cx } = this.stage;
    const cy = this.cy;
    const off = CAR_L / 2 + 8;
    switch (dir) {
      case 0:
        return { x0: -off, y0: cy + LANE, near: cx - ROAD / 2 + off, length: width + 2 * off };
      case 1:
        return { x0: cx - LANE, y0: -off, near: cy - ROAD / 2 + off, length: height + 2 * off };
      case 2:
        return {
          x0: width + off,
          y0: cy - LANE,
          near: width + off - (cx + ROAD / 2),
          length: width + 2 * off,
        };
      default:
        return {
          x0: cx + LANE,
          y0: height + off,
          near: height + off - (cy + ROAD / 2),
          length: height + 2 * off,
        };
    }
  }

  private laneClear(dir: number): boolean {
    return this.cars.every((c) => c.dir !== dir || c.s > CAR_L + 50);
  }

  private spawn(dir: number): void {
    const geo = this.laneGeom(dir);
    const entryS = geo.near - CAR_L / 2;
    const color = CAR_COLORS[this.colorIndex++ % CAR_COLORS.length];
    const S = this.stage;
    const body = S.rect(0, 0, CAR_L, CAR_W, { fill: color, radius: 18, shadow: 7, shine: true });
    const glass = mix(NEON.bg, NEON.cyan, 0.35);
    const windshield = S.rect(0, 0, CAR_L * 0.2, CAR_W * 0.78, { fill: glass, radius: 7 });
    const roof = S.rect(0, 0, CAR_L * 0.3, CAR_W * 0.7, {
      fill: mix(color, NEON.white, 0.25),
      radius: 8,
    });
    const rear = S.rect(0, 0, CAR_L * 0.12, CAR_W * 0.68, { fill: glass, radius: 5 });
    const lightFill = mix(NEON.yellow, NEON.white, 0.6);
    const head1 = S.circle(0, 0, 6, { fill: lightFill });
    const head2 = S.circle(0, 0, 6, { fill: lightFill });
    const tail1 = S.rect(0, 0, 6, 12, { fill: NEON.red, radius: 2 });
    const tail2 = S.rect(0, 0, 6, 12, { fill: NEON.red, radius: 2 });
    const badge = S.regular(0, 0, 8, 25, {
      fill: NEON.red,
      stroke: NEON.white,
      strokeWidth: 4,
      shadow: 4,
    });
    const pieNode = S.poly(0, 0, pie(14, 1), { fill: NEON.white });
    const parts: Part[] = [
      { node: body, lx: 0, ly: 0 },
      { node: windshield, lx: CAR_L * 0.16, ly: 0 },
      { node: roof, lx: -CAR_L * 0.08, ly: 0 },
      { node: rear, lx: -CAR_L * 0.33, ly: 0 },
      { node: head1, lx: CAR_L / 2 - 7, ly: -CAR_W * 0.3 },
      { node: head2, lx: CAR_L / 2 - 7, ly: CAR_W * 0.3 },
      { node: tail1, lx: -CAR_L / 2 + 4, ly: -CAR_W * 0.32 },
      { node: tail2, lx: -CAR_L / 2 + 4, ly: CAR_W * 0.32 },
    ];
    const depth = this.depthCounter++;
    for (const p of parts) p.node.setDepth(depth);
    badge.setDepth(depth + 0.5);
    pieNode.setDepth(depth + 0.6);
    badge.visible = false;
    pieNode.visible = false;
    tail1.alpha = 0.45;
    tail2.alpha = 0.45;
    body.hitPadding = 22;
    const car: Car = {
      dir,
      axis: dir % 2,
      s: 0,
      v: 0,
      vMax: geo.near / this.p.approach,
      stopped: false,
      patience: 0,
      entryS,
      exitS: geo.near + ROAD + CAR_L / 2,
      endS: geo.length,
      x: geo.x0,
      y: geo.y0,
      body,
      parts,
      tails: [tail1, tail2],
      badge,
      pie: pieNode,
      warned: false,
    };
    car.v = car.vMax;
    body.setTag('car', { car });
    body.onTap(() => this.toggle(car));
    this.place(car);
    this.cars.push(car);
  }

  private place(car: Car): void {
    const { hx, hy } = HEADINGS[car.dir];
    const geo = this.laneGeom(car.dir);
    car.x = geo.x0 + hx * car.s;
    car.y = geo.y0 + hy * car.s;
    const rot = Math.atan2(hy, hx);
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const wiggle = car.stopped && car.patience < 0.7 ? Math.sin(this.elapsed * 60) * 3 : 0;
    for (const p of car.parts) {
      p.node.x = car.x + p.lx * c - p.ly * s + wiggle;
      p.node.y = car.y + p.lx * s + p.ly * c;
      p.node.rotation = rot;
    }
    car.badge.x = car.pie.x = car.x + wiggle;
    car.badge.y = car.pie.y = car.y;
  }

  private toggle(car: Car): void {
    if (this.finished || car.s > car.exitS) return;
    car.stopped = !car.stopped;
    car.warned = false;
    this.ctx.sfx('tap');
    this.ctx.haptic('light');
    if (car.stopped) {
      car.patience = this.patienceMax;
      car.badge.visible = car.pie.visible = true;
      car.badge.scale = 0.2;
      this.stage.tween(car.badge, { scale: 1 }, 0.22, 'backOut');
      this.updatePie(car);
    } else {
      car.badge.visible = car.pie.visible = false;
    }
    for (const t of car.tails) t.alpha = car.stopped ? 1 : 0.45;
  }

  private updatePie(car: Car): void {
    const frac = Math.max(0, car.patience / this.patienceMax);
    car.pie.points = pie(14, Math.max(0.02, frac));
    car.pie.dirty = true;
  }

  private remove(car: Car): void {
    for (const p of car.parts) p.node.destroy();
    car.badge.destroy();
    car.pie.destroy();
    this.cars.splice(this.cars.indexOf(car), 1);
  }

  protected override step(dt: number): void {
    this.spawnIn -= dt;
    if (this.spawnIn <= 0) {
      const free = this.rng.shuffle(this.dirs).find((d) => this.laneClear(d));
      if (free !== undefined) {
        this.spawn(free);
        this.spawnIn = this.p.interval * this.rng.range(0.75, 1.25);
      } else this.spawnIn = 0.1;
    }

    for (const dir of this.dirs) {
      const lane = this.cars.filter((c) => c.dir === dir).sort((a, b) => b.s - a.s);
      lane.forEach((car, i) => {
        const leader = i > 0 ? lane[i - 1] : undefined;
        let target = car.stopped ? 0 : car.vMax;
        if (leader) {
          const gap = leader.s - car.s - CAR_L;
          if (gap < QUEUE_GAP + 26 + (car.v * car.v) / (2 * DECEL)) target = 0;
        }
        car.v =
          car.v < target
            ? Math.min(target, car.v + ACCEL * dt)
            : Math.max(target, car.v - DECEL * dt);
        car.s += car.v * dt;
        if (leader) car.s = Math.min(car.s, leader.s - CAR_L - QUEUE_GAP);
        if (car.stopped) {
          car.patience -= dt;
          this.updatePie(car);
          if (car.patience < 0.7 && !car.warned) {
            car.warned = true;
            this.ctx.sfx('tick');
          }
          if (car.patience <= 0) {
            // Out of patience: the driver honks and goes.
            this.impatient++;
            this.toggle(car);
            this.ctx.sfx('whoosh');
          }
        }
        this.place(car);
      });
    }

    for (const car of this.cars.slice()) if (car.s > car.endS) this.remove(car);

    // Crashes: only perpendicular cars can meet (lanes are separate, queues are automatic).
    for (let i = 0; i < this.cars.length; i++) {
      for (let j = i + 1; j < this.cars.length; j++) {
        const a = this.cars[i];
        const b = this.cars[j];
        if (a.axis === b.axis) continue;
        const [ah, aw] = a.axis === 0 ? [CAR_L, CAR_W] : [CAR_W, CAR_L];
        const [bh, bw] = b.axis === 0 ? [CAR_L, CAR_W] : [CAR_W, CAR_L];
        if (Math.abs(a.x - b.x) < (ah + bh) / 2 - 6 && Math.abs(a.y - b.y) < (aw + bw) / 2 - 6) {
          this.crash(a, b);
          return;
        }
      }
    }
  }

  private crash(a: Car, b: Car): void {
    const x = (a.x + b.x) / 2;
    const y = (a.y + b.y) / 2;
    this.stage.burst(x, y, NEON.orange, 16, 420);
    this.stage.burst(x, y, NEON.white, 8, 240);
    for (const c of [a, b]) c.body.setStyle({ stroke: NEON.red, strokeWidth: 8 });
    const star = this.stage.star(x, y, 8, 70, 34, { fill: NEON.yellow, shadow: 6 });
    star.setDepth(5000);
    star.scale = 0.2;
    this.stage.tween(star, { scale: 1, rotation: 0.4 }, 0.3, 'backOut');
    this.lose();
  }

  protected override onTimeout(): void {
    this.win(this.impatient === 0);
  }
}

// --- Test driver: a reservation-based controller of the crossroads box ----

interface Slot {
  axis: number;
  a: number;
  b: number;
}

function boxWindow(c: Car, fromRest: boolean): [number, number] {
  const lag = fromRest ? c.vMax / ACCEL : 0;
  const tIn = Math.max(0, c.entryS - c.s) / c.vMax + lag;
  const tOut = Math.max(0, c.exitS - c.s) / c.vMax + lag + 0.05;
  return [tIn, tOut];
}

function control(g: TrafficGame, tap: (c: Car) => void): void {
  const M = 0.22;
  const slots: Slot[] = [];
  const conflict = (axis: number, a: number, b: number) =>
    slots.some((w) => w.axis !== axis && a < w.b + M && b > w.a - M);
  const live = g.cars.filter((c) => c.s < c.exitS);
  const committed = (c: Car) => c.s + (c.v * c.v) / (2 * DECEL) + 6 >= c.entryS;
  const pending: Car[] = [];
  for (const c of live) {
    if (!c.stopped && committed(c)) {
      const [a, b] = boxWindow(c, false);
      slots.push({ axis: c.axis, a, b });
    } else pending.push(c);
  }
  // Waiting cars first (least patience first), then the free-flowing ones.
  const waiting = pending.filter((c) => c.stopped).sort((x, y) => x.patience - y.patience);
  const moving = pending
    .filter((c) => !c.stopped)
    .sort((x, y) => x.entryS - x.s - (y.entryS - y.s));
  for (const c of waiting) {
    const [a, b] = boxWindow(c, true);
    if (!conflict(c.axis, a, b)) {
      tap(c);
      slots.push({ axis: c.axis, a, b });
    }
  }
  for (const c of moving) {
    const [a, b] = boxWindow(c, c.v < c.vMax * 0.5);
    if (conflict(c.axis, a, b)) tap(c);
    else slots.push({ axis: c.axis, a, b });
  }
}

export default defineMiniGame({
  id: 'traffic',
  name: { fr: 'Carrefour', en: 'Traffic' },
  category: 'reflex',
  instruction: { fr: 'Stoppe les voitures, zéro accident !', en: 'Tap cars, avoid crashes!' },
  help: {
    fr: "Touche une voiture pour l'arrêter ou la relancer et éviter les accidents.",
    en: 'Tap a car to stop or release it and avoid crashes.',
  },
  create: () => new TrafficGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.25),
  // Survival game: a win always lasts the full duration.
  simulateDuration: (skill, d) => levelParams(LEVELS, d).time * (0.7 + 0.3 * skill),
  simulatePerfectRate: (skill, d) => logisticSuccess(skill, d, 1.6),
  testDriver: {
    solve(game, stage, step) {
      const g = game as TrafficGame;
      for (let i = 0; i < 4000 && !g.finished; i++) {
        control(g, (c) => stage.tap(c.body));
        step(1 / 60);
      }
    },
    fail(game, stage, step) {
      const g = game as TrafficGame;
      // Park a car in the middle of the crossroads and wait for the cross traffic.
      for (let i = 0; i < 4000 && !g.finished; i++) {
        for (const c of g.cars) {
          const mid = (c.entryS + c.exitS) / 2;
          if (!c.stopped && Math.abs(c.s - mid) < 30) stage.tap(c.body);
          else if (c.stopped && Math.abs(c.s - mid) >= 30) stage.tap(c.body);
        }
        step(1 / 60);
      }
    },
  },
});
