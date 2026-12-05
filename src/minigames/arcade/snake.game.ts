import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { Rng } from '../../core/rng';
import type { AvatarNode, CircleNode, PolyNode, RectNode, StageNode } from '../sdk/Stage';

/**
 * SERPENT / SNAKE - a cute glossy snake (its head is the player's hero) glides
 * on a rounded board. Steer with the virtual joystick under the board (swipes
 * anywhere else still work), eat N fruits before the time runs out.
 * Hitting a wall, a rock or its own body is a failure.
 *
 * Fairness:
 *  - rocks sit inside the board, never touching each other (not even by a
 *    corner): the free space stays connected and every free cell has >= 2
 *    free neighbours (no dead end, no closed pocket);
 *  - a fruit only spawns on a cell reachable from the head (body counted as
 *    walls) at a bounded path distance, with >= 2 free neighbours;
 *  - the time limit covers every fruit at the max spawn distance with a
 *    large margin (see `LEVELS.time` vs `speed`).
 */
const LEVELS = [
  { cols: 7, rows: 9, speed: 4.2, fruits: 4, rocks: 0, time: 16 },
  { cols: 7, rows: 9, speed: 4.9, fruits: 5, rocks: 1, time: 15.5 },
  { cols: 7, rows: 10, speed: 5.5, fruits: 5, rocks: 2, time: 15 },
  { cols: 8, rows: 10, speed: 6.1, fruits: 6, rocks: 4, time: 14.5 },
  { cols: 8, rows: 10, speed: 6.7, fruits: 7, rocks: 5, time: 14 },
];

/** Max path length (in moves) between the head and a new fruit. */
const MAX_FRUIT_DIST = 9;
const MIN_FRUIT_DIST = 3;
/** Seconds before the snake starts moving. */
const START_DELAY = 0.5;

/** Virtual joystick: base radius, knob radius, max knob travel, dead zone. */
export const JOY_R = 88;
const KNOB_R = 42;
const JOY_TRAVEL = JOY_R * 0.55;
const JOY_DEAD = 18;
/** Top of the HUD row (fruit slots) and its height. */
const HUD_Y = 50;
const BOARD_TOP = 92;

export type Cell = [number, number];
export interface Dir {
  dx: number;
  dy: number;
}
export const DIRS: Record<'up' | 'down' | 'left' | 'right', Dir> = {
  up: { dx: 0, dy: -1 },
  down: { dx: 0, dy: 1 },
  left: { dx: -1, dy: 0 },
  right: { dx: 1, dy: 0 },
};
const DIR_LIST = [DIRS.up, DIRS.right, DIRS.down, DIRS.left];

const key = (x: number, y: number) => `${x},${y}`;

/**
 * Interior rocks that never touch each other (8-neighbourhood) and never sit
 * on the border nor on the start row `freeRow`.
 */
export function placeRocks(
  rng: Rng,
  cols: number,
  rows: number,
  count: number,
  freeRow: number,
): Cell[] {
  const rocks: Cell[] = [];
  const spots: Cell[] = [];
  for (let y = 1; y < rows - 1; y++)
    for (let x = 1; x < cols - 1; x++) if (Math.abs(y - freeRow) > 0) spots.push([x, y]);
  for (const [x, y] of rng.shuffle(spots)) {
    if (rocks.length >= count) break;
    if (rocks.some(([rx, ry]) => Math.max(Math.abs(rx - x), Math.abs(ry - y)) < 2)) continue;
    rocks.push([x, y]);
  }
  return rocks;
}

/** BFS distances from `from` over cells not in `blocked` (Map key -> distance). */
export function distances(
  cols: number,
  rows: number,
  from: Cell,
  blocked: Set<string>,
): Map<string, number> {
  const dist = new Map<string, number>([[key(from[0], from[1]), 0]]);
  const queue: Cell[] = [from];
  while (queue.length) {
    const [x, y] = queue.shift()!;
    const d = dist.get(key(x, y))!;
    for (const { dx, dy } of DIR_LIST) {
      const nx = x + dx;
      const ny = y + dy;
      const k = key(nx, ny);
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows || blocked.has(k) || dist.has(k)) continue;
      dist.set(k, d + 1);
      queue.push([nx, ny]);
    }
  }
  return dist;
}

