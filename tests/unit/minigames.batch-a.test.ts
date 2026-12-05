import { describe, expect, it } from 'vitest';
import snakeDef, {
  distances,
  placeRocks,
  type SnakeGame,
} from '../../src/minigames/arcade/snake.game';
import untangleDef, {
  conflicts,
  crossingCount,
  makePuzzle as untanglePuzzle,
  segmentsCross,
  type UntangleGame,
} from '../../src/minigames/logic/untangle.game';
import { Rng } from '../../src/core/rng';
import { HeadlessRun } from '../../src/minigames/sdk/harness';
import type { MiniGameDefinition } from '../../src/minigames/sdk/types';

const DIFFS = [0, 0.25, 0.5, 0.75, 1];

/** Contract-like checks, importing the definitions directly (independent of the registry). */
function basicContract(def: MiniGameDefinition): void {
  it('metadata: instruction <= 6 words, help <= 18 words', () => {
    for (const lang of ['fr', 'en'] as const) {
      expect(def.instruction[lang].split(/\s+/).length).toBeLessThanOrEqual(6);
      expect(def.help[lang].split(/\s+/).length).toBeLessThanOrEqual(18);
    }
  });

  it('the driver wins over many seeds at every difficulty, the fail path loses', () => {
    for (const d of DIFFS) {
      for (let seed = 0; seed < 30; seed++) {
        const height = seed % 3 === 0 ? 900 : 1100;
        const run = new HeadlessRun(def, d, seed, 'fr', 720, height);
        run.solve();
        expect(run.successes, `d=${d} seed=${seed} h=${height}`).toHaveLength(1);
        expect(run.fails).toBe(0);
        expect(run.game.elapsed).toBeLessThan(run.game.timeLimit);
        run.destroy();
      }
      for (let seed = 0; seed < 5; seed++) {
        const run = new HeadlessRun(def, d, seed);
        run.failIt();
        expect(run.fails).toBe(1);
        expect(run.successes).toHaveLength(0);
        run.destroy();
      }
    }
  });

  it('stays light on nodes, on screen, and cleans up', () => {
    for (const d of [0, 1]) {
      const run = new HeadlessRun(def, d, 3, 'fr', 720, 900);
      let maxNodes = 0;
      run.def.testDriver.solve(run.game, run.stage, (dt) => {
        run.step(dt);
        maxNodes = Math.max(maxNodes, run.stage.nodes.length);
        for (const n of run.stage.nodes) {
          if (n.depth >= 1000) continue; // burst particles
          expect(n.y).toBeGreaterThan(0);
          expect(n.y).toBeLessThan(900);
        }
      });
      expect(maxNodes).toBeLessThan(150);
      run.destroy();
      expect(run.stage.isEmpty).toBe(true);
    }
  });
}

