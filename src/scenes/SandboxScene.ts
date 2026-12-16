import { characterById, type CharacterDef } from '../core/characters';
import { services } from '../services';
import Phaser from 'phaser';
import { getLang, t } from '../core/i18n';
import { randomSeed, Rng } from '../core/rng';
import { MiniGameRegistry } from '../minigames/registry';
import type { MiniGame } from '../minigames/sdk/MiniGame';
import { mix } from '../minigames/sdk/palette';
import { levelIndex } from '../minigames/sdk/params';
import { Stage } from '../minigames/sdk/Stage';
import type { MiniGameDefinition } from '../minigames/sdk/types';
import { MiniGameHost } from '../ui/MiniGameHost';
import { makeScreen } from '../ui/screen';
import { StageRenderer } from '../ui/StageRenderer';
import { CATEGORY_COLORS, COLORS, css, FONT, textResolution } from '../ui/theme';
import { Button, label } from '../ui/widgets';
import { fx } from '../services/fx';

interface SandboxData {
  id?: string;
  difficulty?: number;
  /** Test hook: start the game frozen (advanced manually). */
  frozen?: boolean;
}

/** One card of the catalogue grid (positions in grid-content units). */
interface Card {
  def: MiniGameDefinition;
  view: Phaser.GameObjects.Container;
  x: number;
  y: number;
  key: string;
  ready: boolean;
  /** Not won at level 2+ in a run yet: no thumbnail, cannot be opened. */
  locked: boolean;
}

let lastDifficulty = 0.5;
/** Catalogue scroll position, kept while going back and forth to a game. */
let lastScroll = 0;

/** Thumbnails: the real game, seeded, run a little, rendered small (3:4). */
const THUMB_STAGE_W = 720;
const THUMB_STAGE_H = 960;
const THUMB_DIFFICULTY = 0.4;
const THUMB_SEED = 4242;
const THUMB_WARMUP = 1;
/** Max time spent generating thumbnails per frame (ms); at least one per frame. */
const THUMB_BUDGET_MS = 10;

const COLS = 3;
const MARGIN = 20;
const GAP = 14;
const PAD = 8;
const CARD_R = 22;
const DRAG_SLOP = 12;

/**
 * Sandbox: play any mini-game alone with a difficulty slider. The chrono and
 * the score are not involved at all. "AUTO" plays it with its test driver.
 * The catalogue is a scrollable grid of cards showing a live thumbnail of
 * each game (generated lazily from the real game, cached in the texture manager).
 */
export class SandboxScene extends Phaser.Scene {
  private host: MiniGameHost | null = null;
  private running = false;
  private timeBar?: Phaser.GameObjects.Graphics;
  private hostWidth = 720;
  // List mode state.
  private cards: Card[] = [];
  private grid?: Phaser.GameObjects.Container;
  private scrollBar?: Phaser.GameObjects.Graphics;
  private scroll = 0;
  private maxScroll = 0;
  private velocity = 0;
  private gridTop = 0;
  private gridH = 0;
  private gridW = 720;
  private cardW = 0;
  private cardH = 0;
  private thumbW = 0;
  private thumbH = 0;
  private thumbTexW = 0;
  private hero: CharacterDef | null = null;
  private drag: { y0: number; s0: number; lastY: number; lastT: number; moved: boolean } | null =
    null;

  constructor() {
    super('Sandbox');
  }

  create(data: SandboxData): void {
    this.host = null;
    this.running = false;
    this.cards = [];
    this.grid = undefined;
    this.scrollBar = undefined;
    this.drag = null;
    this.velocity = 0;
    if (data.difficulty !== undefined) lastDifficulty = data.difficulty;
    if (data.id) this.buildPlay(MiniGameRegistry.get(data.id), data.frozen === true);
    else this.buildList();
  }

  // --- List mode ---------------------------------------------------------------

