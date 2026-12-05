import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { CircleNode, PolyNode, RectNode, TextNode } from '../sdk/Stage';

/**
 * RYTHME / RHYTHM TAP - notes fall in 3-4 lanes: tap the lane as each note
 * crosses the hit line. Tapping an empty lane or letting a note pass costs a
 * heart; lose every heart and the song stops. Chords at the top levels.
 */
const LEVELS = [
  { lanes: 3, notes: 12, interval: 0.42, speed: 720, window: 0.14, misses: 2, chord: 0 },
  { lanes: 3, notes: 14, interval: 0.36, speed: 820, window: 0.13, misses: 2, chord: 0 },
  { lanes: 4, notes: 16, interval: 0.32, speed: 920, window: 0.12, misses: 1, chord: 0.12 },
  { lanes: 4, notes: 18, interval: 0.28, speed: 1020, window: 0.11, misses: 1, chord: 0.22 },
  { lanes: 4, notes: 21, interval: 0.25, speed: 1120, window: 0.1, misses: 1, chord: 0.3 },
];

const LANE_COLORS = [NEON.cyan, NEON.magenta, NEON.yellow, NEON.green];
const SFX = ['note1', 'note2', 'note3', 'note4'] as const;

export interface Note {
  lane: number;
  /** Time (s, game clock) at which the note crosses the hit line. */
  t: number;
  node: RectNode | null;
  judged: boolean;
}

function heartPoints(r: number): number[] {
  const pts: number[] = [];
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    const x = 16 * Math.pow(Math.sin(a), 3);
    const y = -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a));
    pts.push((x / 17) * r, (y / 17) * r);
  }
  return pts;
}

export class RhythmTapGame extends MiniGame {
  notes: Note[] = [];
  lanes = 3;
  window = 0.14;
  hitY = 0;
  misses = 0;
  allowed = 2;
  private p = LEVELS[0];
  private laneW = 240;
  private receptors: CircleNode[] = [];
  private hearts: PolyNode[] = [];
  private combo = 0;
  private comboText!: TextNode;
  private spawnLead = 1;

  protected setup(): void {
    this.p = levelParams(LEVELS, this.difficulty);
    this.lanes = Math.round(this.p.lanes);
    this.window = this.p.window;
    this.allowed = Math.round(this.p.misses);
    const { width, height } = this.stage;
    this.laneW = width / this.lanes;
    this.hitY = height - Math.max(150, height * 0.16);
    this.spawnLead = (this.hitY + 60) / this.p.speed;
    this.notes = this.compose();
    this.timeLimit = this.notes[this.notes.length - 1].t + this.window + 0.5;
    this.draw();
    this.stage.onPointerDown((x) => this.press(Math.floor(x / this.laneW)));
  }

  /** A short groove: mostly on the beat, a few rests, chords at high levels. */
  private compose(): Note[] {
    const out: Note[] = [];
    let t = this.spawnLead + 0.35;
    let prev = -1;
    let prev2 = -2;
    const count = Math.round(this.p.notes);
    for (let i = 0; i < count; i++) {
      let lane = this.rng.int(0, this.lanes - 1);
      // Never three times in a row in the same lane.
      if (lane === prev && lane === prev2)
        lane = (lane + 1 + this.rng.int(0, this.lanes - 2)) % this.lanes;
      out.push({ lane, t, node: null, judged: false });
      if (i > 0 && i < count - 1 && this.rng.chance(this.p.chord)) {
        const other = (lane + this.rng.int(1, this.lanes - 1)) % this.lanes;
        out.push({ lane: other, t, node: null, judged: false });
      }
      prev2 = prev;
      prev = lane;
      t += this.p.interval * (this.rng.chance(0.18) ? 2 : 1);
    }
    return out;
  }

  laneX(i: number): number {
    return (i + 0.5) * this.laneW;
  }

  private draw(): void {
    const { width, height } = this.stage;
    for (let i = 0; i < this.lanes; i++) {
      const lane = this.stage.rect(this.laneX(i), height / 2, this.laneW - 10, height, {
        fill: mix(NEON.panel, LANE_COLORS[i], 0.07 + (i % 2) * 0.04),
        radius: 26,
      });
      lane.setTag('lane', { lane: i });
    }
    this.stage.rect(width / 2, this.hitY, width, 8, {
      fill: NEON.white,
      fillAlpha: 0.55,
      radius: 4,
    });
    for (let i = 0; i < this.lanes; i++) {
      const c = this.stage.circle(this.laneX(i), this.hitY, Math.min(56, this.laneW * 0.3), {
        fill: mix(NEON.bg, LANE_COLORS[i], 0.2),
        stroke: LANE_COLORS[i],
        strokeWidth: 6,
        shadow: 5,
      });
      c.setDepth(10);
      this.receptors.push(c);
    }
    const hearts = this.allowed + 1;
    for (let i = 0; i < hearts; i++) {
      const h = this.stage.poly(width - 50 - i * 58, 60, heartPoints(22), {
        fill: NEON.red,
        shadow: 4,
      });
      h.setDepth(600);
      this.hearts.push(h);
    }
    this.comboText = this.stage.text(width / 2, 64, '', { size: 46, color: NEON.white });
    this.comboText.setDepth(600);
  }

