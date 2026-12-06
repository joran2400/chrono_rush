import Phaser from 'phaser';
import { formatTime, t } from '../core/i18n';
import { rankFor } from '../core/ranks';
import { mix } from '../minigames/sdk/palette';
import { services } from '../services';
import type { LeaderboardEntry, LeaderboardScope } from '../services/LeaderboardService';
import { characterById } from '../core/characters';
import { CharacterView, RARITY_COLORS } from '../ui/CharacterView';
import { rankBadge } from '../ui/rankBadge';
import { makeScreen } from '../ui/screen';
import { COLORS, css } from '../ui/theme';
import { Button, label } from '../ui/widgets';

/** Podium colors (gold, silver, bronze) for the top 3 rows. */
const PODIUM = [0xffc84a, 0xc9d3e6, 0xe08a4a];
const ROWS = 10;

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
    const y0 = top + 205;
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
          void this.refresh(y0);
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
        void this.refresh(y0);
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
    void this.refresh(y0);
  }

  private async refresh(y0: number): Promise<void> {
    const entries = await services.leaderboard.top(this.scope, this.pureOnly, ROWS);
    if (!this.list || !this.sys.isActive()) return;
    const list = this.list;
    list.removeAll(true);
    const scale = list.parentContainer.scale;
    const vw = this.scale.width / scale;
    const vh = this.scale.height / scale;
    if (this.scope === 'friends' && !services.leaderboard.supportsFriends) {
      list.add(label(this, vw / 2, y0 + 120, t('lb.friendsSoon'), 30, COLORS.dim, false));
      return;
    }
    if (entries.length === 0) {
      list.add(label(this, vw / 2, y0 + 120, t('lb.empty'), 32, COLORS.dim, false));
      return;
    }
    // Column headers.
    const head = (x: number, text: string, ox: number) =>
      list.add(label(this, x, y0, text, 20, COLORS.dim).setOrigin(ox, 0.5).setAlpha(0.8));
    head(206, t('lb.player'), 0);
    head(vw - 196, t('lb.tiers'), 0.5);
    head(vw - 58, t('lb.time'), 1);

    const pitch = Math.min(108, (vh - y0 - 50) / ROWS);
    entries.forEach((e, i) => {
      const row = this.row(e, i, vw, pitch - 10);
      row.setPosition(0, y0 + 30 + pitch * (i + 0.5));
      list.add(row);
      row.setAlpha(0).x = 40;
      this.tweens.add({
        targets: row,
        x: 0,
        alpha: 1,
        duration: 260,
        delay: i * 35,
        ease: 'Cubic.easeOut',
      });
    });
  }

  /** One leaderboard row, centered vertically on y = 0. */
  private row(e: LeaderboardEntry, i: number, vw: number, h: number): Phaser.GameObjects.Container {
    const c = this.add.container(0, 0);
    const k = h / 98;
    const podium = i < 3 ? PODIUM[i] : undefined;
    const rank = rankFor(e.tier);
    const x0 = 36;
    const w = vw - 72;

    const g = this.add.graphics();
    g.fillStyle(0x000000, 0.25);
    g.fillRoundedRect(x0, -h / 2 + 5, w, h, 22);
    g.fillStyle(podium !== undefined ? mix(COLORS.panel, podium, 0.16) : COLORS.panel, 0.94);
    g.fillRoundedRect(x0, -h / 2, w, h, 22);
    g.fillStyle(0xffffff, 0.05);
    g.fillRoundedRect(x0 + 6, -h / 2 + 4, w - 12, h * 0.42, 18);
    if (podium !== undefined) {
      g.lineStyle(3, podium, 0.9);
      g.strokeRoundedRect(x0, -h / 2, w, h, 22);
    }
    // Paliers "chip" background.
    g.fillStyle(0x000000, 0.22);
    g.fillRoundedRect(vw - 256, -h * 0.36, 120, h * 0.72, 16);
    c.add(g);

    // Position: a medal for the podium, a plain number otherwise.
    if (podium !== undefined) {
      const m = this.add.graphics();
      m.fillStyle(mix(podium, 0x000000, 0.4), 1);
      m.fillCircle(76, 3, 23 * k);
      m.fillStyle(podium, 1);
      m.fillCircle(76, 0, 23 * k);
      m.fillStyle(0xffffff, 0.35);
      m.fillEllipse(70, -9 * k, 22 * k, 10 * k);
      c.add(m);
      c.add(label(this, 76, 0, `${i + 1}`, Math.round(26 * k), 0x1b1d33));
    } else {
      c.add(label(this, 76, 0, `${i + 1}`, Math.round(28 * k), COLORS.dim));
    }

    c.add(rankBadge(this, 150, 0, 96 * k, rank));

    // Hero played (entries saved before heroes were stored have none).
    const nameX = 274;
    if (e.hero) {
      const def = characterById(e.hero);
      const disc = this.add.graphics();
      disc.fillStyle(0x000000, 0.25);
      disc.fillCircle(232, 2 * k, 30 * k);
      disc.lineStyle(2, RARITY_COLORS[def.rarity], 0.7);
      disc.strokeCircle(232, 2 * k, 30 * k);
      c.add(disc);
      c.add(new CharacterView(this, 232, 4 * k, def, 22 * k, { animate: false }));
    }
    const name = label(
      this,
      nameX,
      -15 * k,
      e.name || t('lb.you'),
      Math.round(30 * k),
      COLORS.white,
    );
    name.setOrigin(0, 0.5);
    const maxName = vw - 264 - nameX - (e.pure ? 40 : 12);
    if (name.width > maxName) name.setScale(maxName / name.width);
    c.add(name);
    if (e.pure) {
      c.add(
        label(
          this,
          nameX + name.displayWidth + 10,
          -15 * k,
          '★',
          Math.round(24 * k),
          COLORS.yellow,
        ).setOrigin(0, 0.5),
      );
    }
    c.add(
      label(
        this,
        nameX,
        19 * k,
        t(`rank.${rank.id}`),
        Math.round(22 * k),
        mix(rank.colors.base, 0xffffff, 0.25),
      ).setOrigin(0, 0.5),
    );

    c.add(
      label(this, vw - 196, 0, `${e.tier}`, Math.round(44 * k), podium ?? COLORS.white).setShadow(
        0,
        3,
        'rgba(0,0,0,0.4)',
        0,
        false,
        true,
      ),
    );
    c.add(
      label(this, vw - 58, 0, formatTime(e.score), Math.round(24 * k), COLORS.dim, false).setOrigin(
        1,
        0.5,
      ),
    );
    return c;
  }
}
