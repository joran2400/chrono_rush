import Phaser from 'phaser';
import {
  canUpgrade,
  CHARACTERS,
  characterById,
  HERO_SORTS,
  levelOf,
  rarityRank,
  sortCharacters,
  upgradeCost,
  type CharacterDef,
  type HeroSort,
} from '../core/characters';
import { getLang, t } from '../core/i18n';
import { mix } from '../minigames/sdk/palette';
import { services } from '../services';
import { CharacterView, rainbow, RARITY_COLORS } from '../ui/CharacterView';
import {
  CARD_PAD,
  coinChip,
  coinIcon,
  powerLines,
  rarityCardTexture,
  statRows,
  upgradePreview,
} from '../ui/economy';
import { makeScreen } from '../ui/screen';
import { COLORS, css } from '../ui/theme';
import { Button, confetti, glow, label } from '../ui/widgets';

const INK = 0x1b1d33;
const COLS = 4;

interface Card {
  def: CharacterDef;
  c: Phaser.GameObjects.Container;
  bg: Phaser.GameObjects.Image;
  badge: Phaser.GameObjects.Container;
  badgeTxt: Phaser.GameObjects.Text;
  up: Phaser.GameObjects.Graphics;
  bar: Phaser.GameObjects.Graphics;
  /** "Selected hero" frame + check tab. */
  chosen: Phaser.GameObjects.Graphics;
  shimmer?: Phaser.GameObjects.Graphics;
}

/**
 * A static hero rendered once into a texture at device resolution (`s` =
 * virtual -> canvas scale): the grid shows 28+ of them, and vector Graphics
 * would be re-tessellated every frame.
 */
function heroSnapshot(
  scene: Phaser.Scene,
  def: CharacterDef,
  locked: boolean,
  size: number,
  s: number,
): string {
  const px = Math.round(size * s);
  const key = `cr-hero-${def.id}-${locked ? 1 : 0}-${px}`;
  if (scene.textures.exists(key)) return key;
  // generous bounds: manes, ears, arms reach ~2.1 body radii from the center
  const half = Math.ceil(px * 2.15);
  const tex = scene.textures.addDynamicTexture(key, half * 2, half * 2);
  const view = new CharacterView(scene, 0, 0, def, px, { locked, animate: false });
  tex?.draw(view, half, half);
  view.destroy();
  return key;
}

/** Grid cell sizes for a visible virtual width (shared by the scene and the prewarm). */
function gridCell(vw: number): { cw: number; chH: number } {
  const cellW = (vw - 28) / COLS;
  const cellH = Math.round(cellW * 1.16);
  return { cw: Math.round(cellW - 12), chH: Math.round(cellH - 12) };
}

/**
 * Renders the Heroes grid textures (hero snapshots + rarity cards) a few per
 * frame while another screen is idle, so opening the Heroes tab is instant.
 */
export function prewarmHeroes(scene: Phaser.Scene, vw: number, s: number): void {
  const { cw, chH } = gridCell(vw);
  const owned = new Set(services.profile.current.owned);
  const queue = [...CHARACTERS];
  const step = () => {
    if (!scene.sys.isActive()) return;
    const def = queue.shift();
    if (!def) return;
    const locked = !owned.has(def.id);
    rarityCardTexture(scene, def.rarity, cw, chH, 24, locked);
    heroSnapshot(scene, def, locked, cw * 0.25, s);
    scene.time.delayedCall(16, step);
  };
  scene.time.delayedCall(400, step);
}

/** Shrinks a text so it fits `maxW` (virtual units). */
function fit(txt: Phaser.GameObjects.Text, maxW: number): Phaser.GameObjects.Text {
  txt.setScale(1);
  if (txt.width > maxW) txt.setScale(maxW / txt.width);
  return txt;
}

/** Text-sized pill (rarity, level), drawn around a label. */
function pill(
  g: Phaser.GameObjects.Graphics,
  txt: Phaser.GameObjects.Text,
  fill: number,
  x: number,
  y: number,
): number {
  const w = txt.displayWidth + 30;
  g.clear();
  g.fillStyle(0x000000, 0.3);
  g.fillRoundedRect(x, y - 19 + 3, w, 38, 19);
  g.fillStyle(fill, 1);
  g.fillRoundedRect(x, y - 19, w, 38, 19);
  g.fillStyle(0xffffff, 0.22);
  g.fillRoundedRect(x + 6, y - 15, w - 12, 12, 6);
  txt.setPosition(x + w / 2, y);
  return w;
}

/**
 * Character collection and selection (the menu's PLAY button runs with the
 * selected hero): a hero panel (podium, powers, level and upgrade) above a
 * scrollable, sortable grid of rarity cards, and a CHOOSE button.
 */
export class HeroesScene extends Phaser.Scene {
  constructor() {
    super('Heroes');
  }