describe('snake', () => {
  basicContract(snakeDef);

  it('rocks never touch each other nor the border: free space connected, no dead end', () => {
    for (let seed = 0; seed < 300; seed++) {
      const cols = 7 + (seed % 2);
      const rows = 9 + (seed % 2);
      const rocks = placeRocks(new Rng(seed), cols, rows, 6, Math.floor(rows / 2));
      const set = new Set(rocks.map(([x, y]) => `${x},${y}`));
      for (const [x, y] of rocks) {
        expect(x > 0 && y > 0 && x < cols - 1 && y < rows - 1).toBe(true);
      }
      for (let i = 0; i < rocks.length; i++)
        for (let j = i + 1; j < rocks.length; j++)
          expect(
            Math.max(Math.abs(rocks[i][0] - rocks[j][0]), Math.abs(rocks[i][1] - rocks[j][1])),
          ).toBeGreaterThanOrEqual(2);
      const reach = distances(cols, rows, [0, 0], set);
      expect(reach.size).toBe(cols * rows - rocks.length);
      for (const k of reach.keys()) {
        const [x, y] = k.split(',').map(Number);
        const free = [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ].filter(([dx, dy]) => {
          const nx = x + dx;
          const ny = y + dy;
          return nx >= 0 && ny >= 0 && nx < cols && ny < rows && !set.has(`${nx},${ny}`);
        });
        expect(free.length).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('fruits spawn reachable, off the body, within the max distance; time is generous', () => {
    for (let seed = 0; seed < 60; seed++) {
      for (const d of [0, 1]) {
        const run = new HeadlessRun(snakeDef, d, seed);
        const g = run.game as SnakeGame;
        const check = () => {
          if (g.finished) return;
          const [fx, fy] = g.fruit;
          expect(g.body.some(([x, y]) => x === fx && y === fy)).toBe(false);
          expect(g.rockSet.has(`${fx},${fy}`)).toBe(false);
          const blocked = g.blocked(true);
          blocked.delete(`${g.body[0][0]},${g.body[0][1]}`);
          const dist = distances(g.cols, g.rows, g.body[0], blocked).get(`${fx},${fy}`);
          expect(dist).toBeDefined();
        };
        check();
        // Worst case: every fruit at the max distance (9 moves) + 2 s of reaction.
        expect(g.timeLimit).toBeGreaterThan(0.5 + (g.needed * 9) / g.speed + 2);
        let eaten = g.eaten;
        run.def.testDriver.solve(g, run.stage, (dt) => {
          run.step(dt);
          if (g.eaten !== eaten) {
            eaten = g.eaten;
            check();
          }
        });
        run.destroy();
      }
    }
  });

  it('swipes turn, reversing is ignored, hitting a wall fails', () => {
    const run = new HeadlessRun(snakeDef, 0, 1);
    const g = run.game as SnakeGame;
    const s = run.stage;
    s.pointerDown(300, 500);
    s.pointerMove(200, 505);
    s.pointerUp(200, 505);
    expect(g.queue).toHaveLength(0); // left = reverse of right
    s.pointerDown(300, 500);
    s.pointerMove(305, 420);
    s.pointerUp(305, 420);
    expect(g.queue).toHaveLength(1);
    expect(g.queue[0]).toEqual({ dx: 0, dy: -1 });
    run.run(20);
    expect(run.fails).toBe(1);
  });

  it('gets harder: faster, more fruits, rocks', () => {
    const easy = new HeadlessRun(snakeDef, 0, 1).game as SnakeGame;
    const hard = new HeadlessRun(snakeDef, 1, 1).game as SnakeGame;
    expect(hard.speed).toBeGreaterThan(easy.speed);
    expect(hard.needed).toBeGreaterThan(easy.needed);
    expect(easy.rocks).toHaveLength(0);
    expect(hard.rocks.length).toBeGreaterThanOrEqual(4);
  });
});

describe('untangle', () => {
  basicContract(untangleDef);

  it('is always solvable (planar home layout) and starts tangled', () => {
    for (let seed = 0; seed < 400; seed++) {
      const d = (seed % 11) / 10;
      const height = seed % 2 ? 900 : 1300;
      const run = new HeadlessRun(untangleDef, d, seed, 'fr', 720, height);
      const g = run.game as UntangleGame;
      const { home, edges, start } = g.puzzle;
      expect(conflicts(home, edges).size, `seed ${seed}`).toBe(0);
      expect(crossingCount(start, edges), `seed ${seed}`).toBeGreaterThanOrEqual(1);
      expect(conflicts(g.pos, edges).size).toBeGreaterThan(0);
      // Connected, no duplicate wire, every dot is used.
      const keys = new Set(edges.map(([a, b]) => `${Math.min(a, b)}-${Math.max(a, b)}`));
      expect(keys.size).toBe(edges.length);
      for (let v = 0; v < home.length; v++) expect(edges.some((e) => e.includes(v))).toBe(true);
      // Dots never overlap at home nor at the start.
      for (const pts of [home, start])
        for (let i = 0; i < pts.length; i++)
          for (let j = i + 1; j < pts.length; j++)
            expect(Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y)).toBeGreaterThan(80);
      run.destroy();
    }
  });

  it('levels: 5 -> 9 dots, more wires, less time, more crossings', () => {
    let easyCross = 0;
    let hardCross = 0;
    for (let seed = 0; seed < 30; seed++) {
      const easy = new HeadlessRun(untangleDef, 0, seed).game as UntangleGame;
      const hard = new HeadlessRun(untangleDef, 1, seed).game as UntangleGame;
      expect(easy.pos).toHaveLength(5);
      expect(hard.pos).toHaveLength(9);
      expect(hard.edges.length).toBeGreaterThan(easy.edges.length);
      expect(hard.timeLimit).toBeLessThan(easy.timeLimit);
      easyCross += crossingCount(easy.pos, easy.edges);
      hardCross += crossingCount(hard.pos, hard.edges);
    }
    expect(hardCross).toBeGreaterThan(easyCross);
  });

  it('stacking dots does not count as untangled', () => {
    const run = new HeadlessRun(untangleDef, 0.5, 2);
    const g = run.game as UntangleGame;
    const stacked = g.pos.map(() => ({ x: 300, y: 500 }));
    expect(conflicts(stacked, g.edges).size).toBeGreaterThan(0);
    expect(segmentsCross({ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 10, y: 0 })).toBe(
      true,
    );
    expect(segmentsCross({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 })).toBe(
      false,
    );
    const p = untanglePuzzle(new Rng(1), 7, 9, 3, { x: 70, y: 150, w: 580, h: 700 });
    expect(p.edges.length).toBe(9);
  });

  it('dragging a dot moves it and recolors the wires; untangling wins instantly', () => {
    const run = new HeadlessRun(untangleDef, 0, 4);
    const g = run.game as UntangleGame;
    run.run(0.4);
    const before = { ...g.pos[0] };
    run.stage.pointerDown(before.x + 20, before.y + 10);
    run.stage.pointerMove(before.x + 60, before.y + 10);
    expect(g.dragging).toBe(0);
    expect(g.pos[0].x).toBeCloseTo(before.x + 40);
    run.stage.pointerUp(before.x + 60, before.y + 10);
    expect(g.dragging).toBe(-1);
    run.solve();
    expect(run.successes).toHaveLength(1);
    expect(g.wires.every((w) => !w.bad)).toBe(true);
  });
});
