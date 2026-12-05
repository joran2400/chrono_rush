import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { choiceButtons, markRight, markWrong, type ChoiceButton } from '../sdk/choices';
import { levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { RectNode, Stage, StageNode, TextNode } from '../sdk/Stage';
import type { Lang } from '../sdk/types';
import { FLAG_BY_ID, FLAG_TWINS, FLAGS, type FlagDef } from './data/flags';
import { OUTLINES, type OutlineDef } from './data/outlines';

/**
 * DRAPEAUX & PAYS / FLAGS - three kinds of questions, mixed:
 *  - a flag is shown: pick the country among 4 names;
 *  - a country is named: pick its flag among 4 drawn flags;
 *  - (higher levels) a country outline is shown: pick the country.
 * Higher levels: more questions, less time, rarer countries and look-alike
 * distractors (Nordic crosses, tricolors...). Twins (Romania / Chad,
 * Indonesia / Monaco) are never offered together.
 */
const LEVELS = [
  { count: 2, per: 5.5, tier: 1, similar: 0, outline: 0, pick: 0.35 },
  { count: 2, per: 5, tier: 1.6, similar: 0.35, outline: 0, pick: 0.45 },
  { count: 3, per: 4.6, tier: 2.2, similar: 0.55, outline: 0.2, pick: 0.5 },
  { count: 3, per: 4.2, tier: 2.7, similar: 0.75, outline: 0.28, pick: 0.5 },
  { count: 4, per: 3.8, tier: 3, similar: 0.9, outline: 0.33, pick: 0.5 },
];

const TEXT: Record<Lang, { which: string; flagOf: string; shape: string }> = {
  fr: { which: 'Quel pays ?', flagOf: 'Le drapeau de…', shape: 'Quel pays a cette forme ?' },
  en: { which: 'Which country?', flagOf: 'The flag of…', shape: 'Which country is this?' },
};

export type QuestionKind = 'name' | 'pick' | 'outline';

export interface FlagQuestion {
  kind: QuestionKind;
  answer: string;
  /** Country ids of the 4 options, in display order. */
  options: string[];
}

/** Draws a flag fitted in (maxW x maxH) centered on (cx, cy). Returns its nodes. */
export function drawFlag(
  stage: Stage,
  def: FlagDef,
  cx: number,
  cy: number,
  maxW: number,
  maxH: number,
  depth: number,
): StageNode[] {
  const s = Math.min(maxW / def.ratio, maxH);
  const w = def.ratio * s;
  const fx = cx - w / 2;
  const fy = cy - s / 2;
  const nodes: StageNode[] = [];
  const add = (n: StageNode) => {
    n.setDepth(depth + nodes.length * 0.001);
    nodes.push(n);
  };
  for (const pr of def.prims) {
    if ('r' in pr) {
      const [x, y, rw, rh] = pr.r;
      if (pr.rot !== undefined) {
        const n = stage.rect(fx + (x + rw / 2) * s, fy + (y + rh / 2) * s, rw * s, rh * s, {
          fill: pr.c,
        });
        n.rotation = pr.rot;
        add(n);
      } else {
        // Expand by half a pixel (clamped to the flag) so bands never show seams.
        const x0 = Math.max(fx, fx + x * s - 0.5);
        const y0 = Math.max(fy, fy + y * s - 0.5);
        const x1 = Math.min(fx + w, fx + (x + rw) * s + 0.5);
        const y1 = Math.min(fy + s, fy + (y + rh) * s + 0.5);
        add(stage.rect((x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0, { fill: pr.c }));
      }
    } else if ('o' in pr) {
      add(stage.circle(fx + pr.o[0] * s, fy + pr.o[1] * s, pr.o[2] * s, { fill: pr.c }));
    } else if ('p' in pr) {
      const pts = pr.p.map((v, i) => (i % 2 === 0 ? fx + v * s - cx : fy + v * s - cy));
      add(
        stage.poly(
          cx,
          cy,
          pts,
          pr.line
            ? { fillAlpha: 0, stroke: pr.c, strokeWidth: Math.max(2, pr.line * s) }
            : { fill: pr.c },
        ),
      );
    } else {
      const [x, y, r] = pr.s;
      const n = stage.star(fx + x * s, fy + y * s, pr.n ?? 5, r * s, r * s * (pr.k ?? 0.382), {
        fill: pr.c,
      });
      n.rotation = pr.rot ?? 0;
      add(n);
    }
  }
  // Thin edge so white flags stay readable on any card.
  add(
    stage.rect(cx, cy, w, s, {
      fillAlpha: 0,
      stroke: 0x000000,
      strokeWidth: 2,
      strokeAlpha: 0.25,
    }),
  );
  return nodes;
}

/** Projects an outline to local points fitted in (maxW x maxH), centered on 0. */
export function projectOutline(def: OutlineDef, maxW: number, maxH: number): number[][] {
  let latSum = 0;
  let n = 0;
  for (const p of def.polys)
    for (let i = 1; i < p.length; i += 2) {
      latSum += p[i];
      n++;
    }
  const k = Math.cos(((latSum / n) * Math.PI) / 180);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const raw = def.polys.map((p) => {
    const out: number[] = [];
    for (let i = 0; i < p.length; i += 2) {
      const x = p[i] * k;
      const y = -p[i + 1];
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      out.push(x, y);
    }
    return out;
  });
  const scale = Math.min(maxW / (maxX - minX), maxH / (maxY - minY));
  const mx = (minX + maxX) / 2;
  const my = (minY + maxY) / 2;
  return raw.map((p) => p.map((v, i) => (v - (i % 2 === 0 ? mx : my)) * scale));
}

function twinOf(id: string): string | undefined {
  for (const [a, b] of FLAG_TWINS) {
    if (a === id) return b;
    if (b === id) return a;
  }
  return undefined;
}

export class FlagsGame extends MiniGame {
  questions: FlagQuestion[] = [];
  index = 0;
  /** Index (in display order) of the right option of the current question. */
  correct = 0;
  /** Tappable option nodes of the current question, in display order. */
  choices: StageNode[] = [];
  private buttons: ChoiceButton[] = [];
  private cards: RectNode[] = [];
  private nodes: StageNode[] = [];
  private counter!: TextNode;
  private locked = false;
  private lang: Lang = 'fr';

  protected setup(): void {
    const p = levelParams(LEVELS, this.difficulty);
    this.lang = this.ctx.lang;
    const count = Math.round(p.count);
    this.timeLimit = count * p.per;
    const maxTier = Math.round(p.tier);
    const used = new Set<string>();
    for (let i = 0; i < count; i++) this.questions.push(this.makeQuestion(p, maxTier, used));
    this.counter = this.stage.text(this.stage.cx, 50, '', { size: 36, color: NEON.dim });
    this.counter.setDepth(5);
    this.show();
  }

  private makeQuestion(
    p: (typeof LEVELS)[number],
    maxTier: number,
    used: Set<string>,
  ): FlagQuestion {
    const outlines = OUTLINES.filter((o) => o.tier <= maxTier && !used.has(o.id));
    const kind: QuestionKind =
      outlines.length > 0 && this.rng.chance(p.outline)
        ? 'outline'
        : this.rng.chance(p.pick)
          ? 'pick'
          : 'name';
    let answer: string;
    let candidates: string[];
    if (kind === 'outline') {
      answer = this.rng.pick(outlines).id;
      candidates = OUTLINES.map((o) => o.id);
    } else {
      const pool = FLAGS.filter((f) => f.tier <= maxTier && !used.has(f.id));
      // Lean toward the hardest allowed tier.
      const top = pool.filter((f) => f.tier === maxTier);
      answer = this.rng.pick(top.length && this.rng.chance(0.55) ? top : pool).id;
      candidates = FLAGS.filter((f) => f.tier <= Math.ceil(p.tier)).map((f) => f.id);
    }
    used.add(answer);
    const banned = new Set([answer]);
    const twin = twinOf(answer);
    if (twin) banned.add(twin);
    const similar =
      kind === 'outline'
        ? []
        : FLAGS.filter(
            (f) => f.id !== answer && f.groups.some((g) => FLAG_BY_ID[answer].groups.includes(g)),
          ).map((f) => f.id);
    const options = [answer];
    for (let guard = 0; options.length < 4 && guard < 200; guard++) {
      const from = similar.length && this.rng.chance(p.similar) ? similar : candidates;
      const id = this.rng.pick(from);
      if (banned.has(id)) continue;
      options.push(id);
      banned.add(id);
      const t = twinOf(id);
      if (t) banned.add(t);
    }
    // Fallback (never expected): any flag.
    for (const f of FLAGS) {
      if (options.length >= 4) break;
      if (!banned.has(f.id)) {
        options.push(f.id);
        banned.add(f.id);
      }
    }
    return { kind, answer, options: this.rng.shuffle(options) };
  }

  private clearQuestion(): void {
    for (const n of this.nodes) n.destroy();
    for (const b of this.buttons) {
      b.bg.destroy();
      b.label.destroy();
    }
    this.nodes = [];
    this.buttons = [];
    this.cards = [];
    this.choices = [];
  }

  private name(id: string): string {
    return FLAG_BY_ID[id][this.lang];
  }

  /** Slides nodes up into place while fading them in (keeps compositions intact). */
  private rise(nodes: StageNode[], delay = 0): void {
    for (const n of nodes) {
      const y = n.y;
      const a = n.alpha;
      n.y += 26;
      n.alpha = 0;
      this.stage.tween(n, { y, alpha: a }, 0.3, 'backOut', undefined, delay);
    }
  }

  private show(): void {
    this.clearQuestion();
    this.locked = false;
    const q = this.questions[this.index];
    this.correct = q.options.indexOf(q.answer);
    this.counter.setText(
      this.questions.length > 1 ? `${this.index + 1} / ${this.questions.length}` : '',
    );
    if (q.kind === 'pick') this.showPick(q);
    else this.showPrompt(q);
  }

  /** Flag or outline in a big card, 4 names below. */
  private showPrompt(q: FlagQuestion): void {
    const st = this.stage;
    const H = st.height;
    const cw = st.width - 80;
    const ch = Math.min(440, H * 0.36);
    // Card + gap + the 2x2 answer grid (2 x 150 + 24), centered a bit high.
    const cy = Math.max(90, (H - (ch + 36 + 324)) * 0.42) + ch / 2;
    const outline = q.kind === 'outline';
    const card = st.rect(st.cx, cy, cw, ch, {
      fill: outline ? mix(NEON.blue, NEON.panel, 0.7) : mix(NEON.cyan, NEON.panel, 0.82),
      radius: 34,
      shadow: 8,
      shine: true,
      stroke: outline ? NEON.cyan : NEON.yellow,
      strokeWidth: 3,
      strokeAlpha: 0.4,
    });
    card.setDepth(1);
    card.scale = 0.9;
    st.tween(card, { scale: 1 }, 0.3, 'backOut');
    const label = st.text(st.cx, cy - ch / 2 + 34, outline ? TEXT[this.lang].shape : '', {
      size: 28,
      color: NEON.dim,
    });
    label.setDepth(2);
    const art: StageNode[] = [];
    if (outline) {
      const def = OUTLINES.find((o) => o.id === q.answer)!;
      const polys = projectOutline(def, cw - 120, ch - 100);
      polys.forEach((pts, i) => {
        const n = st.poly(st.cx, cy + 16, pts, {
          fill: mix(NEON.green, NEON.white, 0.15),
          stroke: NEON.white,
          strokeWidth: 3,
          strokeAlpha: 0.7,
          shadow: 6,
        });
        n.setDepth(2 + i * 0.01);
        art.push(n);
      });
    } else {
      art.push(...drawFlag(st, FLAG_BY_ID[q.answer], st.cx, cy, cw - 90, ch - 70, 2));
    }
    this.rise(art);
    this.nodes = [card, label, ...art];
    this.buttons = choiceButtons(
      st,
      q.options.map((id) => this.name(id)),
      cy + ch / 2 + 36,
      (i, btn) => this.answerName(i, btn),
    );
    for (const b of this.buttons) {
      b.bg.setDepth(10);
      b.label.setDepth(11);
    }
    this.choices = this.buttons.map((b) => b.bg);
  }

  /** Country name on top, 4 flag cards below. */
  private showPick(q: FlagQuestion): void {
    const st = this.stage;
    const H = st.height;
    const gap = 24;
    const h = Math.min(270, Math.max(190, (H - 160 - 34 - gap - 160) / 2));
    const ty = Math.max(90, (H - (160 + 34 + 2 * h + gap)) * 0.42) + 80;
    const title = st.rect(st.cx, ty, st.width - 80, 160, {
      fill: mix(NEON.purple, NEON.panel, 0.65),
      radius: 32,
      shadow: 8,
      shine: true,
      stroke: NEON.purple,
      strokeWidth: 3,
      strokeAlpha: 0.5,
    });
    title.setDepth(1);
    title.scale = 0.9;
    st.tween(title, { scale: 1 }, 0.3, 'backOut');
    const sub = st.text(st.cx, ty - 44, TEXT[this.lang].flagOf, { size: 28, color: NEON.dim });
    const nm = this.name(q.answer);
    const big = st.text(st.cx, ty + 18, nm, {
      size: nm.length > 16 ? 40 : 52,
      color: NEON.white,
      wrapWidth: st.width - 140,
    });
    sub.setDepth(2);
    big.setDepth(2);
    this.nodes = [title, sub, big];
    const w = (st.width - 60 - gap) / 2;
    const top = ty + 80 + 34;
    q.options.forEach((id, i) => {
      const x = st.cx + ((i % 2) - 0.5) * (w + gap);
      const y = top + Math.floor(i / 2) * (h + gap) + h / 2;
      const card = st.rect(x, y, w, h, {
        fill: mix(NEON.panelLight, NEON.panel, 0.3),
        radius: 26,
        shadow: 7,
        shine: true,
        stroke: NEON.white,
        strokeWidth: 3,
        strokeAlpha: 0.18,
      });
      card.setDepth(3);
      card.hitPadding = 6;
      card.setTag('choice', { index: i });
      card.onTap(() => this.answerFlag(i));
      card.scale = 0.75;
      card.alpha = 0;
      st.tween(card, { scale: 1, alpha: 1 }, 0.28, 'backOut', undefined, i * 0.05);
      const flag = drawFlag(st, FLAG_BY_ID[id], x, y, w - 44, h - 44, 4);
      this.rise(flag, i * 0.05);
      this.cards.push(card);
      this.nodes.push(card, ...flag);
    });
    this.choices = this.cards;
  }

  private answerName(i: number, btn: ChoiceButton): void {
    if (this.finished || this.locked) return;
    if (i !== this.correct) {
      markWrong(this.stage, btn);
      markRight(this.stage, this.buttons[this.correct], false);
      this.lose();
      return;
    }
    markRight(this.stage, btn);
    this.right(btn.bg.x, btn.bg.y);
  }

  private answerFlag(i: number): void {
    if (this.finished || this.locked) return;
    const card = this.cards[i];
    if (i !== this.correct) {
      card.setStyle({ fill: NEON.red, stroke: NEON.white, strokeAlpha: 0.7 });
      card.alpha = 1;
      const good = this.cards[this.correct];
      good.setStyle({ fill: mix(NEON.green, NEON.panel, 0.3), stroke: NEON.green, strokeWidth: 8 });
      good.alpha = 1;
      this.lose();
      return;
    }
    card.setStyle({ fill: NEON.green, stroke: NEON.white, strokeAlpha: 0.8, strokeWidth: 6 });
    card.alpha = 1;
    card.scale = 1.06;
    this.stage.tween(card, { scale: 1 }, 0.3, 'backOut');
    this.right(card.x, card.y);
  }

  private right(x: number, y: number): void {
    this.ctx.sfx('pop');
    this.ctx.haptic('light');
    this.stage.burst(x, y, NEON.green, 12);
    this.index++;
    if (this.index >= this.questions.length) {
      this.win(this.elapsed < this.timeLimit * 0.5);
      return;
    }
    this.locked = true;
    this.stage.delay(0.35, () => {
      if (!this.finished) this.show();
    });
  }
}

export default defineMiniGame({
  id: 'flags',
  name: { fr: 'Drapeaux & pays', en: 'Flags & countries' },
  category: 'quiz',
  instruction: { fr: 'Reconnais le pays !', en: 'Name that country!' },
  help: {
    fr: 'Drapeau, nom ou forme : touche la bonne réponse parmi les quatre.',
    en: 'Flag, name or shape: tap the matching answer among the four.',
  },
  create: () => new FlagsGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.25, 6, 0.97),
  simulateDuration: (skill, d) => {
    const p = levelParams(LEVELS, d);
    return Math.round(p.count) * p.per * (0.6 - 0.25 * skill);
  },
  testDriver: {
    solve(game, stage, step) {
      const g = game as FlagsGame;
      for (let i = 0; i < 12 && !g.finished; i++) {
        stage.tap(g.choices[g.correct]);
        step(0.4);
      }
    },
    fail(game, stage, step) {
      const g = game as FlagsGame;
      stage.tap(g.choices[(g.correct + 1) % g.choices.length]);
      step(0.05);
    },
  },
});
