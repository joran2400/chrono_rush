import type { Rng } from '../../core/rng';
import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { DISTINCT, mix, NEON } from '../sdk/palette';
import { drawShape, type ShapeKind } from '../sdk/shapes';
import type { AvatarNode, CircleNode, RectNode, StageNode, TextNode } from '../sdk/Stage';

/**
 * ŒIL DE LYNX / EAGLE EYE - a table of toys is shown for a few seconds, the
 * lights blink, and some toys have changed: new color, new shape, moved,
 * vanished or newly appeared. Tap every change; tapping an unchanged toy loses.
 *
 * Fairness: toys never overlap (hit areas included) and each change touches a
 * single toy. Harder levels: more toys, more changes, shorter look, subtler
 * kinds of change (moves and swaps of shape appear from the middle levels).
 * Never more than 3 changes.
 */
const LEVELS = [
  { items: 6, changes: 1, look: 3.2, find: 5, subtle: 0 },
  { items: 7, changes: 1, look: 3.1, find: 5, subtle: 0.3 },
  { items: 9, changes: 2, look: 3, find: 6, subtle: 0.55 },
  { items: 10, changes: 2, look: 2.9, find: 6, subtle: 0.8 },
  { items: 11, changes: 3, look: 2.8, find: 6.5, subtle: 1 },
];

export type ChangeKind = 'color' | 'gone' | 'new' | 'shape' | 'move';

/** Kinds of change available at a given subtlety (most obvious first). */
export function changeKinds(subtle: number): ChangeKind[] {
  const kinds: ChangeKind[] = ['color', 'gone', 'new'];
  if (subtle >= 0.25) kinds.push('shape');
  if (subtle >= 0.5) kinds.push('move');
  return kinds;
}

const TOY_SHAPES: ShapeKind[] = ['circle', 'square', 'triangle', 'star', 'hexagon', 'diamond'];
/** Radius of a toy and minimum distance between two toy centres. */
export const TOY_R = 48;
export const MIN_GAP = 2 * TOY_R + 30;
/** Six colors nobody confuses (no blue next to the cyan and purple). */
const TOY_COLORS = DISTINCT.slice(0, 6);

export interface Toy {
  x: number;
  y: number;
  shape: ShapeKind;
  color: number;
}

export interface SpotScene {
  before: Toy[];
  /** Same order as `before`; `null` = vanished. Extra toys appended = new ones. */
  after: Array<Toy | null>;
  /** Index (in `after`) of every changed toy. */
  changed: number[];
  kinds: ChangeKind[];
}

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function freeSpot(rng: Rng, box: Box, taken: Array<{ x: number; y: number }>) {
  for (let i = 0; i < 300; i++) {
    const x = rng.range(box.x0, box.x1);
    const y = rng.range(box.y0, box.y1);
    if (taken.every((t) => Math.hypot(t.x - x, t.y - y) >= MIN_GAP)) return { x, y };
  }
  return null;
}

/** Builds a scene with `count` toys and `changes` distinct changes. */
export function generateSpot(
  rng: Rng,
  box: Box,
  count: number,
  changes: number,
  subtle: number,
): SpotScene {
  for (;;) {
    const before: Toy[] = [];
    for (let i = 0; i < count; i++) {
      const p = freeSpot(rng, box, before);
      if (!p) break;
      before.push({ ...p, shape: rng.pick(TOY_SHAPES), color: rng.pick(TOY_COLORS) });
    }
    if (before.length < count) {
      count--;
      continue;
    }
    const after: Array<Toy | null> = before.map((t) => ({ ...t }));
    const changed: number[] = [];
    const kinds: ChangeKind[] = [];
    const pool = rng.shuffle(before.map((_, i) => i));
    const avail = changeKinds(subtle);
    const recolor = (t: Toy) => {
      t.color = rng.pick(TOY_COLORS.filter((col) => col !== t.color));
    };
    for (let c = 0; c < changes; c++) {
      // At most one "new" toy (two would make the scene too crowded).
      let kind = rng.pick(kinds.includes('new') ? avail.filter((k) => k !== 'new') : avail);
      if (kind === 'new') {
        const taken = [...before, ...(after.filter(Boolean) as Toy[])];
        const p = freeSpot(rng, box, taken);
        if (p) {
          after.push({ ...p, shape: rng.pick(TOY_SHAPES), color: rng.pick(TOY_COLORS) });
          changed.push(after.length - 1);
          kinds.push(kind);
          continue;
        }
        kind = 'color';
      }
      const i = pool.pop();
      if (i === undefined) break;
      const t = after[i] as Toy;
      if (kind === 'gone') after[i] = null;
      else if (kind === 'color') recolor(t);
      else if (kind === 'shape') t.shape = rng.pick(TOY_SHAPES.filter((sh) => sh !== t.shape));
      else {
        // Moved: a clearly new place, away from every toy before and after.
        const others = [...before, ...(after.filter((o, j) => o && j !== i) as Toy[])];
        const p = freeSpot(rng, box, others);
        if (p) {
          t.x = p.x;
          t.y = p.y;
        } else {
          kind = 'color';
          recolor(t);
        }
      }
      changed.push(i);
      kinds.push(kind);
    }
    return { before, after, changed, kinds };
  }
}