interface Segment {
  body: CircleNode | AvatarNode;
  /** Bridge circle between this segment and the previous one (smooth tube). */
  bridge: CircleNode | null;
}

export class SnakeGame extends MiniGame {
  cols = 7;
  rows = 9;
  /** Cells, head first. */
  body: Cell[] = [];
  /** Body before the last move (for interpolation). */
  prev: Cell[] = [];
  dir: Dir = DIRS.right;
  queue: Dir[] = [];
  rocks: Cell[] = [];
  rockSet = new Set<string>();
  fruit: Cell = [0, 0];
  eaten = 0;
  needed = 4;
  /** Number of moves done (test drivers sync on it). */
  moves = 0;
  /** 0..1 progress between `prev` and `body`. */
  progress = 0;
  speed = 4;
  private cell = 70;
  private left = 0;
  private top = 0;
  private segs: Segment[] = [];
  private head!: AvatarNode;
  private fruitNode!: CircleNode;
  private leaf!: RectNode;
  private counter: CircleNode[] = [];
  private downAt: { x: number; y: number } | null = null;
  private swiped = false;
  /** Joystick center (stage coords) and state. */
  joyX = 0;
  joyY = 0;
  private joyActive = false;
  private knob!: CircleNode;
  private knobCore!: CircleNode;
  private arrows: PolyNode[] = [];

