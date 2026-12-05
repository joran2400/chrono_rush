import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';
import { MiniGameRegistry } from '../../src/minigames/registry';
import { HeadlessRun } from '../../src/minigames/sdk/harness';
import {
  countSolutions as sudokuSolutions,
  makePuzzle as sudokuPuzzle,
  randomSolution,
  wrongDigitFor,
  type MiniSudokuGame,
} from '../../src/minigames/logic/mini-sudoku.game';
import {
  flow,
  rotateMask,
  tileMask,
  type PipeConnectGame,
} from '../../src/minigames/logic/pipe-connect.game';
import {
  makePuzzle as patternPuzzle,
  tokenKey,
  type PatternNextGame,
} from '../../src/minigames/logic/pattern-next.game';
import {
  cluesOf,
  countSolutions as nonogramSolutions,
  runsOf,
  type MiniNonogramGame,
} from '../../src/minigames/logic/mini-nonogram.game';

const IDS = ['mini-sudoku', 'pipe-connect', 'pattern-next', 'mini-nonogram'];
const get = (id: string) => MiniGameRegistry.get(id);

describe('logic games: registration and drivers', () => {
  it('are all registered in the logic category with >= 7 s limits', () => {
    for (const id of IDS) {
      expect(get(id).category).toBe('logic');
      for (const d of [0, 1]) {
        const run = new HeadlessRun(get(id), d, 3);
        expect(run.game.timeLimit).toBeGreaterThanOrEqual(7);
        // mini-sudoku is deliberately relaxed (20 s at level 0).
        expect(run.game.timeLimit).toBeLessThanOrEqual(id === 'mini-sudoku' ? 20 : 18);
        run.destroy();
      }
    }
  });

  it.each(IDS)('%s: the driver wins over many seeds at every difficulty', (id) => {
    for (const d of [0, 0.1, 0.3, 0.5, 0.7, 0.9, 1]) {
      for (let seed = 0; seed < 25; seed++) {
        const run = new HeadlessRun(get(id), d, seed);
        run.solve();
        expect(run.successes, `${id} d=${d} seed=${seed}`).toHaveLength(1);
        expect(run.fails).toBe(0);
        run.destroy();
      }
    }
  });

  it.each(IDS)('%s: wins within the time limit and the fail path loses', (id) => {
    for (let seed = 0; seed < 10; seed++) {
      const run = new HeadlessRun(get(id), seed / 9, seed);
      run.solve();
      expect(run.game.elapsed).toBeLessThan(run.game.timeLimit);
      run.destroy();
      const lose = new HeadlessRun(get(id), seed / 9, seed);
      lose.failIt();
      expect(lose.fails).toBe(1);
      lose.destroy();
    }
  });

  it.each(IDS)('%s: tap targets are at least 90 units wide', (id) => {
    for (const d of [0, 1]) {
      const run = new HeadlessRun(get(id), d, 5, 'fr', 720, 900);
      run.run(0.6);
      const targets = run.stage.nodes.filter((n) => n.interactive);
      expect(targets.length).toBeGreaterThan(0);
      for (const n of targets) {
        if (n.kind !== 'rect') continue;
        const r = n as unknown as { w: number; h: number };
        expect(Math.min(r.w, r.h) + 2 * n.hitPadding).toBeGreaterThanOrEqual(90);
      }
      // Everything stays on screen.
      for (const n of run.stage.nodes) {
        expect(n.y).toBeGreaterThan(0);
        expect(n.y).toBeLessThan(900);
      }
      run.destroy();
    }
  });
});