type Phase = 'look' | 'blink' | 'find' | 'done';

export class SpotChangeGame extends MiniGame {
  scene!: SpotScene;
  phase: Phase = 'look';
  found = new Set<number>();
  look = 3;
  blink = 0.45;
  private nodes: StageNode[][] = [];
  private shadows: StageNode[] = [];
  private hits: CircleNode[] = [];
  private curtain!: RectNode;
  private bar!: RectNode;
  private track!: RectNode;
  private barW = 400;
  private avatar!: AvatarNode;
  private label!: TextNode;
  private counter!: TextNode;
  private t = 0;

  protected setup(): void {
    const p = levelParams(LEVELS, this.difficulty);
    const s = this.stage;
    const W = s.width;
    const H = s.height;
    this.look = p.look;
    this.timeLimit = p.look + this.blink + p.find;
    const top = 250;
    const bottom = H - 50;
    const box = {
      x0: 70 + TOY_R,
      y0: top + TOY_R + 20,
      x1: W - 70 - TOY_R,
      y1: bottom - TOY_R - 20,
    };
    this.scene = generateSpot(
      this.rng,
      box,
      Math.round(p.items),
      Math.min(3, Math.max(1, Math.round(p.changes))),
      p.subtle,
    );

    // Table: a soft panel with a lighter rim.
    s.rect(W / 2, (top + bottom) / 2, W - 60, bottom - top, {
      fill: mix(NEON.panel, NEON.bg, 0.15),
      stroke: NEON.panelLight,
      strokeWidth: 4,
      radius: 34,
      shadow: 10,
    });
    this.avatar = s.avatar(110, 150, 46).setTag('player');
    this.label = s.text(W / 2 + 60, 128, this.text('look'), { size: 40, color: NEON.white });
    this.counter = s.text(W / 2 + 60, 190, '', { size: 34, color: NEON.dim });
    this.barW = W - 300;
    this.track = s.rect(W / 2 + 60, 182, this.barW, 14, { fill: NEON.panelLight, radius: 7 });
    this.bar = s.rect(W / 2 + 60, 182, this.barW, 14, { fill: NEON.cyan, radius: 7 });
    this.showToys(this.scene.before);
    this.curtain = s.rect(W / 2, (top + bottom) / 2, W - 60, bottom - top, {
      fill: NEON.bg,
      radius: 34,
    });
    this.curtain.setDepth(40);
    this.curtain.alpha = 0;
  }

  private text(key: 'look' | 'find'): string {
    const fr = { look: 'Mémorise…', find: 'Qu’est-ce qui a changé ?' };
    const en = { look: 'Memorize…', find: 'What changed?' };
    return (this.ctx.lang === 'fr' ? fr : en)[key];
  }

  private showToys(toys: Array<Toy | null>, pop = true): void {
    for (const list of this.nodes) for (const n of list) n.destroy();
    for (const n of this.shadows) n.destroy();
    this.nodes = [];
    this.shadows = [];
    toys.forEach((t, i) => {
      if (!t) {
        this.nodes.push([]);
        return;
      }
      const sh = this.stage.rect(t.x, t.y + TOY_R * 0.95, TOY_R * 1.5, 14, {
        fill: 0x000000,
        fillAlpha: 0.25,
        radius: 7,
      });
      sh.setDepth(9);
      const body = drawShape(this.stage, t.shape, t.x, t.y, TOY_R * 2, {
        fill: t.color,
        shadow: 5,
        shine: true,
        stroke: mix(t.color, NEON.white, 0.45),
        strokeWidth: 3,
      });
      body.setDepth(10);
      if (pop) {
        body.scale = 0.5;
        this.stage.tween(body, { scale: 1 }, 0.3, 'backOut', undefined, i * 0.03);
      }
      this.shadows.push(sh);
      this.nodes.push([body]);
    });
  }

