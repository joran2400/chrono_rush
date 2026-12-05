import type { Rng } from '../../core/rng';
import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { durationFromLimit, levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { AvatarNode, CircleNode, PolyNode, RectNode } from '../sdk/Stage';

/**
 * LABYRINTHE / MAZE - drag the glowing ball from the start pad to the exit
 * star. The ball moves with the finger (relative drag: put your finger
 * anywhere, the ball follows its motion, so it is never hidden). Touching a
 * wall costs a life and drops the ball back in the middle of its cell.
 *
 * Fairness: perfect maze (recursive backtracker), so exactly one route
 * exists; corridors are always >= 76 units wide, the exit is the bottom-row
 * cell farthest from the start, and the time limit scales with the route length.
 */
const LEVELS = [
  { cols: 4, rows: 6, lives: 3, perCell: 0.8, ball: 26 },
  { cols: 5, rows: 7, lives: 3, perCell: 0.68, ball: 25 },
  { cols: 5, rows: 8, lives: 2, perCell: 0.6, ball: 24 },
  { cols: 6, rows: 8, lives: 2, perCell: 0.53, ball: 23 },
  { cols: 6, rows: 9, lives: 2, perCell: 0.47, ball: 22 },
];

export const WALL = 16;
/** Smallest allowed cell, so corridors stay >= MIN_CELL - WALL wide. */
export const MIN_CELL = 92;
const TOP = 150;
const BOTTOM = 50;
/** Collision radius factor (forgiving: smaller than the drawing). */
const HIT_FACTOR = 0.8;
const MAX_SPEED = 2600;

export interface MazeGrid {
  cols: number;
  rows: number;
  /** right[r][c]: wall between (r, c) and (r, c + 1). */
  right: boolean[][];
  /** down[r][c]: wall between (r, c) and (r + 1, c). */
  down: boolean[][];
}

/** Perfect maze by iterative recursive backtracker. */
export function generateMaze(rng: Rng, cols: number, rows: number): MazeGrid {
  const right = Array.from({ length: rows }, () => Array<boolean>(cols).fill(true));
  const down = Array.from({ length: rows }, () => Array<boolean>(cols).fill(true));
  const seen = Array.from({ length: rows }, () => Array<boolean>(cols).fill(false));
  const stack: Array<[number, number]> = [[rng.int(0, rows - 1), rng.int(0, cols - 1)]];
  seen[stack[0][0]][stack[0][1]] = true;
  while (stack.length) {
    const [r, c] = stack[stack.length - 1];
    const opts = (
      [
        [r - 1, c],
        [r + 1, c],
        [r, c - 1],
        [r, c + 1],
      ] as Array<[number, number]>
    ).filter(([nr, nc]) => nr >= 0 && nc >= 0 && nr < rows && nc < cols && !seen[nr][nc]);
    if (!opts.length) {
      stack.pop();
      continue;
    }
    const [nr, nc] = rng.pick(opts);
    if (nr === r) right[r][Math.min(c, nc)] = false;
    else down[Math.min(r, nr)][c] = false;
    seen[nr][nc] = true;
    stack.push([nr, nc]);
  }
  return { cols, rows, right, down };
}

/** Open neighbours of a cell. */
export function neighbours(m: MazeGrid, r: number, c: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  if (r > 0 && !m.down[r - 1][c]) out.push([r - 1, c]);
  if (r < m.rows - 1 && !m.down[r][c]) out.push([r + 1, c]);
  if (c > 0 && !m.right[r][c - 1]) out.push([r, c - 1]);
  if (c < m.cols - 1 && !m.right[r][c]) out.push([r, c + 1]);
  return out;
}

/** BFS from a cell: distances and parents (index = r * cols + c). */
export function bfs(m: MazeGrid, r0: number, c0: number): { dist: number[]; parent: number[] } {
  const n = m.cols * m.rows;
  const dist = Array<number>(n).fill(-1);
  const parent = Array<number>(n).fill(-1);
  dist[r0 * m.cols + c0] = 0;
  const q = [r0 * m.cols + c0];
  while (q.length) {
    const k = q.shift()!;
    const r = Math.floor(k / m.cols);
    const c = k % m.cols;
    for (const [nr, nc] of neighbours(m, r, c)) {
      const nk = nr * m.cols + nc;
      if (dist[nk] >= 0) continue;
      dist[nk] = dist[k] + 1;
      parent[nk] = k;
      q.push(nk);
    }
  }
  return { dist, parent };
}

interface WallRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export class MazeGame extends MiniGame {
  maze!: MazeGrid;
  cell = 0;
  ox = 0;
  oy = 0;
  start: [number, number] = [0, 0];
  goal: [number, number] = [0, 0];
  /** Solution route, cell indices from start to goal. */
  route: number[] = [];
  walls: WallRect[] = [];
  ballR = 0;
  ball!: CircleNode;
  lives = 0;
  hits = 0;
  private targetX = 0;
  private targetY = 0;
  private grabbed = false;
  private grabDX = 0;
  private grabDY = 0;
  private recovering = 0;
  /** The player's hero riding the ball. */
  hero!: AvatarNode;
  private trail: CircleNode[] = [];
  private hist: Array<[number, number]> = [];
  private lifeNodes: CircleNode[] = [];
  private goalStar!: PolyNode;
  private goalGlow!: CircleNode;
  private wallNodes: RectNode[] = [];

  protected setup(): void {
    const s = this.stage;
    const p = levelParams(LEVELS, this.difficulty);
    const availH = s.height - TOP - BOTTOM;
    const cols = Math.round(p.cols);
    const rows = Math.max(4, Math.min(Math.round(p.rows), Math.floor(availH / MIN_CELL)));
    this.cell = Math.min((s.width - 48) / cols, availH / rows, 130);
    this.ox = s.cx - (cols * this.cell) / 2;
    this.oy = TOP + (availH - rows * this.cell) / 2;
    this.lives = Math.round(p.lives);
    this.ballR = Math.min(p.ball, (this.cell - WALL) * 0.36);

    this.maze = generateMaze(this.rng, cols, rows);
    this.start = [0, this.rng.int(0, cols - 1)];
    const { dist, parent } = bfs(this.maze, this.start[0], this.start[1]);
    let best = (rows - 1) * cols;
    for (let c = 0; c < cols; c++) {
      if (dist[(rows - 1) * cols + c] > dist[best]) best = (rows - 1) * cols + c;
    }
    this.goal = [rows - 1, best % cols];
    for (let k = best; k >= 0; k = parent[k]) this.route.unshift(k);
    this.timeLimit = 3 + this.route.length * p.perCell;

    this.buildWalls();
    this.draw();

    const [bx, by] = this.center(this.start[0], this.start[1]);
    this.targetX = bx;
    this.targetY = by;
    s.onPointerDown((x, y) => {
      if (this.finished || this.recovering > 0) return;
      this.grabbed = true;
      this.grabDX = this.ball.x - x;
      this.grabDY = this.ball.y - y;
      this.targetX = this.ball.x;
      this.targetY = this.ball.y;
    });
    s.onPointerMove((x, y) => {
      if (!this.grabbed || !s.pointerIsDown) return;
      this.targetX = x + this.grabDX;
      this.targetY = y + this.grabDY;
    });
    s.onPointerUp(() => {
      this.grabbed = false;
    });
  }

  center(r: number, c: number): [number, number] {
    return [this.ox + (c + 0.5) * this.cell, this.oy + (r + 0.5) * this.cell];
  }

  private buildWalls(): void {
    const { maze: m, cell, ox, oy } = this;
    const h = WALL / 2;
    // Horizontal lines j = 0..rows, merged into runs.
    for (let j = 0; j <= m.rows; j++) {
      let run = -1;
      for (let c = 0; c <= m.cols; c++) {
        const wall = c < m.cols && (j === 0 || j === m.rows || m.down[j - 1][c]);
        if (wall && run < 0) run = c;
        if (!wall && run >= 0) {
          const x0 = ox + run * cell - h;
          const x1 = ox + c * cell + h;
          this.walls.push({ x: (x0 + x1) / 2, y: oy + j * cell, w: x1 - x0, h: WALL });
          run = -1;
        }
      }
    }
    for (let i = 0; i <= m.cols; i++) {
      let run = -1;
      for (let r = 0; r <= m.rows; r++) {
        const wall = r < m.rows && (i === 0 || i === m.cols || m.right[r][i - 1]);
        if (wall && run < 0) run = r;
        if (!wall && run >= 0) {
          const y0 = oy + run * cell - h;
          const y1 = oy + r * cell + h;
          this.walls.push({ x: ox + i * cell, y: (y0 + y1) / 2, w: WALL, h: y1 - y0 });
          run = -1;
        }
      }
    }
  }

  private draw(): void {
    const s = this.stage;
    const { maze: m, cell } = this;
    const w = m.cols * cell;
    const h = m.rows * cell;
    s.rect(s.cx, this.oy + h / 2, w + 36, h + 36, {
      fill: mix(NEON.panel, NEON.bg, 0.25),
      radius: 34,
      shadow: 10,
    }).setDepth(1);
    s.rect(s.cx, this.oy + h / 2, w, h, {
      fill: mix(NEON.blue, NEON.panel, 0.82),
      radius: 18,
    }).setDepth(2);

    const [sx, sy] = this.center(this.start[0], this.start[1]);
    s.circle(sx, sy, cell * 0.34, {
      fill: mix(NEON.cyan, NEON.panel, 0.6),
      shadow: 3,
    }).setDepth(3);
    const [gx, gy] = this.center(this.goal[0], this.goal[1]);
    this.goalGlow = s.circle(gx, gy, cell * 0.4, {
      fill: mix(NEON.yellow, NEON.panel, 0.55),
    });
    this.goalGlow.setDepth(3);
    this.goalStar = s.star(gx, gy, 5, cell * 0.28, cell * 0.13, {
      fill: NEON.yellow,
      shadow: 5,
    });
    this.goalStar.setDepth(4).setTag('goal');

    const wallColor = mix(NEON.purple, NEON.white, 0.15);
    this.walls.forEach((wr, i) => {
      const n = s.rect(wr.x, wr.y, wr.w, wr.h, {
        fill: wallColor,
        radius: WALL / 2,
        shadow: 4,
      });
      n.setDepth(10).setTag('wall');
      n.alpha = 0;
      s.tween(n, { alpha: 1 }, 0.25, 'quadOut', undefined, i * 0.008);
      this.wallNodes.push(n);
    });

    for (let i = 0; i < 4; i++) {
      const t = s.circle(sx, sy, this.ballR * (0.8 - i * 0.15), {
        fill: NEON.cyan,
        fillAlpha: 0.3 - i * 0.06,
      });
      t.setDepth(20);
      this.trail.push(t);
    }
    // The ball is a glowing bubble carrying the player's hero.
    this.ball = s.circle(sx, sy, this.ballR * 1.12, {
      fill: NEON.cyan,
      fillAlpha: 0.5,
      stroke: NEON.cyan,
      strokeWidth: 3,
    });
    this.ball.setDepth(30).setTag('ball');
    this.hero = s.avatar(sx, sy, this.ballR * 0.95);
    this.hero.setDepth(31);
    for (const n of [this.ball, this.hero]) {
      n.scale = 0.2;
      s.tween(n, { scale: 1 }, 0.35, 'backOut');
    }

    for (let i = 0; i < this.lives; i++) {
      const l = s.circle(60 + i * 56, 70, 20, { fill: NEON.magenta, shadow: 4, shine: true });
      l.setDepth(100);
      this.lifeNodes.push(l);
    }
  }

  /** True when a ball centered at (x, y) touches a wall. */
  collides(x: number, y: number, radius = this.ballR * HIT_FACTOR): boolean {
    const rc = radius;
    for (const w of this.walls) {
      const cx = Math.max(w.x - w.w / 2, Math.min(w.x + w.w / 2, x));
      const cy = Math.max(w.y - w.h / 2, Math.min(w.y + w.h / 2, y));
      if ((x - cx) ** 2 + (y - cy) ** 2 < rc * rc) return true;
    }
    return false;
  }

  private cellOf(x: number, y: number): [number, number] {
    const c = Math.max(0, Math.min(this.maze.cols - 1, Math.floor((x - this.ox) / this.cell)));
    const r = Math.max(0, Math.min(this.maze.rows - 1, Math.floor((y - this.oy) / this.cell)));
    return [r, c];
  }

  private wallHit(): void {
    const s = this.stage;
    this.hits++;
    this.lives--;
    this.grabbed = false;
    this.ctx.sfx('tick');
    this.ctx.haptic('medium');
    s.shake(8);
    s.burst(this.ball.x, this.ball.y, NEON.red, 10, 240);
    const life = this.lifeNodes[this.lives];
    if (life) {
      life.setFill(mix(NEON.dim, NEON.panel, 0.5));
      life.setStyle({ shine: false });
      life.scale = 1.5;
      s.tween(life, { scale: 0.8 }, 0.3, 'backOut');
    }
    this.hero.mood = 'sad';
    if (this.lives <= 0) {
      this.ball.setFill(NEON.red);
      this.lose();
      return;
    }
    // Back to the middle of the current cell (always clear of walls).
    const [r, c] = this.cellOf(this.ball.x, this.ball.y);
    const [cx, cy] = this.center(r, c);
    this.ball.setFill(NEON.red);
    this.recovering = 0.3;
    this.targetX = cx;
    this.targetY = cy;
    s.tween(this.ball, { x: cx, y: cy }, 0.25, 'backOut');
  }

  protected override step(dt: number): void {
    const s = this.stage;
    const t = this.elapsed;
    this.goalStar.rotation += dt * 1.5;
    this.goalGlow.scale = 1 + 0.12 * Math.sin(t * 6);

    if (this.recovering > 0) {
      this.recovering -= dt;
      if (this.recovering <= 0) this.ball.setFill(NEON.cyan);
    } else if (this.grabbed) {
      const dx = this.targetX - this.ball.x;
      const dy = this.targetY - this.ball.y;
      const d = Math.hypot(dx, dy);
      const move = Math.min(d, MAX_SPEED * dt);
      const n = Math.max(1, Math.ceil(move / 6));
      for (let i = 0; i < n && d > 0; i++) {
        const nx = this.ball.x + (dx / d) * (move / n);
        const ny = this.ball.y + (dy / d) * (move / n);
        if (this.collides(nx, ny)) {
          this.wallHit();
          break;
        }
        this.ball.x = nx;
        this.ball.y = ny;
      }
      if (this.finished) return;
    }

    this.hero.x = this.ball.x;
    this.hero.y = this.ball.y;
    this.hero.scale = this.ball.scale;
    if (this.recovering <= 0) {
      // Scared when brushing past a wall.
      const near = this.collides(this.ball.x, this.ball.y, this.ballR * 1.35);
      this.hero.mood = near ? 'scared' : 'idle';
    }
    this.hist.unshift([this.ball.x, this.ball.y]);
    if (this.hist.length > 13) this.hist.pop();
    this.trail.forEach((n, i) => {
      const h = this.hist[Math.min(this.hist.length - 1, (i + 1) * 3)];
      n.x = h[0];
      n.y = h[1];
    });

    const [gx, gy] = this.center(this.goal[0], this.goal[1]);
    if (Math.hypot(this.ball.x - gx, this.ball.y - gy) < this.cell * 0.3) {
      this.grabbed = false;
      s.burst(gx, gy, NEON.yellow, 18, 380);
      s.burst(gx, gy, NEON.cyan, 8, 220);
      s.tween(this.ball, { x: gx, y: gy, scale: 0.4 }, 0.25, 'quadOut');
      s.tween(this.hero, { x: gx, y: gy, scale: 1.25 }, 0.25, 'backOut');
      this.hero.mood = 'happy';
      this.goalStar.scale = 1.6;
      s.tween(this.goalStar, { scale: 1 }, 0.4, 'backOut');
      this.win(this.hits === 0);
    }
  }
}

export default defineMiniGame({
  id: 'maze',
  name: { fr: 'Labyrinthe', en: 'Maze' },
  category: 'precision',
  instruction: { fr: 'Guide la bille !', en: 'Guide the ball out!' },
  help: {
    fr: 'Fais glisser ton doigt pour guider la bille jusqu’à l’étoile sans toucher les murs.',
    en: 'Slide your finger to guide the ball to the star without touching walls.',
  },
  create: () => new MazeGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.2),
  simulateDuration: (skill, d) => {
    const p = levelParams(LEVELS, d);
    return durationFromLimit(skill, 3 + p.cols * p.rows * 0.45 * p.perCell, 0.45, 0.85);
  },
  testDriver: {
    solve(game, stage, step) {
      const g = game as MazeGame;
      step(0.3);
      stage.pointerDown(g.ball.x, g.ball.y);
      let fx = g.ball.x;
      let fy = g.ball.y;
      for (const k of g.route) {
        const [tx, ty] = g.center(Math.floor(k / g.maze.cols), k % g.maze.cols);
        for (let i = 0; i < 200 && !g.finished; i++) {
          const d = Math.hypot(tx - fx, ty - fy);
          if (d < 0.5) break;
          const m = Math.min(d, 9);
          fx += ((tx - fx) / d) * m;
          fy += ((ty - fy) / d) * m;
          stage.pointerMove(fx, fy);
          step(1 / 60);
        }
        if (g.finished) break;
      }
      for (let i = 0; i < 30 && !g.finished; i++) step(1 / 60);
      stage.pointerUp(fx, fy);
    },
    fail(game, stage, step) {
      const g = game as MazeGame;
      for (let i = 0; i < 2000 && !g.finished; i++) {
        stage.pointerDown(g.ball.x, g.ball.y);
        stage.pointerMove(g.ball.x, g.ball.y - g.cell);
        step(1 / 60);
        stage.pointerUp(g.ball.x, g.ball.y);
        step(0.4);
      }
    },
  },
});