describe('mini-sudoku', () => {
  it('builds valid solutions and unique puzzles', () => {
    for (let seed = 0; seed < 200; seed++) {
      const rng = new Rng(seed);
      const sol = randomSolution(rng);
      for (let i = 0; i < 4; i++) {
        expect(new Set(sol[i]).size).toBe(4);
        expect(new Set(sol.map((r) => r[i])).size).toBe(4);
        const br = Math.floor(i / 2) * 2;
        const bc = (i % 2) * 2;
        expect(
          new Set([sol[br][bc], sol[br][bc + 1], sol[br + 1][bc], sol[br + 1][bc + 1]]).size,
        ).toBe(4);
      }
      const pz = sudokuPuzzle(rng, sol, 11);
      expect(sudokuSolutions(pz)).toBe(1);
      expect(pz.flat().filter((v) => v === 0).length).toBeGreaterThanOrEqual(10);
    }
  });

  it('empty cells grow with difficulty, puzzles are unique and match their solution', () => {
    for (let seed = 0; seed < 40; seed++) {
      const easy = new HeadlessRun(get('mini-sudoku'), 0, seed).game as MiniSudokuGame;
      const hard = new HeadlessRun(get('mini-sudoku'), 1, seed).game as MiniSudokuGame;
      const holes = (g: MiniSudokuGame) => g.puzzle.flat().filter((v) => v === 0).length;
      expect(holes(easy)).toBe(5);
      expect(holes(hard)).toBe(10);
      for (const g of [easy, hard]) {
        expect(sudokuSolutions(g.puzzle)).toBe(1);
        g.puzzle.forEach((row, r) => row.forEach((v, c) => v && expect(v).toBe(g.solution[r][c])));
      }
    }
  });

  it('is relaxed: ~20 s and 3 lives at level 0, ~15 s and 2 lives at the top', () => {
    const easy = new HeadlessRun(get('mini-sudoku'), 0, 1).game as MiniSudokuGame;
    const hard = new HeadlessRun(get('mini-sudoku'), 1, 1).game as MiniSudokuGame;
    expect(easy.timeLimit).toBe(20);
    expect(easy.lives).toBe(3);
    expect(hard.timeLimit).toBe(15);
    expect(hard.lives).toBe(2);
  });

  it('any empty cell can be selected, then filled from the pad', () => {
    const run = new HeadlessRun(get('mini-sudoku'), 1, 4);
    const g = run.game as MiniSudokuGame;
    run.run(0.4);
    const empties = g.cells.filter((c) => !c.given);
    const target = empties[empties.length - 1];
    run.stage.tap(target.bg);
    expect(g.selected).toBe(target);
    // Tapping another empty cell moves the selection.
    run.stage.tap(empties[0].bg);
    expect(g.selected).toBe(empties[0]);
    run.stage.tap(target.bg);
    run.stage.tap(run.stage.find('pad')[g.solution[target.r][target.c] - 1]);
    expect(g.board[target.r][target.c]).toBe(g.solution[target.r][target.c]);
    expect(g.selected).toBeNull();
    expect(g.mistakes).toBe(0);
  });

  it('pad first: an armed digit fills the tapped cells', () => {
    const run = new HeadlessRun(get('mini-sudoku'), 0.5, 6);
    const g = run.game as MiniSudokuGame;
    run.run(0.4);
    const cell = g.cells.find((c) => !c.given)!;
    const d = g.solution[cell.r][cell.c];
    run.stage.tap(run.stage.find('pad')[d - 1]);
    expect(g.armed).toBe(d);
    run.stage.tap(cell.bg);
    expect(g.board[cell.r][cell.c]).toBe(d);
  });

  it('a wrong digit shakes, costs a life and leaves the cell empty; lives run out', () => {
    const run = new HeadlessRun(get('mini-sudoku'), 0, 2);
    const g = run.game as MiniSudokuGame;
    run.run(0.4);
    const pad = run.stage.find('pad');
    for (let i = 1; i <= 3; i++) {
      const cell = g.cells.find((c) => !g.board[c.r][c.c] && wrongDigitFor(g, c.r, c.c))!;
      run.stage.tap(cell.bg);
      run.stage.tap(pad[wrongDigitFor(g, cell.r, cell.c) - 1]);
      expect(g.board[cell.r][cell.c]).toBe(0);
      expect(g.mistakes).toBe(i);
      expect(run.fails).toBe(i === 3 ? 1 : 0);
      run.run(0.5);
    }
  });

  it('digits used 4 times are dimmed on the pad and ignored', () => {
    for (let seed = 0; seed < 20; seed++) {
      const run = new HeadlessRun(get('mini-sudoku'), 0, seed);
      const g = run.game as MiniSudokuGame;
      run.run(0.6);
      for (const key of g.keys) {
        expect(key.dimmed).toBe(g.used(key.digit) === 4);
      }
      const full = g.keys.find((k) => g.used(k.digit) === 4);
      if (full) {
        run.stage.tap(g.cells.find((c) => !c.given)!.bg);
        run.stage.tap(full.btn);
        expect(g.mistakes).toBe(0);
      }
      run.destroy();
    }
  });
});

