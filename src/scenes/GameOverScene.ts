import Phaser from 'phaser';
import type { RunStats } from '../core/GameSession';
import { formatTime, t } from '../core/i18n';
import { services } from '../services';
import { lifecycle } from '../services/lifecycle';
import { computeLayout, createRoot } from '../ui/layout';
import { COLORS } from '../ui/theme';
import { ambientShapes, backdrop, Button, confetti, label } from '../ui/widgets';
import { characterById } from '../core/characters';
import { CharacterView } from '../ui/CharacterView';
import { coinIcon } from '../ui/economy';

export class GameOverScene extends Phaser.Scene {
  constructor() {
    super('GameOver');
  }

  create(data: { stats: RunStats; hero?: string }): void {
    const { stats } = data;
    const layout = computeLayout(this);
    const { vw, vh } = layout;
    const root = createRoot(this, layout);
    backdrop(this, root, vw, vh);
    ambientShapes(this, root, vw, vh);

    root.add(label(this, vw / 2, vh * 0.1, t('over.title'), 64, COLORS.white));
    const hero = new CharacterView(
      this,
      vw - 110,
      vh * 0.2,
      characterById(data.hero ?? services.profile.current.selected),
      48,
    );
    hero.setMood('sad');
    root.add(hero);
    root.add(label(this, vw / 2, vh * 0.22, t('over.survived'), 34, COLORS.dim, false));
    const time = label(this, vw / 2, vh * 0.3, formatTime(stats.survived), 150, COLORS.yellow);
    time.setShadow(0, 6, 'rgba(0,0,0,0.35)', 0, false, true);
    root.add(time);
    time.setScale(0.5);
    this.tweens.add({ targets: time, scale: 1, duration: 400, ease: 'Back.easeOut' });
    root.add(
      label(
        this,
        vw / 2,
        vh * 0.39,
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
        vh * 0.44,
        t(stats.pure ? 'over.pure' : 'over.assisted'),
        28,
        COLORS.dim,
        false,
      ),
    );

    const newBest = label(this, vw / 2, vh * 0.5, '', 48, COLORS.yellow).setVisible(false);
    const rankText = label(this, vw / 2, vh * 0.56, '', 34, COLORS.white, false);
    root.add([newBest, rankText]);

    // Coins earned by the run (daily cap).
    const coins = this.add.container(vw / 2, vh * 0.615);
    const coinTxt = label(this, 20, 0, '', 40, COLORS.yellow);
    const capTxt = label(this, 0, 44, '', 24, COLORS.dim, false);
    coins.add([coinIcon(this, -80, 0, 22), coinTxt, capTxt]).setVisible(false);
    root.add(coins);
    void services.profile.creditRun(stats).then((r) => {
      if (!this.sys.isActive()) return;
      coinTxt.setText(t('over.coins', { n: r.earned }));
      capTxt.setText(r.capped ? t('over.capped') : '');
      coins.setVisible(true).setScale(0.4);
      this.tweens.add({ targets: coins, scale: 1, duration: 380, ease: 'Back.easeOut' });
      if (r.earned > 0) services.audio.play('good');
    });

    services.analytics.track('run_end', {
      survived: Math.round(stats.survived),
      successes: stats.successes,
      skips: stats.skipsUsed,
      continues: stats.continuesUsed,
      pure: stats.pure,
    });
    void services.leaderboard.submit(stats, t('lb.you')).then((res) => {
      if (!this.sys.isActive()) return;
      rankText.setText(
        `${t('over.rank', { n: res.rank })}   ·   ${t('over.best', { time: formatTime(res.best) })}`,
      );
      if (res.isBest) {
        confetti(this, root, vw, vh);
        services.audio.play('continue');
        newBest.setText(t('over.newBest')).setVisible(true).setScale(0.3);
        this.tweens.add({ targets: newBest, scale: 1, duration: 450, ease: 'Back.easeOut' });
        this.tweens.add({
          targets: newBest,
          alpha: 0.6,
          duration: 500,
          yoyo: true,
          repeat: -1,
          delay: 450,
        });
      }
    });

    root.add(
      new Button(
        this,
        vw / 2,
        vh * 0.72,
        520,
        130,
        t('over.replay'),
        () => this.scene.start('Heroes'),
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
        vh * 0.72 + 160,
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
    const off = lifecycle.onBack(() => this.scene.start('Menu'));
    this.events.once('shutdown', off);
  }
}
