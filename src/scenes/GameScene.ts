import Phaser from 'phaser';
import { defaultBalance } from '../core/config';
import { GameSession, type RoundInfo, type RunStats, type SessionEvent } from '../core/GameSession';
import { formatTime, getLang, t } from '../core/i18n';
import { Rng, randomSeed } from '../core/rng';
import { MiniGameRegistry } from '../minigames/registry';
import { services } from '../services';
import { lifecycle } from '../services/lifecycle';
import { PRODUCTS } from '../services/MonetizationService';
import type { MiniGame } from '../minigames/sdk/MiniGame';
import { Stage } from '../minigames/sdk/Stage';
import type { MiniGameDefinition } from '../minigames/sdk/types';
import { computeLayout, createRoot, type Layout } from '../ui/layout';
import { StageRenderer } from '../ui/StageRenderer';
import { COLORS, css } from '../ui/theme';
import { backdrop, Button, label } from '../ui/widgets';

type Phase = 'intro' | 'play' | 'transition' | 'timeUp' | 'over';

const HUD_H = 190;
const BOTTOM_H = 150;

/**
 * The run. Owns a GameSession (pure logic) and displays it; hosts the current
 * mini-game on a Stage rendered by StageRenderer. The chrono runs during
 * intros and transitions too.
 */
export class GameScene extends Phaser.Scene {
  session!: GameSession;
  private layout!: Layout;
  private root!: Phaser.GameObjects.Container;
  private stage!: Stage;
  private stageView!: StageRenderer;
  private mini: MiniGame | null = null;
  private def: MiniGameDefinition | null = null;
  private phase: Phase = 'intro';
  private phaseLeft = 0;
  private pending: RoundInfo | null = null;
  private token = 0;

  private chronoText!: Phaser.GameObjects.Text;
  private tierText!: Phaser.GameObjects.Text;
  private speedText!: Phaser.GameObjects.Text;
  private timeBar!: Phaser.GameObjects.Graphics;
  private skipButton!: Button;
  private skipInfo!: Phaser.GameObjects.Text;
  private introLayer!: Phaser.GameObjects.Container;
  private introTitle!: Phaser.GameObjects.Text;
  private introSub!: Phaser.GameObjects.Text;
  private overlay: Phaser.GameObjects.Container | null = null;
  private dangerGlow!: Phaser.GameObjects.Graphics;
  private areaTop = HUD_H;
  private areaBottom = 0;

  constructor() {
    super('Game');
  }