  private press(lane: number): void {
    if (this.finished || lane < 0 || lane >= this.lanes) return;
    const r = this.receptors[lane];
    r.scale = 1.22;
    this.stage.tween(r, { scale: 1 }, 0.18, 'quadOut');
    const now = this.elapsed;
    let best: Note | undefined;
    for (const n of this.notes) {
      if (n.judged || n.lane !== lane || Math.abs(n.t - now) > this.window) continue;
      if (!best || n.t < best.t) best = n;
    }
    if (!best) {
      this.miss(lane);
      return;
    }
    best.judged = true;
    const perfect = Math.abs(best.t - now) <= this.window * 0.45;
    this.ctx.sfx(SFX[lane]);
    this.ctx.haptic('light');
    const x = this.laneX(lane);
    this.stage.burst(x, this.hitY, LANE_COLORS[lane], perfect ? 12 : 7, perfect ? 340 : 240);
    const node = best.node;
    if (node) {
      best.node = null;
      node.y = this.hitY;
      this.stage.tween(node, { scaleX: 1.4, scaleY: 0.4, alpha: 0 }, 0.18, 'quadOut', () =>
        node.destroy(),
      );
    }
    this.combo++;
    this.comboText.setText(this.combo >= 3 ? `×${this.combo}` : '');
    this.comboText.setColor(perfect ? NEON.yellow : NEON.white);
    this.comboText.scale = 1.3;
    this.stage.tween(this.comboText, { scale: 1 }, 0.2, 'backOut');
    this.checkEnd();
  }

  private miss(lane: number): void {
    this.misses++;
    this.combo = 0;
    this.comboText.setText('');
    this.ctx.haptic('medium');
    this.ctx.sfx('tick');
    this.stage.shake(6);
    const r = this.receptors[lane];
    r.setStyle({ fill: mix(NEON.bg, NEON.red, 0.6) });
    this.stage.delay(0.15, () => r.setStyle({ fill: mix(NEON.bg, LANE_COLORS[lane], 0.2) }));
    const h = this.hearts[this.hearts.length - this.misses];
    if (h) {
      h.setFill(NEON.panelLight);
      h.scale = 1.4;
      this.stage.tween(h, { scale: 1 }, 0.25, 'backOut');
    }
    if (this.misses > this.allowed) this.lose();
    else this.checkEnd();
  }

  private checkEnd(): void {
    if (!this.finished && this.notes.every((n) => n.judged)) this.win(this.misses === 0);
  }

  protected override step(): void {
    const now = this.elapsed;
    for (const n of this.notes) {
      if (n.judged) continue;
      if (!n.node && now >= n.t - this.spawnLead) {
        const w = Math.min(170, this.laneW - 40);
        n.node = this.stage.rect(this.laneX(n.lane), -40, w, 46, {
          fill: LANE_COLORS[n.lane],
          radius: 23,
          shadow: 6,
          shine: true,
        });
        n.node.setDepth(50);
        n.node.setTag('note', { lane: n.lane });
      }
      if (n.node) n.node.y = this.hitY - (n.t - now) * this.p.speed;
      if (now > n.t + this.window) {
        n.judged = true;
        const node = n.node;
        n.node = null;
        if (node) {
          node.setFill(NEON.dim);
          this.stage.tween(node, { alpha: 0, y: node.y + 80 }, 0.25, 'quadOut', () =>
            node.destroy(),
          );
        }
        this.miss(n.lane);
        if (this.finished) return;
      }
    }
  }

  protected override onTimeout(): void {
    if (this.misses <= this.allowed) this.win(this.misses === 0);
    else this.lose();
  }
}

export default defineMiniGame({
  id: 'rhythm-tap',
  name: { fr: 'Rythme', en: 'Rhythm' },
  category: 'rhythm',
  instruction: { fr: 'Tape les notes en rythme !', en: 'Tap the notes on beat!' },
  help: {
    fr: 'Touche la colonne quand la note passe sur le cercle du bas.',
    en: 'Tap the lane when the note crosses the bottom circle.',
  },
  create: () => new RhythmTapGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.25),
  // The song always plays to its end when won.
  simulateDuration: (skill, d) => {
    const p = levelParams(LEVELS, d);
    const full = 1.6 + p.notes * p.interval * 1.18;
    return full * (0.75 + 0.25 * skill);
  },
  testDriver: {
    solve(game, stage, step) {
      const g = game as RhythmTapGame;
      for (let i = 0; i < 3000 && !g.finished; i++) {
        for (const n of g.notes) {
          if (!n.judged && Math.abs(n.t - g.elapsed) <= g.window * 0.4) {
            stage.pointerDown(g.laneX(n.lane), g.hitY);
            stage.pointerUp(g.laneX(n.lane), g.hitY);
          }
        }
        step(1 / 60);
      }
    },
  },
});
