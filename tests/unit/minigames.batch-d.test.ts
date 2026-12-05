import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';
import { MiniGameRegistry } from '../../src/minigames/registry';
import { HeadlessRun } from '../../src/minigames/sdk/harness';
import type { BalloonsGame } from '../../src/minigames/reflex/balloons.game';
import { BASKET_SPEED, type CatchGame } from '../../src/minigames/arcade/catch.game';
import {
  bfs,
  generateMaze,
  MIN_CELL,
  WALL,
  type MazeGame,
} from '../../src/minigames/precision/maze.game';
import { generateFlow, isAdjacent, type FlowGame } from '../../src/minigames/logic/flow.game';
import type { BridgeGame } from '../../src/minigames/precision/bridge.game';
import type { MiniGolfGame } from '../../src/minigames/precision/mini-golf.game';

const GAMES: Record<string, string> = {
  balloons: 'reflex',
  catch: 'arcade',
  maze: 'precision',
  flow: 'logic',
  bridge: 'precision',
  'mini-golf': 'precision',
};
const IDS = Object.keys(GAMES);
const DIFFS = [0, 0.25, 0.5, 0.75, 1];
const HEIGHTS = [900, 1100, 1300];
const get = (id: string) => MiniGameRegistry.get(id);

const run = (id: string, d: number, seed: number, h = 1100) =>
  new HeadlessRun(get(id), d, seed, 'fr', 720, h);

describe('batch D: registration and drivers', () => {
  it.each(IDS)('%s is registered in its category', (id) => {
    expect(get(id).category).toBe(GAMES[id]);
  });

  it.each(IDS)('%s: the driver wins over many seeds, difficulties and heights', (id) => {
    const seeds = id === 'mini-golf' ? 6 : 12;
    for (const d of DIFFS) {
      for (let seed = 0; seed < seeds; seed++) {
        const h = HEIGHTS[seed % HEIGHTS.length];
        const r = run(id, d, seed, h);
        let maxNodes = r.stage.nodes.length;
        const step = r.step;
        r.step = (dt: number) => {
          step(dt);
          maxNodes = Math.max(maxNodes, r.stage.nodes.length);
        };
        r.solve();
        const tag = `${id} d=${d} seed=${seed} h=${h}`;
        expect(r.successes, tag).toHaveLength(1);
        expect(r.fails, tag).toBe(0);
        expect(r.game.elapsed, tag).toBeLessThan(r.game.timeLimit);
        expect(maxNodes, tag).toBeLessThan(170);
        r.destroy();
      }
    }
  });

  it.each(IDS)('%s: the fail path loses', (id) => {
    for (const d of [0, 1]) {
      for (let seed = 0; seed < 4; seed++) {
        const r = run(id, d, seed);
        r.failIt();
        expect(r.fails, `${id} d=${d} seed=${seed}`).toBe(1);
        expect(r.successes).toHaveLength(0);
        r.destroy();
      }
    }
  });
});

describe('balloons', () => {
  it('values ascend and the reference schedule always leaves time', () => {
    for (const d of DIFFS) {
      for (let seed = 0; seed < 40; seed++) {
        const r = run('balloons', d, seed, HEIGHTS[seed % 3]);
        const g = r.game as BalloonsGame;
        const vals = g.balloons.map((b) => b.value);
        expect(vals).toEqual([...vals].sort((a, b) => a - b));
        expect(new Set(vals).size).toBe(vals.length);
        let prev = -Infinity;
        for (const b of g.balloons) {
          expect(b.plannedAt).toBeGreaterThan(prev);
          expect(b.deadline - b.plannedAt).toBeGreaterThanOrEqual(0.3);
          expect(b.r * 2 + 24).toBeGreaterThanOrEqual(90);
          prev = b.plannedAt;
        }
        r.destroy();
      }
    }
  });

  it('a wrong-order tap fails', () => {
    const r = run('balloons', 0, 3);
    const g = r.game as BalloonsGame;
    const second = g.balloons[1];
    for (let i = 0; i < 600 && !(second.y < r.stage.height - second.r); i++) r.step(1 / 60);
    // Tap the second balloon where the first one is not.
    if (!g.balloons[0].body.contains(second.x, second.y)) {
      r.stage.pointerDown(second.x, second.y);
      expect(r.fails).toBe(1);
    }
    r.destroy();
  });
});

describe('catch', () => {
  it('the reference path is reachable and bad items stay clear of it', () => {
    for (const d of DIFFS) {
      for (let seed = 0; seed < 30; seed++) {
        const r = run('catch', d, seed);
        const g = r.game as CatchGame;
        for (let t = 0; t < g.timeLimit; t += 0.01) {
          const v = Math.abs(g.pathAt(t + 0.01) - g.pathAt(t)) / 0.01;
          expect(v).toBeLessThanOrEqual(BASKET_SPEED * 0.65);
        }
        const planned = g.items.filter((it) => it.planned);
        expect(planned).toHaveLength(g.need);
        for (const it of g.items.filter((i) => !i.good)) {
          expect(Math.abs(g.pathAt(it.landAt) - it.x)).toBeGreaterThan(g.halfW + it.r);
        }
        r.destroy();
      }
    }
  });
});

