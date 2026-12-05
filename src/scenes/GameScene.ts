import Phaser from 'phaser';
import { defaultBalance } from '../core/config';
import { GameSession, type RoundInfo, type RunStats, type SessionEvent } from '../core/GameSession';
import { formatTime, getLang, t } from '../core/i18n';
import { randomSeed } from '../core/rng';
import { MiniGameRegistry } from '../minigames/registry';
import { services } from '../services';
import { lifecycle } from '../services/lifecycle';
import { PRODUCTS } from '../services/MonetizationService';
import { computeLayout, createRoot, type Layout } from '../ui/layout';
import { MiniGameHost } from '../ui/MiniGameHost';
import { fx } from '../services/fx';
import { CATEGORY_COLORS, COLORS, css, textResolution } from '../ui/theme';
import { mix } from '../minigames/sdk/palette';
import { backdrop, Button, label } from '../ui/widgets';
import { characterById, levelOf, perksFor, type CharacterDef } from '../core/characters';
import { CharacterView } from '../ui/CharacterView';
import type { MiniGameDefinition } from '../minigames/sdk/types';

type Phase = 'intro' | 'play' | 'transition' | 'timeUp' | 'over';

const HUD_H = 190;
/** Instruction banner between the HUD and the mini-game area. */
const BANNER_H = 66;
const BOTTOM_H = 140;

/**
 * The run. Owns a GameSession (pure logic) and displays it; hosts the current
 * mini-game on a Stage rendered by StageRenderer. The chrono runs during
 * intros and transitions too.
 */
export class GameScene extends Phaser.Scene {
  session!: GameSession;
  private layout!: Layout;
  private root!: Phaser.GameObjects.Container;
  private host!: MiniGameHost;
  private phase: Phase = 'intro';
  private phaseLeft = 0;
  private pending: RoundInfo | null = null;

  private chronoText!: Phaser.GameObjects.Text;
  private tierText!: Phaser.GameObjects.Text;
  private speedText!: Phaser.GameObjects.Text;
  private timeBar!: Phaser.GameObjects.Graphics;
  private skipButton!: Button;
  private skipInfo!: Phaser.GameObjects.Text;
  private introLayer!: Phaser.GameObjects.Container;
  private introTitle!: Phaser.GameObjects.Text;
  private introSub!: Phaser.GameObjects.Text;
  private introHelp!: Phaser.GameObjects.Text;
  private introName!: Phaser.GameObjects.Text;
  private introBadge!: Phaser.GameObjects.Text;
  private introCard!: Phaser.GameObjects.Graphics;
  private introBar!: Phaser.GameObjects.Graphics;
  private introTotal = 1;
  private introElapsed = 0;
  private banner!: Phaser.GameObjects.Graphics;
  private bannerText!: Phaser.GameObjects.Text;
  private bannerTag!: Phaser.GameObjects.Text;
  private bannerColor: number = COLORS.cyan;
  private known = new Set<string>();
  private overlay: Phaser.GameObjects.Container | null = null;
  private dangerGlow!: Phaser.GameObjects.Graphics;
  private areaTop = HUD_H;
  private flash!: Phaser.GameObjects.Graphics;
  private lastTickSecond = -1;
  private areaBottom = 0;
  private hero!: CharacterView;
  private heroDef!: CharacterDef;
  private lifeBar!: Phaser.GameObjects.Graphics;

  constructor() {
    super('Game');
  }

