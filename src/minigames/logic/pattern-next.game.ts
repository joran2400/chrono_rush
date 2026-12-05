import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import { drawShape, type ShapeKind } from '../sdk/shapes';
import type { Rng } from '../../core/rng';
import type { RectNode, StageNode, TextNode } from '../sdk/Stage';

/**
 * LA SUITE / WHAT'S NEXT - a sequence of tokens follows a hidden rule (color
 * or shape cycles, rotating arrows, number progressions...). Pick the token
 * that comes next among 4. Higher tiers combine two rules, interleave two
 * sequences or use subtler progressions, and distractors are near-misses
 * (wrong phase, off-by-one, the other interleaved sequence...).
 */
const LEVELS = [
  { count: 2, perPuzzle: 5.0, tier: 0.3 },
  { count: 2, perPuzzle: 4.8, tier: 1.2 },
  { count: 3, perPuzzle: 4.6, tier: 2.0 },
  { count: 3, perPuzzle: 4.4, tier: 3.0 },
  { count: 3, perPuzzle: 4.3, tier: 4.0 },
];

const COLORS = [NEON.cyan, NEON.magenta, NEON.yellow, NEON.green, NEON.orange, NEON.purple];
const SHAPES: ShapeKind[] = ['circle', 'square', 'triangle', 'star', 'hexagon', 'cross'];

export interface Token {
  /** 'arrow' rotates in eighths of a turn; 'num' shows a number. */
  shape: ShapeKind | 'arrow' | 'num';
  color: number;
  rot: number;
  num: number;
}

export const tokenKey = (t: Token): string =>
  t.shape === 'num'
    ? `num|${t.color}|${t.num}`
    : t.shape === 'arrow'
      ? `arrow|${t.color}|${(((t.rot % 8) + 8) % 8).toString()}`
      : `${t.shape}|${t.color}`;

export interface Puzzle {
  seq: Token[];
  answer: Token;
  choices: Token[];
  rule: string;
}

type Gen = (i: number) => Token;

interface Family {
  rule: string;
  shown: number;
  gen: Gen;
  /** Near-miss wrong answers (may contain duplicates / the answer: filtered later). */
  traps: (n: number) => Token[];
}

const mod = (a: number, m: number) => ((a % m) + m) % m;