  protected setup(): void {
    const p = levelParams(LEVELS, this.difficulty);
    const s = this.stage;
    this.timeLimit = p.time;
    this.cols = Math.round(p.cols);
    this.rows = Math.round(p.rows);
    this.speed = p.speed;
    this.needed = Math.round(p.fruits);
    // Joystick at the bottom, the board fills the space above it.
    this.joyX = s.cx;
    this.joyY = s.height - JOY_R - 30;
    const boardBottom = this.joyY - JOY_R - 34;
    const avail = boardBottom - BOARD_TOP - 34;
    this.cell = Math.min((s.width - 70) / this.cols, avail / this.rows);
    const bw = this.cell * this.cols;
    const bh = this.cell * this.rows;
    this.left = s.cx - bw / 2;
    this.top = BOARD_TOP + 17 + Math.max(0, (avail - bh) / 2);

    const startRow = Math.floor(this.rows / 2);
    this.rocks = placeRocks(this.rng, this.cols, this.rows, Math.round(p.rocks), startRow);
    for (const [x, y] of this.rocks) this.rockSet.add(key(x, y));
    this.body = [
      [2, startRow],
      [1, startRow],
      [0, startRow],
    ];
    this.prev = this.body.map((c) => [c[0], c[1]] as Cell);

    // Board: soft panel + rounded checker tiles.
    s.rect(s.cx, this.top + bh / 2, bw + 34, bh + 34, {
      fill: mix(NEON.green, NEON.panel, 0.8),
      radius: 34,
      shadow: 10,
    }).setDepth(1);
    s.rect(s.cx, this.top + bh / 2, bw, bh, {
      fill: mix(NEON.panelLight, NEON.panel, 0.35),
      radius: this.cell * 0.3,
    }).setDepth(2);
    // Checker: only every other cell gets a soft rounded tile (half the nodes).
    for (let y = 0; y < this.rows; y++) {
      for (let x = (y + 1) % 2; x < this.cols; x += 2) {
        const t = s.rect(this.px(x), this.py(y), this.cell - 6, this.cell - 6, {
          fill: mix(NEON.panelLight, NEON.green, 0.16),
          radius: this.cell * 0.24,
        });
        t.setDepth(2);
        t.alpha = 0;
        s.tween(t, { alpha: 1 }, 0.25, 'quadOut', undefined, (x + y) * 0.012);
      }
    }
    for (const [x, y] of this.rocks) {
      const r = s.rect(this.px(x), this.py(y), this.cell * 0.82, this.cell * 0.82, {
        fill: mix(NEON.purple, NEON.panelLight, 0.45),
        radius: this.cell * 0.26,
        shadow: 6,
        shine: true,
      });
      r.setDepth(4).setTag('rock');
      this.popIn(r, 0.15);
    }

    // HUD: one fruit slot per fruit to eat.
    const gap = Math.min(70, (s.width - 120) / this.needed);
    for (let i = 0; i < this.needed; i++) {
      const c = s.circle(s.cx + (i - (this.needed - 1) / 2) * gap, HUD_Y, 20, {
        fill: mix(NEON.red, NEON.panel, 0.7),
      });
      c.setDepth(3);
      this.counter.push(c);
    }

    // Fruit.
    this.fruitNode = s.circle(0, 0, this.cell * 0.34, {
      fill: NEON.red,
      shine: true,
      shadow: 5,
    });
    this.fruitNode.setDepth(6).setTag('fruit');
    this.leaf = s.rect(0, 0, this.cell * 0.26, this.cell * 0.13, {
      fill: NEON.green,
      radius: this.cell * 0.065,
    });
    this.leaf.setDepth(7);
    this.leaf.rotation = -0.5;

    for (let i = 0; i < this.body.length; i++) this.addSegment();
    this.spawnFruit();
    this.buildJoystick();
    this.render();
    for (const sg of this.segs) this.popIn(sg.body, 0.05);

    s.onPointerDown((x, y) => {
      if (Math.hypot(x - this.joyX, y - this.joyY) <= JOY_R + 40) {
        this.joyActive = true;
        this.steer(x, y);
        return;
      }
      this.downAt = { x, y };
      this.swiped = false;
    });
    s.onPointerMove((x, y) => {
      if (this.joyActive) {
        this.steer(x, y);
        return;
      }
      if (!this.downAt) return;
      const dx = x - this.downAt.x;
      const dy = y - this.downAt.y;
      if (Math.hypot(dx, dy) < 36) return;
      this.turn(
        Math.abs(dx) > Math.abs(dy)
          ? dx > 0
            ? DIRS.right
            : DIRS.left
          : dy > 0
            ? DIRS.down
            : DIRS.up,
      );
      this.swiped = true;
      // Keep tracking: one long drag can chain several turns.
      this.downAt = { x, y };
    });
    s.onPointerUp((x, y) => {
      if (this.joyActive) {
        this.joyActive = false;
        this.releaseKnob();
        return;
      }
      if (!this.downAt) return;
      const dx = x - this.downAt.x;
      const dy = y - this.downAt.y;
      this.downAt = null;
      if (Math.hypot(dx, dy) >= 24) {
        this.turn(
          Math.abs(dx) > Math.abs(dy)
            ? dx > 0
              ? DIRS.right
              : DIRS.left
            : dy > 0
              ? DIRS.down
              : DIRS.up,
        );
        return;
      }
      if (this.swiped) return;
      // A simple tap beside the head turns toward it (perpendicular to the motion).
      const last = this.queue.length ? this.queue[this.queue.length - 1] : this.dir;
      const hx = this.segs[0].body.x;
      const hy = this.segs[0].body.y;
      if (last.dx !== 0) this.turn(y < hy ? DIRS.up : DIRS.down);
      else this.turn(x < hx ? DIRS.left : DIRS.right);
    });
  }