  private buildList(): void {
    const { root, layout, top } = makeScreen(this, t('sandbox.title'));
    const { vw, vh, s } = layout;
    this.difficultySlider(root, vw, top + 36);
    this.hero = characterById(services.profile.current.selected);

    this.gridTop = top + 140;
    this.gridH = vh - layout.safeBottom - 12 - this.gridTop;
    this.gridW = vw;
    this.cardW = (vw - 2 * MARGIN - (COLS - 1) * GAP) / COLS;
    this.thumbW = this.cardW - 2 * PAD;
    this.thumbH = (this.thumbW * THUMB_STAGE_H) / THUMB_STAGE_W;
    this.cardH = PAD + this.thumbH + 74;
    this.thumbTexW = Math.round(this.thumbW * Math.min(2, Math.max(1, s)));

    const grid = this.add.container(0, this.gridTop);
    root.add(grid);
    this.grid = grid;
    // Clip the grid to its area (masks work in world space).
    const shape = this.make.graphics({}, false);
    shape.fillStyle(0xffffff, 1);
    shape.fillRect(0, this.gridTop * s, vw * s, this.gridH * s);
    grid.setMask(shape.createGeometryMask());

    const lang = getLang();
    const heroId = this.hero?.id ?? 'none';
    const unlocked = new Set(services.profile.current.sandbox);
    // Unlocked games first, then the locked ones (registry order inside each group).
    const defs = [...MiniGameRegistry.all].sort(
      (a, b) => Number(unlocked.has(b.id)) - Number(unlocked.has(a.id)),
    );
    root.add(
      label(
        this,
        vw / 2,
        top + 112,
        t('sandbox.count', {
          n: defs.filter((d) => unlocked.has(d.id)).length,
          total: defs.length,
        }),
        22,
        COLORS.dim,
        false,
      ),
    );
    defs.forEach((def, i) => {
      const x = MARGIN + (i % COLS) * (this.cardW + GAP) + this.cardW / 2;
      const y = PAD + Math.floor(i / COLS) * (this.cardH + GAP) + this.cardH / 2;
      const key = `sbx-thumb-${def.id}-${lang}-${heroId}-${this.thumbTexW}`;
      const locked = !unlocked.has(def.id);
      const view = this.makeCard(def, x, y, lang, locked);
      const card: Card = { def, view, x, y, key, ready: locked, locked };
      grid.add(card.view);
      this.cards.push(card);
      if (!locked && this.textures.exists(key)) this.showThumb(card);
    });
    const rows = Math.ceil(this.cards.length / COLS);
    this.maxScroll = Math.max(0, PAD * 2 + rows * (this.cardH + GAP) - GAP - this.gridH);
    this.scrollBar = this.add.graphics();
    root.add(this.scrollBar);
    this.setScroll(lastScroll);

    // Drag to scroll, tap to open (one scene-level handler: masked cards
    // outside the visible area must never catch taps).
    const virtual = (p: Phaser.Input.Pointer) => [p.x / s, p.y / s] as const;
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      const [, vy] = virtual(p);
      if (vy < this.gridTop || vy > this.gridTop + this.gridH) return;
      this.velocity = 0;
      this.drag = { y0: vy, s0: this.scroll, lastY: vy, lastT: p.event.timeStamp, moved: false };
      this.cardAt(p.x / s, vy)?.view.setScale(0.96);
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      const d = this.drag;
      if (!d || !p.isDown) return;
      const [, vy] = virtual(p);
      if (!d.moved && Math.abs(vy - d.y0) > DRAG_SLOP) {
        d.moved = true;
        for (const c of this.cards) c.view.setScale(1);
      }
      if (!d.moved) return;
      const dt = Math.max(1, p.event.timeStamp - d.lastT) / 1000;
      this.velocity = 0.6 * this.velocity + 0.4 * ((d.lastY - vy) / dt);
      d.lastY = vy;
      d.lastT = p.event.timeStamp;
      this.setScroll(d.s0 - (vy - d.y0));
    });
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      const d = this.drag;
      this.drag = null;
      for (const c of this.cards) c.view.setScale(1);
      if (!d) return;
      if (d.moved) {
        if (p.event.timeStamp - d.lastT > 80) this.velocity = 0;
        return;
      }
      this.velocity = 0;
      const [vx, vy] = virtual(p);
      const card = this.cardAt(vx, vy);
      if (card?.locked) {
        fx.sfx('bad');
        this.tweens.add({
          targets: card.view,
          x: { from: card.x - 8, to: card.x + 8 },
          duration: 50,
          yoyo: true,
          repeat: 2,
          onComplete: () => card.view.setX(card.x),
        });
        return;
      }
      if (card) {
        fx.sfx('tap');
        lastScroll = this.scroll;
        this.scene.restart({ id: card.def.id });
      }
    });
    this.input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) => {
      this.velocity = 0;
      this.setScroll(this.scroll + dy / s);
    });
    this.events.once('shutdown', () => {
      lastScroll = this.scroll;
      this.input.removeAllListeners();
    });
  }

  /** Card under a virtual point (null outside the grid or between cards). */
  private cardAt(vx: number, vy: number): Card | null {
    if (vy < this.gridTop || vy > this.gridTop + this.gridH) return null;
    const ly = vy - this.gridTop + this.scroll;
    return (
      this.cards.find(
        (c) => Math.abs(vx - c.x) <= this.cardW / 2 && Math.abs(ly - c.y) <= this.cardH / 2,
      ) ?? null
    );
  }

  private setScroll(v: number): void {
    this.scroll = Math.min(this.maxScroll, Math.max(0, v));
    if (this.grid) this.grid.y = this.gridTop - this.scroll;
    const bar = this.scrollBar;
    if (!bar) return;
    bar.clear();
    if (this.maxScroll <= 0) return;
    const total = this.gridH + this.maxScroll;
    const h = Math.max(60, (this.gridH * this.gridH) / total);
    const y = this.gridTop + ((this.gridH - h) * this.scroll) / this.maxScroll;
    bar.fillStyle(COLORS.white, 0.22);
    bar.fillRoundedRect(this.gridW - 9, y, 5, h, 2.5);
  }

  private makeCard(
    def: MiniGameDefinition,
    x: number,
    y: number,
    lang: 'fr' | 'en',
    locked = false,
  ): Phaser.GameObjects.Container {
    const accent = CATEGORY_COLORS[def.category] ?? COLORS.cyan;
    const w = this.cardW;
    const h = this.cardH;
    const c = this.add.container(x, y);
    const g = this.add.graphics();
    g.fillStyle(0x000000, 0.3);
    g.fillRoundedRect(-w / 2, -h / 2 + 6, w, h, CARD_R);
    g.fillStyle(COLORS.panel, 1);
    g.fillRoundedRect(-w / 2, -h / 2, w, h, CARD_R);
    g.lineStyle(3, accent, 0.55);
    g.strokeRoundedRect(-w / 2, -h / 2, w, h, CARD_R);
    // Thumbnail placeholder (replaced when the picture is ready).
    const ty = -h / 2 + PAD + this.thumbH / 2;
    g.fillStyle(mix(COLORS.bg, COLORS.panel, 0.4), 1);
    g.fillRoundedRect(-this.thumbW / 2, ty - this.thumbH / 2, this.thumbW, this.thumbH, 14);
    const wait = label(this, 0, ty, locked ? '' : '…', 40, COLORS.dim, false);
    if (locked) {
      // Padlock + how to unlock it.
      const lk = this.add.graphics();
      const ly = ty - 24;
      lk.lineStyle(9, COLORS.dim, 1);
      lk.beginPath();
      lk.arc(0, ly - 10, 20, Math.PI, 0, false);
      lk.strokePath();
      lk.fillStyle(COLORS.dim, 1);
      lk.fillRoundedRect(-30, ly - 12, 60, 46, 10);
      lk.fillStyle(COLORS.panel, 1);
      lk.fillCircle(0, ly + 6, 7);
      lk.fillRect(-3, ly + 6, 6, 14);
      const how = this.add
        .text(0, ty + 52, t('sandbox.locked'), {
          fontFamily: FONT,
          fontSize: '19px',
          fontStyle: 'bold',
          color: css(COLORS.dim),
          align: 'center',
          wordWrap: { width: this.thumbW - 16 },
        })
        .setOrigin(0.5)
        .setResolution(textResolution());
      c.setData('lock', [lk, how]);
    }
    // Category accent bar under the picture.
    const by = -h / 2 + PAD + this.thumbH;
    g.fillStyle(accent, 1);
    g.fillRect(-this.thumbW / 2, by - 6, this.thumbW, 6);
    const name = this.add
      .text(0, by + 24, def.name[lang], {
        fontFamily: FONT,
        fontSize: '24px',
        fontStyle: 'bold',
        color: css(COLORS.white),
        align: 'center',
      })
      .setOrigin(0.5)
      .setResolution(textResolution());
    if (name.width > w - 12) name.setScale((w - 12) / name.width);
    const cat = label(this, 0, by + 54, t(`cat.${def.category}`), 19, accent, true);
    c.add([g, wait, name, cat]);
    const lock = c.getData('lock') as Phaser.GameObjects.GameObject[] | undefined;
    if (lock) {
      c.add(lock);
      c.setAlpha(0.75);
    }
    c.setData('wait', wait);
    c.setData('thumbY', ty);
    return c;
  }

  private showThumb(card: Card): void {
    card.ready = true;
    const ty = card.view.getData('thumbY') as number;
    (card.view.getData('wait') as Phaser.GameObjects.Text | undefined)?.destroy();
    const img = this.add.image(0, ty, card.key).setDisplaySize(this.thumbW, this.thumbH);
    card.view.addAt(img, 1);
  }

  /**
   * Plays the real game headlessly for a moment (fixed seed) and renders its
   * stage into a cached texture, with rounded corners baked in.
   */
  private renderThumb(card: Card): void {
    const tw = this.thumbTexW;
    const th = Math.round((tw * THUMB_STAGE_H) / THUMB_STAGE_W);
    const tex = this.textures.addDynamicTexture(card.key, tw, th);
    if (!tex) return;
    tex.fill(mix(COLORS.bg, COLORS.panel, 0.35), 1);
    const stage = new Stage(THUMB_STAGE_W, THUMB_STAGE_H);
    const layer = this.make.container({}, false);
    const view = new StageRenderer(this, stage, layer, 1, this.hero);
    let game: MiniGame | null = null;
    try {
      game = card.def.create();
      game.init(
        {
          stage,
          rng: new Rng(THUMB_SEED),
          lang: getLang(),
          success: () => {},
          fail: () => {},
          sfx: () => {},
          haptic: () => {},
        },
        THUMB_DIFFICULTY,
      );
      const h = 1 / 60;
      for (let k = 0; k < THUMB_WARMUP * 60; k++) {
        if (!game.finished) game.update(h);
        stage.update(h);
      }
      view.sync(0);
      layer.setScale(tw / THUMB_STAGE_W);
      tex.draw(layer, 0, 0);
    } catch (e) {
      console.warn(`sandbox thumbnail failed for ${card.def.id}`, e);
    } finally {
      game?.destroy();
      view.destroy();
      layer.destroy(true);
    }
    // Rounded corners: paint the card color outside a quarter circle.
    const r = Math.round((14 * tw) / this.thumbW);
    const corners = this.make.graphics({}, false);
    corners.fillStyle(COLORS.panel, 1);
    const fillet = (cx: number, cy: number, x0: number, y0: number, a0: number, a1: number) => {
      corners.beginPath();
      corners.moveTo(x0, y0);
      corners.arc(cx, cy, r, a0, a1, false);
      corners.closePath();
      corners.fillPath();
    };
    const P = Math.PI;
    fillet(r, r, 0, 0, P, 1.5 * P);
    fillet(tw - r, r, tw, 0, 1.5 * P, 2 * P);
    fillet(tw - r, th - r, tw, th, 0, 0.5 * P);
    fillet(r, th - r, 0, th, 0.5 * P, P);
    tex.draw(corners, 0, 0);
    corners.destroy();
    this.showThumb(card);
  }

  /** Generates a few missing thumbnails per frame, visible cards first. */
  private pumpThumbs(): void {
    const t0 = performance.now();
    while (performance.now() - t0 < THUMB_BUDGET_MS) {
      const lo = this.scroll - this.cardH;
      const hi = this.scroll + this.gridH + this.cardH;
      const pending = this.cards.filter((c) => !c.ready);
      if (!pending.length) return;
      const next = pending.find((c) => c.y >= lo && c.y <= hi) ?? pending[0];
      if (this.textures.exists(next.key)) this.showThumb(next);
      else this.renderThumb(next);
    }
  }

  /** -/+ buttons and a draggable bar; value kept between visits. */
  private difficultySlider(root: Phaser.GameObjects.Container, vw: number, y: number): void {
    const txt = label(this, vw / 2, y, '', 32, COLORS.yellow);
    const barW = vw - 300;
    const bar = this.add.graphics();
    const draw = () => {
      txt.setText(
        `${t('sandbox.difficulty', { d: lastDifficulty.toFixed(2) })}  (${t('sandbox.level', { n: levelIndex(lastDifficulty) + 1 })})`,
      );
      bar.clear();
      bar.fillStyle(COLORS.panelLight, 1);
      bar.fillRoundedRect(vw / 2 - barW / 2, y + 40, barW, 22, 11);
      bar.fillStyle(COLORS.yellow, 1);
      bar.fillRoundedRect(vw / 2 - barW / 2, y + 40, Math.max(22, barW * lastDifficulty), 22, 11);
    };
    const set = (v: number) => {
      lastDifficulty = Math.round(Math.min(1, Math.max(0, v)) * 20) / 20;
      draw();
    };
    const zone = this.add.zone(vw / 2, y + 51, barW + 40, 70).setInteractive();
    const fromPointer = (p: Phaser.Input.Pointer) => {
      const vx = p.x / root.scale;
      set((vx - (vw / 2 - barW / 2)) / barW);
    };
    zone.on('pointerdown', fromPointer);
    zone.on('pointermove', (p: Phaser.Input.Pointer) => p.isDown && fromPointer(p));
    root.add([txt, bar, zone]);
    root.add(
      new Button(this, 75, y + 51, 90, 70, '−', () => set(lastDifficulty - 0.05), { fontSize: 40 }),
    );
    root.add(
      new Button(this, vw - 75, y + 51, 90, 70, '+', () => set(lastDifficulty + 0.05), {
        fontSize: 40,
      }),
    );
    draw();
  }

  // --- Play mode ----------------------------------------------------------------

  private buildPlay(def: MiniGameDefinition, frozen = false): void {
    const back = () => this.scene.restart({});
    const { root, layout, top } = makeScreen(this, def.name[getLang()], back);
    const { vw, vh, safeBottom } = layout;
    root.add(
      label(
        this,
        vw / 2,
        top - 10,
        `${t('sandbox.difficulty', { d: lastDifficulty.toFixed(2) })}`,
        26,
        COLORS.yellow,
        false,
      ),
    );
    const areaTop = top + 40;
    const areaBottom = vh - safeBottom - 140;
    this.hostWidth = vw;
    this.timeBar = this.add.graphics();
    root.add(this.timeBar);
    const host = new MiniGameHost(
      this,
      root,
      areaTop,
      vw,
      areaBottom - areaTop,
      textResolution(layout.s),
      fx,
      characterById(services.profile.current.selected),
    );
    this.host = host;

    const result = label(
      this,
      vw / 2,
      areaTop + (areaBottom - areaTop) / 2,
      '',
      72,
      COLORS.green,
    ).setVisible(false);
    root.add(result);
    const start = () => {
      result.setVisible(false);
      this.running = true;
      host.start(def, lastDifficulty, randomSeed(), {
        success: (perfect) => {
          this.running = false;
          result
            .setText(t('sandbox.win', { perfect: perfect ? t('sandbox.perfect') : '' }))
            .setColor(css(COLORS.green))
            .setVisible(true);
        },
        fail: () => {
          this.running = false;
          result.setText(t('sandbox.lose')).setColor(css(COLORS.red)).setVisible(true);
        },
      });
    };
    const by = vh - safeBottom - 70;
    root.add(
      new Button(this, vw / 2 - 230, by, 200, 90, t('sandbox.replay'), start, {
        fontSize: 30,
        stroke: COLORS.green,
      }),
    );
    root.add(
      new Button(this, vw / 2, by, 200, 90, t('sandbox.auto'), () => host.autoSolve(), {
        fontSize: 30,
        stroke: COLORS.yellow,
      }),
    );
    root.add(
      new Button(this, vw / 2 + 230, by, 200, 90, t('sandbox.list'), back, {
        fontSize: 30,
        stroke: COLORS.purple,
      }),
    );

    const toVirtual = (p: Phaser.Input.Pointer) => [p.x / layout.s, p.y / layout.s] as const;
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) =>
      host.pointer('down', ...toVirtual(p)),
    );
    this.input.on('pointermove', (p: Phaser.Input.Pointer) =>
      host.pointer('move', ...toVirtual(p)),
    );
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => host.pointer('up', ...toVirtual(p)));
    this.events.once('shutdown', () => {
      host.destroy();
      this.input.removeAllListeners();
    });
    start();
    if (frozen) this.running = false;

    if (import.meta.env.DEV) {
      (window as unknown as Record<string, unknown>).__sandbox = {
        host,
        running: () => this.running,
        start,
        /** Freezes the game logic (used before screenshots). */
        freeze: () => (this.running = false),
      };
    }
  }

  override update(_t: number, deltaMs: number): void {
    const dt = Math.min(deltaMs / 1000, 0.1);
    if (this.grid) {
      // Inertial scrolling after a fling, then thumbnail generation.
      if (!this.drag && Math.abs(this.velocity) > 5) {
        this.setScroll(this.scroll + this.velocity * dt);
        this.velocity *= Math.pow(0.05, dt);
        if (this.scroll <= 0 || this.scroll >= this.maxScroll) this.velocity = 0;
      }
      this.pumpThumbs();
    }
    if (!this.host) return;
    this.host.tick(dt, this.running);
    this.host.render(dt);
    const g = this.host.game;
    if (this.timeBar && g) {
      const ratio = g.timeLeftRatio;
      this.timeBar.clear();
      this.timeBar.fillStyle(ratio < 0.25 ? COLORS.red : COLORS.cyan, 1);
      this.timeBar.fillRect(0, this.host.top - 12, this.hostWidth * ratio, 8);
    }
  }
}
