import Phaser from 'phaser';
import { characterById, levelOf } from '../core/characters';
import { formatTime, getLang, t } from '../core/i18n';
import { rankFor } from '../core/ranks';
import { mix } from '../minigames/sdk/palette';
import { services } from '../services';
import { CharacterView, RARITY_COLORS } from '../ui/CharacterView';
import { coinChip } from '../ui/economy';
import { computeLayout, createRoot } from '../ui/layout';
import { rankBadge } from '../ui/rankBadge';
import { COLORS } from '../ui/theme';
import { ambientShapes, backdrop, Button, glow, label } from '../ui/widgets';

type IconKind = 'heroes' | 'shop' | 'trophy' | 'stats' | 'sandbox' | 'gear';

/** Home screen: logo, the selected hero on its podium, PLAY, and a bottom nav. */
export class MenuScene extends Phaser.Scene {
  constructor() {
    super('Menu');
  }

  create(): void {
    const layout = computeLayout(this);
    const { vw, vh, safeTop, safeBottom } = layout;
    const root = createRoot(this, layout);
    backdrop(this, root, vw, vh);
    ambientShapes(this, root, vw, vh);
    root.add(coinChip(this, vw - 120, safeTop + 60));
    root.add(this.iconButton(70, safeTop + 60, 'gear', '', COLORS.panelLight, 'Settings', 92));

    // --- logo ----------------------------------------------------------------
    const logoY = Math.max(safeTop + 150, vh * 0.12);
    root.add(this.chronoIcon(vw / 2, logoY, 54));
    const t1 = label(this, vw / 2, logoY + 120, 'CHRONO', 108, COLORS.white);
    const t2 = label(this, vw / 2, logoY + 212, 'RUSH', 116, COLORS.yellow);
    gradientFill(t2, ['#ffe27a', '#ffb347', '#ff6f91']);
    gradientFill(t1, ['#ffffff', '#c9d2ff']);
    for (const tt of [t1, t2]) tt.setShadow(0, 8, 'rgba(10,8,40,0.55)', 10, true, true);
    root.add([t1, t2]);
    this.tweens.add({
      targets: t2,
      scale: 1.04,
      duration: 1000,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
    root.add(label(this, vw / 2, logoY + 292, t('menu.tagline'), 28, COLORS.dim, false));

    // --- hero on its podium --------------------------------------------------
    const p = services.profile.current;
    const def = characterById(p.selected);
    const rc = RARITY_COLORS[def.rarity];
    const heroY = logoY + 450;
    const halo = glow(this, vw / 2, heroY, 170, rc, 0.5);
    this.tweens.add({
      targets: halo,
      alpha: 0.3,
      duration: 1400,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
    const podium = this.add.graphics();
    podium.fillStyle(0x000000, 0.3);
    podium.fillEllipse(vw / 2, heroY + 84, 250, 52);
    podium.fillStyle(mix(rc, COLORS.panel, 0.6), 1);
    podium.fillEllipse(vw / 2, heroY + 74, 230, 44);
    podium.fillStyle(0xffffff, 0.15);
    podium.fillEllipse(vw / 2, heroY + 68, 180, 22);
    const hero = new CharacterView(this, vw / 2, heroY, def, 76);
    const zone = this.add.zone(vw / 2, heroY, 220, 220).setInteractive();
    // Tapping the hero opens the "Personnages" tab (after a little cheer).
    // Same press-started-here guard as the nav buttons.
    let heroPressed = false;
    zone.on('pointerout', () => (heroPressed = false));
    zone.on('pointerdown', () => {
      heroPressed = true;
      hero.cheer();
      services.audio.play('pop');
    });
    zone.on('pointerup', () => {
      if (!heroPressed) return;
      heroPressed = false;
      this.time.delayedCall(140, () => this.sys.isActive() && this.scene.start('Heroes'));
    });
    root.add([halo, podium, hero, zone]);
    const tag = label(
      this,
      vw / 2,
      heroY + 140,
      `${def.name[getLang()]}  ·  ${t('heroes.level', { n: levelOf(p, def.id) })}`,
      28,
      COLORS.white,
    );
    const tagBg = this.add.graphics();
    tagBg.fillStyle(0x000000, 0.3);
    tagBg.fillRoundedRect(vw / 2 - tag.width / 2 - 26, heroY + 116, tag.width + 52, 48, 24);
    tagBg.lineStyle(2, rc, 0.8);
    tagBg.strokeRoundedRect(vw / 2 - tag.width / 2 - 26, heroY + 116, tag.width + 52, 48, 24);
    root.add([tagBg, tag]);

    // Best run: palier record + rank badge (time as secondary info).
    void services.leaderboard.best().then((b) => {
      if (!b || b.tier <= 0 || !this.sys.isActive()) return;
      const rank = rankFor(b.tier);
      const chip = this.add.container(vw / 2, heroY + 222);
      const title = label(this, 0, -14, t('menu.best', { n: b.tier }), 28, COLORS.yellow);
      const sub = label(
        this,
        0,
        18,
        `${t(`rank.${rank.id}`)}  ·  ⏱ ${formatTime(b.score)}`,
        21,
        COLORS.dim,
        false,
      );
      const textW = Math.max(title.width, sub.width);
      const w = textW + 150;
      const x0 = -w / 2;
      for (const tx of [title, sub]) tx.setOrigin(0, 0.5).setX(x0 + 124);
      const bg = this.add.graphics();
      bg.fillStyle(0x000000, 0.3);
      bg.fillRoundedRect(x0, -36, w, 72, 36);
      bg.lineStyle(2, rank.colors.base, 0.8);
      bg.strokeRoundedRect(x0, -36, w, 72, 36);
      chip.add([bg, rankBadge(this, x0 + 58, -2, 112, rank), title, sub]);
      root.add(chip);
    });

    // --- play ----------------------------------------------------------------
    const navY = vh - safeBottom - 100;
    const playY = Math.min(navY - 170, Math.max(heroY + 300, (heroY + 230 + navY - 84) / 2));
    const play = new Button(
      this,
      vw / 2,
      playY,
      520,
      140,
      t('menu.play'),
      // The hero is picked in the "Personnages" tab: PLAY starts the run right away.
      () => this.scene.start('Game'),
      { fontSize: 64, stroke: COLORS.green },
    );
    root.add(play);
    this.tweens.add({
      targets: play,
      scale: 1.05,
      duration: 700,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });

    // --- bottom nav ----------------------------------------------------------
    const nav = this.add.graphics();
    nav.fillStyle(0x000000, 0.25);
    nav.fillRoundedRect(20, navY - 78, vw - 40, 164, 44);
    nav.fillStyle(COLORS.panel, 0.9);
    nav.fillRoundedRect(20, navY - 84, vw - 40, 164, 44);
    nav.lineStyle(2, 0xffffff, 0.08);
    nav.strokeRoundedRect(20, navY - 84, vw - 40, 164, 44);
    root.add(nav);
    const items: Array<[IconKind, string, string, number]> = [
      ['heroes', 'menu.heroes', 'Heroes', COLORS.magenta],
      ['shop', 'menu.shop', 'Shop', COLORS.yellow],
      ['trophy', 'menu.leaderboard', 'Leaderboard', COLORS.purple],
      ['stats', 'menu.stats', 'Stats', COLORS.green],
      ['sandbox', 'menu.sandbox', 'Sandbox', COLORS.cyan],
    ];
    const w = (vw - 40) / items.length;
    const size = Math.min(96, w - 46);
    items.forEach(([icon, key, scene, color], i) => {
      root.add(
        this.iconButton(20 + w / 2 + i * w, navY - 16, icon, t(key), color, scene, size, w - 10),
      );
    });
    if (import.meta.env.DEV) {
      // Tap targets for Playwright (virtual coordinates).
      (window as unknown as Record<string, unknown>).__menu = {
        playY,
        leaderboard: { x: 20 + w / 2 + 2 * w, y: navY - 16 },
        stats: { x: 20 + w / 2 + 3 * w, y: navY - 16 },
      };
    }
  }

  /** Round-square button with a vector icon and a caption underneath. */
  private iconButton(
    x: number,
    y: number,
    icon: IconKind,
    caption: string,
    color: number,
    scene: string,
    size: number,
    /** Widest the caption may be (defaults to the button + 70). */
    captionW = size + 70,
  ): Phaser.GameObjects.Container {
    const c = this.add.container(x, y);
    const g = this.add.graphics();
    const h = size / 2;
    g.fillStyle(mix(color, 0x000000, 0.45), 1);
    g.fillRoundedRect(-h, -h + 6, size, size, 28);
    g.fillStyle(color, 1);
    g.fillRoundedRect(-h, -h, size, size, 28);
    g.fillStyle(0xffffff, 0.22);
    g.fillRoundedRect(-h + 8, -h + 6, size - 16, size * 0.38, 18);
    c.add(g);
    const ig = this.add.graphics();
    drawIcon(ig, icon, size * 0.3);
    c.add(ig);
    if (caption) {
      const cap = label(this, 0, h + 26, caption, 22, COLORS.white);
      if (cap.width > captionW) cap.setScale(captionW / cap.width);
      c.add(cap);
    }
    const zone = this.add.zone(0, 10, Math.max(size + 20, captionW), size + 50).setInteractive();
    // Navigate only for a press that started here: the release of the tap that
    // brought us back to the menu (e.g. a "back" button at the same spot) must
    // not open another screen.
    let pressed = false;
    zone.on('pointerout', () => (pressed = false));
    zone.on('pointerdown', () => {
      pressed = true;
      services.audio.play('tap');
      services.haptics.impact('light');
      this.tweens.add({ targets: c, scale: 0.9, duration: 70, yoyo: true });
    });
    zone.on('pointerup', () => {
      if (!pressed) return;
      pressed = false;
      if (this.scene.get(scene)) this.scene.start(scene);
    });
    c.add(zone);
    return c;
  }

  /** Stopwatch logo with a sweeping hand. */
  private chronoIcon(x: number, y: number, r: number): Phaser.GameObjects.Container {
    const c = this.add.container(x, y);
    const g = this.add.graphics();
    g.fillStyle(0x000000, 0.3);
    g.fillCircle(0, 8, r + 10);
    g.fillStyle(COLORS.yellow, 1);
    g.fillRoundedRect(-14, -r - 26, 28, 22, 6);
    g.fillRoundedRect(-24, -r - 34, 48, 14, 7);
    g.fillStyle(COLORS.orange, 1);
    g.fillCircle(0, 0, r + 10);
    g.fillStyle(0xfff6e0, 1);
    g.fillCircle(0, 0, r);
    g.fillStyle(COLORS.magenta, 0.9);
    g.slice(0, 0, r - 6, -Math.PI / 2, -Math.PI / 2 + 1.6, false);
    g.fillPath();
    g.fillStyle(0x1b1d33, 1);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      g.fillCircle(Math.cos(a) * (r - 9), Math.sin(a) * (r - 9), i % 3 === 0 ? 4 : 2);
    }
    g.fillStyle(0xffffff, 0.5);
    g.fillEllipse(-r * 0.35, -r * 0.45, r * 0.6, r * 0.3);
    const hand = this.add.graphics();
    hand.fillStyle(0x1b1d33, 1);
    hand.fillRoundedRect(-3, -r + 12, 6, r - 10, 3);
    hand.fillCircle(0, 0, 7);
    c.add([g, hand]);
    this.tweens.add({ targets: hand, angle: 360, duration: 3000, repeat: -1 });
    return c;
  }
}

function gradientFill(text: Phaser.GameObjects.Text, stops: string[]): void {
  const ctx = text.context;
  const grd = ctx.createLinearGradient(0, 0, 0, text.height / (text.style.resolution || 1));
  stops.forEach((s, i) => grd.addColorStop(i / (stops.length - 1), s));
  text.setFill(grd);
}

function drawIcon(g: Phaser.GameObjects.Graphics, kind: IconKind, s: number): void {
  const ink = 0x1b1d33;
  g.fillStyle(0xffffff, 1);
  switch (kind) {
    case 'heroes':
      g.fillCircle(0, 0, s);
      g.fillTriangle(-s * 0.95, -s * 0.2, -s * 0.75, -s * 1.15, -s * 0.15, -s * 0.8);
      g.fillTriangle(s * 0.95, -s * 0.2, s * 0.75, -s * 1.15, s * 0.15, -s * 0.8);
      g.fillStyle(ink, 1);
      g.fillCircle(-s * 0.36, -s * 0.05, s * 0.16);
      g.fillCircle(s * 0.36, -s * 0.05, s * 0.16);
      g.fillStyle(0xff7aa8, 1);
      g.fillCircle(0, s * 0.28, s * 0.1);
      break;
    case 'shop':
      g.fillRoundedRect(-s, -s * 0.15, s * 2, s * 1.05, s * 0.15);
      g.fillRoundedRect(-s * 1.05, -s * 0.85, s * 2.1, s * 0.65, {
        tl: s * 0.5,
        tr: s * 0.5,
        bl: 4,
        br: 4,
      });
      g.fillStyle(ink, 1);
      g.fillRect(-s, -s * 0.2, s * 2, s * 0.12);
      g.fillStyle(COLORS.yellow, 1);
      g.fillRoundedRect(-s * 0.2, -s * 0.35, s * 0.4, s * 0.45, 4);
      break;
    case 'trophy':
      g.fillRoundedRect(-s * 0.7, -s, s * 1.4, s * 1.1, { tl: 4, tr: 4, bl: s * 0.7, br: s * 0.7 });
      g.lineStyle(s * 0.18, 0xffffff, 1);
      g.strokeCircle(-s * 0.75, -s * 0.5, s * 0.32);
      g.strokeCircle(s * 0.75, -s * 0.5, s * 0.32);
      g.fillRect(-s * 0.12, 0, s * 0.24, s * 0.55);
      g.fillRoundedRect(-s * 0.6, s * 0.55, s * 1.2, s * 0.35, 5);
      break;
    case 'stats':
      g.fillRoundedRect(-s * 1.05, s * 0.05, s * 0.55, s * 0.9, 4);
      g.fillRoundedRect(-s * 0.27, -s * 0.55, s * 0.55, s * 1.5, 4);
      g.fillRoundedRect(s * 0.5, -s * 1.05, s * 0.55, s * 2, 4);
      g.fillStyle(ink, 1);
      g.fillRect(-s * 1.15, s * 0.95, s * 2.3, s * 0.12);
      break;
    case 'sandbox':
      g.fillRoundedRect(-s * 1.1, -s * 0.55, s * 2.2, s * 1.2, s * 0.55);
      g.fillStyle(ink, 1);
      g.fillRect(-s * 0.75, -s * 0.1, s * 0.5, s * 0.16);
      g.fillRect(-s * 0.58, -s * 0.27, s * 0.16, s * 0.5);
      g.fillCircle(s * 0.45, -s * 0.15, s * 0.13);
      g.fillCircle(s * 0.7, s * 0.1, s * 0.13);
      break;
    case 'gear': {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        g.fillCircle(Math.cos(a) * s * 0.85, Math.sin(a) * s * 0.85, s * 0.26);
      }
      g.fillCircle(0, 0, s * 0.8);
      g.fillStyle(ink, 1);
      g.fillCircle(0, 0, s * 0.32);
      break;
    }
  }
}