/** Builds a rule family of the given tier (0 = obvious ... 4 = subtle). */
function family(rng: Rng, tier: number): Family {
  const cols = rng.shuffle(COLORS.map((_, i) => i));
  const shapes = rng.shuffle(SHAPES);
  const c0 = cols[0];
  const sh0 = shapes[0];
  const tok = (p: Partial<Token>): Token => ({ shape: sh0, color: c0, rot: 0, num: 0, ...p });
  const num = (n: number, color = c0): Token => tok({ shape: 'num', num: n, color });
  const arrow = (rot: number, color = c0): Token =>
    tok({ shape: 'arrow', rot: mod(rot, 8), color });
  const pick = <T>(xs: T[]) => rng.pick(xs);

  switch (tier) {
    case 0: {
      const kind = rng.int(0, 2);
      if (kind === 0) {
        const p = rng.int(2, 3);
        return {
          rule: `color-cycle-${p}`,
          shown: 5,
          gen: (i) => tok({ color: cols[i % p] }),
          traps: (n) => [
            tok({ color: cols[(n + 1) % p] }),
            tok({ color: cols[p] }),
            tok({ color: cols[(n + 1) % p], shape: shapes[1] }),
            tok({ shape: shapes[1], color: cols[n % p] }),
          ],
        };
      }
      if (kind === 1) {
        return {
          rule: 'shape-cycle-3',
          shown: 5,
          gen: (i) => tok({ shape: shapes[i % 3] }),
          traps: (n) => [
            tok({ shape: shapes[(n + 1) % 3] }),
            tok({ shape: shapes[(n + 2) % 3] }),
            tok({ shape: shapes[3] }),
            tok({ shape: shapes[n % 3], color: cols[1] }),
          ],
        };
      }
      const a = rng.int(1, 12);
      const k = rng.int(2, 6);
      return {
        rule: 'add',
        shown: 5,
        gen: (i) => num(a + k * i),
        traps: (n) => [
          num(a + k * n + 1),
          num(a + k * n - 1),
          num(a + k * (n + 1)),
          num(a + k * n + k - 2),
        ],
      };
    }
    case 1: {
      const kind = rng.int(0, 2);
      if (kind === 0) {
        return {
          rule: 'shape3-color2',
          shown: 6,
          gen: (i) => tok({ shape: shapes[i % 3], color: cols[i % 2] }),
          traps: (n) => [
            tok({ shape: shapes[n % 3], color: cols[(n + 1) % 2] }),
            tok({ shape: shapes[(n + 1) % 3], color: cols[n % 2] }),
            tok({ shape: shapes[(n + 2) % 3], color: cols[n % 2] }),
            tok({ shape: shapes[(n + 1) % 3], color: cols[(n + 1) % 2] }),
          ],
        };
      }
      if (kind === 1) {
        const dir = rng.chance(0.5) ? 2 : -2;
        const r0 = rng.int(0, 7);
        return {
          rule: 'arrow-90',
          shown: 5,
          gen: (i) => arrow(r0 + dir * i, cols[i % 2]),
          traps: (n) => [
            arrow(r0 + dir * (n - 1), cols[n % 2]),
            arrow(r0 + dir * n + 4, cols[n % 2]),
            arrow(r0 + dir * n, cols[(n + 1) % 2]),
            arrow(r0 + dir * n + 1, cols[n % 2]),
          ],
        };
      }
      if (rng.chance(0.5)) {
        const a = rng.int(1, 5);
        return {
          rule: 'double',
          shown: 5,
          gen: (i) => num(a * 2 ** i),
          traps: (n) => [
            num(a * 2 ** (n - 1) + a * 2 ** (n - 2)),
            num(a * 2 ** n + 2),
            num(a * 2 ** n - a),
            num(a * 3 * 2 ** (n - 2)),
          ],
        };
      }
      const k = rng.int(3, 9);
      const a = rng.int(5 * k, 5 * k + 20);
      return {
        rule: 'subtract',
        shown: 5,
        gen: (i) => num(a - k * i),
        traps: (n) => [
          num(a - k * n + 1),
          num(a - k * n - 1),
          num(a - k * (n - 1)),
          num(a - k * n - k),
        ],
      };
    }
    case 2: {
      const kind = rng.int(0, 2);
      if (kind === 0) {
        const step = pick([1, -1, 3, -3]);
        const r0 = rng.int(0, 7);
        return {
          rule: `arrow-${step * 45}`,
          shown: 5,
          gen: (i) => arrow(r0 + step * i, cols[i % 3]),
          traps: (n) => [
            arrow(r0 + step * n + 1, cols[n % 3]),
            arrow(r0 + step * n - 1, cols[n % 3]),
            arrow(r0 + step * n, cols[(n + 1) % 3]),
            arrow(r0 + step * (n + 1), cols[n % 3]),
          ],
        };
      }
      if (kind === 1) {
        const up = rng.int(4, 9);
        const down = rng.int(1, up - 2);
        const a = rng.int(1, 15);
        const at = (i: number) => a + Math.ceil(i / 2) * up - Math.floor(i / 2) * down;
        return {
          rule: 'alternate',
          shown: 6,
          gen: (i) => num(at(i)),
          traps: (n) => [
            num(at(n - 1) + (n % 2 ? -down : up)),
            num(at(n) + 1),
            num(at(n) - 1),
            num(at(n - 1) + up - down),
          ],
        };
      }
      return {
        rule: 'shape3-color4',
        shown: 6,
        gen: (i) => tok({ shape: shapes[i % 3], color: cols[i % 4] }),
        traps: (n) => [
          tok({ shape: shapes[n % 3], color: cols[(n + 1) % 4] }),
          tok({ shape: shapes[n % 3], color: cols[n % 2] }),
          tok({ shape: shapes[(n + 1) % 3], color: cols[n % 4] }),
          tok({ shape: shapes[n % 3], color: cols[(n + 3) % 4] }),
        ],
      };
    }
    case 3: {
      const kind = rng.int(0, 2);
      if (kind === 0) {
        // Two interleaved arithmetic sequences.
        const a = rng.int(1, 9);
        const ka = rng.int(2, 5);
        const b = rng.int(20, 40);
        const kb = -rng.int(2, 4);
        const at = (i: number) => (i % 2 ? b + kb * ((i - 1) / 2) : a + ka * (i / 2));
        return {
          rule: 'interleave-num',
          shown: 6,
          gen: (i) => num(at(i), cols[i % 2]),
          traps: (n) => [
            num(at(n + 1), cols[n % 2]),
            num(at(n - 1) + ka, cols[n % 2]),
            num(at(n) + 1, cols[n % 2]),
            num(at(n), cols[(n + 1) % 2]),
          ],
        };
      }
      if (kind === 1) {
        const a = rng.int(1, 10);
        const d0 = rng.int(1, 3);
        const at = (i: number) => a + d0 * i + (i * (i - 1)) / 2;
        return {
          rule: 'growing-diff',
          shown: 5,
          gen: (i) => num(at(i)),
          traps: (n) => [
            num(2 * at(n - 1) - at(n - 2)),
            num(at(n) + 1),
            num(at(n) - 1),
            num(at(n) + n),
          ],
        };
      }
      // Interleaved: shape cycle on even positions, rotating arrow on odd ones.
      const step = pick([2, -2, 1, -1]);
      const r0 = rng.int(0, 7);
      const at = (i: number): Token =>
        i % 2
          ? arrow(r0 + step * ((i - 1) / 2), cols[1])
          : tok({ shape: shapes[(i / 2) % 3], color: cols[0] });
      return {
        rule: 'interleave-shape-arrow',
        shown: 6,
        gen: at,
        traps: (n) => [
          at(n + 1),
          tok({ shape: shapes[(n / 2 + 1) % 3], color: cols[0] }),
          tok({ shape: shapes[(n / 2) % 3], color: cols[1] }),
          tok({ shape: shapes[(n / 2 + 2) % 3], color: cols[0] }),
        ],
      };
    }
    default: {
      const kind = rng.int(0, 2);
      if (kind === 0) {
        const a = rng.int(1, 4);
        const b = rng.int(a, a + 4);
        const fib = [a, b];
        for (let i = 2; i < 8; i++) fib.push(fib[i - 1] + fib[i - 2]);
        return {
          rule: 'fibonacci',
          shown: 6,
          gen: (i) => num(fib[i]),
          traps: (n) => [
            num(2 * fib[n - 1] - fib[n - 2]),
            num(fib[n] + 1),
            num(fib[n] - 1),
            num(fib[n - 1] * 2),
          ],
        };
      }
      if (kind === 1) {
        // Arrow turning by 1, 2, 3... eighths; color cycle of 3.
        const r0 = rng.int(0, 7);
        const dir = rng.chance(0.5) ? 1 : -1;
        const at = (i: number) => r0 + (dir * (i * (i + 1))) / 2;
        return {
          rule: 'arrow-accelerating',
          shown: 5,
          gen: (i) => arrow(at(i), cols[i % 3]),
          traps: (n) => [
            arrow(at(n - 1) + dir * (n - 1), cols[n % 3]),
            arrow(at(n) + dir, cols[n % 3]),
            arrow(at(n), cols[(n + 1) % 3]),
            arrow(at(n) - dir, cols[n % 3]),
          ],
        };
      }
      // Interleaved: x2 on even positions, -k on odd ones, with alternating colors.
      const a = rng.int(1, 3);
      const b = rng.int(30, 60);
      const k = rng.int(3, 7);
      const at = (i: number) => (i % 2 ? b - k * ((i - 1) / 2) : a * 2 ** (i / 2));
      return {
        rule: 'interleave-double-sub',
        shown: 6,
        gen: (i) => num(at(i), cols[i % 2]),
        traps: (n) => [
          num(at(n + 1), cols[n % 2]),
          num(at(n) + a, cols[n % 2]),
          num(at(n - 2) * 3, cols[n % 2]),
          num(at(n), cols[(n + 1) % 2]),
        ],
      };
    }
  }
}