  create(): void {
    this.layout = computeLayout(this);
    const { vw, vh, safeTop, safeBottom } = this.layout;
    this.root = createRoot(this, this.layout);
    backdrop(this, this.root, vw, vh);
    this.phase = 'intro';
    this.overlay = null;

    this.areaTop = safeTop + HUD_H + BANNER_H;
    this.areaBottom = vh - safeBottom - BOTTOM_H;

    // Mini-game area.
    this.host = new MiniGameHost(
      this,
      this.root,
      this.areaTop,
      vw,
      this.areaBottom - this.areaTop,
      textResolution(this.layout.s),
      fx,
    );
    // Full-area flash for success / failure feedback.
    this.flash = this.add.graphics();
    this.flash.fillStyle(0xffffff, 1);
    this.flash.fillRect(0, this.areaTop, vw, this.areaBottom - this.areaTop);
    this.flash.setAlpha(0);
    this.root.add(this.flash);
    this.lastTickSecond = -1;

    const profile = services.profile.current;
    this.heroDef = characterById(profile.selected);
    this.known = new Set(profile.knownGames);
    this.buildHud();
    this.buildIntro();

    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => this.forwardPointer('down', p));
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => this.forwardPointer('move', p));
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => this.forwardPointer('up', p));

    this.session = new GameSession(
      defaultBalance,
      MiniGameRegistry.selectorEntries(),
      randomSeed(),
      perksFor(this.heroDef, levelOf(profile, this.heroDef.id)),
      profile.recentGames,
    );
    const off = this.session.on((e) => this.onSessionEvent(e));
    // Auto-pause when the app goes to background; back button = pause.
    const offPause = lifecycle.onPause(() => this.openPause());
    const offBack = lifecycle.onBack(() =>
      this.overlay && this.session.paused ? this.resumeFromPause() : this.openPause(),
    );
    services.analytics.track('run_start', { seed: this.session.seed, hero: this.heroDef.id });
    this.events.once('shutdown', () => {
      off();
      offPause();
      offBack();
      services.audio.stopMusic();
      this.host.destroy();
    });
    services.audio.startMusic();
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
    const hb = safeTop + HUD_H - 18;
    hud.fillStyle(0x000000, 0.25);
    hud.fillRoundedRect(-40, -40, vw + 80, hb + 46, 40);
    hud.fillStyle(COLORS.panel, 0.92);
    hud.fillRoundedRect(-40, -40, vw + 80, hb + 40, 40);
    hud.fillStyle(0xffffff, 0.04);
    hud.fillRoundedRect(20, safeTop + 10, vw - 40, 60, 30);
    this.root.add(hud);

    // The hero: the chrono is its life.
    this.hero = new CharacterView(this, 92, safeTop + 92, this.heroDef, 50);
    this.root.add(this.hero);

    this.chronoText = label(this, vw / 2, safeTop + 72, '60', 100, COLORS.white);
    this.chronoText.setShadow(0, 4, 'rgba(0,0,0,0.35)', 0, false, true);
    this.lifeBar = this.add.graphics();
    this.tierText = label(this, vw - 26, safeTop + 140, '', 22, COLORS.cyan);
    this.tierText.setOrigin(1, 0.5);
    this.speedText = label(this, vw / 2, safeTop + 160, '', 22, COLORS.orange);
    this.root.add([this.lifeBar, this.chronoText, this.tierText, this.speedText]);

    const pause = new Button(this, vw - 64, safeTop + 64, 84, 84, 'II', () => this.openPause(), {
      fontSize: 34,
      stroke: COLORS.panelLight,
    });
    this.root.add(pause);

    // Instruction banner (always visible while playing).
    this.banner = this.add.graphics();
    this.bannerText = label(this, vw / 2, safeTop + HUD_H + BANNER_H / 2 - 4, '', 32, COLORS.white);
    this.bannerText.setShadow(0, 2, 'rgba(0,0,0,0.45)', 4, false, true);
    this.bannerTag = label(this, 0, safeTop + HUD_H + BANNER_H / 2 - 4, '', 20, COLORS.bg);
    this.root.add([this.banner, this.bannerText, this.bannerTag]);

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
    bg.fillStyle(COLORS.bg, 0.78);
    bg.fillRect(0, 0, vw, h);
    this.introCard = this.add.graphics();
    this.introBar = this.add.graphics();
    const top = introTop(h);
    this.introBadge = label(this, vw / 2, top + 1, '', 24, COLORS.bg);
    this.introName = label(this, vw / 2, top + 58, '', 28, COLORS.dim);
    this.introTitle = label(this, vw / 2, top + 158, '', 54, COLORS.yellow);
    this.introTitle
      .setWordWrapWidth(vw - 140)
      .setAlign('center')
      .setLineSpacing(-4);
    this.introHelp = label(this, vw / 2, top + 290, '', 29, COLORS.white, false);
    this.introHelp
      .setWordWrapWidth(vw - 160)
      .setAlign('center')
      .setLineSpacing(6);
    this.introSub = label(this, vw / 2, top + 372, '', 32, COLORS.magenta);
    this.introLayer = this.add.container(0, this.areaTop, [
      bg,
      this.introCard,
      this.introBar,
      this.introBadge,
      this.introName,
      this.introTitle,
      this.introHelp,
      this.introSub,
    ]);
    this.root.add(this.introLayer);
  }

  /** Card behind the intro texts, colored by the game category. */
  private drawIntroCard(color: number, first: boolean): void {
    const { vw } = this.layout;
    const h = this.areaBottom - this.areaTop;
    const top = introTop(h);
    const ch = INTRO_H;
    const g = this.introCard;
    g.clear();
    g.fillStyle(0x000000, 0.3);
    g.fillRoundedRect(36, top + 10, vw - 72, ch, 40);
    g.fillStyle(COLORS.panel, 0.97);
    g.fillRoundedRect(36, top, vw - 72, ch, 40);
    g.fillStyle(color, 0.12);
    g.fillRoundedRect(36, top, vw - 72, ch, 40);
    g.lineStyle(4, color, 0.8);
    g.strokeRoundedRect(36, top, vw - 72, ch, 40);
    g.fillStyle(0xffffff, 0.05);
    g.fillRoundedRect(52, top + 12, vw - 104, 70, 30);
    // pill badge
    const bw = Math.max(170, this.introBadge.width + 48);
    g.fillStyle(first ? COLORS.yellow : color, 1);
    g.fillRoundedRect(vw / 2 - bw / 2, top - 22, bw, 46, 23);
  }

  private drawIntroBar(): void {
    const { vw } = this.layout;
    const h = this.areaBottom - this.areaTop;
    const y = introTop(h) + INTRO_H - 34;
    const w = vw - 200;
    const k = Math.max(0, Math.min(1, this.introElapsed / this.introTotal));
    const g = this.introBar;
    g.clear();
    g.fillStyle(0x000000, 0.35);
    g.fillRoundedRect(100, y, w, 10, 5);
    g.fillStyle(this.bannerColor, 1);
    if (k > 0.02) g.fillRoundedRect(100, y, w * k, 10, 5);
  }

  /** Instruction banner at the top of the play area. */
  private drawBanner(def: MiniGameDefinition, boss: boolean): void {
    const { vw, safeTop } = this.layout;
    const lang = getLang();
    const color = boss ? COLORS.magenta : this.bannerColor;
    const y = safeTop + HUD_H - 4;
    const g = this.banner;
    g.clear();
    g.fillStyle(0x000000, 0.25);
    g.fillRoundedRect(20, y + 4, vw - 40, BANNER_H - 8, 26);
    g.fillStyle(mix(color, COLORS.panel, 0.78), 1);
    g.fillRoundedRect(20, y, vw - 40, BANNER_H - 8, 26);
    g.lineStyle(3, color, 0.9);
    g.strokeRoundedRect(20, y, vw - 40, BANNER_H - 8, 26);
    this.bannerTag.setText(boss ? t('game.boss') : '');
    let textX = vw / 2;
    if (boss) {
      const tw = this.bannerTag.width + 28;
      g.fillStyle(COLORS.magenta, 1);
      g.fillRoundedRect(32, y + 10, tw, BANNER_H - 28, 19);
      this.bannerTag.setPosition(32 + tw / 2, y + (BANNER_H - 8) / 2);
      textX = vw / 2 + tw / 2;
    }
    this.bannerText.setText(def.instruction[lang]).setX(textX);
    this.bannerText.setY(y + (BANNER_H - 8) / 2);
    const maxW = vw - 80 - (boss ? this.bannerTag.width + 40 : 0);
    this.bannerText.setScale(Math.min(1, maxW / Math.max(1, this.bannerText.width)));
  }

  private updateHud(): void {
    const c = this.session.chrono;
    const rem = c.remaining;
    const low = rem < 10;
    this.chronoText.setText(low ? rem.toFixed(1) : String(Math.ceil(rem)));
    const pulse = low ? 1 + 0.08 * Math.abs(Math.sin(this.time.now / (rem < 5 ? 90 : 160))) : 1;
    this.chronoText.setScale(pulse);
    this.chronoText.setColor(css(rem < 5 ? COLORS.red : low ? COLORS.orange : COLORS.white));

    // Life bar (the hero's remaining time) + hero mood.
    const { safeTop } = this.layout;
    const lx = 190;
    const lw = this.layout.vw - 190 - 130;
    const ly = safeTop + 128;
    const life = Math.max(0, Math.min(1, rem / this.session.cfg.startTime));
    const lifeColor = rem < 5 ? COLORS.red : low ? COLORS.orange : COLORS.green;
    this.lifeBar.clear();
    this.lifeBar.fillStyle(0x000000, 0.35);
    this.lifeBar.fillRoundedRect(lx, ly, lw, 18, 9);
    if (life > 0.01) {
      this.lifeBar.fillStyle(lifeColor, 1);
      this.lifeBar.fillRoundedRect(lx, ly, Math.max(18, lw * life), 18, 9);
      this.lifeBar.fillStyle(0xffffff, 0.25);
      this.lifeBar.fillRoundedRect(lx + 4, ly + 3, Math.max(10, lw * life - 8), 5, 2.5);
    }
    if (this.hero.mood === 'idle' || this.hero.mood === 'scared')
      this.hero.setMood(low && this.phase !== 'over' ? 'scared' : 'idle');

    const round = this.session.round;
    this.tierText.setText(t('game.tier', { n: this.session.tier + 1 }));
    this.tierText.setColor(css(round?.isBoss ? COLORS.magenta : COLORS.cyan));
    const speed = this.session.speed;
    this.speedText.setText(speed > 1.01 ? t('game.speed', { n: speed.toFixed(2) }) : '');

    // Mini-game timer bar.
    const { vw } = this.layout;
    const game = this.host.game;
    const ratio = game && this.phase !== 'intro' ? game.timeLeftRatio : 1;
    const y = this.areaTop - 14;
    const bx = 50;
    const bw = vw - 100;
    this.timeBar.clear();
    this.timeBar.fillStyle(0x000000, 0.45);
    this.timeBar.fillRoundedRect(bx, y - 4, bw, 8, 4);
    this.timeBar.fillStyle(ratio < 0.25 ? COLORS.red : this.bannerColor, 1);
    if (ratio > 0.01) this.timeBar.fillRoundedRect(bx, y - 4, Math.max(8, bw * ratio), 8, 4);
    if (this.phase === 'intro') this.drawIntroBar();

    // Red vignette pulsing when the chrono is low.
    this.dangerGlow.clear();
    if (low && this.phase !== 'over') {
      const a = (1 - rem / 10) * (0.25 + 0.2 * Math.abs(Math.sin(this.time.now / 200)));
      this.dangerGlow.lineStyle(48, COLORS.red, a);
      this.dangerGlow.strokeRoundedRect(0, 0, vw, this.layout.vh, 40);
    }

    const skip = this.session.skipStatus();
    const canNow = skip.allowed && (this.phase === 'play' || this.phase === 'intro');
    this.skipButton.setLabel(skip.free ? t('game.skipFree') : t('game.skip', { cost: skip.cost }));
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
      case 'perk':
        this.perkBanner(
          e.perk === 'revive' ? t('game.revive', { n: e.seconds }) : t('game.shield'),
          e.perk === 'revive' ? COLORS.yellow : COLORS.cyan,
        );
        this.hero.cheer();
        services.haptics.impact('heavy');
        if (e.perk === 'shield') this.flashArea(COLORS.cyan, 0.2);
        break;
      case 'time':
        this.floatDelta(e.delta);
        if (e.reason === 'success') {
          this.flashArea(COLORS.green, 0.18);
          this.hero.cheer();
        }
        if (e.reason === 'fail') {
          this.flashArea(COLORS.red, 0.25);
          this.hero.hurt();
        }
        if (e.reason === 'skip') {
          services.audio.play('skip');
          services.haptics.impact('medium');
        }
        if (e.reason === 'continue') {
          services.audio.play('continue');
          services.audio.startMusic();
        }
        break;
      case 'timeUp':
        this.phase = 'timeUp';
        services.audio.stopMusic();
        services.audio.play('timeUp');
        services.haptics.warning();
        this.openTimeUp();
        break;
      case 'over':
        this.phase = 'over';
        this.finish(e.stats);
        break;
    }
  }

  private beginRound(round: RoundInfo): void {
    this.pending = null;
    const def = MiniGameRegistry.get(round.gameId);
    this.host.start(def, round.difficulty, round.seed, {
      success: (perfect) => this.session.reportSuccess(perfect),
      fail: () => this.session.reportFail(),
    });

    const lang = getLang();
    const retry = round.attempt > 1;
    const first = !this.known.has(def.id);
    this.known.add(def.id);
    this.bannerColor = CATEGORY_COLORS[def.category] ?? COLORS.cyan;
    this.introTitle.setText(keepPunct(def.instruction[lang]));
    this.introName.setText(def.name[lang].toUpperCase());
    this.introHelp.setText(def.help[lang]);
    this.introBadge.setText(first ? t('game.new') : t(`cat.${def.category}`).toUpperCase());
    this.introSub.setText(retry ? t('game.again') : round.isBoss ? `★ ${t('game.boss')} ★` : '');
    this.drawIntroCard(this.bannerColor, first);
    this.drawBanner(def, round.isBoss);
    if (round.isBoss && !retry) {
      services.audio.play('boss');
      services.haptics.impact('medium');
      this.cameras.main.flash(250, 255, 60, 172);
    }
    this.introLayer.setVisible(true).setAlpha(1);
    this.introTitle.setScale(0.6);
    this.tweens.add({ targets: this.introTitle, scale: 1, duration: 220, ease: 'Back.easeOut' });
    this.phase = 'intro';
    const cfg = this.session.cfg;
    this.phaseLeft = retry
      ? cfg.retryIntroDuration
      : first
        ? cfg.introFirstDuration
        : cfg.introDuration;
    this.introTotal = this.phaseLeft;
    this.introElapsed = 0;
    this.drawIntroBar();
  }

  private destroyGame(): void {
    this.host.stop();
  }

  override update(_time: number, deltaMs: number): void {
    const dt = Math.min(deltaMs / 1000, 0.1);
    if (this.overlay && this.session.paused) {
      this.host.render(dt);
      return;
    }
    this.session.tick(dt);

    switch (this.phase) {
      case 'intro':
        this.phaseLeft -= dt;
        this.introElapsed += dt;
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
        this.host.tick(dt, true);
        break;
      case 'transition':
        this.host.tick(dt, false);
        this.phaseLeft -= dt;
        if (this.phaseLeft <= 0 && this.pending) this.beginRound(this.pending);
        break;
      default:
        break;
    }
    this.host.render(dt);
    this.updateHud();
    this.updateTension();
  }

  /** Music tempo + last-seconds ticking follow the danger level. */
  private updateTension(): void {
    if (this.phase === 'timeUp' || this.phase === 'over' || this.session.paused) return;
    const rem = this.session.chrono.remaining;
    const low = Math.max(0, Math.min(1, (15 - rem) / 12));
    const late = Math.min(1, (this.session.speed - 1) * 2);
    const progress = Math.min(1, this.session.tier / 120) * 0.5;
    services.audio.setTension(Math.max(low, late, progress));
    const sec = Math.ceil(rem);
    if (rem < 5 && sec !== this.lastTickSecond) {
      this.lastTickSecond = sec;
      services.audio.play('tick');
      services.haptics.impact('light');
    }
  }

  /** Big centered banner for character powers (revive, shield). */
  private perkBanner(text: string, color: number): void {
    const { vw } = this.layout;
    const y = (this.areaTop + this.areaBottom) / 2;
    const txt = label(this, vw / 2, y, text, 64, color);
    txt.setShadow(0, 5, 'rgba(0,0,0,0.6)', 8, false, true);
    txt.setScale(0.4);
    this.root.add(txt);
    this.tweens.add({ targets: txt, scale: 1, duration: 260, ease: 'Back.easeOut' });
    this.tweens.add({
      targets: txt,
      alpha: 0,
      y: y - 80,
      delay: 900,
      duration: 400,
      onComplete: () => txt.destroy(),
    });
  }

  private flashArea(color: number, alpha: number): void {
    this.flash.clear();
    this.flash.fillStyle(color, 1);
    this.flash.fillRect(0, this.areaTop, this.layout.vw, this.areaBottom - this.areaTop);
    this.flash.setAlpha(alpha);
    this.tweens.add({ targets: this.flash, alpha: 0, duration: 260, ease: 'Quad.easeOut' });
  }

  private forwardPointer(kind: 'down' | 'move' | 'up', p: Phaser.Input.Pointer): void {
    // Tap the intro card to start right away (after a short guard).
    if (
      kind === 'down' &&
      this.phase === 'intro' &&
      !this.overlay &&
      this.introElapsed > 0.45 &&
      p.y / this.layout.s > this.areaTop
    )
      this.phaseLeft = Math.min(this.phaseLeft, 0.05);
    this.host.inputEnabled = this.phase === 'play' && !this.overlay;
    this.host.pointer(kind, p.x / this.layout.s, p.y / this.layout.s);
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
    bg.fillStyle(0x0a0c1c, 1);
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
    services.audio.stopMusic();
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
    services.audio.startMusic();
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
    void services.profile.rememberGames(this.session.playedGames);
    this.time.delayedCall(250, () =>
      this.scene.start('GameOver', { stats, hero: this.heroDef.id }),
    );
  }

  // --- Debug hooks (dev builds only), used by Playwright -----------------------

  private exposeDebug(): void {
    const w = window as unknown as Record<string, unknown>;
    w.__chrono = {
      scene: this,
      phase: () => this.phase,
      currentGame: () => this.host.def?.id,
      stats: () => this.session.stats,
      remaining: () => this.session.chrono.remaining,
      /** Solves the current mini-game through its real inputs. */
      solve: () => {
        if (this.phase === 'intro') {
          this.phase = 'play';
          this.introLayer.setVisible(false);
        }
        return this.host.autoSolve();
      },
    };
  }
}

const INTRO_H = 450;
/** Top of the intro card inside the play area. */
function introTop(h: number): number {
  return Math.max(40, h * 0.42 - INTRO_H / 2);
}

/** Non-breaking space before ! ? : so the punctuation never wraps alone. */
function keepPunct(text: string): string {
  return text.replace(/ ([!?:;])/g, ' $1');
}
