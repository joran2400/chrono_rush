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
import { COLORS, css } from '../ui/theme';
import { Button, confetti, label } from '../ui/widgets';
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

  /** Chest opening: shake, burst open, reveal the character. */
  private reveal(chest: ChestDef, r: ChestResult): void {
    const s = this.scale.width / 720;
    const vw = 720;
    const vh = this.scale.height / s;
    const layer = this.add.container(0, 0).setScale(s).setDepth(100);
    const bg = this.add.graphics();
    bg.fillStyle(0x070816, 0.94);
    bg.fillRect(0, 0, vw, vh);
    bg.setInteractive(new Phaser.Geom.Rectangle(0, 0, vw, vh), Phaser.Geom.Rectangle.Contains);
    layer.add(bg);
    const cy = vh * 0.45;
    const view = chestView(this, vw / 2, cy, chest, 1.3);
    layer.add(view.container);
    services.audio.play('whoosh');
    this.tweens.add({
      targets: view.container,
      angle: { from: -6, to: 6 },
      duration: 70,
      yoyo: true,
      repeat: 7,
      onComplete: () => {
        services.audio.play('boss');
        services.haptics.impact('heavy');
        this.tweens.add({
          targets: view.lid,
          y: -160,
          angle: -25,
          alpha: 0,
          duration: 380,
          ease: 'Quad.easeOut',
        });
        view.lock.setVisible(false);
        this.tweens.add({ targets: view.container, alpha: 0, delay: 250, duration: 300 });
        this.showResult(layer, r, vw, vh, cy);
      },
    });
  }

  private showResult(
    layer: Phaser.GameObjects.Container,
    r: ChestResult,
    vw: number,
    vh: number,
    cy: number,
  ): void {
    const rc = RARITY_COLORS[r.character.rarity];
    const rays = this.add.graphics().setPosition(vw / 2, cy);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      rays.fillStyle(rc, 0.12);
      rays.fillTriangle(
        0,
        0,
        Math.cos(a - 0.12) * 520,
        Math.sin(a - 0.12) * 520,
        Math.cos(a + 0.12) * 520,
        Math.sin(a + 0.12) * 520,
      );
    }
    rays.setScale(0);
    layer.add(rays);
    this.tweens.add({ targets: rays, scale: 1, duration: 500, ease: 'Back.easeOut' });
    this.tweens.add({ targets: rays, angle: 360, duration: 14000, repeat: -1 });
    const hero = new CharacterView(this, vw / 2, cy, r.character, 100);
    hero.setScale(0);
    layer.add(hero);
    this.tweens.add({
      targets: hero,
      scale: 2,
      duration: 520,
      delay: 200,
      ease: 'Back.easeOut',
      onComplete: () => hero.cheer(),
    });
    if (!r.duplicate) {
      confetti(this, layer, vw, vh);
      services.audio.play('continue');
    }
    const lang = getLang();
    const items = [
      label(this, vw / 2, cy - 260, r.duplicate ? '' : t('shop.new'), 56, COLORS.yellow),
      label(this, vw / 2, cy + 170, r.character.name[lang], 64, COLORS.white),
      label(this, vw / 2, cy + 228, t(`rarity.${r.character.rarity}`).toUpperCase(), 32, rc),
      label(
        this,
        vw / 2,
        cy + 290,
        r.duplicate ? t('shop.duplicate', { n: r.refund }) : powerLines(r.character).join('\n'),
        30,
        r.duplicate ? COLORS.yellow : COLORS.white,
        false,
      ),
    ];
    items[3].setColor(css(r.duplicate ? COLORS.yellow : COLORS.white));
    for (const [i, it] of items.entries()) {
      it.setAlpha(0);
      layer.add(it);
      this.tweens.add({ targets: it, alpha: 1, delay: 500 + i * 120, duration: 250 });
    }
    const ok = new Button(
      this,
      vw / 2,
      vh - 170,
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
    this.tweens.add({ targets: ok, alpha: 1, delay: 900, duration: 250 });
  }
}
