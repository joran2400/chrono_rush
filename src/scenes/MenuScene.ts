import Phaser from 'phaser';
import { characterById } from '../core/characters';
import { formatTime, t } from '../core/i18n';
import { services } from '../services';
import { CharacterView } from '../ui/CharacterView';
import { coinChip } from '../ui/economy';
import { computeLayout, createRoot } from '../ui/layout';
import { COLORS } from '../ui/theme';
import { ambientShapes, backdrop, Button, label } from '../ui/widgets';

export class MenuScene extends Phaser.Scene {
  constructor() {
    super('Menu');
  }

  create(): void {
    const layout = computeLayout(this);
    const { vw, vh, safeTop } = layout;
    const root = createRoot(this, layout);
    backdrop(this, root, vw, vh);
    ambientShapes(this, root, vw, vh);
    root.add(coinChip(this, vw - 120, safeTop + 60));

    const t1 = label(this, vw / 2, vh * 0.13, 'CHRONO', 112, COLORS.white);
    const t2 = label(this, vw / 2, vh * 0.13 + 100, 'RUSH', 112, COLORS.yellow);
    for (const tt of [t1, t2]) tt.setShadow(0, 8, 'rgba(0,0,0,0.35)', 0, false, true);
    root.add([t1, t2]);
    this.tweens.add({
      targets: t2,
      scale: 1.05,
      duration: 900,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
    root.add(label(this, vw / 2, vh * 0.29, t('menu.tagline'), 28, COLORS.dim, false));

    // The selected hero, tap to change.
    const heroY = vh * 0.4;
    const halo = this.add.graphics();
    for (let k = 5; k >= 1; k--) {
      halo.fillStyle(COLORS.purple, 0.05);
      halo.fillCircle(vw / 2, heroY, 50 + k * 18);
    }
    const hero = new CharacterView(
      this,
      vw / 2,
      heroY,
      characterById(services.profile.current.selected),
      70,
    );
    const zone = this.add.zone(vw / 2, heroY, 200, 200).setInteractive();
    zone.on('pointerdown', () => {
      hero.cheer();
      services.audio.play('pop');
    });
    root.add([halo, hero, zone]);

    const best = label(this, vw / 2, vh * 0.5, '', 30, COLORS.yellow);
    root.add(best);
    void services.leaderboard.best().then((b) => {
      if (b > 0 && this.sys.isActive()) best.setText(t('menu.best', { time: formatTime(b) }));
    });

    let y = vh * 0.59;
    root.add(
      new Button(this, vw / 2, y, 500, 130, t('menu.play'), () => this.scene.start('Heroes'), {
        fontSize: 60,
        stroke: COLORS.green,
      }),
    );
    y += 160;
    const items: Array<[string, string, number]> = [
      ['menu.shop', 'Shop', COLORS.yellow],
      ['menu.leaderboard', 'Leaderboard', COLORS.purple],
      ['menu.sandbox', 'Sandbox', COLORS.blue],
      ['menu.settings', 'Settings', COLORS.panelLight],
    ];
    const w = (vw - 100) / 2;
    items.forEach(([key, scene, color], i) => {
      root.add(
        new Button(
          this,
          50 + w / 2 + (i % 2) * w,
          y + Math.floor(i / 2) * 116,
          w - 20,
          96,
          t(key),
          () => {
            if (this.scene.get(scene)) this.scene.start(scene);
          },
          { fontSize: 30, stroke: color },
        ),
      );
    });
  }
}