  private buildJoystick(): void {
    const s = this.stage;
    const { joyX: x, joyY: y } = this;
    s.circle(x, y, JOY_R, {
      fill: mix(NEON.panel, NEON.bg, 0.25),
      stroke: mix(NEON.green, NEON.panelLight, 0.55),
      strokeWidth: 5,
      shadow: 8,
    }).setDepth(40);
    s.circle(x, y, JOY_R * 0.6, {
      fill: mix(NEON.panelLight, NEON.panel, 0.45),
      fillAlpha: 0.8,
    }).setDepth(41);
    for (const d of DIR_LIST) {
      const a = s.regular(x + d.dx * JOY_R * 0.79, y + d.dy * JOY_R * 0.79, 3, 13, {
        fill: NEON.dim,
        fillAlpha: 0.7,
      });
      a.rotation = Math.atan2(d.dy, d.dx) + Math.PI / 2;
      a.setDepth(42).setTag('joy-arrow', { dx: d.dx, dy: d.dy });
      this.arrows.push(a);
    }
    this.knob = s.circle(x, y, KNOB_R, {
      fill: NEON.green,
      shine: true,
      shadow: 7,
      stroke: mix(NEON.green, NEON.white, 0.45),
      strokeWidth: 3,
    });
    this.knob.setDepth(44).setTag('joy-knob');
    this.knobCore = s.circle(x, y, KNOB_R * 0.42, {
      fill: mix(NEON.green, NEON.white, 0.35),
      fillAlpha: 0.55,
    });
    this.knobCore.setDepth(45);
    this.popIn(this.knob, 0.1);
  }

  /** Moves the knob toward (x, y) and turns along its dominant axis. */
  private steer(x: number, y: number): void {
    let dx = x - this.joyX;
    let dy = y - this.joyY;
    const len = Math.hypot(dx, dy);
    if (len > JOY_TRAVEL) {
      dx = (dx / len) * JOY_TRAVEL;
      dy = (dy / len) * JOY_TRAVEL;
    }
    this.knob.x = this.joyX + dx;
    this.knob.y = this.joyY + dy;
    this.knobCore.x = this.knob.x - dx * 0.12;
    this.knobCore.y = this.knob.y - dy * 0.12;
    if (len < JOY_DEAD) return;
    this.turn(
      Math.abs(dx) > Math.abs(dy)
        ? dx > 0
          ? DIRS.right
          : DIRS.left
        : dy > 0
          ? DIRS.down
          : DIRS.up,
    );
  }

  /** The knob springs back to the center. */
  private releaseKnob(): void {
    this.stage.tween(this.knob, { x: this.joyX, y: this.joyY }, 0.22, 'backOut');
    this.stage.tween(this.knobCore, { x: this.joyX, y: this.joyY }, 0.22, 'backOut');
  }

  px(x: number): number {
    return this.left + (x + 0.5) * this.cell;
  }

  py(y: number): number {
    return this.top + (y + 0.5) * this.cell;
  }

  private popIn(n: StageNode, delay: number): void {
    const to = n.scale;
    n.scale = 0.4;
    n.alpha = 0;
    this.stage.tween(n, { scale: to, alpha: 1 }, 0.3, 'backOut', undefined, delay);
  }

  private segColor(i: number): number {
    return mix(NEON.green, NEON.cyan, Math.min(1, i / 9));
  }

  private addSegment(): void {
    const i = this.segs.length;
    if (i === 0) {
      // The head is the player's hero.
      this.head = this.stage.avatar(this.px(0), this.py(0), this.cell * 0.5);
      this.head.setDepth(25).setTag('head');
      this.segs.push({ body: this.head, bridge: null });
      return;
    }
    const r = this.cell * Math.max(0.33, 0.42 - i * 0.008);
    const color = this.segColor(i);
    const body = this.stage.circle(this.px(0), this.py(0), r, {
      fill: color,
      shine: true,
      shadow: 4,
    });
    body.setDepth(20 - Math.min(i, 9));
    const bridge = this.stage.circle(this.px(0), this.py(0), r * 0.95, { fill: color });
    bridge.setDepth(10);
    this.segs.push({ body, bridge });
  }

  /** Queues a turn; reversing or repeating the current direction is ignored. */
  turn(d: Dir): void {
    if (this.finished) return;
    const last = this.queue.length ? this.queue[this.queue.length - 1] : this.dir;
    if ((d.dx === -last.dx && d.dy === -last.dy) || (d.dx === last.dx && d.dy === last.dy)) return;
    if (this.queue.length >= 2) return;
    this.queue.push(d);
    this.ctx.sfx('tick');
  }

