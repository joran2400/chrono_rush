import Phaser from 'phaser';
import {
  CHARACTERS_CONFIG,
  characterById,
  adsLeft,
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
import { CharacterView, rainbow, RARITY_COLORS } from '../ui/CharacterView';
import {
  CARD_PAD,
  chestView,
  coinChip,
  coinIcon,
  percent,
  powerLines,
  rarityCardTexture,
} from '../ui/economy';
import { makeScreen } from '../ui/screen';
import { COLORS, css } from '../ui/theme';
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
    // Cards (212 high) shrink a little when the chests + coin packs do not fit.
    const packMaxY = vh - safeBottom - 110;
    const room = packMaxY - 290 - (top + 84);
    const step = Math.min(250, room / CHESTS.length);
    const s = Math.min(1, step / 228);
    let last = top + 84 + 106 * s;
    CHESTS.forEach((chest, i) => {
      last = top + 84 + 106 * s + i * step;
      const card = this.chestCard(chest, vw, last);
      card.setScale(s).setX((vw / 2) * (1 - s));
      root.add(card);
    });

    // --- coin packs ----------------------------------------------------------
    const packY = Math.min(last + 106 * s + 284, packMaxY);
    root.add(label(this, vw / 2, packY - 180, t('shop.buyCoins'), 30, COLORS.dim));
    // Free coins for a rewarded ad (a few per day), then the IAP packs.
    root.add(this.adButton(vw / 2, packY - 106, vw - 100));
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
    if (import.meta.env.DEV) {
      // Preview a chest opening without spending anything: __shop.open('joran').
      (window as unknown as Record<string, unknown>).__shop = {
        open: (id: string, duplicate = false) => {
          const character = characterById(id);
          const chest = CHESTS[CHESTS.length - 1];
          this.busy = true;
          this.reveal(chest, { character, duplicate, refund: duplicate ? 100 : 0, cards: 1 });
        },
      };
    }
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
    c.add(label(this, 450, -74, t(`shop.chest.${chest.id}`), 38, COLORS.white));
    // odds: one rarity-colored chip per rarity, wrapped on a few lines
    const chips = RARITIES.filter((r) => (chest.odds[r] ?? 0) > 0).map((r) =>
      label(
        this,
        0,
        0,
        `${t(`rarity.${r}`)} ${percent(chest.odds[r], getLang())}`,
        19,
        RARITY_COLORS[r],
      ),
    );
    const lines: Phaser.GameObjects.Text[][] = [[]];
    let lw = 0;
    for (const chip of chips) {
      const w = chip.width + 16;
      if (lw + w > 410 && lines[lines.length - 1].length) {
        lines.push([]);
        lw = 0;
      }
      lines[lines.length - 1].push(chip);
      lw += w;
    }
    lines.forEach((line, li) => {
      const total = line.reduce((sum, ch) => sum + ch.width + 16, -16);
      let x = 450 - total / 2;
      for (const ch of line) {
        ch.setPosition(x + ch.width / 2, -34 + li * 25);
        x += ch.width + 16;
        c.add(ch);
      }
    });
    const afford = services.profile.current.coins >= chest.price;
    const buy = new Button(this, 450, 56, 260, 80, String(chest.price), () => this.open(chest), {
      stroke: afford ? COLORS.green : COLORS.panelLight,
      fontSize: 36,
    });
    buy.label.setX(18);
    buy.add(coinIcon(this, -62, -3, 18));
    c.add(buy);
    return c;
  }

  /** "Free" coins cell: watch a rewarded ad, `adsPerDay` times per day. */
  private adButton(x: number, y: number, w: number): Button {
    const eco = CHARACTERS_CONFIG.economy;
    const left = adsLeft(services.profile.current, localDay());
    const b = new Button(
      this,
      x,
      y,
      w,
      84,
      t('shop.adWatch', { n: eco.adReward }),
      () => void this.watchAd(),
      { stroke: left > 0 ? COLORS.green : COLORS.panelLight, fontSize: 28 },
    );
    b.add(this.playIcon(-w / 2 + 50, -3));
    b.add(coinIcon(this, -60 + b.label.width / 2 + 30, -3, 16));
    const n = label(
      this,
      w / 2 - 40,
      -3,
      t('shop.adLeft', { n: left, max: eco.adsPerDay }),
      24,
      COLORS.white,
    );
    n.setOrigin(1, 0.5);
    b.add(n);
    b.label.setX(-60);
    b.setEnabled(left > 0);
    return b;
  }

  /** Small "video" glyph: rounded screen with a play triangle. */
  private playIcon(x: number, y: number): Phaser.GameObjects.Graphics {
    const g = this.add.graphics({ x, y });
    g.fillStyle(COLORS.white, 1);
    g.fillRoundedRect(-18, -14, 36, 28, 7);
    g.fillStyle(COLORS.panel, 1);
    g.fillTriangle(-5, -8, -5, 8, 8, 0);
    return g;
  }

  private async watchAd(): Promise<void> {
    if (this.busy || adsLeft(services.profile.current, localDay()) <= 0) return;
    this.busy = true;
    const res = await services.monetization.showRewardedAd('coins');
    const earned = res === 'rewarded' ? await services.profile.claimAd() : 0;
    this.busy = false;
    if (!this.sys.isActive()) return;
    if (earned > 0) {
      services.audio.play('continue');
      services.analytics.track('ad_coins', { earned });
      this.scene.restart();
    } else this.toast(t(res === 'rewarded' ? 'shop.adNone' : 'shop.adFailed'));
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
    // mythic and ultimate make you wait a little longer
    const steps = 3 + (tier >= 4 ? 1 : 0) + (tier >= 5 ? 1 : 0);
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
      const nLeak = 5 + (tier >= 4 ? 2 : 0);
      if (tier >= 5) halo.setTint(rainbow(k / steps));
      for (let i = 0; i < nLeak; i++) {
        leak.fillStyle(tier >= 5 ? rainbow(i / nLeak + k * 0.2) : rc, 0.5);
        const a = -Math.PI / 2 + (i - (nLeak - 1) / 2) * 0.32;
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
    if (tier >= 5) halo.setTint(0xffc23a);
    for (let i = 0; i < n; i++) {
      const g = this.add.graphics();
      const col = tier >= 5 ? rainbow(i / n, 1, 0.7) : palette[i % palette.length];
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
    // shock rings (more of them, rainbow-colored, for the rarest heroes)
    const rings = tier >= 4 ? 3 : 1;
    for (let k = 0; k < rings; k++) {
      const ring = this.add.graphics().setPosition(vw / 2, cy);
      ring.lineStyle(10 - k * 2, tier >= 5 ? rainbow(k / rings) : k ? 0xffffff : rc, 1);
      ring.strokeCircle(0, 0, 60);
      layer.add(ring);
      this.tweens.add({
        targets: ring,
        scale: 6 + k,
        alpha: 0,
        delay: k * 160,
        duration: 650,
        ease: 'Quad.easeOut',
        onComplete: () => ring.destroy(),
      });
    }
    if (tier >= 4) this.cameras.main.shake(420, 0.014);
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
      rays.fillStyle(tier >= 5 ? rainbow(i / nr) : i % 2 ? rc : 0xffffff, i % 2 ? 0.16 : 0.06);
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
    if (tier >= 4) card.add(glow(this, 0, 0, 340, tier >= 5 ? 0xffc23a : rc, 0.55));
    card.add(
      this.add
        .image(0, 0, rarityCardTexture(this, r.character.rarity, cw, ch, 40))
        .setDisplaySize(cw + CARD_PAD * 2, ch + CARD_PAD * 2),
    );
    const cg = this.add.graphics();
    cg.fillStyle(0x000000, 0.18);
    cg.fillRoundedRect(-cw / 2 + 18, -ch / 2 + 18, cw - 36, 300, 30);
    cg.fillStyle(0xffffff, 0.1);
    cg.fillRoundedRect(-cw / 2 + 30, -ch / 2 + 26, cw - 60, 56, 24);
    cg.lineStyle(6, rc, tier >= 5 ? 0 : 1);
    cg.strokeRoundedRect(-cw / 2 + 3, -ch / 2 + 3, cw - 6, ch - 6, 38);
    card.add(cg);
    if (tier >= 5) {
      // animated rainbow frame
      const frame = this.add.graphics();
      card.add(frame);
      const ph = { v: 0 };
      this.tweens.add({
        targets: ph,
        v: 1,
        duration: 2400,
        repeat: -1,
        onUpdate: () => {
          if (!frame.active) return;
          frame.clear();
          frame.lineStyle(8, rainbow(ph.v), 1);
          frame.strokeRoundedRect(-cw / 2 + 3, -ch / 2 + 3, cw - 6, ch - 6, 38);
          frame.lineStyle(3, rainbow(ph.v + 0.5), 0.9);
          frame.strokeRoundedRect(-cw / 2 + 12, -ch / 2 + 12, cw - 24, ch - 24, 30);
        },
      });
    }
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
    for (let i = 0; i <= tier; i++) {
      const x = (i - tier / 2) * 40;
      stars.fillStyle(tier >= 5 ? rainbow(i / (tier + 1), 1, 0.7) : COLORS.yellow, 1);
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
        delay: tier >= 5 ? 45 : tier >= 4 ? 65 : tier === 3 ? 90 : 160,
        loop: true,
        callback: () => {
          if (!layer.active) return;
          const g = this.add.graphics();
          g.fillStyle(
            tier >= 5 ? rainbow(Math.random(), 1, 0.75) : Math.random() < 0.5 ? 0xffffff : rc,
            1,
          );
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
    if (tier >= 4) {
      // extra flourish: a pulsing "MYTHIC!!" / rainbow "ULTIMATE!!!" banner
      const wow = label(
        this,
        vw / 2,
        cy - 462,
        t(`shop.wow.${r.character.rarity}`),
        tier >= 5 ? 72 : 62,
        rc,
      );
      wow.setShadow(0, 5, 'rgba(0,0,0,0.7)', 8, false, true);
      wow.setScale(0).setAngle(-6);
      layer.add(wow);
      this.tweens.add({ targets: wow, scale: 1, delay: 300, duration: 500, ease: 'Back.easeOut' });
      this.tweens.add({
        targets: wow,
        angle: 6,
        delay: 800,
        duration: 700,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
      if (tier >= 5) {
        const ph = { v: 0 };
        this.tweens.add({
          targets: ph,
          v: 1,
          duration: 1500,
          repeat: -1,
          onUpdate: () => wow.active && wow.setColor(css(rainbow(ph.v, 1, 0.68))),
        });
      }
    }
    const details = label(
      this,
      vw / 2,
      cy + 342,
      r.duplicate ? t('shop.duplicate', { n: r.refund }) : powerLines(r.character).join('\n'),
      28,
      r.duplicate ? COLORS.yellow : COLORS.white,
      false,
    );
    details.setAlign('center').setOrigin(0.5, 0).setLineSpacing(2);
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
      Math.min(vh - 110, cy + 550),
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
