import Phaser from 'phaser';
import type { RunStats } from '../core/GameSession';
import { formatTime, t } from '../core/i18n';
import { computeLayout, createRoot } from '../ui/layout';
import { COLORS } from '../ui/theme';
import { backdrop, Button, label } from '../ui/widgets';

export class GameOverScene extends Phaser.Scene {
  constructor() {
    super('GameOver');
  }

  create(data: { stats: RunStats }): void {
    const { stats } = data;
    const layout = computeLayout(this);
    const { vw, vh } = layout;
    const root = createRoot(this, layout);
    backdrop(this, root, vw, vh);

    root.add(label(this, vw / 2, vh * 0.14, t('over.title'), 72, COLORS.magenta));
    root.add(label(this, vw / 2, vh * 0.25, t('over.survived'), 34, COLORS.dim, false));
    const time = label(this, vw / 2, vh * 0.33, formatTime(stats.survived), 150, COLORS.cyan);
    root.add(time);
    time.setScale(0.5);
    this.tweens.add({ targets: time, scale: 1, duration: 400, ease: 'Back.easeOut' });
    root.add(
      label(
        this,
        vw / 2,
        vh * 0.42,
        t('over.games', { n: stats.successes }),
        36,
        COLORS.white,
        false,
      ),
    );
    root.add(
      label(
        this,
        vw / 2,
        vh * 0.47,
        t(stats.pure ? 'over.pure' : 'over.assisted'),
        28,
        COLORS.dim,
        false,
      ),
    );

    root.add(
      new Button(
        this,
        vw / 2,
        vh * 0.66,
        520,
        130,
        t('over.replay'),
        () => this.scene.start('Game'),
        {
          fontSize: 54,
          stroke: COLORS.green,
        },
      ),
    );
    root.add(
      new Button(
        this,
        vw / 2,
        vh * 0.66 + 160,
        400,
        96,
        t('over.menu'),
        () => this.scene.start('Menu'),
        {
          fontSize: 36,
          stroke: COLORS.purple,
        },
      ),
    );
  }
}