  /** Cells blocked for the next move: rocks + body (the tail moves away). */
  blocked(includeTail = false): Set<string> {
    const b = new Set(this.rockSet);
    const n = includeTail ? this.body.length : this.body.length - 1;
    for (let i = 0; i < n; i++) b.add(key(this.body[i][0], this.body[i][1]));
    return b;
  }

  private spawnFruit(): void {
    const head = this.body[0];
    const blocked = this.blocked(true);
    blocked.delete(key(head[0], head[1]));
    const dist = distances(this.cols, this.rows, head, blocked);
    const freeNeighbours = (x: number, y: number) =>
      DIR_LIST.filter(({ dx, dy }) => {
        const nx = x + dx;
        const ny = y + dy;
        return nx >= 0 && ny >= 0 && nx < this.cols && ny < this.rows && !blocked.has(key(nx, ny));
      }).length;
    // Tiers: roomy cells (>= 3 free neighbours) at a fair distance, then any
    // non-dead-end cell at a fair distance, then the nearest non-dead-end cell.
    const roomy: Cell[] = [];
    const ok: Cell[] = [];
    const fallback: Array<[Cell, number]> = [];
    for (const [k, d] of dist) {
      if (d === 0) continue;
      const [x, y] = k.split(',').map(Number);
      const free = freeNeighbours(x, y);
      if (free < 2) continue;
      const fair = d >= MIN_FRUIT_DIST && d <= MAX_FRUIT_DIST;
      if (fair && free >= 3) roomy.push([x, y]);
      else if (fair) ok.push([x, y]);
      else fallback.push([[x, y], d]);
    }
    if (roomy.length) this.fruit = this.rng.pick(roomy);
    else if (ok.length) this.fruit = this.rng.pick(ok);
    else if (fallback.length) {
      fallback.sort((a, b) => a[1] - b[1]);
      this.fruit = fallback[0][0];
    } else this.fruit = [-1, -1]; // the board is full (cannot happen with these sizes)
    const f = this.fruitNode;
    f.x = this.px(this.fruit[0]);
    f.y = this.py(this.fruit[1]);
    f.scale = 0.4;
    this.stage.tween(f, { scale: 1 }, 0.35, 'backOut');
  }

  private move(): void {
    if (this.queue.length) this.dir = this.queue.shift()!;
    const [hx, hy] = this.body[0];
    const nx = hx + this.dir.dx;
    const ny = hy + this.dir.dy;
    const eats = nx === this.fruit[0] && ny === this.fruit[1];
    const out = nx < 0 || ny < 0 || nx >= this.cols || ny >= this.rows;
    if (out || this.blocked(eats).has(key(nx, ny))) {
      this.crash(nx, ny);
      return;
    }
    this.prev = this.body.map((c) => [c[0], c[1]] as Cell);
    this.body.unshift([nx, ny]);
    if (!eats) this.body.pop();
    this.moves++;
    if (eats) this.eat();
  }

  private eat(): void {
    const s = this.stage;
    this.eaten++;
    this.ctx.sfx('pop');
    this.ctx.haptic('light');
    s.burst(this.fruitNode.x, this.fruitNode.y, NEON.red, 10, 260);
    s.burst(this.fruitNode.x, this.fruitNode.y, NEON.yellow, 5, 180);
    const slot = this.counter[this.eaten - 1];
    if (slot) {
      slot.setStyle({ fill: NEON.red, shine: true, shadow: 4 });
      slot.scale = 0.5;
      s.tween(slot, { scale: 1 }, 0.3, 'backOut');
    }
    this.addSegment();
    const head = this.head;
    head.scale = 1.25;
    head.mood = 'happy';
    s.tween(head, { scale: 1 }, 0.25, 'backOut');
    s.delay(0.5, () => {
      if (!this.finished && !head.destroyed) head.mood = 'idle';
    });
    if (this.eaten >= this.needed) {
      this.fruitNode.visible = false;
      this.leaf.visible = false;
      this.render();
      head.mood = 'happy';
      for (const sg of this.segs) s.burst(sg.body.x, sg.body.y, this.segColor(0), 2, 140);
      this.win(this.elapsed < this.timeLimit * 0.6);
      return;
    }
    this.spawnFruit();
  }