/** A puzzle with 4 distinct choices (the answer + 3 near-misses). */
export function makePuzzle(rng: Rng, tier: number): Puzzle {
  const f = family(rng, tier);
  const seq: Token[] = [];
  for (let i = 0; i < f.shown; i++) seq.push(f.gen(i));
  const answer = f.gen(f.shown);
  const keys = new Set([tokenKey(answer)]);
  const wrong: Token[] = [];
  const add = (t: Token) => {
    if (wrong.length >= 3 || (t.shape === 'num' && (t.num < 0 || t.num > 999))) return;
    const k = tokenKey(t);
    if (keys.has(k)) return;
    keys.add(k);
    wrong.push(t);
  };
  for (const t of f.traps(f.shown)) add(t);
  // Fillers if traps collided: neighbours of the answer.
  for (let d = 1; wrong.length < 3 && d < 20; d++) {
    if (answer.shape === 'num') {
      add({ ...answer, num: answer.num + d });
      add({ ...answer, num: answer.num - d });
    } else if (answer.shape === 'arrow') {
      add({ ...answer, rot: mod(answer.rot + d, 8) });
    } else {
      add({ ...answer, shape: SHAPES[(SHAPES.indexOf(answer.shape) + d) % SHAPES.length] });
    }
  }
  const choices = rng.shuffle([answer, ...wrong]);
  return { seq, answer, choices, rule: f.rule };
}

