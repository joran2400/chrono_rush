import { describe, expect, it } from 'vitest';
import penaltyDef, {
  GOAL_W,
  HAND_REACH,
  KEEPER_RANGE_MAX,
  KR,
  keeperCovers,
  openCorner,
  type PenaltyGame,
} from '../../src/minigames/arcade/penalty.game';
import basketDef, {
  BALL_R,
  physStep,
  type Ball,
  type BasketGame,
} from '../../src/minigames/precision/basket.game';
import holeDef, {
  DUCK_H,
  HOLES,
  JUMP_H,
  JUMP_T,
  MIN_GAP,
  STAND_H,
  type HoleWallGame,
} from '../../src/minigames/dodge/hole-wall.game';
import { HeadlessRun } from '../../src/minigames/sdk/harness';
import type { MiniGameDefinition } from '../../src/minigames/sdk/types';

const DIFFS = [0, 0.25, 0.5, 0.75, 1, 1.25];
const HEIGHTS = [900, 1100, 1300];

function driverWins(def: MiniGameDefinition, seeds: number): void {
  for (const d of DIFFS) {
    for (let seed = 0; seed < seeds; seed++) {
      const h = HEIGHTS[seed % HEIGHTS.length];
      const run = new HeadlessRun(def, d, seed, 'fr', 720, h);
      let maxNodes = run.stage.nodes.length;
      run.def.testDriver.solve(run.game, run.stage, (dt) => {
        run.step(dt);
        maxNodes = Math.max(maxNodes, run.stage.nodes.length);
      });
      const tag = `${def.id} d=${d} seed=${seed} h=${h}`;
      expect(run.successes, tag).toHaveLength(1);
      expect(run.fails, tag).toBe(0);
      expect(maxNodes, tag).toBeLessThan(260);
      run.destroy();
      expect(run.stage.isEmpty).toBe(true);
    }
  }
}

describe('penalty', () => {
  it('the driver scores enough goals at every difficulty', () => driverWins(penaltyDef, 30));

  it('the far top corner is out of reach of the keeper, wherever he dives', () => {
    // Keeper starts anywhere on his line, dives at most KEEPER_RANGE_MAX sideways,
    // at any tilt and height: he never covers the open corner.
    const goalLine = 500;
    const goalTop = goalLine - 230;
    const baseY = goalLine - 74;
    const cx = 360;
    for (let kx0 = cx - 100; kx0 <= cx + 100; kx0 += 10) {
      const side = kx0 <= cx ? 1 : -1;
      const corner = { x: cx + side * (GOAL_W / 2 - 46), y: goalTop + 46 };
      for (let dx = -KEEPER_RANGE_MAX; dx <= KEEPER_RANGE_MAX; dx += 6) {
        for (let y = baseY - 50; y <= goalLine - KR; y += 6) {
          for (let rot = -1.5; rot <= 1.5; rot += 0.05) {
            expect(keeperCovers(kx0 + dx, y, rot, corner.x, corner.y)).toBe(false);
          }
        }
      }
    }
    expect(HAND_REACH).toBeGreaterThan(80);
  }, 30_000);

  it('a central shot is saved by a keeper standing in the middle', () => {
    expect(keeperCovers(360, 426, 0, 360, 400)).toBe(true);
  });

  it('can be lost by shooting over the bar', () => {
    for (const d of DIFFS) {
      const run = new HeadlessRun(penaltyDef, d, 3);
      run.failIt();
      expect(run.fails).toBe(1);
      run.destroy();
    }
  });

  it('aims the driver at the side away from the keeper', () => {
    const run = new HeadlessRun(penaltyDef, 0.8, 9);
    const g = run.game as PenaltyGame;
    g.keeper.x = run.stage.cx - 40;
    expect(openCorner(g, run.stage.cx).x).toBeGreaterThan(run.stage.cx);
    g.keeper.x = run.stage.cx + 40;
    expect(openCorner(g, run.stage.cx).x).toBeLessThan(run.stage.cx);
    run.destroy();
  });
});

