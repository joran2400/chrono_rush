import Phaser from 'phaser';
import type { RunStats } from '../core/GameSession';
import { formatTime, getLang, t, tVariant } from '../core/i18n';
import { rankFor, rankProgress } from '../core/ranks';
import { mix } from '../minigames/sdk/palette';
import { services } from '../services';
import { lifecycle } from '../services/lifecycle';
import { MAX_NAME_LENGTH, type SubmitResult } from '../services/LeaderboardService';
import { computeLayout, createRoot } from '../ui/layout';
import { rankBadge } from '../ui/rankBadge';
import { COLORS, css, FONT } from '../ui/theme';
import { ambientShapes, backdrop, Button, confetti, label } from '../ui/widgets';
import { characterById } from '../core/characters';
import { CharacterView } from '../ui/CharacterView';
import { coinIcon } from '../ui/economy';

interface GameOverData {
  stats: RunStats;
  hero?: string;
  /**
   * Filled on the first create(): a restart (window resize, e.g. the mobile
   * keyboard) must neither save the run nor credit the coins twice.
   */
  submitted?: Promise<SubmitResult>;
  credited?: Promise<{ earned: number; capped: boolean }>;
  named?: boolean;
  /** Random pick of the headline phrasing, kept across restarts. */
  headline?: number;
}

export class GameOverScene extends Phaser.Scene {
  constructor() {
    super('GameOver');
  }