  create(): void {
    const { root, layout, top } = makeScreen(this, t('heroes.title'));
    const { vw, vh, safeBottom, s } = layout;
    const lang = getLang();
    let focused = characterById(services.profile.current.selected);
    let sort: HeroSort = services.profile.current.heroSort;
    const owns = (id: string) => services.profile.current.owned.includes(id);
    let time = 0;

    // ==== hero panel =========================================================
    const panelX = 22;
    const panelW = vw - 44;
    const panelTop = top + 4;
    const panelH = Phaser.Math.Clamp(Math.round(vh * 0.29), 400, 450);
    const panelBg = this.add.image(vw / 2, panelTop + panelH / 2, '__DEFAULT');
    root.add(panelBg);
    const heroX = panelX + 150;
    const heroY = panelTop + panelH * 0.42;
    const heroRays = this.add.graphics().setPosition(heroX, heroY);
    const heroGlow = glow(this, heroX, heroY, 170, COLORS.white, 0.4);
    const podium = this.add.graphics();
    root.add([heroGlow, heroRays, podium]);
    this.tweens.add({ targets: heroRays, angle: 360, duration: 20000, repeat: -1 });
    this.tweens.add({
      targets: heroGlow,
      alpha: 0.22,
      duration: 1300,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
    let preview: CharacterView | null = null;
    const heroLayer = this.add.container(heroX, heroY);
    root.add(heroLayer);
    const heroZone = this.add.zone(heroX, heroY, 220, 240).setInteractive();
    heroZone.on('pointerdown', () => {
      if (!preview || !owns(focused.id)) return;
      preview.cheer();
      services.audio.play('pop');
    });
    root.add(heroZone);

    const colX = panelX + 300;
    const colW = panelX + panelW - 26 - colX;
    const name = label(this, colX, panelTop + 52, '', 46, COLORS.white).setOrigin(0, 0.5);
    name.setShadow(0, 3, 'rgba(0,0,0,0.45)', 4, false, true);
    const rarityPill = this.add.graphics();
    const rarityTxt = label(this, 0, 0, '', 21, INK);
    const levelPill = this.add.graphics();
    const levelTxt = label(this, 0, 0, '', 21, COLORS.yellow);
    const powersHead = label(this, colX, panelTop + 146, t('heroes.powers'), 18, COLORS.dim);
    powersHead.setOrigin(0, 0.5).setAlpha(0.9);
    const powerG = this.add.graphics();
    const powerTxts: Phaser.GameObjects.Text[] = [];
    for (let i = 0; i < 6; i++) {
      const tx = label(this, colX + 26, 0, '', 23, COLORS.white, false).setOrigin(0, 0.5);
      powerTxts.push(tx);
    }
    const lockedTxt = label(this, colX, panelTop + 190, '', 24, COLORS.dim, false);
    lockedTxt.setOrigin(0, 0.5).setWordWrapWidth(colW).setAlign('left');
    root.add([name, rarityPill, rarityTxt, levelPill, levelTxt, powersHead, powerG, lockedTxt]);
    root.add(powerTxts);

    // bottom row: cards progress + upgrade
    const rowY = panelTop + panelH - 54;
    const barX = panelX + 24;
    const barW = 330;
    const cardsBar = this.add.graphics();
    const cardsTxt = label(this, barX + barW / 2 + 16, rowY, '', 24, COLORS.white);
    cardsTxt.setShadow(0, 2, 'rgba(0,0,0,0.5)', 2, false, true);
    root.add([cardsBar, cardsTxt]);
    const upW = panelX + panelW - 24 - (barX + barW + 16);
    const upgrade = new Button(
      this,
      panelX + panelW - 24 - upW / 2,
      rowY,
      upW,
      76,
      '',
      () => void doUpgrade(),
      { fontSize: 30, stroke: COLORS.green },
    );
    upgrade.label.setX(22);
    upgrade.add(coinIcon(this, -upW / 2 + 40, -4, 17));
    root.add(upgrade);

    // ==== toolbar: sort + owned + coins ======================================
    const toolY = panelTop + panelH + 42;
    const segW = 132;
    const segH = 58;
    const segX = 22;
    const segBg = this.add.graphics();
    const segSel = this.add.graphics();
    root.add([segBg, segSel]);
    segBg.fillStyle(0x000000, 0.32);
    segBg.fillRoundedRect(segX, toolY - segH / 2, segW * 3, segH, segH / 2);
    const segTxts = HERO_SORTS.map((m, i) => {
      const tx = label(this, segX + segW * (i + 0.5), toolY, t(`heroes.sort.${m}`), 22, COLORS.dim);
      fit(tx, segW - 16);
      const z = this.add.zone(segX + segW * (i + 0.5), toolY, segW, segH).setInteractive();
      z.on('pointerdown', () => setSort(m));
      root.add([tx, z]);
      return tx;
    });
    const drawSeg = () => {
      const i = HERO_SORTS.indexOf(sort);
      segSel.clear();
      segSel.fillStyle(mix(COLORS.purple, 0x000000, 0.3), 1);
      segSel.fillRoundedRect(segX + segW * i + 4, toolY - segH / 2 + 7, segW - 8, segH - 8, 25);
      segSel.fillStyle(COLORS.purple, 1);
      segSel.fillRoundedRect(segX + segW * i + 4, toolY - segH / 2 + 4, segW - 8, segH - 11, 25);
      segSel.fillStyle(0xffffff, 0.18);
      segSel.fillRoundedRect(segX + segW * i + 12, toolY - segH / 2 + 8, segW - 24, 12, 6);
      segTxts.forEach((tx, k) => tx.setColor(css(k === i ? COLORS.white : COLORS.dim)));
    };
    const ownedTxt = label(this, segX + segW * 3 + 58, toolY, '', 24, COLORS.white);
    root.add(ownedTxt);
    root.add(coinChip(this, vw - 112, toolY));

    // ==== grid ===============================================================
    const gridTop = toolY + segH / 2 + 14;
    const playY = vh - safeBottom - 86;
    const gridBottom = playY - 76;
    const viewH = Math.max(160, gridBottom - gridTop);
    const cellW = (vw - 28) / COLS;
    const cellH = Math.round(cellW * 1.16);
    const { cw, chH } = gridCell(vw);
    const grid = this.add.container(0, gridTop);
    root.add(grid);
    const maskG = this.make.graphics({}, false);
    maskG.fillStyle(0xffffff);
    maskG.fillRect(0, gridTop * s, vw * s, viewH * s);
    grid.setMask(maskG.createGeometryMask());
    const scrollBar = this.add.graphics();
    root.add(scrollBar);

    let order = sortCharacters(CHARACTERS, sort, services.profile.current);
    const posOf = (i: number) => ({
      x: 14 + cellW / 2 + (i % COLS) * cellW,
      y: 8 + cellH / 2 + Math.floor(i / COLS) * cellH,
    });
    const contentH = Math.ceil(CHARACTERS.length / COLS) * cellH + 20;
    const maxScroll = Math.max(0, contentH - viewH);

    const selector = this.add.graphics();
    const cards = new Map<string, Card>();
    for (const def of CHARACTERS) {
      const owned = owns(def.id);
      const rank = rarityRank(def.rarity);
      const rc = RARITY_COLORS[def.rarity];
      const c = this.add.container(0, 0);
      if (owned && rank >= 4) {
        const gl = glow(this, 0, 0, cw * 0.78, rc, 0.38);
        c.add(gl);
        this.tweens.add({
          targets: gl,
          alpha: 0.16,
          duration: 1000 + Math.random() * 400,
          yoyo: true,
          repeat: -1,
          ease: 'Sine.easeInOut',
        });
      }
      const bg = this.add
        .image(0, 0, rarityCardTexture(this, def.rarity, cw, chH, 24, !owned))
        .setDisplaySize(cw + CARD_PAD * 2, chH + CARD_PAD * 2);
      c.add(bg);
      let shimmer: Phaser.GameObjects.Graphics | undefined;
      if (owned && def.rarity === 'ultimate') {
        shimmer = this.add.graphics();
        c.add(shimmer);
      }
      const view = this.add.image(0, -chH * 0.12, heroSnapshot(this, def, !owned, cw * 0.25, s));
      view.setScale(1 / s);
      c.add(view);
      const nm = label(
        this,
        0,
        chH / 2 - 40,
        owned ? def.name[lang] : '???',
        22,
        owned ? COLORS.white : COLORS.dim,
      );
      nm.setShadow(0, 2, 'rgba(0,0,0,0.6)', 2, false, true);
      fit(nm, cw - 18);
      c.add(nm);
      const bar = this.add.graphics();
      c.add(bar);
      // level badge (top-left)
      const badge = this.add.container(-cw / 2 + 24, -chH / 2 + 24);
      const bgB = this.add.graphics();
      bgB.fillStyle(0x000000, 0.35);
      bgB.fillCircle(0, 2, 17);
      bgB.fillStyle(mix(rc, INK, 0.25), 1);
      bgB.fillCircle(0, 0, 17);
      bgB.lineStyle(2.5, 0xffffff, 0.75);
      bgB.strokeCircle(0, 0, 17);
      const badgeTxt = label(this, 0, 0, '', 19, COLORS.white);
      badgeTxt.setShadow(0, 1, 'rgba(0,0,0,0.6)', 1, false, true);
      badge.add([bgB, badgeTxt]);
      c.add(badge);
      // rarity gem (top-right) and upgrade-ready arrow over it
      const gem = this.add.graphics();
      gem.fillStyle(owned ? rc : mix(rc, COLORS.panel, 0.6), 1);
      gem.fillPoints(
        [
          { x: cw / 2 - 22, y: -chH / 2 + 12 },
          { x: cw / 2 - 12, y: -chH / 2 + 22 },
          { x: cw / 2 - 22, y: -chH / 2 + 32 },
          { x: cw / 2 - 32, y: -chH / 2 + 22 },
        ],
        true,
      );
      gem.fillStyle(0xffffff, owned ? 0.55 : 0.15);
      gem.fillTriangle(
        cw / 2 - 22,
        -chH / 2 + 14,
        cw / 2 - 29,
        -chH / 2 + 22,
        cw / 2 - 22,
        -chH / 2 + 22,
      );
      c.add(gem);
      const up = this.add.graphics();
      up.fillStyle(0x000000, 0.3);
      up.fillCircle(cw / 2 - 22, -chH / 2 + 25, 16);
      up.fillStyle(COLORS.green, 1);
      up.fillCircle(cw / 2 - 22, -chH / 2 + 23, 16);
      up.fillStyle(0xffffff, 1);
      up.fillTriangle(
        cw / 2 - 31,
        -chH / 2 + 25,
        cw / 2 - 13,
        -chH / 2 + 25,
        cw / 2 - 22,
        -chH / 2 + 13,
      );
      up.fillRect(cw / 2 - 25, -chH / 2 + 24, 6, 8);
      c.add(up);
      // selected hero: green frame + check badge (bottom-right corner)
      const chosen = this.add.graphics();
      chosen.lineStyle(5, COLORS.green, 1);
      chosen.strokeRoundedRect(-cw / 2 + 2, -chH / 2 + 2, cw - 4, chH - 4, 22);
      const tx = cw / 2 - 17;
      const ty = chH / 2 - 19;
      chosen.fillStyle(0x000000, 0.35);
      chosen.fillCircle(tx, ty + 2, 16);
      chosen.fillStyle(COLORS.green, 1);
      chosen.fillCircle(tx, ty, 16);
      chosen.lineStyle(2.5, 0xffffff, 0.9);
      chosen.strokeCircle(tx, ty, 16);
      checkMark(chosen, tx, ty, 8, INK);
      c.add(chosen);
      this.tweens.add({
        targets: up,
        y: -3,
        duration: 500,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
      grid.add(c);
      cards.set(def.id, { def, c, bg, badge, badgeTxt, up, bar, chosen, shimmer });
    }
    grid.add(selector);
    const place = (animated: boolean) => {
      order.forEach((def, i) => {
        const card = cards.get(def.id)!;
        const p = posOf(i);
        if (animated) {
          this.tweens.add({
            targets: card.c,
            x: p.x,
            y: p.y,
            duration: 380,
            delay: Math.min(i, 16) * 12,
            ease: 'Cubic.easeInOut',
          });
        } else card.c.setPosition(p.x, p.y);
      });
    };
    place(false);

    const drawCards = () => {
      const p = services.profile.current;
      for (const card of cards.values()) {
        const { def } = card;
        const owned = owns(def.id);
        const level = levelOf(p, def.id);
        card.badge.setVisible(owned);
        card.badgeTxt.setText(String(level));
        card.up.setVisible(owned && canUpgrade(p, def));
        card.chosen.setVisible(def.id === p.selected);
        const cost = upgradeCost(def, level);
        card.bar.clear();
        if (owned) {
          const bw = cw - 56;
          const by = chH / 2 - 17;
          card.bar.fillStyle(0x000000, 0.4);
          card.bar.fillRoundedRect(-bw / 2, by - 5, bw, 10, 5);
          const k = cost ? Math.min(1, (p.cards[def.id] ?? 0) / cost.cards) : 1;
          if (k > 0) {
            card.bar.fillStyle(!cost ? COLORS.yellow : k >= 1 ? COLORS.green : COLORS.cyan, 1);
            card.bar.fillRoundedRect(-bw / 2, by - 5, Math.max(10, bw * k), 10, 5);
          }
        }
      }
    };

    // ---- scrolling (drag with inertia, wheel) + tap to select ----------------
    let scrollY = 0;
    let vel = 0;
    let dragging = false;
    let moved = false;
    let startY = 0;
    let startScroll = 0;
    let lastY = 0;
    let lastT = 0;
    const clampRubber = (v: number) =>
      v < 0 ? v * 0.35 : v > maxScroll ? maxScroll + (v - maxScroll) * 0.35 : v;
    const gridZone = this.add.zone(vw / 2, gridTop + viewH / 2, vw, viewH).setInteractive();
    root.add(gridZone);
    gridZone.on('pointerdown', (ptr: Phaser.Input.Pointer) => {
      dragging = true;
      moved = false;
      startY = lastY = ptr.y / s;
      startScroll = scrollY;
      lastT = this.time.now;
      vel = 0;
    });
    const onMove = (ptr: Phaser.Input.Pointer) => {
      if (!dragging) return;
      const y = ptr.y / s;
      if (Math.abs(y - startY) > 12) moved = true;
      if (!moved) return;
      scrollY = clampRubber(startScroll - (y - startY));
      const now = this.time.now;
      const dt = Math.max(1, now - lastT) / 1000;
      vel = vel * 0.4 + (-(y - lastY) / dt) * 0.6;
      lastY = y;
      lastT = now;
    };
    const onUp = (ptr: Phaser.Input.Pointer) => {
      if (!dragging) return;
      dragging = false;
      if (this.time.now - lastT > 90) vel = 0;
      if (moved) return;
      vel = 0;
      const x = ptr.x / s;
      const y = ptr.y / s - gridTop + scrollY;
      const col = Math.floor((x - 14) / cellW);
      const row = Math.floor((y - 8) / cellH);
      const i = row * COLS + col;
      if (col < 0 || col >= COLS || row < 0 || i >= order.length) return;
      focus(order[i]);
    };
    this.input.on('pointermove', onMove);
    this.input.on('pointerup', onUp);
    this.input.on('pointerupoutside', onUp);
    this.input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) => {
      scrollY = Phaser.Math.Clamp(scrollY + dy * 0.7, 0, maxScroll);
      vel = 0;
    });
    this.events.once('shutdown', () => {
      this.input.off('pointermove', onMove);
      this.input.off('pointerup', onUp);
      this.input.off('pointerupoutside', onUp);
      this.input.off('wheel');
      this.events.off('update', onUpdate);
    });
    const scrollTo = (def: CharacterDef) => {
      const i = order.findIndex((d) => d.id === def.id);
      const p = posOf(i);
      if (p.y - cellH / 2 < scrollY) scrollY = Math.max(0, p.y - cellH / 2 - 8);
      else if (p.y + cellH / 2 > scrollY + viewH)
        scrollY = Math.min(maxScroll, p.y + cellH / 2 - viewH + 8);
    };

    // ==== choose / chosen =====================================================
    const choose = new Button(this, vw / 2, playY, 520, 118, t('heroes.select'), () => pickHero(), {
      fontSize: 52,
      stroke: COLORS.green,
    });
    const chosen = new Button(
      this,
      vw / 2,
      playY,
      520,
      118,
      t('heroes.selected'),
      () => {
        // Already the chosen hero: straight back home, ready to play.
        preview?.cheer();
        services.audio.play('pop');
        this.time.delayedCall(250, () => this.sys.isActive() && this.scene.start('Menu'));
      },
      { fontSize: 52, fill: COLORS.yellow },
    );
    const tick = this.add.graphics();
    chosen.add(tick);
    chosen.label.setX(24);
    checkMark(tick, -chosen.label.width / 2 - 14 + 24 - 18, -4, 16, 0x1a1c35);
    root.add([choose, chosen]);

    // ==== refresh ============================================================
    const drawPodium = (rc: number) => {
      const y = heroY + 96;
      podium.clear();
      podium.fillStyle(0x000000, 0.3);
      podium.fillEllipse(heroX, y + 16, 236, 52);
      podium.fillStyle(mix(rc, INK, 0.55), 1);
      podium.fillRect(heroX - 108, y - 2, 216, 18);
      podium.fillEllipse(heroX, y + 16, 216, 40);
      podium.fillStyle(mix(rc, COLORS.panelLight, 0.45), 1);
      podium.fillEllipse(heroX, y - 2, 216, 40);
      podium.fillStyle(0xffffff, 0.2);
      podium.fillEllipse(heroX - 20, y - 6, 140, 16);
      podium.lineStyle(3, mix(rc, 0xffffff, 0.4), 0.8);
      podium.strokeEllipse(heroX, y - 2, 216, 40);
    };
    const drawRays = (rc: number, rank: number) => {
      heroRays.clear();
      if (rank < 1) return;
      const n = 8 + rank * 2;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const col = focused.rarity === 'ultimate' ? rainbow(i / n) : i % 2 ? rc : 0xffffff;
        heroRays.fillStyle(col, i % 2 ? 0.14 : 0.07);
        heroRays.fillTriangle(
          0,
          0,
          Math.cos(a - 0.11) * 146,
          Math.sin(a - 0.11) * 146,
          Math.cos(a + 0.11) * 146,
          Math.sin(a + 0.11) * 146,
        );
      }
    };

    const refresh = (newHero = true) => {
      const p = services.profile.current;
      const owned = owns(focused.id);
      const level = levelOf(p, focused.id);
      const rc = RARITY_COLORS[focused.rarity];
      const rank = rarityRank(focused.rarity);
      panelBg
        .setTexture(rarityCardTexture(this, focused.rarity, panelW, panelH, 34, !owned))
        .setDisplaySize(panelW + CARD_PAD * 2, panelH + CARD_PAD * 2);
      heroGlow.setTint(focused.rarity === 'ultimate' ? 0xffc23a : rc);
      drawRays(rc, owned ? rank : 0);
      drawPodium(owned ? rc : COLORS.panel);
      if (newHero || !preview) {
        preview?.destroy();
        preview = new CharacterView(this, 0, 0, focused, 72, { locked: !owned });
        heroLayer.add(preview);
        heroLayer.setScale(0.7);
        this.tweens.add({ targets: heroLayer, scale: 1, duration: 260, ease: 'Back.easeOut' });
      }

      name.setText(owned ? focused.name[lang] : '???');
      fit(name, colW);
      rarityTxt.setText(t(`rarity.${focused.rarity}`).toUpperCase());
      const mythic = focused.rarity === 'mythic';
      rarityTxt.setColor(css(mythic ? COLORS.white : INK));
      const pillCol = focused.rarity === 'ultimate' ? 0xffb02e : rc;
      const pw = pill(rarityPill, rarityTxt, pillCol, colX, panelTop + 104);
      levelTxt.setText(t('heroes.level', { n: level }));
      pill(levelPill, levelTxt, INK, colX + pw + 10, panelTop + 104);
      levelPill.setVisible(owned);
      levelTxt.setVisible(owned);

      // powers
      powerG.clear();
      const cost = upgradeCost(focused, level);
      // Upgradable: show what the next level changes ("+4 % → +5 %", in green).
      const nextUp = owned && cost ? upgradePreview(focused, level) : null;
      const lines = nextUp ? nextUp.map((l) => l.text) : owned ? powerLines(focused, level) : [];
      powersHead.setText(nextUp ? t('heroes.powersNext', { n: level + 1 }) : t('heroes.powers'));
      powersHead.setScale(1);
      fit(powersHead, colW);
      const top0 = panelTop + 180;
      const avail = rowY - 44 - top0;
      const step = lines.length > 1 ? Math.min(36, avail / (lines.length - 1)) : 0;
      powerTxts.forEach((tx, i) => {
        const line = lines[i];
        tx.setVisible(!!line);
        if (!line) return;
        const y = top0 + i * step;
        tx.setText(line)
          .setY(y)
          .setFontSize(step < 32 ? 21 : 23)
          .setColor(css(nextUp?.[i]?.changed ? COLORS.green : COLORS.white));
        fit(tx, colW - 28);
        powerG.fillStyle(rc, 1);
        powerG.fillCircle(colX + 9, y, 8);
        powerG.fillStyle(0xffffff, 0.9);
        powerG.fillCircle(colX + 7, y - 2, 2.5);
      });
      powersHead.setVisible(owned);
      lockedTxt.setVisible(!owned).setText(owned ? '' : t('heroes.locked'));

      // cards progress + upgrade
      const have = p.cards[focused.id] ?? 0;
      cardsBar.clear();
      const fullW = cost ? barW : panelW - 48;
      cardsBar.fillStyle(0x000000, 0.4);
      cardsBar.fillRoundedRect(barX, rowY - 24, fullW, 48, 24);
      const k = cost ? Math.min(1, have / cost.cards) : 1;
      if (k > 0) {
        const fillCol = !cost ? COLORS.yellow : k >= 1 ? COLORS.green : COLORS.blue;
        const fw = Math.max(48, fullW * k);
        cardsBar.fillStyle(mix(fillCol, 0x000000, 0.25), 1);
        cardsBar.fillRoundedRect(barX, rowY - 24, fw, 48, 24);
        cardsBar.fillStyle(fillCol, 1);
        cardsBar.fillRoundedRect(barX, rowY - 24, fw, 42, 21);
        cardsBar.fillStyle(0xffffff, 0.25);
        cardsBar.fillRoundedRect(barX + 12, rowY - 19, fw - 24, 10, 5);
      }
      // little card icon
      const ix = barX + 26;
      cardsBar.fillStyle(0x000000, 0.3);
      cardsBar.fillRoundedRect(ix - 13, rowY - 16, 26, 36, 6);
      cardsBar.fillStyle(0xffffff, 1);
      cardsBar.fillRoundedRect(ix - 14, rowY - 19, 26, 36, 6);
      cardsBar.fillStyle(rc, 1);
      cardsBar.fillRoundedRect(ix - 10, rowY - 15, 18, 28, 4);
      cardsBar.fillStyle(0xffffff, 0.8);
      cardsBar.fillCircle(ix - 1, rowY - 1, 4);
      cardsTxt.setText(cost ? t('heroes.cards', { n: have, need: cost.cards }) : t('heroes.max'));
      cardsTxt.setX(barX + fullW / 2 + 16).setColor(css(cost ? COLORS.white : INK));
      cardsTxt.setShadow(0, 2, cost ? 'rgba(0,0,0,0.5)' : 'rgba(0,0,0,0)', 2, false, true);
      cardsBar.setVisible(owned);
      cardsTxt.setVisible(owned);
      upgrade.setVisible(owned && !!cost);
      if (cost) {
        upgrade.setLabel(String(cost.coins));
        const can = canUpgrade(p, focused);
        upgrade.setEnabled(can);
        upgrade.label.setColor(css(can ? 0x1a1c35 : COLORS.white));
      }

      const isSel = p.selected === focused.id;
      choose.setVisible(!isSel).setEnabled(owned);
      chosen.setVisible(isSel);
      ownedTxt.setText(`${p.owned.length}/${CHARACTERS.length}`);
      drawCards();
      drawSelector();
    };

    const drawSelector = () => {
      const card = cards.get(focused.id)!;
      selector.clear();
      selector.lineStyle(5, COLORS.white, 1);
      selector.strokeRoundedRect(-cw / 2 - 4, -chH / 2 - 4, cw + 8, chH + 8, 27);
      selector.lineStyle(10, RARITY_COLORS[focused.rarity], 0.35);
      selector.strokeRoundedRect(-cw / 2 - 9, -chH / 2 - 9, cw + 18, chH + 18, 31);
      selector.setPosition(card.c.x, card.c.y);
      for (const c of cards.values()) c.c.setScale(c === card ? 1.04 : 1);
    };

    const focus = (def: CharacterDef) => {
      if (def.id === focused.id) {
        if (owns(def.id)) preview?.cheer();
        return;
      }
      focused = def;
      services.audio.play('tap');
      const card = cards.get(def.id)!;
      this.tweens.add({ targets: card.c, scale: 1.1, duration: 90, yoyo: true });
      refresh();
    };

    const setSort = (m: HeroSort) => {
      if (m === sort) return;
      sort = m;
      services.audio.play('tap');
      void services.profile.setHeroSort(m);
      order = sortCharacters(CHARACTERS, sort, services.profile.current);
      drawSeg();
      place(true);
      scrollY = 0;
      vel = 0;
    };

    // per-frame: scroll physics, selector follow, ultimate shimmer
    const onUpdate = (_t: number, dms: number) => {
      const dt = Math.min(0.05, dms / 1000);
      time += dt;
      if (!dragging) {
        if (Math.abs(vel) > 1) {
          scrollY += vel * dt;
          vel *= Math.pow(0.05, dt);
        } else vel = 0;
        if (scrollY < 0) {
          scrollY += (0 - scrollY) * Math.min(1, dt * 12);
          if (scrollY > -0.5) scrollY = 0;
          vel = 0;
        } else if (scrollY > maxScroll) {
          scrollY += (maxScroll - scrollY) * Math.min(1, dt * 12);
          if (scrollY - maxScroll < 0.5) scrollY = maxScroll;
          vel = 0;
        }
      }
      grid.y = gridTop - scrollY;
      const card = cards.get(focused.id)!;
      selector.setPosition(card.c.x, card.c.y);
      selector.setAlpha(0.75 + Math.sin(time * 5) * 0.25);
      for (const c of cards.values()) {
        if (!c.shimmer) continue;
        c.shimmer.clear();
        c.shimmer.lineStyle(4, rainbow(time * 0.4), 1);
        c.shimmer.strokeRoundedRect(-cw / 2 + 2, -chH / 2 + 2, cw - 4, chH - 4, 22);
        c.shimmer.lineStyle(2, rainbow(time * 0.4 + 0.5), 0.8);
        c.shimmer.strokeRoundedRect(-cw / 2 + 7, -chH / 2 + 7, cw - 14, chH - 14, 18);
      }
      // scroll indicator
      scrollBar.clear();
      if (maxScroll > 0) {
        const th = Math.max(50, (viewH * viewH) / contentH);
        const ty = gridTop + (Phaser.Math.Clamp(scrollY, 0, maxScroll) / maxScroll) * (viewH - th);
        scrollBar.fillStyle(0xffffff, 0.08);
        scrollBar.fillRoundedRect(vw - 9, gridTop, 5, viewH, 2.5);
        scrollBar.fillStyle(0xffffff, 0.4);
        scrollBar.fillRoundedRect(vw - 9, ty, 5, th, 2.5);
      }
    };
    this.events.on('update', onUpdate);

    const doUpgrade = async () => {
      const def = focused;
      const before = levelOf(services.profile.current, def.id);
      const ok = await services.profile.upgrade(def.id);
      if (!ok || !this.sys.isActive()) return;
      refresh(false);
      this.celebrate(root, vw, vh, safeBottom, def, before, before + 1, () => refresh());
    };

    const pickHero = () => {
      const def = focused;
      if (!owns(def.id) || services.profile.current.selected === def.id) return;
      void services.profile.select(def.id).then(() => {
        if (!this.sys.isActive()) return;
        services.audio.play('continue');
        services.haptics.impact('light');
        refresh(false);
        preview?.cheer();
        chosen.setScale(0.8);
        this.tweens.add({ targets: chosen, scale: 1, duration: 260, ease: 'Back.easeOut' });
        const card = cards.get(def.id)!;
        card.chosen.setAlpha(0);
        this.tweens.add({ targets: card.chosen, alpha: 1, duration: 150, repeat: 2 });
        this.tweens.add({ targets: card.c, scale: 1.12, duration: 120, yoyo: true });
        // Back to the home screen, PLAY ready with the new hero.
        this.time.delayedCall(650, () => this.sys.isActive() && this.scene.start('Menu'));
      });
    };

    drawSeg();
    refresh();
    scrollTo(focused);
    if (import.meta.env.DEV) {
      (window as unknown as Record<string, unknown>).__heroes = {
        focus: (id: string) => {
          focus(characterById(id));
          scrollTo(focused);
        },
        sort: setSort,
        upgrade: () => void doUpgrade(),
        scroll: (y: number) => (scrollY = y),
        select: () => pickHero(),
      };
    }
  }

  /**
   * Level-up celebration: dimmed stage, rays, the hero zooms in glowing, the
   * level badge flips from n to n+1 in a burst, then old -> new stats.
   */
  private celebrate(
    root: Phaser.GameObjects.Container,
    vw: number,
    vh: number,
    safeBottom: number,
    def: CharacterDef,
    from: number,
    to: number,
    done: () => void,
  ): void {
    const rc = RARITY_COLORS[def.rarity];
    const ult = def.rarity === 'ultimate';
    const layer = this.add.container(0, 0);
    root.add(layer);
    const dim = this.add.rectangle(0, 0, vw, vh, 0x070816, 0.95).setOrigin(0).setInteractive();
    dim.setAlpha(0);
    layer.add(dim);
    this.tweens.add({ targets: dim, alpha: 1, duration: 220 });
    services.audio.play('whoosh');
    services.haptics.impact('heavy');
    const cy = vh * 0.33;

    const rays = this.add.graphics().setPosition(vw / 2, cy);
    const n = 20;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      rays.fillStyle(ult ? rainbow(i / n) : i % 2 ? rc : 0xffffff, i % 2 ? 0.2 : 0.08);
      rays.fillTriangle(
        0,
        0,
        Math.cos(a - 0.09) * 760,
        Math.sin(a - 0.09) * 760,
        Math.cos(a + 0.09) * 760,
        Math.sin(a + 0.09) * 760,
      );
    }
    rays.setScale(0);
    layer.add(rays);
    this.tweens.add({ targets: rays, scale: 1, duration: 600, ease: 'Back.easeOut' });
    this.tweens.add({ targets: rays, angle: 360, duration: 14000, repeat: -1 });
    const halo = glow(this, vw / 2, cy, 300, ult ? 0xffc23a : rc, 0);
    layer.add(halo);
    this.tweens.add({ targets: halo, alpha: 0.75, duration: 500 });

    // hero zooms in
    const heroWrap = this.add.container(vw / 2, cy);
    const hero = new CharacterView(this, 0, 0, def, 92, { aura: true });
    heroWrap.add(hero);
    heroWrap.setScale(0.2);
    layer.add(heroWrap);
    this.tweens.add({
      targets: heroWrap,
      scale: 1,
      duration: 650,
      ease: 'Back.easeOut',
      onComplete: () => hero.cheer(),
    });

    // headline
    const head = label(this, vw / 2, cy - 230, t('heroes.levelUp'), 56, COLORS.yellow);
    head.setShadow(0, 5, 'rgba(0,0,0,0.6)', 6, false, true);
    fit(head, vw - 60);
    const hs = head.scale;
    head.setScale(0);
    layer.add(head);
    this.tweens.add({ targets: head, scale: hs, delay: 250, duration: 420, ease: 'Back.easeOut' });

    // level badge n -> n+1
    const by = cy + 205;
    const badge = this.add.container(vw / 2, by);
    const bg = this.add.graphics();
    const drawBadge = (gold: boolean) => {
      bg.clear();
      const c1 = gold ? COLORS.yellow : mix(rc, INK, 0.3);
      bg.fillStyle(0x000000, 0.4);
      bg.fillCircle(0, 6, 56);
      bg.fillStyle(mix(c1, 0x000000, 0.3), 1);
      bg.fillCircle(0, 3, 56);
      bg.fillStyle(c1, 1);
      bg.fillCircle(0, 0, 52);
      bg.fillStyle(0xffffff, 0.25);
      bg.fillEllipse(-10, -24, 60, 22);
      bg.lineStyle(5, 0xffffff, 0.9);
      bg.strokeCircle(0, 0, 52);
    };
    drawBadge(false);
    const num = label(this, 0, 2, String(from), 60, COLORS.white);
    num.setShadow(0, 3, 'rgba(0,0,0,0.5)', 3, false, true);
    const lvl = label(this, 0, 74, t('heroes.level', { n: to }), 26, COLORS.white);
    lvl.setAlpha(0);
    badge.add([bg, num, lvl]);
    badge.setScale(0);
    layer.add(badge);
    this.tweens.add({ targets: badge, scale: 1, delay: 350, duration: 380, ease: 'Back.easeOut' });
    this.time.delayedCall(1050, () => {
      if (!layer.active) return;
      this.tweens.add({
        targets: badge,
        scaleX: 0,
        duration: 140,
        ease: 'Quad.easeIn',
        onComplete: () => {
          if (!layer.active) return;
          num.setText(String(to)).setColor(css(INK));
          num.setShadow(0, 0, 'rgba(0,0,0,0)', 0);
          drawBadge(true);
          lvl.setAlpha(1);
          services.audio.play('continue');
          services.haptics.impact('heavy');
          this.cameras.main.shake(160, 0.006);
          this.tweens.add({
            targets: badge,
            scaleX: 1.35,
            scaleY: 1.35,
            duration: 160,
            ease: 'Quad.easeOut',
            yoyo: true,
            onComplete: () => badge.setScale(1),
          });
          this.burst(layer, vw / 2, by, rc, ult, 34);
          this.burst(layer, vw / 2, cy, rc, ult, 26);
          confetti(this, layer, vw, vh);
          showStats();
        },
      });
    });

    // stats old -> new
    const showStats = () => {
      const oldRows = new Map(statRows(def, from).map((r) => [r.key, r.value]));
      const rows = statRows(def, to);
      const y0 = by + 122;
      const rh = 50;
      const box = this.add.graphics();
      const bh = rows.length * rh + 26;
      box.fillStyle(0x000000, 0.35);
      box.fillRoundedRect(60, y0 - 13, vw - 120, bh, 26);
      box.lineStyle(2, rc, 0.5);
      box.strokeRoundedRect(60, y0 - 13, vw - 120, bh, 26);
      box.setAlpha(0);
      layer.add(box);
      this.tweens.add({ targets: box, alpha: 1, duration: 200 });
      rows.forEach((r, i) => {
        const y = y0 + rh / 2 + i * rh;
        const old = oldRows.get(r.key) ?? '—';
        const changed = old !== r.value;
        const lab = label(this, 88, y, r.label, 24, COLORS.dim, false).setOrigin(0, 0.5);
        fit(lab, 250);
        const o = label(this, vw - 222, y, old, 26, COLORS.white, false).setOrigin(1, 0.5);
        fit(o, 110);
        const ar = label(this, vw - 200, y, '→', 26, changed ? COLORS.green : COLORS.dim);
        const nv = label(this, vw - 176, y, r.value, 30, changed ? COLORS.green : COLORS.white);
        nv.setOrigin(0, 0.5);
        fit(nv, 104);
        const items = [lab, o, ar, nv];
        for (const it of items) {
          it.setAlpha(0);
          layer.add(it);
        }
        this.tweens.add({
          targets: items,
          alpha: 1,
          delay: 150 + i * 130,
          duration: 220,
          onComplete: () => o.setAlpha(0.55),
        });
        if (changed) {
          nv.setScale(0.4);
          this.tweens.add({
            targets: nv,
            scale: 1,
            delay: 250 + i * 130,
            duration: 360,
            ease: 'Back.easeOut',
          });
        }
      });
    };

    // sparkles all along
    const ev = this.time.addEvent({
      delay: 120,
      loop: true,
      callback: () => {
        if (!layer.active) return;
        const g = this.add.graphics();
        g.fillStyle(ult ? rainbow(Math.random(), 1, 0.8) : Math.random() < 0.5 ? 0xffffff : rc, 1);
        star(g, 0, 0, 5 + Math.random() * 7);
        g.setPosition(vw / 2 + (Math.random() - 0.5) * 520, cy + (Math.random() - 0.5) * 420);
        g.setScale(0);
        layer.add(g);
        this.tweens.add({
          targets: g,
          scale: 1,
          angle: 90,
          duration: 380,
          yoyo: true,
          onComplete: () => g.destroy(),
        });
      },
    });

    const ok = new Button(
      this,
      vw / 2,
      vh - safeBottom - 100,
      420,
      110,
      t('shop.ok'),
      () => {
        ev.remove();
        this.tweens.add({
          targets: layer,
          alpha: 0,
          duration: 200,
          onComplete: () => {
            this.tweens.killTweensOf(layer.list);
            layer.destroy();
            done();
          },
        });
      },
      { stroke: COLORS.green },
    );
    ok.setAlpha(0);
    layer.add(ok);
    this.tweens.add({ targets: ok, alpha: 1, delay: 1700, duration: 250 });
  }

