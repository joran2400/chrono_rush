import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { choiceButtons, markRight, markWrong, type ChoiceButton } from '../sdk/choices';
import { levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { StageNode, TextNode } from '../sdk/Stage';
import type { Lang } from '../sdk/types';
import { FLAG_BY_ID } from './data/flags';
import { freshest, RecentPicks } from './data/recent';
import { CLASHES, WORDS, type WordPair } from './data/translate';
import { drawFlag } from './flags.game';

/**
 * TRADUCTION / TRANSLATE - a French word or expression is shown, pick its
 * English translation among 4 (or the other way round: the direction
 * alternates, shown by FR / EN flag badges). Distractors come from the same
 * theme; false friends ("librairie" is not "library") show up at high levels
 * with their trap answer. Several words per round; a wrong answer fails.
 */
const LEVELS = [
  { count: 3, per: 4.4, tier: 1, similar: 0.55, ff: 0 },
  { count: 3, per: 4.1, tier: 1.6, similar: 0.7, ff: 0.1 },
  { count: 4, per: 3.8, tier: 2.2, similar: 0.8, ff: 0.2 },
  { count: 4, per: 3.5, tier: 2.7, similar: 0.9, ff: 0.3 },
  { count: 5, per: 3.3, tier: 3, similar: 1, ff: 0.4 },
];

export type Direction = 'fr-en' | 'en-fr';

export interface TranslateQuestion {
  word: WordPair;
  dir: Direction;
  /** The 4 labels, in display order. */
  options: string[];
  correct: number;
}

/** Words of the last rounds (by French side), so rounds do not repeat. */
export const RECENT_WORDS = new RecentPicks(60);

const CLASH_OF = new Map<string, Set<string>>();
for (const g of CLASHES) for (const fr of g) CLASH_OF.set(fr, new Set(g));

const TEXT: Record<Lang, { toEn: string; toFr: string }> = {
  fr: { toEn: 'Traduis en anglais', toFr: 'Traduis en français' },
  en: { toEn: 'Translate into English', toFr: 'Translate into French' },
};

/** Builds one question: the answer, a trap if any, then same-theme distractors. */
export function buildQuestion(
  word: WordPair,
  dir: Direction,
  similar: number,
  maxTier: number,
  rnd: {
    chance(p: number): boolean;
    pick<T>(a: readonly T[]): T;
    shuffle<T>(a: readonly T[]): T[];
  },
): TranslateQuestion {
  const target = (w: WordPair) => (dir === 'fr-en' ? w.en : w.fr);
  const answer = target(word);
  const clash = CLASH_OF.get(word.fr);
  const usable = (w: WordPair) =>
    w !== word && !(clash && clash.has(w.fr)) && !(CLASH_OF.get(w.fr)?.has(word.fr) ?? false);
  const labels = [answer];
  const rows: WordPair[] = [word];
  const push = (label: string, row?: WordPair) => {
    if (labels.includes(label)) return;
    if (row && rows.some((r) => CLASH_OF.get(r.fr)?.has(row.fr))) return;
    labels.push(label);
    if (row) rows.push(row);
  };
  const trap = dir === 'fr-en' ? word.trapEn : word.trapFr;
  if (trap) push(trap);
  const same = WORDS.filter((w) => w.cat === word.cat && usable(w));
  const near = same.filter((w) => w.tier <= Math.max(maxTier, word.tier) + 1);
  const any = WORDS.filter((w) => usable(w) && w.cat !== 'expr' && w.cat !== 'ff');
  for (let guard = 0; labels.length < 4 && guard < 200; guard++) {
    const from = near.length >= 3 && rnd.chance(similar) ? near : same.length >= 3 ? same : any;
    const w = rnd.pick(from);
    push(target(w), w);
  }
  for (const w of WORDS) {
    if (labels.length >= 4) break;
    if (usable(w)) push(target(w), w);
  }
  const options = rnd.shuffle(labels);
  return { word, dir, options, correct: options.indexOf(answer) };
}

export class TranslateGame extends MiniGame {
  questions: TranslateQuestion[] = [];
  index = 0;
  buttons: ChoiceButton[] = [];
  private nodes: StageNode[] = [];
  private counter!: TextNode;
  private lang: Lang = 'fr';
  private locked = false;

  get correct(): number {
    return this.questions[this.index]?.correct ?? 0;
  }

  protected setup(): void {
    const p = levelParams(LEVELS, this.difficulty);
    this.lang = this.ctx.lang;
    const count = Math.round(p.count);
    const maxTier = Math.min(3, Math.round(p.tier));
    this.timeLimit = count * p.per;
    const seed = this.rng.seed;
    const recent = RECENT_WORDS.begin(seed);
    const used = new Set<string>();
    let dir: Direction = this.rng.chance(0.5) ? 'fr-en' : 'en-fr';
    for (let i = 0; i < count; i++) {
      const ffPool = WORDS.filter((w) => w.cat === 'ff' && !used.has(w.fr));
      const wantFf = maxTier >= 2 && this.rng.chance(p.ff);
      const base = WORDS.filter(
        (w) =>
          w.cat !== 'ff' &&
          w.tier <= maxTier &&
          !used.has(w.fr) &&
          (w.cat !== 'expr' || maxTier >= 2),
      );
      const top = base.filter((w) => w.tier === maxTier);
      const pool = wantFf ? ffPool : top.length > 8 && this.rng.chance(0.5) ? top : base;
      const fresh = freshest(pool, (w) => w.fr, recent, 3);
      const word = this.rng.pick(fresh);
      used.add(word.fr);
      RECENT_WORDS.add(seed, word.fr);
      // False friends are asked in the direction where their trap works.
      const d: Direction =
        word.trapEn && !word.trapFr ? 'fr-en' : word.trapFr && !word.trapEn ? 'en-fr' : dir;
      this.questions.push(buildQuestion(word, d, p.similar, maxTier, this.rng));
      dir = dir === 'fr-en' ? 'en-fr' : 'fr-en';
    }
    this.counter = this.stage.text(this.stage.cx, 50, '', { size: 36, color: NEON.dim });
    this.show();
  }

  private badge(x: number, y: number, code: 'FR' | 'EN', depth: number): StageNode[] {
    const st = this.stage;
    const flag = drawFlag(
      st,
      FLAG_BY_ID[code === 'FR' ? 'france' : 'united-kingdom'],
      x,
      y - 4,
      96,
      58,
      depth,
    );
    const label = st.text(x, y + 50, code, { size: 26, color: NEON.white });
    label.setDepth(depth + 1);
    return [...flag, label];
  }

  private show(): void {
    for (const n of this.nodes) n.destroy();
    for (const b of this.buttons) {
      b.bg.destroy();
      b.label.destroy();
    }
    this.locked = false;
    const st = this.stage;
    const q = this.questions[this.index];
    this.counter.setText(`${this.index + 1} / ${this.questions.length}`);
    const H = st.height;
    const ch = 330;
    const cy = Math.max(110 + ch / 2, (H - (ch + 40 + 324)) * 0.42 + ch / 2);
    const card = st.rect(st.cx, cy, st.width - 60, ch, {
      fill: mix(NEON.blue, NEON.panel, 0.75),
      radius: 34,
      shadow: 8,
      shine: true,
      stroke: NEON.cyan,
      strokeWidth: 3,
      strokeAlpha: 0.4,
    });
    card.setDepth(1);
    const by = cy - ch / 2 + 62;
    const from = q.dir === 'fr-en' ? 'FR' : 'EN';
    const to = q.dir === 'fr-en' ? 'EN' : 'FR';
    const arrow = st.poly(st.cx, by - 4, [-46, -9, 18, -9, 18, -24, 50, 0, 18, 24, 18, 9, -46, 9], {
      fill: NEON.yellow,
    });
    arrow.setDepth(3);
    const nodes: StageNode[] = [
      card,
      arrow,
      ...this.badge(st.cx - 140, by, from, 3),
      ...this.badge(st.cx + 140, by, to, 3),
    ];
    const source = q.dir === 'fr-en' ? q.word.fr : q.word.en;
    const size = source.length > 24 ? 40 : source.length > 14 ? 50 : 66;
    const word = st.text(st.cx, cy + 62, source, {
      size,
      color: NEON.white,
      wrapWidth: st.width - 120,
    });
    word.setDepth(3);
    const sub = st.text(
      st.cx,
      cy + ch / 2 - 30,
      q.dir === 'fr-en' ? TEXT[this.lang].toEn : TEXT[this.lang].toFr,
      {
        size: 24,
        color: NEON.dim,
      },
    );
    sub.setDepth(3);
    nodes.push(word, sub);
    card.scale = 0.92;
    st.tween(card, { scale: 1 }, 0.28, 'backOut');
    word.scale = 0.6;
    st.tween(word, { scale: 1 }, 0.3, 'backOut');
    this.nodes = nodes;
    this.buttons = choiceButtons(st, q.options, cy + ch / 2 + 40, (i, btn) => this.answer(i, btn));
  }

  private answer(i: number, btn: ChoiceButton): void {
    if (this.finished || this.locked) return;
    const q = this.questions[this.index];
    if (i !== q.correct) {
      markWrong(this.stage, btn);
      markRight(this.stage, this.buttons[q.correct], false);
      this.lose();
      return;
    }
    this.ctx.sfx('pop');
    markRight(this.stage, btn);
    this.stage.burst(btn.bg.x, btn.bg.y, NEON.green, 10);
    this.index++;
    if (this.index >= this.questions.length) {
      this.win(this.elapsed < this.timeLimit * 0.5);
      return;
    }
    this.locked = true;
    this.stage.delay(0.3, () => {
      if (!this.finished) this.show();
    });
  }
}

export default defineMiniGame({
  id: 'translate',
  name: { fr: 'Traduction', en: 'Translation' },
  category: 'quiz',
  instruction: { fr: 'Traduis le mot !', en: 'Translate the word!' },
  help: {
    fr: 'Français vers anglais ou l’inverse : touche la bonne traduction. Gare aux faux amis !',
    en: 'French to English or back: tap the right translation. Beware of false friends!',
  },
  create: () => new TranslateGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.15, 6, 0.97),
  simulateDuration: (skill, d) => {
    const p = levelParams(LEVELS, d);
    return Math.round(p.count) * p.per * (0.6 - 0.25 * skill);
  },
  testDriver: {
    solve(game, stage, step) {
      const g = game as TranslateGame;
      for (let i = 0; i < 12 && !g.finished; i++) {
        stage.tap(g.buttons[g.correct].bg);
        step(0.4);
      }
    },
    fail(game, stage, step) {
      const g = game as TranslateGame;
      stage.tap(g.buttons[(g.correct + 1) % g.buttons.length].bg);
      step(0.05);
    },
  },
});