describe('basket', () => {
  it('the driver sinks the baskets at every difficulty', () => driverWins(basketDef, 24));

  it('a ball dropped straight through the hoop scores without touching the rim', () => {
    const hoop = { x: 500, y: 400, gap: 100 };
    const b: Ball = { x: 500, y: 300, vx: 0, vy: 0, touched: false, scored: false, floor: 0 };
    let scored = false;
    for (let i = 0; i < 240 && !scored; i++) scored = physStep(b, hoop, 1000, 1 / 240) === 'score';
    expect(scored).toBe(true);
    expect(b.touched).toBe(false);
  });

  it('a ball dropped on the rim bounces off it', () => {
    const hoop = { x: 500, y: 400, gap: 100 };
    const b: Ball = { x: 450, y: 300, vx: 0, vy: 0, touched: false, scored: false, floor: 0 };
    let minVy = 0;
    for (let i = 0; i < 240; i++) {
      physStep(b, hoop, 1000, 1 / 240);
      minVy = Math.min(minVy, b.vy);
    }
    expect(b.touched).toBe(true);
    expect(minVy).toBeLessThan(0);
  });

  it('a ball that ends up dropping through the net always counts (rim bounces too)', () => {
    const hoop = { x: 500, y: 400, gap: 110 };
    for (let x0 = 400; x0 <= 600; x0 += 1.5) {
      for (const vx of [-120, 0, 120, 260]) {
        const b: Ball = { x: x0, y: 250, vx, vy: 0, touched: false, scored: false, floor: 0 };
        let throughNet = false;
        for (let i = 0; i < 400 && b.floor === 0; i++) {
          physStep(b, hoop, 1000, 1 / 240);
          // Center well inside the rim and below it, falling: visibly in the net.
          if (Math.abs(b.x - hoop.x) < hoop.gap / 2 - 4 && b.y > hoop.y + 20 && b.y < hoop.y + 40)
            throughNet = true;
        }
        if (throughNet) expect(b.scored, `x0=${x0} vx=${vx}`).toBe(true);
      }
    }
  });

  it('a hoop rising onto a falling ball still counts the basket', () => {
    let missed = 0;
    for (let k = 0; k < 200; k++) {
      const b: Ball = {
        x: 500,
        y: 300 + k * 0.01,
        vx: 0,
        vy: 300,
        touched: false,
        scored: false,
        floor: 0,
      };
      for (let i = 0; i < 400 && !b.scored && b.floor === 0; i++) {
        // The hoop climbs 1.2 units per sub-step (fast drifting hoop).
        physStep(b, { x: 500, y: 420 - i * 1.2, gap: 110 }, 1000, 1 / 240);
      }
      if (!b.scored) missed++;
    }
    expect(missed).toBe(0);
  });

  it('the ball never sinks through the floor', () => {
    const hoop = { x: 500, y: 400, gap: 100 };
    const b: Ball = { x: 100, y: 300, vx: 300, vy: 900, touched: false, scored: false, floor: 0 };
    for (let i = 0; i < 2000; i++) {
      physStep(b, hoop, 900, 1 / 240);
      expect(b.y + BALL_R).toBeLessThanOrEqual(900 + 1e-6);
    }
    expect(b.floor).toBeGreaterThan(0);
  });

  it('the predictor matches the real flight', () => {
    for (let seed = 0; seed < 10; seed++) {
      const run = new HeadlessRun(basketDef, 0.9, seed);
      const g = run.game as BasketGame;
      run.run(0.3);
      const vx = 420 + seed * 15;
      const vy = -1150;
      const pred = g.predict(vx, vy);
      const made = g.made;
      const sx = run.stage.cx;
      const sy = 500;
      run.stage.pointerDown(sx, sy);
      run.stage.pointerUp(sx - vx / 5.6, sy - vy / 5.6);
      run.run(3.5);
      expect(g.made - made > 0, `seed ${seed}`).toBe(pred !== 'miss');
      run.destroy();
    }
  });
});

describe('hole-wall', () => {
  it('the driver clears every wall at every difficulty', () => driverWins(holeDef, 30));

  it('walls are spaced enough to react and the first one forces a move', () => {
    for (const d of DIFFS) {
      for (let seed = 0; seed < 40; seed++) {
        const run = new HeadlessRun(holeDef, d, seed);
        const g = run.game as HoleWallGame;
        expect(g.walls[0].lane).not.toBe(g.lane);
        for (let i = 1; i < g.walls.length; i++) {
          expect(g.walls[i].at - g.walls[i - 1].at).toBeGreaterThanOrEqual(MIN_GAP - 1e-9);
        }
        run.destroy();
      }
    }
  });

  it('each hole needs its own pose', () => {
    const fits = (span: [number, number], kind: keyof typeof HOLES) =>
      span[0] >= HOLES[kind][0] && span[1] <= HOLES[kind][1];
    const stand: [number, number] = [0, STAND_H];
    const duck: [number, number] = [0, DUCK_H];
    const apex: [number, number] = [JUMP_H, JUMP_H + STAND_H];
    expect(fits(stand, 'stand')).toBe(true);
    expect(fits(stand, 'duck')).toBe(false);
    expect(fits(stand, 'jump')).toBe(false);
    expect(fits(duck, 'duck')).toBe(true);
    expect(fits(duck, 'jump')).toBe(false);
    expect(fits(apex, 'jump')).toBe(true);
    expect(fits(apex, 'stand')).toBe(false);
    // The jump window (hero above the raised hole's sill) lasts a fair moment.
    let inside = 0;
    for (let t = 0; t < JUMP_T; t += 0.001) {
      const u = t / JUMP_T;
      const y = 4 * JUMP_H * u * (1 - u);
      if (fits([y, y + STAND_H], 'jump')) inside += 0.001;
    }
    expect(inside).toBeGreaterThan(0.35);
  });

  it('standing still crashes into the first wall', () => {
    for (const d of DIFFS) {
      const run = new HeadlessRun(holeDef, d, 5);
      run.run(20);
      expect(run.fails).toBe(1);
      run.destroy();
    }
  });
});