export class PatternNextGame extends MiniGame {
  puzzles: Puzzle[] = [];
  index = 0;
  buttons: RectNode[] = [];
  /** Waiting for the next puzzle to appear (taps ignored). */
  busy = false;
  private nodes: StageNode[] = [];
  private dots: StageNode[] = [];
  private slot!: RectNode;
  private slotMark!: TextNode;

  protected setup(): void {
    const p = levelParams(LEVELS, this.difficulty);
    const count = Math.round(p.count);
    this.timeLimit = count * p.perPuzzle;
    for (let i = 0; i < count; i++) {
      // Mostly the current tier, sometimes the one below.
      const base = Math.floor(p.tier);
      const tier = this.rng.chance(p.tier - base + 0.6) ? Math.min(4, base) : Math.max(0, base - 1);
      this.puzzles.push(makePuzzle(this.rng, tier));
    }
    for (let i = 0; i < count; i++) {
      this.dots.push(
        this.stage.circle(this.stage.cx + (i - (count - 1) / 2) * 40, 60, 11, {
          fill: mix(NEON.panelLight, NEON.bg, 0.2),
        }),
      );
    }
    this.show();
  }

  get correctIndex(): number {
    const pz = this.puzzles[Math.min(this.index, this.puzzles.length - 1)];
    return pz.choices.indexOf(pz.answer);
  }

  private drawToken(t: Token, x: number, y: number, size: number): StageNode[] {
    const color = COLORS[t.color];
    if (t.shape === 'num') {
      const bg = this.stage.rect(x, y, size, size, {
        fill: color,
        radius: size * 0.3,
        shine: true,
        shadow: 5,
      });
      const label = this.stage.text(x, y, String(t.num), {
        size: size * (t.num >= 100 ? 0.36 : 0.46),
        color: NEON.bg,
      });
      return [bg, label];
    }
    if (t.shape === 'arrow') {
      const r = size / 2;
      const a = this.stage.poly(
        x,
        y,
        [
          0,
          -r,
          r * 0.72,
          -r * 0.05,
          r * 0.26,
          -r * 0.05,
          r * 0.26,
          r,
          -r * 0.26,
          r,
          -r * 0.26,
          -r * 0.05,
          -r * 0.72,
          -r * 0.05,
        ],
        { fill: color, stroke: mix(color, NEON.white, 0.35), strokeWidth: 3 },
      );
      a.rotation = (t.rot * Math.PI) / 4;
      return [a];
    }
    const shine = t.shape === 'circle' || t.shape === 'square';
    return [drawShape(this.stage, t.shape, x, y, size, { fill: color, shadow: 5, shine })];
  }

  private pop(nodes: StageNode[], delay: number): void {
    for (const n of nodes) {
      const sx = n.scaleX;
      n.scale = sx * 0.3;
      n.alpha = 0;
      this.stage.tween(n, { scale: sx, alpha: 1 }, 0.28, 'backOut', undefined, delay);
    }
  }