describe('maze', () => {
  it('generates perfect mazes', () => {
    const rng = new Rng(5);
    for (let i = 0; i < 50; i++) {
      const cols = rng.int(4, 6);
      const rows = rng.int(5, 9);
      const m = generateMaze(rng, cols, rows);
      const { dist } = bfs(m, 0, 0);
      expect(dist.every((x) => x >= 0)).toBe(true);
      let open = 0;
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++) {
          if (c < cols - 1 && !m.right[r][c]) open++;
          if (r < rows - 1 && !m.down[r][c]) open++;
        }
      expect(open).toBe(cols * rows - 1);
    }
  });

  it('corridors stay wide and the route links start to goal', () => {
    for (const d of DIFFS) {
      for (const h of HEIGHTS) {
        const r = run('maze', d, 9, h);
        const g = r.game as MazeGame;
        expect(g.cell).toBeGreaterThanOrEqual(MIN_CELL);
        expect(g.cell - WALL).toBeGreaterThanOrEqual(70);
        expect(g.route[0]).toBe(g.start[0] * g.maze.cols + g.start[1]);
        expect(g.route[g.route.length - 1]).toBe(g.goal[0] * g.maze.cols + g.goal[1]);
        // The middle of every route cell is clear of walls.
        for (const k of g.route) {
          const [x, y] = g.center(Math.floor(k / g.maze.cols), k % g.maze.cols);
          expect(g.collides(x, y)).toBe(false);
        }
        r.destroy();
      }
    }
  });
});

describe('flow', () => {
  it('boards have disjoint, contiguous solution paths with distant ends', () => {
    const rng = new Rng(17);
    for (let i = 0; i < 200; i++) {
      const size = rng.int(5, 6);
      const pairs = rng.int(3, 5);
      const b = generateFlow(rng, size, pairs, 3 + (i % 3), 2 + (i % 2));
      expect(b.solution).toHaveLength(pairs);
      const seen = new Set<number>();
      for (const p of b.solution) {
        expect(p.length).toBeGreaterThanOrEqual(3);
        for (let k = 1; k < p.length; k++) expect(isAdjacent(size, p[k - 1], p[k])).toBe(true);
        for (const c of p) {
          expect(seen.has(c)).toBe(false);
          seen.add(c);
        }
      }
    }
  });

  it('drawing over another path cuts it and the game is not won early', () => {
    const r = run('flow', 0, 4);
    const g = r.game as FlowGame;
    const [a, b] = g.board.solution;
    // Draw pair 0, then drag pair 1 straight through the board.
    for (const path of [a]) {
      r.stage.pointerDown(...g.center(path[0]));
      for (const c of path.slice(1)) r.stage.pointerMove(...g.center(c));
      r.stage.pointerUp(0, 0);
    }
    expect(g.isComplete(0)).toBe(true);
    r.stage.pointerDown(...g.center(b[0]));
    r.stage.pointerMove(...g.center(b[b.length - 1]));
    r.stage.pointerUp(0, 0);
    const owners = new Map<number, number>();
    g.paths.forEach((p, k) =>
      p.forEach((c) => {
        expect(owners.has(c)).toBe(false);
        owners.set(c, k);
      }),
    );
    expect(r.successes).toHaveLength(0);
    r.destroy();
  });
});

describe('bridge', () => {
  it('every next pillar is on screen and wide enough', () => {
    for (const d of DIFFS) {
      for (let seed = 0; seed < 30; seed++) {
        const r = run('bridge', d, seed);
        const g = r.game as BridgeGame;
        for (let i = 1; i < g.pillars.length; i++) {
          const prev = g.pillars[i - 1];
          const p = g.pillars[i];
          const screenRight = p.left + p.w - (prev.left + prev.w - 200);
          expect(screenRight).toBeLessThanOrEqual(r.stage.width - 20);
          expect(p.left).toBeGreaterThan(prev.left + prev.w + 100);
          expect(p.w).toBeGreaterThanOrEqual(70);
          expect(p.w / g.growSpeed).toBeGreaterThanOrEqual(0.12);
        }
        r.destroy();
      }
    }
  });

  it('a stick that is too long fails', () => {
    const r = run('bridge', 0, 2);
    const g = r.game as BridgeGame;
    r.stage.pointerDown(100, 100);
    r.run(1.5);
    r.stage.pointerUp(100, 100);
    r.run(3);
    expect(r.fails).toBe(1);
    expect(g.cur).toBe(0);
    r.destroy();
  });
});

describe('mini-golf', () => {
  it('generated courses carry a proven one-shot solution', () => {
    let verified = 0;
    let total = 0;
    for (const d of DIFFS) {
      for (let seed = 0; seed < 6; seed++) {
        const r = run('mini-golf', d, seed, HEIGHTS[seed % 3]);
        const g = r.game as MiniGolfGame;
        total++;
        if (g.verified) verified++;
        expect(g.verified).toBe(true);
        expect(g.shotsLeft).toBeGreaterThanOrEqual(2);
        r.destroy();
      }
    }
    expect(verified).toBe(total);
  });
});