  create(): void {
    this.layout = computeLayout(this);
    const { vw, vh, safeTop, safeBottom } = this.layout;
    this.root = createRoot(this, this.layout);
    backdrop(this, this.root, vw, vh);
    this.phase = 'intro';
    this.mini = null;
    this.overlay = null;

    this.areaTop = safeTop + HUD_H;
    this.areaBottom = vh - safeBottom - BOTTOM_H;

    // Mini-game area.
    this.stage = new Stage(vw, this.areaBottom - this.areaTop);
    const playLayer = this.add.container(0, 0);
    this.root.add(playLayer);
    this.stageView = new StageRenderer(
      this,
      this.stage,
      playLayer,
      Math.max(1, Math.ceil(this.layout.s)),
    );
    this.stageView.setBase(0, this.areaTop);

    this.buildHud();
    this.buildIntro();

    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => this.forwardPointer('down', p));
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => this.forwardPointer('move', p));
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => this.forwardPointer('up', p));

    this.session = new GameSession(
      defaultBalance,
      MiniGameRegistry.selectorEntries(),
      randomSeed(),
    );
    const off = this.session.on((e) => this.onSessionEvent(e));
    // Auto-pause when the app goes to background; back button = pause.
    const offPause = lifecycle.onPause(() => this.openPause());
    const offBack = lifecycle.onBack(() =>
      this.overlay && this.session.paused ? this.resumeFromPause() : this.openPause(),
    );
    services.analytics.track('run_start', { seed: this.session.seed });
    this.events.once('shutdown', () => {
      off();
      offPause();
      offBack();
      this.destroyGame();
      this.stageView.destroy();
    });
    const first = this.session.start();
    this.beginRound(first);

    if (import.meta.env.DEV) this.exposeDebug();
  }

  // --- HUD ---------------------------------------------------------------------

  private buildHud(): void {
    const { vw, safeTop, vh, safeBottom } = this.layout;
    this.dangerGlow = this.add.graphics();
    this.root.add(this.dangerGlow);

    const hud = this.add.graphics();
    hud.fillStyle(0x0d0d24, 0.95);
    hud.fillRect(0, 0, vw, safeTop + HUD_H - 14);
    hud.lineStyle(3, COLORS.purple, 0.6);
    hud.lineBetween(0, safeTop + HUD_H - 14, vw, safeTop + HUD_H - 14);
    this.root.add(hud);

    this.chronoText = label(this, vw / 2, safeTop + 80, '60', 110, COLORS.white);
    this.tierText = label(this, 30, safeTop + 46, '', 30, COLORS.cyan).setOrigin(0, 0.5);
    this.speedText = label(this, 30, safeTop + 92, '', 28, COLORS.orange).setOrigin(0, 0.5);
    this.root.add([this.chronoText, this.tierText, this.speedText]);

    const pause = new Button(this, vw - 64, safeTop + 60, 84, 84, 'II', () => this.openPause(), {
      fontSize: 36,
      stroke: COLORS.purple,
    });
    this.root.add(pause);

    this.timeBar = this.add.graphics();
    this.root.add(this.timeBar);

    const by = vh - safeBottom - BOTTOM_H / 2;
    this.skipButton = new Button(this, vw / 2, by - 12, 440, 96, '', () => this.trySkip(), {
      fontSize: 38,
      stroke: COLORS.orange,
    });
    this.skipInfo = label(this, vw / 2, by + 54, '', 24, COLORS.dim, false);
    this.root.add([this.skipButton, this.skipInfo]);
  }

  private buildIntro(): void {
    const { vw } = this.layout;
    const h = this.areaBottom - this.areaTop;
    const bg = this.add.graphics();
    bg.fillStyle(COLORS.bg, 0.82);
    bg.fillRect(0, 0, vw, h);
    this.introTitle = label(this, vw / 2, h / 2 - 30, '', 64, COLORS.yellow);
    this.introTitle.setWordWrapWidth(vw - 80);
    this.introSub = label(this, vw / 2, h / 2 + 60, '', 34, COLORS.magenta);
    this.introLayer = this.add.container(0, this.areaTop, [bg, this.introTitle, this.introSub]);
    this.root.add(this.introLayer);
  }

  private updateHud(): void {
    const c = this.session.chrono;
    const rem = c.remaining;
    const low = rem < 10;
    this.chronoText.setText(low ? rem.toFixed(1) : String(Math.ceil(rem)));
    const pulse = low ? 1 + 0.08 * Math.abs(Math.sin(this.time.now / (rem < 5 ? 90 : 160))) : 1;
    this.chronoText.setScale(pulse);
    this.chronoText.setColor(css(rem < 5 ? COLORS.red : low ? COLORS.orange : COLORS.white));

    const round = this.session.round;
    this.tierText.setText(
      t('game.tier', { n: this.session.tier + 1 }) + (round?.isBoss ? `  ${t('game.boss')}` : ''),
    );
    this.tierText.setColor(css(round?.isBoss ? COLORS.magenta : COLORS.cyan));
    const speed = this.session.speed;
    this.speedText.setText(speed > 1.01 ? t('game.speed', { n: speed.toFixed(2) }) : '');

    // Mini-game timer bar.
    const { vw } = this.layout;
    const ratio = this.mini && this.phase !== 'intro' ? this.mini.timeLeftRatio : 1;
    const y = this.areaTop - 8;
    this.timeBar.clear();
    this.timeBar.fillStyle(0x22224a, 1);
    this.timeBar.fillRect(0, y - 6, vw, 10);
    this.timeBar.fillStyle(ratio < 0.25 ? COLORS.red : COLORS.cyan, 1);
    this.timeBar.fillRect(0, y - 6, vw * ratio, 10);

    // Red vignette pulsing when the chrono is low.
    this.dangerGlow.clear();
    if (low && this.phase !== 'over') {
      const a = (1 - rem / 10) * (0.25 + 0.2 * Math.abs(Math.sin(this.time.now / 200)));
      this.dangerGlow.lineStyle(40, COLORS.red, a);
      this.dangerGlow.strokeRect(0, 0, vw, this.layout.vh);
    }

    const skip = this.session.skipStatus();
    const canNow = skip.allowed && (this.phase === 'play' || this.phase === 'intro');
    this.skipButton.setLabel(t('game.skip', { cost: skip.cost }));
    this.skipButton.setEnabled(canNow);
    this.skipInfo.setText(
      skip.remaining > 0 ? t('game.skipsLeft', { n: skip.remaining }) : t('game.noSkips'),
    );
  }

  private floatDelta(delta: number): void {
    if (Math.abs(delta) < 0.05) return;
    const { vw, safeTop } = this.layout;
    const txt = (delta > 0 ? '+' : '−') + Math.abs(delta).toFixed(delta % 1 === 0 ? 0 : 1) + 's';
    const f = label(
      this,
      vw / 2 + 170,
      safeTop + 90,
      txt,
      56,
      delta > 0 ? COLORS.green : COLORS.red,
    );
    this.root.add(f);
    this.tweens.add({
      targets: f,
      y: f.y - 70,
      alpha: 0,
      duration: 900,
      ease: 'Quad.easeOut',
      onComplete: () => f.destroy(),
    });
    this.tweens.add({ targets: this.chronoText, scale: 1.18, duration: 90, yoyo: true });
    if (delta < 0) this.cameras.main.shake(160, 0.006);
  }

  // --- Round flow ----------------------------------------------------------

  private onSessionEvent(e: SessionEvent): void {
    switch (e.type) {
      case 'round':
        this.pending = e.round;
        this.phase = 'transition';
        this.phaseLeft = this.session.cfg.transitionDuration;
        break;
      case 'time':
        this.floatDelta(e.delta);
        break;
      case 'timeUp':
        this.phase = 'timeUp';
        this.openTimeUp();
        break;
      case 'over':
        this.phase = 'over';
        this.finish(e.stats);
        break;
    }
  }

  private beginRound(round: RoundInfo): void {
    this.destroyGame();
    this.pending = null;
    const def = MiniGameRegistry.get(round.gameId);
    this.def = def;
    const token = ++this.token;
    const game = def.create();
    this.mini = game;
    game.init(
      {
        stage: this.stage,
        rng: new Rng(round.seed),
        lang: getLang(),
        success: (perfect = false) => {
          if (token === this.token) this.session.reportSuccess(perfect);
        },
        fail: () => {
          if (token === this.token) this.session.reportFail();
        },
        sfx: () => {},
        haptic: () => {},
      },
      round.difficulty,
    );

    const lang = getLang();
    const retry = round.attempt > 1;
    this.introTitle.setText(def.instruction[lang]);
    this.introSub.setText(retry ? t('game.again') : round.isBoss ? `★ ${t('game.boss')} ★` : '');
    this.introLayer.setVisible(true).setAlpha(1);
    this.introTitle.setScale(0.6);
    this.tweens.add({ targets: this.introTitle, scale: 1, duration: 220, ease: 'Back.easeOut' });
    this.phase = 'intro';
    this.phaseLeft = retry ? this.session.cfg.retryIntroDuration : this.session.cfg.introDuration;
  }

  private destroyGame(): void {
    if (this.mini) {
      this.token++;
      this.mini.destroy();
      this.mini = null;
    }
    this.stage.clear();
    this.stageView.setBase(0, this.areaTop);
  }

  override update(_time: number, deltaMs: number): void {
    const dt = Math.min(deltaMs / 1000, 0.1);
    if (this.overlay && this.session.paused) {
      this.stageView.sync(dt);
      return;
    }
    this.session.tick(dt);

    switch (this.phase) {
      case 'intro':
        this.phaseLeft -= dt;
        if (this.phaseLeft <= 0) {
          this.phase = 'play';
          this.tweens.add({
            targets: this.introLayer,
            alpha: 0,
            duration: 120,
            onComplete: () => this.introLayer.setVisible(false),
          });
        }
        break;
      case 'play':
        this.mini?.update(dt);
        this.stage.update(dt);
        break;
      case 'transition':
        this.stage.update(dt);
        this.phaseLeft -= dt;
        if (this.phaseLeft <= 0 && this.pending) this.beginRound(this.pending);
        break;
      default:
        break;
    }
    this.stageView.sync(dt);
    this.updateHud();
  }

  private forwardPointer(kind: 'down' | 'move' | 'up', p: Phaser.Input.Pointer): void {
    if (this.phase !== 'play' || this.overlay) {
      if (kind === 'up') this.stage.pointerUp(-1, -1);
      return;
    }
    const x = p.x / this.layout.s;
    const y = p.y / this.layout.s - this.areaTop;
    if (kind === 'down') {
      if (y < 0 || y > this.stage.height) return;
      this.stage.pointerDown(x, y);
    } else if (kind === 'move') this.stage.pointerMove(x, y);
    else this.stage.pointerUp(x, y);
  }

  private trySkip(): void {
    if (this.phase !== 'play' && this.phase !== 'intro') return;
    const from = this.session.round.gameId;
    if (this.session.skip())
      services.analytics.track('skip', { game: from, tier: this.session.tier });
  }

  // --- Overlays ------------------------------------------------------------

  private makeOverlay(): Phaser.GameObjects.Container {
    this.closeOverlay();
    const { vw, vh } = this.layout;
    const bg = this.add.graphics();
    // Opaque on purpose: pausing must not let the player study the mini-game.
    bg.fillStyle(0x05050f, 1);
    bg.fillRect(0, 0, vw, vh);
    bg.setInteractive(new Phaser.Geom.Rectangle(0, 0, vw, vh), Phaser.Geom.Rectangle.Contains);
    const c = this.add.container(0, 0, [bg]);
    this.root.add(c);
    this.overlay = c;
    return c;
  }

  private closeOverlay(): void {
    this.overlay?.destroy();
    this.overlay = null;
  }

  openPause(): void {
    if (this.phase === 'timeUp' || this.phase === 'over' || this.overlay) return;
    this.session.pause();
    const { vw, vh } = this.layout;
    const c = this.makeOverlay();
    c.add(label(this, vw / 2, vh * 0.32, t('game.paused'), 90, COLORS.cyan));
    c.add(
      new Button(this, vw / 2, vh * 0.5, 460, 110, t('game.resume'), () => this.resumeFromPause()),
    );
    c.add(
      new Button(
        this,
        vw / 2,
        vh * 0.5 + 140,
        460,
        100,
        t('game.quit'),
        () => {
          this.closeOverlay();
          this.session.resume();
          this.session.end();
        },
        { stroke: COLORS.red, fontSize: 34 },
      ),
    );
  }

  private resumeFromPause(): void {
    this.closeOverlay();
    this.session.resume();
  }

  private openTimeUp(): void {
    this.introLayer.setVisible(false);
    const { vw, vh } = this.layout;
    const cfg = this.session.cfg;
    const c = this.makeOverlay();
    c.add(label(this, vw / 2, vh * 0.24, t('timeup.title'), 84, COLORS.red));
    c.add(
      label(this, vw / 2, vh * 0.32, formatTime(this.session.chrono.survived), 64, COLORS.white),
    );
    const status = label(this, vw / 2, vh * 0.38, '', 28, COLORS.dim, false);
    c.add(status);
    let y = vh * 0.47;
    let busy = false;
    /** Runs a monetization flow; continues the run only if it succeeded. */
    const attempt = async (kind: 'ad' | 'purchase') => {
      if (busy) return;
      busy = true;
      status.setText(t('timeup.loading'));
      const m = services.monetization;
      const ok =
        kind === 'ad'
          ? (await m.showRewardedAd('continue')) === 'rewarded'
          : (await m.purchase(PRODUCTS.continue)) === 'purchased';
      busy = false;
      if (!this.sys.isActive() || this.session.phase !== 'timeUp') return;
      if (!ok) {
        status.setText(t('timeup.unavailable'));
        return;
      }
      services.analytics.track('continue', {
        kind,
        survived: Math.round(this.session.chrono.survived),
      });
      this.closeOverlay();
      this.session.continueWith(kind);
    };
    if (this.session.canContinue()) {
      c.add(
        new Button(
          this,
          vw / 2,
          y,
          560,
          110,
          t('timeup.ad', { s: cfg.continue.adSeconds }),
          () => void attempt('ad'),
          {
            stroke: COLORS.green,
            fontSize: 36,
          },
        ),
      );
      y += 140;
      const buy = new Button(
        this,
        vw / 2,
        y,
        560,
        110,
        t('timeup.buy', { s: cfg.continue.purchaseSeconds, price: '…' }),
        () => void attempt('purchase'),
        {
          stroke: COLORS.yellow,
          fontSize: 34,
        },
      );
      c.add(buy);
      void services.monetization.getProduct(PRODUCTS.continue).then((p) => {
        if (p && buy.active)
          buy.setLabel(t('timeup.buy', { s: cfg.continue.purchaseSeconds, price: p.price }));
      });
      y += 110;
      c.add(
        label(
          this,
          vw / 2,
          y,
          t('timeup.left', { n: this.session.continuesLeft }),
          26,
          COLORS.dim,
          false,
        ),
      );
      y += 90;
    }
    c.add(
      new Button(
        this,
        vw / 2,
        y,
        560,
        100,
        t('timeup.end'),
        () => {
          this.closeOverlay();
          this.session.end();
        },
        { stroke: COLORS.red, fontSize: 34 },
      ),
    );
  }

  private finish(stats: RunStats): void {
    this.destroyGame();
    this.time.delayedCall(250, () => this.scene.start('GameOver', { stats }));
  }

  // --- Debug hooks (dev builds only), used by Playwright -----------------------

  private exposeDebug(): void {
    const w = window as unknown as Record<string, unknown>;
    w.__chrono = {
      scene: this,
      phase: () => this.phase,
      currentGame: () => this.def?.id,
      stats: () => this.session.stats,
      remaining: () => this.session.chrono.remaining,
      /** Solves the current mini-game through its real inputs. */
      solve: () => {
        if (!this.mini || !this.def) return false;
        if (this.phase === 'intro') {
          this.phase = 'play';
          this.introLayer.setVisible(false);
        }
        const step = (dt: number) => {
          this.mini?.update(dt);
          this.stage.update(dt);
        };
        this.def.testDriver.solve(this.mini, this.stage, step);
        return true;
      },
    };
  }
}
