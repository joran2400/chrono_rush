import Phaser from 'phaser';
import {
  CHARACTERS_CONFIG,
  CHESTS,
  dailyRoom,
  localDay,
  RARITIES,
  type ChestDef,
  type ChestResult,
} from '../core/characters';
import { getLang, t } from '../core/i18n';
import { services } from '../services';
import { PRODUCTS, type ProductId } from '../services/MonetizationService';
import { CharacterView, RARITY_COLORS } from '../ui/CharacterView';
import { chestView, coinChip, coinIcon, powerLines } from '../ui/economy';
import { makeScreen } from '../ui/screen';
import { COLORS } from '../ui/theme';
import { Button, confetti, glow, label } from '../ui/widgets';
import { paletteColor } from '../ui/CharacterView';
import { mix } from '../minigames/sdk/palette';

const PACK_PRODUCTS: Record<string, ProductId> = {
  coins_small: PRODUCTS.coinsSmall,
  coins_medium: PRODUCTS.coinsMedium,
  coins_large: PRODUCTS.coinsLarge,
};

/** Chests (paid with coins earned by playing) and coin packs (IAP). */
export class ShopScene extends Phaser.Scene {
  private busy = false;

  constructor() {
    super('Shop');
  }

  create(): void {
    this.busy = false;
    const { root, layout, top } = makeScreen(this, t('shop.title'));
    const { vw, vh, safeTop, safeBottom } = layout;
    root.add(coinChip(this, vw - 120, safeTop + 175));
    const status = label(this, vw / 2, top + 66, '', 26, COLORS.dim, false);
    root.add(status);
    const p = services.profile.current;
    const cap = CHARACTERS_CONFIG.economy.dailyCap;
    status.setText(t('shop.daily', { n: cap - dailyRoom(p, localDay()), cap }));

    // --- chests --------------------------------------------------------------
    let y = top + 190;
    CHESTS.forEach((chest) => {
      root.add(this.chestCard(chest, vw, y));
      y += 250;
    });

    // --- coin packs ----------------------------------------------------------
    const packY = Math.min(y + 40, vh - safeBottom - 110);
    root.add(label(this, vw / 2, packY - 80, t('shop.buyCoins'), 30, COLORS.dim));
    const packs = CHARACTERS_CONFIG.coinPacks;
    const pw = (vw - 80) / packs.length;
    packs.forEach((pack, i) => {
      const x = 40 + pw / 2 + i * pw;
      const b = new Button(this, x, packY, pw - 20, 120, '', () => void this.buyPack(pack.id), {
        stroke: COLORS.panelLight,
        fontSize: 26,
      });
      b.label.setY(22);
      b.add(coinIcon(this, -pw / 2 + 46, -24, 18));
      b.add(label(this, 18, -24, t('shop.pack', { n: pack.coins }), 30, COLORS.yellow));
      root.add(b);
      void services.monetization.getProduct(PACK_PRODUCTS[pack.id]).then((prod) => {
        if (prod && b.active) b.setLabel(prod.price);
      });
    });
  }

