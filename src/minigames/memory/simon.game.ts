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
  { length: 4, flash: 0.4, gap: 0.13 },
  { length: 5, flash: 0.34, gap: 0.11 },
  { length: 6, flash: 0.3, gap: 0.1 },
  { length: 7, flash: 0.26, gap: 0.08 },
  { length: 8, flash: 0.22, gap: 0.07 },
];

const COLORS = [NEON.green, NEON.red, NEON.yellow, NEON.blue];
const NOTES: SfxName[] = ['note1', 'note2', 'note3', 'note4'];
/** Idle (unlit) pad color: a soft tinted panel. */
const dimmed = (c: number) => mix(c, NEON.panel, 0.55);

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
    // Rounded console behind the pads.
    const plate = this.stage.rect(cx, cy, size * 2 + 70, size * 2 + 70, {
      fill: NEON.panel,
      radius: 48,
      shadow: 8,
    });
    plate.alpha = 0;
    this.stage.tween(plate, { alpha: 1 }, 0.25);
    for (let i = 0; i < 4; i++) {
      const x = cx + (i % 2 === 0 ? -1 : 1) * (size / 2 + 12);
      const y = cy + (i < 2 ? -1 : 1) * (size / 2 + 12);
      const pad = this.stage.rect(x, y, size, size, {
        fill: dimmed(COLORS[i]),
        radius: 36,
        shadow: 6,
        shine: true,
      });
      pad.scale = 0.5;
      this.stage.tween(pad, { scale: 1 }, 0.3, 'backOut', undefined, i * 0.04);
      pad.setTag('pad', { index: i });
      pad.onTap(() => this.press(i));
      this.pads.push(pad);
    }
    // Center hub (decor).
    this.stage.circle(cx, cy, 46, { fill: NEON.panelLight, shadow: 4, shine: true });
    this.status = this.stage.text(cx, 80, '', { size: 46, color: NEON.dim });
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
    pad.setStyle({ fill: COLORS[i], stroke: NEON.white, strokeWidth: 5, strokeAlpha: 0.7 });
    pad.scale = 1.06;
    this.ctx.sfx(NOTES[i]);
    this.stage.delay(duration, () => {
      pad.setStyle({ fill: dimmed(COLORS[i]), strokeWidth: 0 });
      this.stage.tween(pad, { scale: 1 }, 0.12, 'quadOut');
    });
  }

  private press(i: number): void {
    if (!this.inputEnabled || this.finished) return;
    this.light(i, 0.15);
    if (this.sequence[this.progress] !== i) {
      this.inputEnabled = false;
      this.status.setText('✗');
      this.status.setColor(NEON.red);
      this.lose();
      return;
    }
    this.progress++;
    if (this.progress >= this.sequence.length) {
      this.inputEnabled = false;
      this.stage.burst(this.stage.cx, this.stage.cy + 20, NEON.green, 14);
      this.win(this.elapsed < this.timeLimit * 0.7);
    }
  }
}

export default defineMiniGame({
  id: 'simon',
  name: { fr: 'Simon', en: 'Simon' },
  category: 'memory',
  instruction: { fr: 'Répète la séquence !', en: 'Repeat the sequence!' },
  help: {
    fr: 'Regarde la séquence de couleurs, puis répète-la dans le même ordre.',
    en: 'Watch the color sequence, then repeat it in the same order.',
  },
  create: () => new SimonGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.2),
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