  private burst(
    layer: Phaser.GameObjects.Container,
    x: number,
    y: number,
    rc: number,
    rainbowy: boolean,
    n: number,
  ): void {
    const ring = this.add.graphics().setPosition(x, y);
    ring.lineStyle(8, rainbowy ? 0xffe27a : rc, 1);
    ring.strokeCircle(0, 0, 50);
    layer.add(ring);
    this.tweens.add({
      targets: ring,
      scale: 5,
      alpha: 0,
      duration: 600,
      ease: 'Quad.easeOut',
      onComplete: () => ring.destroy(),
    });
    const palette = [rc, 0xffffff, COLORS.yellow, mix(rc, 0xffffff, 0.5)];
    for (let i = 0; i < n; i++) {
      const g = this.add.graphics();
      g.fillStyle(rainbowy ? rainbow(i / n) : palette[i % palette.length], 1);
      const sz = 4 + Math.random() * 7;
      if (i % 3 === 0) star(g, 0, 0, sz * 1.4);
      else g.fillCircle(0, 0, sz);
      g.setPosition(x, y);
      layer.add(g);
      const a = Math.random() * Math.PI * 2;
      const d = 120 + Math.random() * 220;
      this.tweens.add({
        targets: g,
        x: x + Math.cos(a) * d,
        y: y + Math.sin(a) * d + 40,
        angle: Math.random() * 360,
        alpha: 0,
        scale: 0.3,
        duration: 700 + Math.random() * 500,
        ease: 'Cubic.easeOut',
        onComplete: () => g.destroy(),
      });
    }
  }
}

function star(g: Phaser.GameObjects.Graphics, x: number, y: number, r: number): void {
  const pts: Phaser.Types.Math.Vector2Like[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    pts.push({ x: x + Math.cos(a) * rr, y: y + Math.sin(a) * rr });
  }
  g.fillPoints(pts, true);
}

/** Bold check mark centered on (x, y), `r` = half width. */
function checkMark(g: Phaser.GameObjects.Graphics, x: number, y: number, r: number, color: number) {
  g.lineStyle(r * 0.42, color, 1);
  g.beginPath();
  g.moveTo(x - r * 0.85, y);
  g.lineTo(x - r * 0.25, y + r * 0.6);
  g.lineTo(x + r * 0.9, y - r * 0.6);
  g.strokePath();
}