  private crash(nx: number, ny: number): void {
    const head = this.head;
    head.mood = 'scared';
    // Bump toward the obstacle, then fail.
    const tx = (this.px(nx) + head.x * 2) / 3;
    const ty = (this.py(ny) + head.y * 2) / 3;
    this.stage.tween(head, { x: tx, y: ty }, 0.08, 'quadOut');
    this.stage.burst(tx, ty, NEON.white, 10, 300);
    for (const sg of this.segs)
      if (sg.body !== head) sg.body.setStyle({ fill: mix(sg.body.style.fill!, NEON.red, 0.55) });
    this.lose();
  }

  private render(): void {
    const t = this.progress;
    const pos = (i: number): [number, number] => {
      const to = this.body[i];
      const from = this.prev[i] ?? to;
      return [this.px(from[0] + (to[0] - from[0]) * t), this.py(from[1] + (to[1] - from[1]) * t)];
    };
    let px = 0;
    let py = 0;
    this.segs.forEach((sg, i) => {
      const [x, y] = pos(Math.min(i, this.body.length - 1));
      sg.body.x = x;
      sg.body.y = y;
      if (sg.bridge) {
        sg.bridge.x = (x + px) / 2;
        sg.bridge.y = (y + py) / 2;
      }
      px = x;
      py = y;
    });
    // Joystick arrows: the current heading glows.
    const d = this.queue.length ? this.queue[this.queue.length - 1] : this.dir;
    for (const a of this.arrows) {
      const on = a.data.dx === d.dx && a.data.dy === d.dy;
      const fill = on ? NEON.green : NEON.dim;
      if (a.style.fill !== fill) a.setStyle({ fill, fillAlpha: on ? 1 : 0.7 });
    }
    // Fruit leaf + gentle bob.
    const f = this.fruitNode;
    this.leaf.x = f.x + this.cell * 0.12;
    this.leaf.y = f.y - this.cell * 0.32;
  }

  protected override step(dt: number): void {
    if (this.elapsed > START_DELAY) {
      this.progress += dt * this.speed;
      while (this.progress >= 1 && !this.finished) {
        this.progress -= 1;
        this.move();
      }
    }
    if (this.finished) return;
    const bob = 1 + 0.06 * Math.sin(this.elapsed * 7);
    if (this.fruitNode.scale > 0.95) this.fruitNode.scale = bob;
    this.render();
  }
}

const OPP = (a: Dir, b: Dir) => a.dx === -b.dx && a.dy === -b.dy;

/** Body after following `path` (cells from the head), growing on the last cell. */
function simulate(body: Cell[], path: Cell[]): Cell[] {
  let b = body.slice();
  path.forEach((c, i) => {
    b = [c, ...b];
    if (i < path.length - 1) b.pop();
  });
  return b;
}

/** Shortest path (excluding `from`) from `from` to `to`, or null. */
function pathTo(g: SnakeGame, from: Cell, to: Cell, blocked: Set<string>): Cell[] | null {
  const dist = distances(g.cols, g.rows, to, blocked);
  if (!dist.has(key(from[0], from[1]))) return null;
  const out: Cell[] = [];
  let cur = from;
  while (cur[0] !== to[0] || cur[1] !== to[1]) {
    const d = dist.get(key(cur[0], cur[1]))!;
    const next = DIR_LIST.map(({ dx, dy }) => [cur[0] + dx, cur[1] + dy] as Cell).find(
      ([x, y]) => dist.get(key(x, y)) === d - 1,
    )!;
    out.push(next);
    cur = next;
  }
  return out;
}