  private show(): void {
    for (const n of this.nodes) n.destroy();
    this.nodes = [];
    this.buttons = [];
    const { stage } = this;
    const pz = this.puzzles[this.index];
    this.dots[this.index]?.setStyle({ fill: NEON.cyan, shine: true });

    // Sequence strip.
    const slots = pz.seq.length + 1;
    const cell = Math.min(108, (stage.width - 40) / slots);
    const token = cell * 0.78;
    const rowY = Math.max(190, stage.height * 0.26);
    const strip = stage.rect(stage.cx, rowY, cell * slots + 24, cell + 36, {
      fill: mix(NEON.panel, NEON.bg, 0.1),
      radius: 28,
      shadow: 8,
    });
    this.nodes.push(strip);
    const x0 = stage.cx - (cell * slots) / 2 + cell / 2;
    pz.seq.forEach((t, i) => {
      const ns = this.drawToken(t, x0 + i * cell, rowY, token);
      this.nodes.push(...ns);
      this.pop(ns, i * 0.04);
    });
    const sx = x0 + pz.seq.length * cell;
    this.slot = stage.rect(sx, rowY, token, token, {
      fill: mix(NEON.panelLight, NEON.bg, 0.3),
      radius: token * 0.3,
      stroke: NEON.white,
      strokeWidth: 4,
      strokeAlpha: 0.6,
    });
    this.slotMark = stage.text(sx, rowY, '?', { size: token * 0.6, color: NEON.white });
    this.nodes.push(this.slot, this.slotMark);
    this.pop([this.slot, this.slotMark], pz.seq.length * 0.04);

    // Choices: 2 x 2 big buttons.
    const bw = Math.min(300, (stage.width - 80) / 2);
    const bh = Math.min(210, (stage.height - rowY - 120) / 2 - 24);
    const top = rowY + cell / 2 + 70;
    pz.choices.forEach((t, i) => {
      const x = stage.cx + (i % 2 ? 1 : -1) * (bw / 2 + 14);
      const y = top + Math.floor(i / 2) * (bh + 28) + bh / 2;
      const btn = stage.rect(x, y, bw, bh, {
        fill: mix(NEON.panel, NEON.white, 0.06),
        radius: 30,
        shadow: 8,
        stroke: NEON.white,
        strokeWidth: 0,
      });
      btn.hitPadding = 10;
      btn.setTag('choice', { index: i });
      btn.onTap(() => this.answer(i));
      const ns = this.drawToken(t, x, y, Math.min(bh * 0.62, 130));
      this.buttons.push(btn);
      this.nodes.push(btn, ...ns);
      this.pop([btn, ...ns], 0.15 + i * 0.05);
    });
  }

  private answer(i: number): void {
    if (this.finished || this.busy) return;
    const btn = this.buttons[i];
    if (i !== this.correctIndex) {
      btn.setStyle({ fill: NEON.red, strokeWidth: 0 });
      this.buttons[this.correctIndex].setStyle({ stroke: NEON.green, strokeWidth: 8 });
      this.stage.tween(btn, { scale: 0.9 }, 0.15, 'quadOut');
      this.lose();
      return;
    }
    this.ctx.sfx('pop');
    this.ctx.haptic('light');
    btn.setStyle({ fill: mix(NEON.green, NEON.panel, 0.45), stroke: NEON.green, strokeWidth: 6 });
    this.stage.tween(btn, { scale: 1.06 }, 0.2, 'backOut');
    this.slot.setStyle({ stroke: NEON.green, strokeAlpha: 1 });
    this.slotMark.visible = false;
    const pz = this.puzzles[this.index];
    const ns = this.drawToken(pz.answer, this.slot.x, this.slot.y, this.slot.w);
    this.nodes.push(...ns);
    this.pop(ns, 0);
    this.stage.burst(this.slot.x, this.slot.y, NEON.green, 12, 300);
    this.index++;
    if (this.index >= this.puzzles.length) {
      this.win(this.elapsed < this.timeLimit * 0.55);
      return;
    }
    this.busy = true;
    this.stage.delay(0.35, () => {
      this.busy = false;
      this.show();
    });
  }
}

export default defineMiniGame({
  id: 'pattern-next',
  name: { fr: 'La suite', en: "What's Next" },
  category: 'logic',
  instruction: { fr: 'Trouve ce qui vient ensuite !', en: 'What comes next?' },
  help: {
    fr: "Trouve la règle de la suite et choisis l'élément qui vient ensuite.",
    en: 'Find the rule of the sequence and pick what comes next.',
  },
  create: () => new PatternNextGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.2),
  simulateDuration: (skill, d) => {
    const p = levelParams(LEVELS, d);
    return Math.round(p.count) * p.perPuzzle * (0.85 - 0.4 * skill);
  },
  testDriver: {
    solve(game, stage, step) {
      const g = game as PatternNextGame;
      step(0.3);
      for (let i = 0; i < 10 && !g.finished; i++) {
        stage.tap(g.buttons[g.correctIndex]);
        step(0.5);
      }
    },
    fail(game, stage, step) {
      const g = game as PatternNextGame;
      step(0.3);
      stage.tap(g.buttons[(g.correctIndex + 1) % g.buttons.length]);
      step(0.05);
    },
  },
});