  create(data: GameOverData): void {
    const { stats } = data;
    const layout = computeLayout(this);
    const { vw, vh, safeTop } = layout;
    const root = createRoot(this, layout);
    backdrop(this, root, vw, vh);
    ambientShapes(this, root, vw, vh);
    const firstShow = !data.submitted;

    const titleY = Math.max(safeTop + 70, vh * 0.065);
    // The headline depends on how far the run went; the phrasing varies.
    const mood = stats.tier < 6 ? 'short' : stats.tier < 25 ? 'mid' : 'high';
    data.headline ??= Math.random();
    const heroDef = characterById(data.hero ?? services.profile.current.selected);
    const headline = label(
      this,
      vw / 2,
      titleY,
      tVariant(`over.title.${mood}`, data.headline),
      60,
      COLORS.white,
    );
    headline.setShadow(0, 5, 'rgba(0,0,0,0.4)', 0, false, true);
    headline.setScale(Math.min(1, (vw - 60) / Math.max(1, headline.width)));
    root.add(headline);
    root.add(
      label(
        this,
        vw / 2,
        titleY + 52,
        tVariant('over.heroLine', data.headline, { hero: heroDef.name[getLang()] }),
        26,
        COLORS.dim,
        false,
      ),
    );

    // --- paliers: the score ---------------------------------------------------
    const tierY = Math.max(titleY + 180, vh * 0.2);
    root.add(label(this, vw / 2, tierY - 92, t('over.tiers'), 30, COLORS.dim, false));
    const tierTxt = label(this, vw / 2, tierY, `${stats.tier}`, 150, COLORS.yellow);
    tierTxt.setShadow(0, 6, 'rgba(0,0,0,0.35)', 0, false, true);
    root.add(tierTxt);
    tierTxt.setScale(0.5);
    this.tweens.add({ targets: tierTxt, scale: 1, duration: 400, ease: 'Back.easeOut' });
    const hero = new CharacterView(this, vw - 110, tierY, heroDef, 44);
    hero.setMood('sad');
    root.add(hero);
    root.add(
      label(
        this,
        vw / 2,
        tierY + 96,
        `⏱ ${t('over.time', { time: formatTime(stats.survived) })}   ·   ${t(stats.pure ? 'over.pure' : 'over.assisted')}`,
        24,
        COLORS.dim,
        false,
      ),
    );

    // --- rank badge + progress to the next rank -------------------------------
    const prog = rankProgress(stats.tier);
    const rankColor = mix(prog.rank.colors.base, 0xffffff, 0.3);
    const badgeY = Math.max(tierY + 250, vh * 0.39);
    const badge = rankBadge(this, vw / 2, badgeY, 290, prog.rank, { animate: true });
    root.add(badge);
    badge.setScale(0.2);
    this.tweens.add({
      targets: badge,
      scale: 1,
      duration: 520,
      delay: 150,
      ease: 'Back.easeOut',
    });
    const rankName = label(this, vw / 2, badgeY + 158, t(`rank.${prog.rank.id}`), 44, rankColor);
    rankName.setShadow(0, 4, 'rgba(0,0,0,0.4)', 0, false, true);
    root.add(rankName);
    const barY = badgeY + 212;
    const barW = 420;
    const bar = this.add.graphics();
    bar.fillStyle(0x000000, 0.35);
    bar.fillRoundedRect(vw / 2 - barW / 2, barY - 12, barW, 24, 12);
    root.add(bar);
    const fill = this.add.graphics();
    root.add(fill);
    const drawFill = (p: number) => {
      fill.clear();
      const fw = Math.max(24, barW * p);
      fill.fillStyle(prog.next ? prog.next.colors.base : prog.rank.colors.base, 1);
      fill.fillRoundedRect(vw / 2 - barW / 2, barY - 12, fw, 24, 12);
      fill.fillStyle(0xffffff, 0.3);
      fill.fillRoundedRect(vw / 2 - barW / 2 + 6, barY - 9, Math.max(12, fw - 12), 7, 4);
    };
    const anim = { p: 0 };
    drawFill(0);
    this.tweens.add({
      targets: anim,
      p: prog.progress,
      duration: 900,
      delay: 500,
      ease: 'Cubic.easeOut',
      onUpdate: () => drawFill(anim.p),
    });
    const nextText = prog.next
      ? t(prog.toNext === 1 ? 'rank.toNext1' : 'rank.toNext', {
          n: prog.toNext,
          rank: t(`rank.${prog.next.id}`),
        })
      : t('rank.max');
    root.add(label(this, vw / 2, barY + 40, nextText, 24, COLORS.dim, false));

    // --- record / board position ----------------------------------------------
    const infoY = barY + Math.max(100, vh * 0.08);
    const newBest = label(this, vw / 2, infoY, '', 44, COLORS.yellow).setVisible(false);
    const rankText = label(this, vw / 2, infoY + 52, '', 28, COLORS.white, false);
    root.add([newBest, rankText]);

    // Coins earned by the run (daily cap).
    const coinsY = infoY + Math.max(112, vh * 0.085);
    const coins = this.add.container(vw / 2, coinsY);
    const coinTxt = label(this, 0, 0, '', 36, COLORS.yellow).setOrigin(0, 0.5);
    const capTxt = label(this, 0, 38, '', 22, COLORS.dim, false);
    const coinImg = coinIcon(this, 0, 0, 20);
    coins.add([coinImg, coinTxt, capTxt]).setVisible(false);
    root.add(coins);
    if (!data.credited) {
      data.credited = services.profile.creditRun(stats);
      // Lifetime statistics: coins earned by playing.
      void data.credited.then((r) => services.stats.addCoins(r.earned));
    }
    void data.credited.then((r) => {
      if (!this.sys.isActive()) return;
      coinTxt.setText(t('over.coins', { n: r.earned }));
      const cw = 40 + 12 + coinTxt.width;
      coinImg.setX(-cw / 2 + 20);
      coinTxt.setX(-cw / 2 + 52);
      capTxt.setText(r.capped ? t('over.capped') : '');
      coins.setVisible(true).setScale(0.4);
      this.tweens.add({ targets: coins, scale: 1, duration: 380, ease: 'Back.easeOut' });
      if (r.earned > 0 && firstShow) services.audio.play('good');
    });

    if (firstShow) {
      services.analytics.track('run_end', {
        survived: Math.round(stats.survived),
        tier: stats.tier,
        successes: stats.successes,
        skips: stats.skipsUsed,
        continues: stats.continuesUsed,
        pure: stats.pure,
      });
    }
    data.submitted ??= services.leaderboard
      .lastName()
      .then((name) =>
        services.leaderboard.submit(
          stats,
          name || t('lb.you'),
          data.hero ?? services.profile.current.selected,
        ),
      );
    void data.submitted.then((res) => {
      if (!this.sys.isActive()) return;
      rankText.setText(
        `${t('over.rank', { n: res.rank })}   ·   ${t('over.best', { n: res.best.tier })}`,
      );
      if (res.isBest) {
        headline.setText(t('over.title.best')).setColor('#ffd166');
        headline.setScale(Math.min(1, (vw - 60) / Math.max(1, headline.width)));
        if (firstShow) {
          confetti(this, root, vw, vh);
          services.audio.play('continue');
        }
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
      if (res.top10 && !data.named) {
        this.time.delayedCall(firstShow ? 1100 : 0, () => this.askName(root, data, res));
      }
    });

    const btnY = Math.max(coinsY + 150, vh - layout.safeBottom - 260);
    root.add(
      new Button(this, vw / 2, btnY, 520, 120, t('over.replay'), () => this.scene.start('Game'), {
        fontSize: 52,
        stroke: COLORS.green,
      }),
    );
    root.add(
      new Button(
        this,
        vw / 2,
        btnY + 140,
        400,
        90,
        t('over.menu'),
        () => this.scene.start('Menu'),
        {
          fontSize: 34,
          stroke: COLORS.purple,
        },
      ),
    );
    const off = lifecycle.onBack(() => this.scene.start('Menu'));
    this.events.once('shutdown', off);
  }

  /**
   * Top 10 run: modal asking for a name. Phaser has no text input, so a real
   * DOM <input> is laid over the canvas (opens the native mobile keyboard).
   * The run is already saved under the last used name; this only renames it.
   */
  private askName(root: Phaser.GameObjects.Container, data: GameOverData, res: SubmitResult): void {
    if (!this.sys.isActive() || typeof document === 'undefined') return;
    const layout = computeLayout(this);
    const { vw, vh } = layout;
    const modal = this.add.container(0, 0);
    root.add(modal);
    const dim = this.add.rectangle(0, 0, vw, vh, 0x05060f, 0.72).setOrigin(0).setInteractive();
    modal.add(dim);
    const cy = vh * 0.4;
    const pw = 620;
    const ph = 420;
    const panel = this.add.graphics();
    panel.fillStyle(0x000000, 0.35);
    panel.fillRoundedRect(vw / 2 - pw / 2, cy + 10 - ph / 2 + 10, pw, ph, 36);
    panel.fillStyle(COLORS.panel, 1);
    panel.fillRoundedRect(vw / 2 - pw / 2, cy + 10 - ph / 2, pw, ph, 36);
    panel.lineStyle(4, COLORS.yellow, 0.9);
    panel.strokeRoundedRect(vw / 2 - pw / 2, cy + 10 - ph / 2, pw, ph, 36);
    modal.add(panel);
    modal.add(rankBadge(this, vw / 2, cy - 200, 190, rankFor(res.entry.tier), { animate: true }));
    const title = label(this, vw / 2, cy - 100, t('over.top10'), 64, COLORS.yellow);
    title.setShadow(0, 4, 'rgba(0,0,0,0.4)', 0, false, true);
    modal.add(title);
    modal.add(
      label(
        this,
        vw / 2,
        cy - 46,
        `#${res.rank}  ·  ${t('over.enterName')}`,
        26,
        COLORS.white,
        false,
      ),
    );
    const boxW = 460;
    const boxH = 90;
    const box = this.add.graphics();
    box.fillStyle(0x0b0d1e, 1);
    box.fillRoundedRect(vw / 2 - boxW / 2, cy + 20 - boxH / 2, boxW, boxH, 22);
    box.lineStyle(3, COLORS.cyan, 0.9);
    box.strokeRoundedRect(vw / 2 - boxW / 2, cy + 20 - boxH / 2, boxW, boxH, 22);
    modal.add(box);

    // DOM input over the box, in CSS pixels.
    const canvas = this.game.canvas;
    const rect = canvas.getBoundingClientRect();
    const k = (layout.s * rect.width) / this.scale.width; // virtual -> CSS px
    const input = document.createElement('input');
    input.type = 'text';
    input.maxLength = MAX_NAME_LENGTH;
    input.placeholder = t('over.namePlaceholder');
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('autocapitalize', 'words');
    input.setAttribute('enterkeyhint', 'done');
    input.setAttribute('aria-label', t('over.namePlaceholder'));
    Object.assign(input.style, {
      position: 'fixed',
      left: `${rect.left + (vw / 2 - boxW / 2 + 16) * k}px`,
      top: `${rect.top + (cy + 20 - boxH / 2) * k}px`,
      width: `${(boxW - 32) * k}px`,
      height: `${boxH * k}px`,
      fontSize: `${Math.max(16, 40 * k)}px`,
      fontFamily: FONT,
      fontWeight: 'bold',
      textAlign: 'center',
      color: css(COLORS.white),
      caretColor: css(COLORS.yellow),
      background: 'transparent',
      border: 'none',
      outline: 'none',
      padding: '0',
      margin: '0',
      userSelect: 'text',
      webkitUserSelect: 'text',
      touchAction: 'manipulation',
      zIndex: '10',
    } as Partial<CSSStyleDeclaration>);
    document.body.appendChild(input);
    void services.leaderboard.lastName().then((n) => {
      if (!input.value) input.value = n;
    });

    // While the modal is open, a resize (mobile keyboard) must not restart the scene.
    let resized = false;
    const onResize = (e: Event) => {
      resized = true;
      e.stopImmediatePropagation();
    };
    window.addEventListener('resize', onResize, true);
    // Keep the keys for the input (Phaser may capture some of them on window).
    const stopKeys = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.type === 'keydown' && e.key === 'Enter') confirm();
    };
    input.addEventListener('keydown', stopKeys);
    input.addEventListener('keyup', stopKeys);

    let closed = false;
    const cleanup = () => {
      if (closed) return;
      closed = true;
      window.removeEventListener('resize', onResize, true);
      input.blur();
      input.remove();
      offBack();
    };
    const confirm = () => {
      if (closed) return;
      const name = input.value;
      data.named = true;
      cleanup();
      void services.leaderboard.rename(res.entry.id, name);
      this.tweens.add({
        targets: modal,
        alpha: 0,
        duration: 200,
        onComplete: () => modal.destroy(),
      });
      if (resized) setTimeout(() => window.dispatchEvent(new Event('resize')), 300);
    };
    const offBack = lifecycle.onBack(confirm);
    this.events.once('shutdown', cleanup);

    modal.add(
      new Button(this, vw / 2, cy + 145, 360, 100, t('over.save'), confirm, {
        fontSize: 40,
        stroke: COLORS.green,
      }),
    );
    modal.setAlpha(0);
    this.tweens.add({ targets: modal, alpha: 1, duration: 220 });
    // Focus right away (desktop); on mobile a tap on the field opens the keyboard.
    input.focus({ preventScroll: true });
  }
}
