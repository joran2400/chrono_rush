import Phaser from 'phaser';
import { t } from '../core/i18n';
import { services } from '../services';
import type { Settings } from '../services/SettingsService';
import { makeScreen } from '../ui/screen';
import { COLORS } from '../ui/theme';
import { Button, label } from '../ui/widgets';

export class SettingsScene extends Phaser.Scene {
  private confirmReset = false;

  constructor() {
    super('Settings');
  }

  create(): void {
    this.confirmReset = false;
    const { root, layout, top } = makeScreen(this, t('settings.title'));
    const { vw } = layout;
    const s = services.settings.get();
    let y = top + 80;

    const toggle = (key: 'sound' | 'music' | 'haptics') => {
      const text = () =>
        `${t(`settings.${key}`)} : ${services.settings.get()[key] ? t('settings.on') : t('settings.off')}`;
      const b = new Button(
        this,
        vw / 2,
        y,
        520,
        100,
        text(),
        async () => {
          await services.settings.update({
            [key]: !services.settings.get()[key],
          } as Partial<Settings>);
          b.setLabel(text());
        },
        { fontSize: 38, stroke: COLORS.cyan },
      );
      root.add(b);
      y += 130;
    };
    toggle('sound');
    toggle('music');
    toggle('haptics');

    root.add(
      new Button(
        this,
        vw / 2,
        y,
        520,
        100,
        `${t('settings.language')} : ${s.lang.toUpperCase()}`,
        async () => {
          await services.settings.update({
            lang: services.settings.get().lang === 'fr' ? 'en' : 'fr',
          });
          this.scene.restart();
        },
        { fontSize: 38, stroke: COLORS.yellow },
      ),
    );
    y += 170;

    const reset = new Button(
      this,
      vw / 2,
      y,
      520,
      90,
      t('settings.reset'),
      async () => {
        if (!this.confirmReset) {
          this.confirmReset = true;
          reset.setLabel('⚠ ' + t('settings.reset') + ' ?');
          return;
        }
        await services.leaderboard.reset();
        reset.setLabel('✓');
        reset.setEnabled(false);
      },
      { fontSize: 32, stroke: COLORS.red },
    );
    root.add(reset);
    y += 130;
    root.add(label(this, vw / 2, y, 'v0.1.0', 24, COLORS.dim, false));
  }
}
