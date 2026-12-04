import Phaser from 'phaser';
import { formatTime, t } from '../core/i18n';
import { services } from '../services';
import type { LeaderboardScope } from '../services/LeaderboardService';
import { makeScreen } from '../ui/screen';
import { COLORS, css } from '../ui/theme';
import { Button, label } from '../ui/widgets';

export class LeaderboardScene extends Phaser.Scene {
  private scope: LeaderboardScope = 'global';
  private pureOnly = false;
  private list?: Phaser.GameObjects.Container;

  constructor() {
    super('Leaderboard');
  }

  create(): void {
    const { root, layout, top } = makeScreen(this, t('lb.title'));
    const { vw } = layout;
    const scopes: LeaderboardScope[] = ['global', 'friends', 'daily'];
    const tabs: Button[] = [];
    scopes.forEach((scope, i) => {
      const b = new Button(
        this,
        vw / 2 + (i - 1) * 225,
        top + 40,
        210,
        80,
        t(`lb.${scope}`),
        () => {
          this.scope = scope;
          refreshTabs();
          void this.refresh(top + 240);
        },
        { fontSize: 30 },
      );
      tabs.push(b);
      root.add(b);
    });
    const pureBtn = new Button(
      this,
      vw / 2,
      top + 135,
      420,
      70,
      '',
      () => {
        this.pureOnly = !this.pureOnly;
        refreshTabs();
        void this.refresh(top + 240);
      },
      { fontSize: 28, stroke: COLORS.yellow },
    );
    root.add(pureBtn);
    const refreshTabs = () => {
      tabs.forEach((b, i) =>
        b.label.setColor(css(scopes[i] === this.scope ? COLORS.cyan : COLORS.dim)),
      );
      pureBtn.setLabel(this.pureOnly ? `★ ${t('lb.pureOnly')}` : t('lb.all'));
    };
    refreshTabs();
    this.list = this.add.container(0, 0);
    root.add(this.list);
    void this.refresh(top + 240);
  }

  private async refresh(y0: number): Promise<void> {
    const entries = await services.leaderboard.top(this.scope, this.pureOnly, 12);
    if (!this.list || !this.sys.isActive()) return;
    this.list.removeAll(true);
    const vw = this.scale.width / this.list.parentContainer.scale;
    if (this.scope === 'friends' && !services.leaderboard.supportsFriends) {
      this.list.add(label(this, vw / 2, y0 + 80, t('lb.friendsSoon'), 30, COLORS.dim, false));
      return;
    }
    if (entries.length === 0) {
      this.list.add(label(this, vw / 2, y0 + 80, t('lb.empty'), 32, COLORS.dim, false));
      return;
    }
    entries.forEach((e, i) => {
      const y = y0 + i * 74;
      const color = i === 0 ? COLORS.yellow : i < 3 ? COLORS.cyan : COLORS.white;
      const g = this.add.graphics();
      g.fillStyle(COLORS.panel, i % 2 ? 0.5 : 0.9);
      g.fillRoundedRect(60, y - 32, vw - 120, 64, 14);
      this.list!.add(g);
      this.list!.add(label(this, 110, y, `#${i + 1}`, 32, color).setOrigin(0, 0.5));
      this.list!.add(
        label(
          this,
          220,
          y,
          `${t('lb.you')}${e.pure ? ' ★' : ''}`,
          30,
          COLORS.white,
          false,
        ).setOrigin(0, 0.5),
      );
      this.list!.add(
        label(this, vw - 230, y, `${e.successes}✓`, 26, COLORS.dim, false).setOrigin(1, 0.5),
      );
      this.list!.add(label(this, vw - 90, y, formatTime(e.score), 34, color).setOrigin(1, 0.5));
    });
  }
}