describe('pipe-connect', () => {
  it('boards start unsolved and the generated path solves them', () => {
    for (let seed = 0; seed < 150; seed++) {
      const g = new HeadlessRun(get('pipe-connect'), (seed % 11) / 10, seed)
        .game as PipeConnectGame;
      const b = g.board;
      expect(flow(b).done).toBe(false);
      expect(b.path[0]).toEqual([b.srcRow, 0]);
      expect(b.path[b.path.length - 1]).toEqual([b.dstRow, b.cols - 1]);
      for (const [r, c] of b.path) {
        const t = b.tiles[r * b.cols + c];
        t.rot = t.target!;
      }
      expect(flow(b).done).toBe(true);
    }
  });

  it('paths get longer and boards bigger with difficulty', () => {
    let easy = 0;
    let hard = 0;
    for (let seed = 0; seed < 40; seed++) {
      easy += (new HeadlessRun(get('pipe-connect'), 0, seed).game as PipeConnectGame).board.path
        .length;
      hard += (new HeadlessRun(get('pipe-connect'), 1, seed).game as PipeConnectGame).board.path
        .length;
    }
    expect(hard).toBeGreaterThan(easy * 1.3);
    expect(rotateMask(1 | 2, 1)).toBe(2 | 4);
    expect(tileMask({ r: 0, c: 0, kind: null, rot: 0, target: null })).toBe(0);
  });
});

describe('pattern-next', () => {
  it('every tier yields 4 distinct choices containing the answer', () => {
    for (let tier = 0; tier <= 4; tier++) {
      for (let seed = 0; seed < 300; seed++) {
        const pz = patternPuzzle(new Rng(seed * 7 + tier), tier);
        expect(pz.choices).toHaveLength(4);
        expect(new Set(pz.choices.map(tokenKey)).size).toBe(4);
        expect(pz.choices.map(tokenKey)).toContain(tokenKey(pz.answer));
        expect(pz.seq.length).toBeGreaterThanOrEqual(5);
        for (const t of [...pz.seq, ...pz.choices]) {
          if (t.shape === 'num') {
            expect(t.num).toBeGreaterThanOrEqual(0);
            expect(t.num).toBeLessThan(1000);
          }
        }
      }
    }
  });

  it('a wrong answer loses immediately', () => {
    const run = new HeadlessRun(get('pattern-next'), 0, 1);
    run.failIt();
    expect(run.fails).toBe(1);
    const hard = new HeadlessRun(get('pattern-next'), 1, 1).game as PatternNextGame;
    expect(hard.puzzles.length).toBe(3);
  });
});

describe('mini-nonogram', () => {
  it('pictures always have exactly one solution', () => {
    for (let seed = 0; seed < 120; seed++) {
      const d = (seed % 11) / 10;
      const g = new HeadlessRun(get('mini-nonogram'), d, seed).game as MiniNonogramGame;
      expect(nonogramSolutions(g.clues)).toBe(1);
      expect(cluesOf(g.picture)).toEqual(g.clues);
      expect(g.picture.flat().some(Boolean)).toBe(true);
    }
  });

  it('runs are computed left to right', () => {
    expect(runsOf([true, true, false, true])).toEqual([2, 1]);
    expect(runsOf([false, false])).toEqual([0]);
  });

  it('grid is 4x4 at difficulty 0 and 5x5 at difficulty 1', () => {
    expect((new HeadlessRun(get('mini-nonogram'), 0, 1).game as MiniNonogramGame).n).toBe(4);
    expect((new HeadlessRun(get('mini-nonogram'), 1, 1).game as MiniNonogramGame).n).toBe(5);
  });

  it('drag-paints several cells: the first cell decides fill or erase', () => {
    const run = new HeadlessRun(get('mini-nonogram'), 1, 3);
    const g = run.game as MiniNonogramGame;
    run.step(0.4);
    const at = (r: number, c: number) => {
      const n = g.cells[r][c];
      return [n.x, n.y] as const;
    };
    // Avoid solving by accident: paint a full row then erase it.
    run.stage.pointerDown(...at(0, 0));
    for (let c = 1; c < g.n; c++) run.stage.pointerMove(...at(0, c));
    run.stage.pointerUp(...at(0, g.n - 1));
    if (!g.finished) {
      expect(g.grid[0].every(Boolean)).toBe(true);
      // Starting on a filled cell erases along the drag (one fast swipe).
      run.stage.pointerDown(...at(0, g.n - 1));
      run.stage.pointerMove(...at(0, 0));
      run.stage.pointerUp(...at(0, 0));
      expect(g.grid[0].some(Boolean)).toBe(false);
      // A plain tap still toggles a single cell.
      run.stage.tap(g.cells[1][1]);
      expect(g.grid[1][1]).toBe(true);
      expect(g.grid.flat().filter(Boolean)).toHaveLength(1);
    }
    run.destroy();
  });
});
