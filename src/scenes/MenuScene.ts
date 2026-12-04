import Phaser from 'phaser';
import { formatTime, t } from '../core/i18n';
import { services } from '../services';
import { computeLayout, createRoot } from '../ui/layout';
import { COLORS } from '../ui/theme';
import { ambientShapes, backdrop, Button, label } from '../ui/widgets';

export class MenuScene extends Phaser.Scene {
  constructor() {
    super('Menu');
  }

  create(): void {
    const layout = computeLayout(this);
    const { vw, vh } = layout;
    const root = createRoot(this, layout);
    backdrop(this, root, vw, vh);
    ambientShapes(this, root, vw, vh);

    const title = label(this, vw / 2, vh * 0.2, 'CHRONO\nRUSH', 120, COLORS.cyan);
    title.setLineSpacing(-20);
    root.add(title);
    this.tweens.add({
      targets: title,
      scale: 1.04,
      duration: 900,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
    root.add(label(this, vw / 2, vh * 0.32, t('menu.tagline'), 30, COLORS.magenta, false));

    const best = label(this, vw / 2, vh * 0.37, '', 34, COLORS.yellow);
    root.add(best);
    void services.leaderboard.best().then((b) => {
      if (b > 0 && this.sys.isActive()) best.setText(t('menu.best', { time: formatTime(b) }));
    });

    let y = vh * 0.47;
    root.add(
      new Button(this, vw / 2, y, 500, 130, t('menu.play'), () => this.scene.start('Game'), {
        fontSize: 60,
        stroke: COLORS.green,
      }),
    );
    y += 170;
    const items: Array<[string, string]> = [
      ['menu.leaderboard', 'Leaderboard'],
      ['menu.sandbox', 'Sandbox'],
      ['menu.settings', 'Settings'],
      ['menu.shop', 'Shop'],
    ];
    for (const [key, scene] of items) {
      root.add(
        new Button(
          this,
          vw / 2,
          y,
          460,
          96,
          t(key),
          () => {
            if (this.scene.get(scene)) this.scene.start(scene);
          },
          { fontSize: 36, stroke: COLORS.purple },
        ),
      );
      y += 120;
    }
  }
}
