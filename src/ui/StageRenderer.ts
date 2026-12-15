import Phaser from 'phaser';
import type { CharacterDef } from '../core/characters';
import type {
  AvatarNode,
  CircleNode,
  PolyNode,
  RectNode,
  Stage,
  StageNode,
  TextNode,
} from '../minigames/sdk/Stage';
import { CharacterView } from './CharacterView';
import { css, FONT } from './theme';

type View = Phaser.GameObjects.Graphics | Phaser.GameObjects.Text | Phaser.GameObjects.Container;

/**
 * Mirrors a pure-logic Stage into Phaser game objects. Called once per frame:
 * creates missing views, copies transforms, redraws dirty styles and destroys
 * the views of removed nodes. Mini-games never see this class.
 */
export class StageRenderer {
  private lastDepthSum = -1;
  private shakeT = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly stage: Stage,
    readonly container: Phaser.GameObjects.Container,
    private readonly textResolution = 2,
    /** The player's hero, drawn for `avatar` nodes (a plain disc when absent). */
    private readonly hero: CharacterDef | null = null,
  ) {}

  sync(dt: number): void {
    for (const dead of this.stage.graveyard) (dead.view as View | undefined)?.destroy();
    this.stage.graveyard.length = 0;

    let depthSum = 0;
    for (const n of this.stage.nodes) {
      let view = n.view as View | undefined;
      if (!view) {
        view = this.create(n);
        n.view = view;
        this.container.add(view);
        n.dirty = true;
      }
      if (n.dirty) {
        this.redraw(n, view);
        n.dirty = false;
      }
      view.setPosition(n.x, n.y);
      view.setScale(n.scaleX, n.scaleY);
      view.setRotation(n.rotation);
      view.setAlpha(n.alpha);
      view.setVisible(n.visible);
      if (view.depth !== n.depth) view.setDepth(n.depth);
      depthSum += n.depth * (n.id % 97);
    }
    if (depthSum !== this.lastDepthSum) {
      this.container.sort('depth');
      this.lastDepthSum = depthSum;
    }

    // Screen shake, decaying.
    if (this.stage.shakeAmount > 0.3) {
      this.shakeT += dt;
      const a = this.stage.shakeAmount;
      this.container.x = this.baseX + Math.sin(this.shakeT * 70) * a;
      this.container.y = this.baseY + Math.cos(this.shakeT * 55) * a * 0.6;
      this.stage.shakeAmount *= Math.pow(0.002, dt);
    } else if (this.stage.shakeAmount !== 0) {
      this.stage.shakeAmount = 0;
      this.container.setPosition(this.baseX, this.baseY);
    }
  }

  baseX = 0;
  baseY = 0;

  setBase(x: number, y: number): void {
    this.baseX = x;
    this.baseY = y;
    this.container.setPosition(x, y);
  }

  private create(n: StageNode): View {
    if (n.kind === 'avatar') {
      // Wrapped so the node transform (scale...) composes with the hero's own size.
      const wrap = this.scene.add.container(0, 0);
      const r = (n as AvatarNode).r;
      if (this.hero) {
        const hero = new CharacterView(this.scene, 0, 0, this.hero, r);
        wrap.add(hero);
        wrap.setData('hero', hero);
      } else {
        const g = this.scene.add.graphics();
        g.fillStyle(0xffd166, 1).fillCircle(0, 0, r);
        wrap.add(g);
      }
      return wrap;
    }
    if (n.kind === 'text') {
      const t = this.scene.add.text(0, 0, '', { fontFamily: FONT });
      t.setOrigin(0.5);
      t.setResolution(this.textResolution);
      return t;
    }
    return this.scene.add.graphics();
  }

  private redraw(n: StageNode, view: View): void {
    if (n.kind === 'avatar') {
      const hero = view.getData('hero') as CharacterView | undefined;
      hero?.setMood((n as AvatarNode).mood);
      return;
    }
    if (n.kind === 'text') {
      const tn = n as TextNode;
      const t = view as Phaser.GameObjects.Text;
      const st = tn.textStyle;
      t.setStyle({
        fontFamily: FONT,
        fontSize: `${Math.round(st.size ?? 36)}px`,
        fontStyle: st.bold === false ? 'normal' : 'bold',
        color: css(st.color ?? 0xffffff),
        align: st.align ?? 'center',
        wordWrap: st.wrapWidth ? { width: st.wrapWidth, useAdvancedWrap: true } : undefined,
      });
      t.setText(tn.text);
      return;
    }
    const g = view as Phaser.GameObjects.Graphics;
    const s = n.style;
    g.clear();
    const fill = s.fill !== undefined && (s.fillAlpha ?? 1) > 0;
    const stroke = s.stroke !== undefined && (s.strokeWidth ?? 3) > 0;
    const shadow = s.shadow ?? 0;
    const shine = s.shine === true && fill;
    if (n.kind === 'rect') {
      const r = n as RectNode;
      const x = -r.w / 2;
      const y = -r.h / 2;
      const rad = Math.min(s.radius ?? 0, r.w / 2, r.h / 2);
      const rect = (dx: number, dy: number, w: number, h: number, rr: number, mode: 'f' | 's') => {
        if (rr > 0) {
          if (mode === 'f') g.fillRoundedRect(dx, dy, w, h, rr);
          else g.strokeRoundedRect(dx, dy, w, h, rr);
        } else if (mode === 'f') g.fillRect(dx, dy, w, h);
        else g.strokeRect(dx, dy, w, h);
      };
      if (shadow > 0) {
        g.fillStyle(0x000000, 0.28 * (s.fillAlpha ?? 1));
        rect(x, y + shadow, r.w, r.h, rad, 'f');
      }
      if (fill) {
        g.fillStyle(s.fill!, s.fillAlpha ?? 1);
        rect(x, y, r.w, r.h, rad, 'f');
      }
      if (shine) {
        const inset = Math.min(r.w, r.h) * 0.08;
        const hh = r.h * 0.42;
        g.fillStyle(0xffffff, 0.16 * (s.fillAlpha ?? 1));
        rect(
          x + inset,
          y + inset * 0.7,
          r.w - inset * 2,
          hh,
          Math.max(0, Math.min(rad - inset, hh / 2)),
          'f',
        );
      }
      if (stroke) {
        g.lineStyle(s.strokeWidth ?? 3, s.stroke!, s.strokeAlpha ?? 1);
        rect(x, y, r.w, r.h, rad, 's');
      }
    } else if (n.kind === 'circle') {
      const c = n as CircleNode;
      if (shadow > 0) {
        g.fillStyle(0x000000, 0.28 * (s.fillAlpha ?? 1));
        g.fillCircle(0, shadow, c.r);
      }
      if (fill) {
        g.fillStyle(s.fill!, s.fillAlpha ?? 1);
        g.fillCircle(0, 0, c.r);
      }
      if (shine) {
        g.fillStyle(0xffffff, 0.22 * (s.fillAlpha ?? 1));
        g.fillEllipse(-c.r * 0.3, -c.r * 0.38, c.r * 0.9, c.r * 0.55);
      }
      if (stroke) {
        g.lineStyle(s.strokeWidth ?? 3, s.stroke!, s.strokeAlpha ?? 1);
        g.strokeCircle(0, 0, c.r);
      }
    } else {
      const p = n as PolyNode;
      const pts: Phaser.Types.Math.Vector2Like[] = [];
      for (let i = 0; i < p.points.length; i += 2) pts.push({ x: p.points[i], y: p.points[i + 1] });
      // A shape emptied by its game (e.g. no liquid yet) draws nothing; Phaser throws on it.
      if (pts.length < 2) return;
      if (shadow > 0) {
        g.fillStyle(0x000000, 0.28 * (s.fillAlpha ?? 1));
        g.fillPoints(
          pts.map((q) => ({ x: q.x, y: q.y + shadow })),
          true,
        );
      }
      if (fill) {
        g.fillStyle(s.fill!, s.fillAlpha ?? 1);
        g.fillPoints(pts, true);
      }
      if (stroke) {
        g.lineStyle(s.strokeWidth ?? 3, s.stroke!, s.strokeAlpha ?? 1);
        g.strokePoints(pts, true, true);
      }
    }
  }

  destroy(): void {
    for (const n of this.stage.nodes) (n.view as View | undefined)?.destroy();
    for (const n of this.stage.graveyard) (n.view as View | undefined)?.destroy();
    this.stage.graveyard.length = 0;
  }
}