  private chestCard(chest: ChestDef, vw: number, y: number) {
    const c = this.add.container(0, y);
    const color = paletteColor(chest.color);
    const card = this.add.graphics();
    card.fillStyle(0x000000, 0.25);
    card.fillRoundedRect(30, -100, vw - 60, 212, 30);
    card.fillStyle(mix(color, COLORS.panel, 0.82), 1);
    card.fillRoundedRect(30, -106, vw - 60, 212, 30);
    card.lineStyle(3, color, 0.45);
    card.strokeRoundedRect(30, -106, vw - 60, 212, 30);
    c.add(card);
    const view = chestView(this, 150, -6, chest, 0.82);
    c.add(view.container);
    this.tweens.add({
      targets: view.container,
      y: -14,
      duration: 1100 + chest.price / 3,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
    c.add(label(this, 450, -62, t(`shop.chest.${chest.id}`), 38, COLORS.white));
    const odds = RARITIES.filter((r) => chest.odds[r] > 0)
      .map((r) => `${t(`rarity.${r}`)} ${Math.round(chest.odds[r] * 100)}%`)
      .join(' · ');
    const oddsTxt = label(this, 450, -18, odds, 20, COLORS.dim, false);
    oddsTxt.setWordWrapWidth(380);
    c.add(oddsTxt);
    const afford = services.profile.current.coins >= chest.price;
    const buy = new Button(this, 450, 50, 260, 86, String(chest.price), () => this.open(chest), {
      stroke: afford ? COLORS.green : COLORS.panelLight,
      fontSize: 36,
    });
    buy.label.setX(18);
    buy.add(coinIcon(this, -62, -3, 18));
    c.add(buy);
    return c;
  }

  private async buyPack(id: string): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    const res = await services.monetization.purchase(PACK_PRODUCTS[id]);
    this.busy = false;
    if (!this.sys.isActive()) return;
    if (res === 'purchased') {
      const pack = CHARACTERS_CONFIG.coinPacks.find((p) => p.id === id)!;
      await services.profile.addCoins(pack.coins);
      services.audio.play('continue');
      services.analytics.track('coins_purchase', { id });
      this.scene.restart();
    } else this.toast(t('shop.purchaseFailed'));
  }

  private open(chest: ChestDef): void {
    if (this.busy) return;
    if (services.profile.current.coins < chest.price) {
      this.toast(t('shop.notEnough'));
      services.haptics.warning();
      return;
    }
    this.busy = true;
    void services.profile.openChest(chest.id).then((r) => {
      if (!r || !this.sys.isActive()) return;
      services.analytics.track('chest_open', {
        chest: chest.id,
        got: r.character.id,
        dup: r.duplicate,
      });
      this.reveal(chest, r);
    });
  }

  private toast(msg: string): void {
    const { vw, vh } = { vw: 720, vh: this.scale.height / (this.scale.width / 720) };
    const txt = label(this, vw / 2, vh * 0.5, msg, 36, COLORS.white);
    txt.setShadow(0, 3, 'rgba(0,0,0,0.6)', 6, false, true);
    this.children.bringToTop(txt);
    const s = this.scale.width / 720;
    txt.setScale(s).setPosition((vw / 2) * s, vh * 0.5 * s);
    this.tweens.add({
      targets: txt,
      alpha: 0,
      y: txt.y - 60,
      delay: 900,
      duration: 400,
      onComplete: () => txt.destroy(),
    });
  }

  /**
   * Chest opening: the chest drops in and bounces, shakes harder and harder
   * while light (in the rarity color) leaks out, bursts open in a flash of
   * particles, then the character card flips in.
   */
  private reveal(chest: ChestDef, r: ChestResult): void {
    const s = this.scale.width / 720;
    const vw = 720;
    const vh = this.scale.height / s;
    const rc = RARITY_COLORS[r.character.rarity];
    const tier = RARITIES.indexOf(r.character.rarity);
    const layer = this.add.container(0, 0).setScale(s).setDepth(100);
    const bg = this.add.graphics();
    bg.fillStyle(0x070816, 1);
    bg.fillRect(0, 0, vw, vh);
    bg.setInteractive(new Phaser.Geom.Rectangle(0, 0, vw, vh), Phaser.Geom.Rectangle.Contains);
    bg.setAlpha(0);
    layer.add(bg);
    this.tweens.add({ targets: bg, alpha: 1, duration: 220 });
    const cy = vh * 0.46;

    // Light behind the chest, growing with the suspense.
    const halo = glow(this, vw / 2, cy, 260, rc, 0);
    halo.setScale(0.4);
    layer.add(halo);
    const view = chestView(this, vw / 2, -260, chest, 1.35);
    layer.add(view.container);
    services.audio.play('whoosh');

    // 1. drop + bounce
    this.tweens.add({
      targets: view.container,
      y: cy,
      duration: 650,
      ease: 'Bounce.easeOut',
      onComplete: () => {
        services.haptics.impact('medium');
        this.cameras.main.shake(140, 0.006);
        this.dust(layer, vw / 2, cy + 90);
        this.shakeChest(layer, view, halo, rc, tier, () =>
          this.burst(layer, view, halo, chest, r, vw, vh, cy),
        );
      },
    });
  }

  /** 2. Three bursts of shaking, each stronger, light building up. */
  private shakeChest(
    layer: Phaser.GameObjects.Container,
    view: ReturnType<typeof chestView>,
    halo: Phaser.GameObjects.Image,
    rc: number,
    tier: number,
    done: () => void,
  ): void {
    const steps = 3;
    const run = (k: number) => {
      if (!layer.active) return;
      if (k >= steps) {
        done();
        return;
      }
      const amp = 4 + k * 4;
      services.audio.play('tap');
      services.haptics.impact(k === steps - 1 ? 'heavy' : 'light');
      this.tweens.add({
        targets: halo,
        alpha: 0.25 + k * 0.2 + tier * 0.05,
        scale: 0.6 + k * 0.3,
        duration: 260,
      });
      this.tweens.add({
        targets: view.container,
        scale: 1 + 0.06 * (k + 1),
        duration: 130,
        yoyo: true,
      });
      // light leaking from the lid seam
      const leak = this.add.graphics().setPosition(view.container.x, view.container.y - 8);
      leak.fillStyle(rc, 0.5);
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i - 2) * 0.32;
        leak.fillTriangle(
          -12,
          0,
          12,
          0,
          Math.cos(a) * (140 + k * 60),
          Math.sin(a) * (140 + k * 60),
        );
      }
      leak.setAlpha(0);
      layer.addAt(leak, layer.getIndex(view.container));
      this.tweens.add({
        targets: leak,
        alpha: 1,
        duration: 120,
        yoyo: true,
        hold: 140,
        onComplete: () => leak.destroy(),
      });
      this.tweens.add({
        targets: view.container,
        angle: { from: -amp, to: amp },
        duration: 50,
        yoyo: true,
        repeat: 2 + k,
        onComplete: () => {
          view.container.setAngle(0);
          this.time.delayedCall(220 - k * 50, () => run(k + 1));
        },
      });
    };
    this.time.delayedCall(250, () => run(0));
  }

  /** 3. Flash, lid off, particle explosion, then the card. */
  private burst(
    layer: Phaser.GameObjects.Container,
    view: ReturnType<typeof chestView>,
    halo: Phaser.GameObjects.Image,
    chest: ChestDef,
    r: ChestResult,
    vw: number,
    vh: number,
    cy: number,
  ): void {
    if (!layer.active) return;
    const rc = RARITY_COLORS[r.character.rarity];
    const tier = RARITIES.indexOf(r.character.rarity);
    services.audio.play('boss');
    services.haptics.impact('heavy');
    const rgb = Phaser.Display.Color.IntegerToRGB(rc);
    this.cameras.main.flash(320, rgb.r, rgb.g, rgb.b);
    this.cameras.main.shake(220, 0.01);
    view.lock.setVisible(false);
    this.tweens.add({
      targets: view.lid,
      y: -260,
      angle: -40,
      alpha: 0,
      duration: 450,
      ease: 'Quad.easeOut',
    });
    this.tweens.add({ targets: view.container, alpha: 0, y: cy + 40, delay: 200, duration: 350 });
    this.tweens.add({ targets: halo, alpha: 0.7, scale: 2.2, duration: 400 });

    // particle explosion
    const n = 26 + tier * 12;
    const palette = [rc, 0xffffff, COLORS.yellow, mix(rc, 0xffffff, 0.5)];
    for (let i = 0; i < n; i++) {
      const g = this.add.graphics();
      const col = palette[i % palette.length];
      g.fillStyle(col, 1);
      const sz = 5 + Math.random() * 9;
      if (i % 3 === 0) {
        g.fillTriangle(-sz, 0, sz, 0, 0, -sz * 2.4);
        g.fillTriangle(-sz, 0, sz, 0, 0, sz * 2.4);
      } else g.fillCircle(0, 0, sz);
      g.setPosition(vw / 2, cy);
      layer.add(g);
      const a = Math.random() * Math.PI * 2;
      const d = 180 + Math.random() * 300;
      this.tweens.add({
        targets: g,
        x: vw / 2 + Math.cos(a) * d,
        y: cy + Math.sin(a) * d + 60,
        angle: Math.random() * 360,
        alpha: 0,
        scale: 0.3,
        duration: 700 + Math.random() * 500,
        ease: 'Cubic.easeOut',
        onComplete: () => g.destroy(),
      });
    }
    // shock ring
    const ring = this.add.graphics().setPosition(vw / 2, cy);
    ring.lineStyle(10, rc, 1);
    ring.strokeCircle(0, 0, 60);
    layer.add(ring);
    this.tweens.add({
      targets: ring,
      scale: 6,
      alpha: 0,
      duration: 600,
      ease: 'Quad.easeOut',
      onComplete: () => ring.destroy(),
    });
    void chest;
    this.time.delayedCall(260, () => this.showResult(layer, r, vw, vh, cy));
  }

  private dust(layer: Phaser.GameObjects.Container, x: number, y: number): void {
    for (let i = 0; i < 10; i++) {
      const g = this.add.graphics();
      g.fillStyle(0xffffff, 0.35);
      g.fillCircle(0, 0, 10 + Math.random() * 10);
      g.setPosition(x + (i - 4.5) * 18, y);
      layer.add(g);
      this.tweens.add({
        targets: g,
        x: g.x + (i - 4.5) * 14,
        y: y - 20 - Math.random() * 30,
        alpha: 0,
        scale: 1.8,
        duration: 500,
        onComplete: () => g.destroy(),
      });
    }
  }

  /** 4. The character card. */
  private showResult(
    layer: Phaser.GameObjects.Container,
    r: ChestResult,
    vw: number,
    vh: number,
    cy: number,
  ): void {
    if (!layer.active) return;
    const rc = RARITY_COLORS[r.character.rarity];
    const tier = RARITIES.indexOf(r.character.rarity);
    const rays = this.add.graphics().setPosition(vw / 2, cy);
    const nr = 14 + tier * 2;
    for (let i = 0; i < nr; i++) {
      const a = (i / nr) * Math.PI * 2;
      rays.fillStyle(i % 2 ? rc : 0xffffff, i % 2 ? 0.16 : 0.06);
      rays.fillTriangle(
        0,
        0,
        Math.cos(a - 0.1) * 700,
        Math.sin(a - 0.1) * 700,
        Math.cos(a + 0.1) * 700,
        Math.sin(a + 0.1) * 700,
      );
    }
    rays.setScale(0);
    layer.add(rays);
    this.tweens.add({ targets: rays, scale: 1, duration: 500, ease: 'Back.easeOut' });
    this.tweens.add({ targets: rays, angle: 360, duration: 16000, repeat: -1 });

    // card
    const card = this.add.container(vw / 2, cy);
    const cw = 400;
    const ch = 520;
    const cg = this.add.graphics();
    cg.fillStyle(0x000000, 0.35);
    cg.fillRoundedRect(-cw / 2, -ch / 2 + 14, cw, ch, 40);
    cg.fillStyle(mix(rc, COLORS.panel, 0.55), 1);
    cg.fillRoundedRect(-cw / 2, -ch / 2, cw, ch, 40);
    cg.fillStyle(mix(rc, COLORS.panel, 0.3), 1);
    cg.fillRoundedRect(-cw / 2 + 16, -ch / 2 + 16, cw - 32, 300, 30);
    cg.fillStyle(0xffffff, 0.12);
    cg.fillRoundedRect(-cw / 2 + 28, -ch / 2 + 24, cw - 56, 60, 24);
    cg.lineStyle(8, rc, 1);
    cg.strokeRoundedRect(-cw / 2, -ch / 2, cw, ch, 40);
    cg.lineStyle(2, 0xffffff, 0.5);
    cg.strokeRoundedRect(-cw / 2 + 8, -ch / 2 + 8, cw - 16, ch - 16, 34);
    card.add(cg);
    const hero = new CharacterView(this, 0, -ch / 2 + 175, r.character, 100);
    card.add(hero);
    const lang = getLang();
    card.add(label(this, 0, ch / 2 - 175, r.character.name[lang], 56, COLORS.white));
    const rar = label(
      this,
      0,
      ch / 2 - 120,
      t(`rarity.${r.character.rarity}`).toUpperCase(),
      30,
      rc,
    );
    card.add(rar);
    const stars = this.add.graphics();
    stars.fillStyle(COLORS.yellow, 1);
    for (let i = 0; i <= tier; i++) {
      const x = (i - tier / 2) * 40;
      starShape(stars, x, ch / 2 - 66, 15);
    }
    card.add(stars);
    card.setScale(0, 1.25);
    layer.add(card);
    this.tweens.add({
      targets: card,
      scaleX: 1.25,
      duration: 420,
      ease: 'Back.easeOut',
      onComplete: () => hero.cheer(),
    });
    this.tweens.add({
      targets: card,
      y: cy - 10,
      duration: 1400,
      delay: 500,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });

    // sparkles for epic / legendary
    if (tier >= 2) {
      this.time.addEvent({
        delay: tier === 3 ? 90 : 160,
        loop: true,
        callback: () => {
          if (!layer.active) return;
          const g = this.add.graphics();
          g.fillStyle(Math.random() < 0.5 ? 0xffffff : rc, 1);
          starShape(g, 0, 0, 6 + Math.random() * 8);
          g.setPosition(vw / 2 + (Math.random() - 0.5) * 560, cy + (Math.random() - 0.5) * 700);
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
    }
    if (!r.duplicate || tier >= 2) {
      confetti(this, layer, vw, vh);
      services.audio.play('continue');
    }

    const headline = label(
      this,
      vw / 2,
      cy - 380,
      r.duplicate ? t('shop.card', { n: r.cards }) : t('shop.new'),
      r.duplicate ? 40 : 60,
      r.duplicate ? COLORS.cyan : COLORS.yellow,
    );
    headline.setShadow(0, 4, 'rgba(0,0,0,0.6)', 6, false, true);
    const details = label(
      this,
      vw / 2,
      cy + 380,
      r.duplicate ? t('shop.duplicate', { n: r.refund }) : powerLines(r.character).join('\n'),
      28,
      r.duplicate ? COLORS.yellow : COLORS.white,
      false,
    );
    details.setAlign('center');
    for (const [i, it] of [headline, details].entries()) {
      it.setAlpha(0).setScale(0.6);
      layer.add(it);
      this.tweens.add({
        targets: it,
        alpha: 1,
        scale: 1,
        delay: 450 + i * 150,
        duration: 300,
        ease: 'Back.easeOut',
      });
    }
    const ok = new Button(
      this,
      vw / 2,
      Math.min(vh - 120, cy + 500),
      420,
      110,
      t('shop.ok'),
      () => {
        this.busy = false;
        this.scene.restart();
      },
      { stroke: COLORS.green },
    );
    ok.setAlpha(0);
    layer.add(ok);
    this.tweens.add({ targets: ok, alpha: 1, delay: 1000, duration: 250 });
  }
}

function starShape(g: Phaser.GameObjects.Graphics, x: number, y: number, r: number): void {
  const pts: Phaser.Types.Math.Vector2Like[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    pts.push({ x: x + Math.cos(a) * rr, y: y + Math.sin(a) * rr });
  }
  g.fillPoints(pts, true);
}
