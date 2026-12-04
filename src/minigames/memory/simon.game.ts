import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { RectNode, TextNode } from '../sdk/Stage';
import type { SfxName } from '../sdk/types';

/**
 * SIMON - watch the sequence of lit pads, then repeat it.
 */
const LEVELS = [
  { length: 3, flash: 0.5, gap: 0.18 },
  { length: 4, flash: 0.42, gap: 0.15 },
  { length: 5, flash: 0.36, gap: 0.12 },
  { length: 6, flash: 0.3, gap: 0.1 },
  { length: 7, flash: 0.25, gap: 0.08 },
];

const COLORS = [NEON.green, NEON.red, NEON.yellow, NEON.blue];
const NOTES: SfxName[] = ['note1', 'note2', 'note3', 'note4'];

export class SimonGame extends MiniGame {
  sequence: number[] = [];
  inputEnabled = false;
  progress = 0;
  pads: RectNode[] = [];
  private status!: TextNode;

  protected setup(): void {
    const p = levelParams(LEVELS, this.difficulty);
    const len = Math.round(p.length);
    this.sequence = Array.from({ length: len }, () => this.rng.int(0, 3));
    const showTime = 0.5 + len * (p.flash + p.gap);
    this.timeLimit = showTime + len * 1.1 + 2;

    const size = Math.min(250, (this.stage.width - 100) / 2);
    const cx = this.stage.cx;
    const cy = this.stage.cy + 20;
    for (let i = 0; i < 4; i++) {
      const x = cx + (i % 2 === 0 ? -1 : 1) * (size / 2 + 12);
      const y = cy + (i < 2 ? -1 : 1) * (size / 2 + 12);
      const pad = this.stage.rect(x, y, size, size, {
        fill: mix(COLORS[i], NEON.bg, 0.65),
        radius: 28,
      });
      pad.setTag('pad', { index: i });
      pad.onTap(() => this.press(i));
      this.pads.push(pad);
    }
    this.status = this.stage.text(cx, 70, '👀', { size: 44, color: NEON.dim });
    this.status.setText(this.ctx.lang === 'fr' ? 'Regarde…' : 'Watch…');

    let t = 0.5;
    this.sequence.forEach((idx) => {
      this.stage.delay(t, () => this.light(idx, p.flash));
      t += p.flash + p.gap;
    });
    this.stage.delay(t, () => {
      this.inputEnabled = true;
      this.status.setText(this.ctx.lang === 'fr' ? 'À toi !' : 'Your turn!');
      this.status.setColor(NEON.cyan);
    });
  }

  private light(i: number, duration: number): void {
    const pad = this.pads[i];
    pad.setFill(COLORS[i]);
    pad.scale = 1.06;
    this.ctx.sfx(NOTES[i]);
    this.stage.delay(duration, () => {
      pad.setFill(mix(COLORS[i], NEON.bg, 0.65));
      pad.scale = 1;
    });
  }

  private press(i: number): void {
    if (!this.inputEnabled || this.finished) return;
    this.light(i, 0.15);
    if (this.sequence[this.progress] !== i) {
      this.inputEnabled = false;
      this.lose();
      return;
    }
    this.progress++;
    if (this.progress >= this.sequence.length) {
      this.inputEnabled = false;
      this.win(this.elapsed < this.timeLimit * 0.7);
    }
  }
}

export default defineMiniGame({
  id: 'simon',
  name: { fr: 'Simon', en: 'Simon' },
  category: 'memory',
  instruction: { fr: 'Répète la séquence !', en: 'Repeat the sequence!' },
  create: () => new SimonGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.0),
  simulateDuration: (skill, d) => {
    const p = levelParams(LEVELS, d);
    const len = Math.round(p.length);
    return 0.5 + len * (p.flash + p.gap) + len * (0.55 - 0.25 * skill);
  },
  testDriver: {
    solve(game, stage, step) {
      const g = game as SimonGame;
      for (let i = 0; i < 2000 && !g.inputEnabled; i++) step(1 / 60);
      for (const idx of g.sequence) {
        stage.tap(g.pads[idx]);
        step(0.05);
      }
    },
    fail(game, stage, step) {
      const g = game as SimonGame;
      for (let i = 0; i < 2000 && !g.inputEnabled; i++) step(1 / 60);
      stage.tap(g.pads[(g.sequence[0] + 1) % 4]);
      step(0.05);
    },
  },
});