/** The snake can still reach its tail (classic "not trapped" criterion). */
function tailReachable(g: SnakeGame, body: Cell[]): boolean {
  const blocked = new Set(g.rockSet);
  for (let i = 1; i < body.length - 1; i++) blocked.add(key(body[i][0], body[i][1]));
  const tail = body[body.length - 1];
  return distances(g.cols, g.rows, body[0], blocked).has(key(tail[0], tail[1]));
}

/**
 * Direction the driver wants for the next move: the shortest safe path to the
 * fruit (it can still reach its tail after eating), else the roomiest move.
 */
export function plannedDir(g: SnakeGame): Dir {
  const head = g.body[0];
  let best: Dir | null = null;
  let bestLen = Infinity;
  let fallback: Dir = g.dir;
  let fallbackRoom = -1;
  for (const d of DIR_LIST) {
    if (OPP(d, g.dir)) continue;
    const first: Cell = [head[0] + d.dx, head[1] + d.dy];
    const blocked = g.blocked(first[0] === g.fruit[0] && first[1] === g.fruit[1]);
    if (first[0] < 0 || first[1] < 0 || first[0] >= g.cols || first[1] >= g.rows) continue;
    if (blocked.has(key(first[0], first[1]))) continue;
    const after = simulate(g.body, [first]);
    if (first[0] !== g.fruit[0] || first[1] !== g.fruit[1]) after.pop();
    const ab = new Set(g.rockSet);
    for (let i = 1; i < after.length - 1; i++) ab.add(key(after[i][0], after[i][1]));
    const room = distances(g.cols, g.rows, first, ab).size + (tailReachable(g, after) ? 100 : 0);
    if (room > fallbackRoom) {
      fallbackRoom = room;
      fallback = d;
    }
    const rest =
      first[0] === g.fruit[0] && first[1] === g.fruit[1] ? [] : pathTo(g, first, g.fruit, ab);
    if (!rest) continue;
    const full = simulate(g.body, [first, ...rest]);
    if (!tailReachable(g, full)) continue;
    if (rest.length < bestLen) {
      bestLen = rest.length;
      best = d;
    }
  }
  return best ?? fallback;
}

export default defineMiniGame({
  id: 'snake',
  name: { fr: 'Serpent', en: 'Snake' },
  category: 'arcade',
  instruction: { fr: 'Mange tous les fruits !', en: 'Eat all the fruits!' },
  help: {
    fr: 'Dirige le serpent avec le joystick. Évite les murs, les rochers et ta queue.',
    en: 'Steer the snake with the joystick. Avoid walls, rocks and your own tail.',
  },
  create: () => new SnakeGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.2),
  simulateDuration: (skill, d) => {
    const p = levelParams(LEVELS, d);
    const solve = START_DELAY + (p.fruits * 6.5) / p.speed + 2.5 * (1 - skill);
    return Math.min(p.time, solve) * (0.6 + 0.4 * logisticSuccess(skill, d, 1.2));
  },
  testDriver: {
    solve(game, stage, step) {
      const g = game as SnakeGame;
      const vec = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
      let planned = -1;
      for (let i = 0; i < 4000 && !g.finished; i++) {
        if (planned !== g.moves && g.queue.length === 0) {
          planned = g.moves;
          const want = plannedDir(g);
          if (want !== g.dir) {
            const name = (Object.keys(DIRS) as Array<keyof typeof DIRS>).find(
              (k) => DIRS[k] === want,
            )!;
            const [dx, dy] = vec[name];
            // Push the joystick knob, then let it spring back.
            const x = g.joyX;
            const y = g.joyY;
            stage.pointerDown(x, y);
            stage.pointerMove(x + dx * 60, y + dy * 60);
            stage.pointerUp(x + dx * 60, y + dy * 60);
          }
        }
        step(1 / 60);
      }
    },
    fail(game, _stage, step) {
      // Never turn: the snake runs into the right wall.
      for (let i = 0; i < 4000 && !game.finished; i++) step(1 / 60);
    },
  },
});