  protected override step(dt: number): void {
    this.t += dt;
    if (this.phase === 'look') {
      const r = Math.max(0, 1 - this.t / this.look);
      this.bar.setSize(Math.max(14, this.barW * r), 14);
      this.bar.x = this.stage.cx + 60 - this.barW / 2 + this.bar.w / 2;
      if (this.t >= this.look) this.startBlink();
    } else if (this.phase === 'blink') {
      const k = (this.t - this.look) / this.blink;
      this.curtain.alpha = k < 0.5 ? Math.min(1, k * 4) : Math.max(0, 1 - (k - 0.5) * 4);
      if (k >= 0.5 && this.hits.length === 0) this.showAfter();
      if (k >= 1) {
        this.curtain.alpha = 0;
        this.phase = 'find';
        this.avatar.mood = 'idle';
        this.label.setText(this.text('find'));
        this.updateCounter();
      }
    }
  }

  private startBlink(): void {
    this.phase = 'blink';
    this.bar.visible = false;
    this.track.visible = false;
    this.avatar.mood = 'scared';
    this.ctx.sfx('whoosh');
  }

  private showAfter(): void {
    this.showToys(this.scene.after, false);
    // One invisible tap target per toy (vanished ones keep theirs at the old place).
    const targets = this.scene.after.map((t, i) => t ?? this.scene.before[i]);
    targets.forEach((t, i) => {
      const hit = this.stage.circle(t.x, t.y, TOY_R + 4, { fill: NEON.white, fillAlpha: 0 });
      hit.hitPadding = 10;
      hit.setTag(this.scene.changed.includes(i) ? 'changed' : 'toy', { index: i });
      hit.setDepth(30);
      hit.onTap(() => this.onTap(hit));
      this.hits.push(hit);
    });
  }

  private updateCounter(): void {
    this.counter.setText(`${this.found.size} / ${this.scene.changed.length}`);
  }

  private onTap(hit: CircleNode): void {
    if (this.phase !== 'find' || this.finished) return;
    const i = hit.data.index as number;
    if (hit.tag === 'toy') {
      this.mark(hit.x, hit.y, NEON.red);
      this.reveal();
      this.avatar.mood = 'sad';
      this.lose();
      return;
    }
    if (this.found.has(i)) return;
    this.found.add(i);
    this.mark(hit.x, hit.y, NEON.green);
    this.stage.burst(hit.x, hit.y, NEON.green, 10, 220);
    this.ctx.sfx('pop');
    this.ctx.haptic('light');
    this.avatar.mood = 'happy';
    this.updateCounter();
    if (this.found.size === this.scene.changed.length) {
      this.phase = 'done';
      this.win(this.t < this.look + this.blink + 2.5);
    }
  }

  /** Ring around a toy (green = found, red = wrong, dashed-looking orange = missed). */
  private mark(x: number, y: number, color: number): void {
    const ring = this.stage.circle(x, y, TOY_R + 16, {
      fill: color,
      fillAlpha: 0.12,
      stroke: color,
      strokeWidth: 7,
    });
    ring.setDepth(35);
    ring.scale = 1.5;
    this.stage.tween(ring, { scale: 1 }, 0.25, 'backOut');
  }

  /** Shows the changes that were missed. */
  private reveal(): void {
    for (const i of this.scene.changed) {
      if (this.found.has(i)) continue;
      const t = this.scene.after[i] ?? this.scene.before[i];
      this.mark(t.x, t.y, NEON.orange);
    }
  }

  protected override onTimeout(): void {
    this.phase = 'done';
    this.reveal();
    this.avatar.mood = 'sad';
    this.lose();
  }
}

export default defineMiniGame({
  id: 'spot-change',
  name: { fr: 'Œil de lynx', en: 'Eagle Eye' },
  category: 'memory',
  instruction: { fr: 'Touche ce qui a changé !', en: 'Tap what changed!' },
  help: {
    fr: 'Mémorise la scène. Après le clignement, touche chaque objet changé, déplacé, disparu ou apparu.',
    en: 'Memorize the scene. After the blink, tap every toy that changed, moved, vanished or appeared.',
  },
  create: () => new SpotChangeGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.1),
  simulateDuration: (skill, d) => {
    const p = levelParams(LEVELS, d);
    return p.look + 0.45 + p.find * (0.55 - 0.3 * skill);
  },
  testDriver: {
    solve(game, stage, step) {
      const g = game as SpotChangeGame;
      for (let i = 0; i < 2000 && !g.finished && g.phase !== 'find'; i++) step(1 / 30);
      for (const n of stage.find('changed')) {
        if (g.finished) break;
        stage.pointerDown(n.x, n.y);
        stage.pointerUp(n.x, n.y);
        step(0.25);
      }
    },
    fail(game, stage, step) {
      const g = game as SpotChangeGame;
      for (let i = 0; i < 2000 && !g.finished && g.phase !== 'find'; i++) step(1 / 30);
      const toy = stage.find('toy')[0];
      if (toy) stage.tap(toy);
      for (let i = 0; i < 2000 && !g.finished; i++) step(1 / 30);
    },
  },
});
