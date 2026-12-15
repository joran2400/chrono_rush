import Phaser from 'phaser';
import { defaultBalance } from '../core/config';
import {
  GameSession,
  type ContinueKind,
  type RoundInfo,
  type RunStats,
  type SessionEvent,
} from '../core/GameSession';
import { formatTime, getLang, t, tVariant } from '../core/i18n';
import { randomSeed } from '../core/rng';
import { MiniGameRegistry } from '../minigames/registry';
import { services } from '../services';
import { lifecycle } from '../services/lifecycle';
import { PRODUCTS } from '../services/MonetizationService';
import { computeLayout, createRoot, type Layout } from '../ui/layout';
import { MiniGameHost } from '../ui/MiniGameHost';
import { fx } from '../services/fx';
import { CATEGORY_COLORS, COLORS, css, levelColor, textResolution } from '../ui/theme';
import { mix } from '../minigames/sdk/palette';
import {
  ambientShapes,
  backdrop,
  Button,
  confetti,
  drawSkipIcon,
  glow,
  label,
  PillButton,
} from '../ui/widgets';
import { characterById, levelOf, perksFor, type CharacterDef } from '../core/characters';
import { CharacterView } from '../ui/CharacterView';
import type { GameResult } from '../core/stats';

type Phase = 'intro' | 'play' | 'transition' | 'timeUp' | 'over';

const HUD_H = 200;
/** Instruction banner between the HUD and the mini-game area. */
const BANNER_H = 66;
const BOTTOM_H = 140;
/** Ink color drawn on bright pills. */
const INK = 0x1a1c35;

/**
 * Full-screen announcements played before a round's intro card (the chrono is
 * frozen meanwhile, so their length is pure presentation, not balance).
 */
type Announcement =
  | { kind: 'levelUp'; duration: number; level: number }
  | { kind: 'boss'; duration: number; level: number; tier: number }
  | { kind: 'victory'; duration: number; gain: number };

const LEVEL_UP_DURATION = 1.6;
const BOSS_DURATION = 2.4;
const VICTORY_DURATION = 1.6;
/** An announcement can be dismissed by a tap after this delay (seconds). */
const ANNOUNCE_GUARD = 0.4;

/**
 * The run. Owns a GameSession (pure logic) and displays it; hosts the current
 * mini-game on a Stage rendered by StageRenderer. The chrono runs during
 * intros and transitions too (not during level / boss announcements).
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
  private tierPill!: Phaser.GameObjects.Graphics;
  private tierKey = '';
  private speedText!: Phaser.GameObjects.Text;
  private timeBar!: Phaser.GameObjects.Graphics;
  private levelGroup!: Phaser.GameObjects.Container;
  private levelPill!: Phaser.GameObjects.Graphics;
  private levelText!: Phaser.GameObjects.Text;
  private levelGauge!: Phaser.GameObjects.Graphics;
  private levelRight = 0;
  private hudLevel = 0;
  private skipButton!: PillButton;
  private skipInfo!: Phaser.GameObjects.Text;
  private skipPips!: Phaser.GameObjects.Container;
  private skipShown = -1;
  private skipFreeShown = false;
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

  private announceQueue: Announcement[] = [];
  private announceLayer: Phaser.GameObjects.Container | null = null;
  private announceLeft = 0;
  private announceElapsed = 0;
  /** Tier of the last boss announced (a skip inside a boss does not replay it). */
  private bossAnnounced = -1;
  /** Gain of a boss just cleared, celebrated before the next round. */
  private victoryGain: number | null = null;
  /** Mini-game results of this run, for the lifetime statistics. */
  private runGames: GameResult[] = [];
  private skipsTaken = 0;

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
    this.announceQueue = [];
    this.announceLayer = null;
    this.bossAnnounced = -1;
    this.victoryGain = null;
    this.runGames = [];
    this.skipsTaken = 0;
    this.hudLevel = 0;
    this.skipShown = -1;
    this.tierKey = '';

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
      characterById(services.profile.current.selected),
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
    this.hero = new CharacterView(this, 92, safeTop + 88, this.heroDef, 50);
    this.root.add(this.hero);

    this.chronoText = label(this, vw / 2, safeTop + 68, '60', 100, COLORS.white);
    this.chronoText.setShadow(0, 4, 'rgba(0,0,0,0.35)', 0, false, true);
    this.lifeBar = this.add.graphics();
    this.speedText = label(this, vw / 2 + 104, safeTop + 34, '', 24, COLORS.orange);
    this.speedText.setOrigin(0, 0.5);
    this.root.add([this.lifeBar, this.chronoText, this.speedText]);

    // Bottom row of the HUD: difficulty level (left), tier (right).
    const rowY = safeTop + 162;
    this.levelPill = this.add.graphics();
    this.levelGauge = this.add.graphics();
    this.levelText = label(this, 0, 0, '', 21, INK);
    this.levelGroup = this.add.container(196, rowY, [
      this.levelPill,
      this.levelGauge,
      this.levelText,
    ]);
    this.tierPill = this.add.graphics();
    this.tierText = label(this, 0, rowY, '', 21, COLORS.cyan);
    this.root.add([this.levelGroup, this.tierPill, this.tierText]);

    const pause = new Button(this, vw - 64, safeTop + 60, 84, 84, 'II', () => this.openPause(), {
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

    // Skip: pill button + remaining-skips pips.
    const bottom = vh - safeBottom;
    this.skipButton = new PillButton(
      this,
      vw / 2,
      bottom - 86,
      430,
      90,
      t('game.skip'),
      () => this.trySkip(),
      { color: COLORS.orange, icon: drawSkipIcon, fontSize: 36 },
    );
    this.skipPips = this.add.container(0, bottom - 25);
    this.skipInfo = label(this, vw / 2, bottom - 26, '', 24, COLORS.dim);
    this.skipInfo.setOrigin(0, 0.5);
    this.root.add([this.skipButton, this.skipPips, this.skipInfo]);
  }

  /** HUD difficulty badge "NIV. 3" + 10-segment gauge colored green -> purple. */
  private setHudLevel(level: number, animate: boolean): void {
    const levels = defaultBalance.difficulty.levels;
    const prev = this.hudLevel;
    this.hudLevel = level;
    const color = levelColor(level, levels);
    const ph = 34;
    this.levelText.setText(t('game.level', { n: level }));
    const pw = Math.max(86, this.levelText.width + 26);
    this.levelText.setPosition(pw / 2, -1);
    const p = this.levelPill;
    p.clear();
    p.fillStyle(0x000000, 0.3);
    p.fillRoundedRect(0, -ph / 2 + 3, pw, ph, ph / 2);
    p.fillStyle(color, 1);
    p.fillRoundedRect(0, -ph / 2, pw, ph, ph / 2);
    p.fillStyle(0xffffff, 0.28);
    p.fillRoundedRect(8, -ph / 2 + 4, pw - 16, 9, 4.5);

    const g = this.levelGauge;
    g.clear();
    const sw = 15;
    const gap = 4;
    const sh = 20;
    const gx = pw + 10;
    for (let i = 1; i <= levels; i++) {
      const x = gx + (i - 1) * (sw + gap);
      const h = sh - 6 + Math.round((6 * (i - 1)) / Math.max(1, levels - 1));
      if (i <= level) {
        g.fillStyle(levelColor(i, levels), 1);
        g.fillRoundedRect(x, sh / 2 - h, sw, h, 4);
        g.fillStyle(0xffffff, i === level ? 0.45 : 0.22);
        g.fillRoundedRect(x + 3, sh / 2 - h + 2, sw - 6, 4, 2);
      } else {
        g.fillStyle(0x000000, 0.35);
        g.fillRoundedRect(x, sh / 2 - h, sw, h, 4);
      }
    }
    g.setY(-1);
    this.levelRight = this.levelGroup.x + gx + levels * (sw + gap) - gap;
    this.tierKey = '';

    if (animate && level > prev) {
      this.tweens.add({
        targets: this.levelGroup,
        scale: 1.18,
        duration: 140,
        yoyo: true,
        ease: 'Quad.easeOut',
      });
      // Sparkle on the newly lit segment.
      const sx = this.levelGroup.x + gx + (level - 1) * (sw + gap) + sw / 2;
      const s = glow(this, sx, this.levelGroup.y, 46, color, 0.9);
      this.root.add(s);
      this.tweens.add({
        targets: s,
        alpha: 0,
        scale: s.scale * 1.8,
        duration: 650,
        ease: 'Quad.easeOut',
        onComplete: () => s.destroy(),
      });
    }
  }

  /** Tier pill on the right of the HUD, shrunk to never overflow. */
  private drawTier(round: RoundInfo | undefined): void {
    const boss = !!round?.isBoss;
    const text = t('game.stage', { n: this.session.tier + 1 });
    const key = `${text}|${boss}|${this.levelRight}`;
    if (key === this.tierKey) return;
    this.tierKey = key;
    const { vw, safeTop } = this.layout;
    const color = boss ? COLORS.magenta : COLORS.cyan;
    const right = vw - 22;
    const maxW = Math.max(80, right - (this.levelRight + 14));
    const ph = 34;
    this.tierText.setText(text).setColor(css(boss ? INK : color));
    const scale = Math.min(1, (maxW - 26) / Math.max(1, this.tierText.width));
    this.tierText.setScale(scale);
    const pw = Math.min(maxW, this.tierText.width * scale + 26);
    const y = safeTop + 162;
    this.tierText.setPosition(right - pw / 2, y - 1);
    const g = this.tierPill;
    g.clear();
    g.fillStyle(0x000000, 0.3);
    g.fillRoundedRect(right - pw, y - ph / 2 + 3, pw, ph, ph / 2);
    g.fillStyle(boss ? color : mix(color, COLORS.panel, 0.8), 1);
    g.fillRoundedRect(right - pw, y - ph / 2, pw, ph, ph / 2);
    g.lineStyle(2, color, boss ? 0 : 0.8);
    g.strokeRoundedRect(right - pw, y - ph / 2, pw, ph, ph / 2);
  }

  /** Skip button state + the remaining-skips pips and count. */
  private updateSkip(): void {
    const skip = this.session.skipStatus();
    const canNow =
      skip.allowed && (this.phase === 'play' || this.phase === 'intro') && !this.announceLayer;
    const b = this.skipButton;
    b.setEnabled(canNow);
    if (skip.remaining <= 0) b.setChip('');
    else if (skip.free) b.setChip(t('game.skipFree'), mix(COLORS.green, INK, 0.35));
    else b.setChip(t('game.skipCost', { cost: skip.cost }), INK);

    const n = skip.remaining;
    if (n === this.skipShown && skip.free === this.skipFreeShown) return;
    const used = this.skipShown > n && skip.free === this.skipFreeShown;
    const first = this.skipShown < 0;
    this.skipShown = n;
    this.skipFreeShown = skip.free;

    const total = skip.free ? n : Math.max(this.session.cfg.skip.maxPerRun, n);
    const accent = skip.free ? COLORS.green : COLORS.orange;
    const r = 9;
    const step = 26;
    const pipsW = total > 0 ? (total - 1) * step + r * 2 : 0;
    this.skipInfo.setText(
      n <= 0 ? t('game.noSkips') : n === 1 ? t('game.skipsLeftOne') : t('game.skipsLeft', { n }),
    );
    this.skipInfo.setColor(css(n <= 0 ? mix(COLORS.red, COLORS.dim, 0.4) : COLORS.dim));
    const gap = pipsW > 0 ? 14 : 0;
    const w = pipsW + gap + this.skipInfo.width;
    const x0 = this.layout.vw / 2 - w / 2;
    this.skipInfo.setX(x0 + pipsW + gap);

    this.skipPips.removeAll(true);
    for (let i = 0; i < total; i++) {
      const g = this.add.graphics();
      const on = i < n;
      if (on) {
        g.fillStyle(mix(accent, 0x000000, 0.35), 1);
        g.fillCircle(0, 2, r);
        g.fillStyle(accent, 1);
        g.fillCircle(0, 0, r);
        g.fillStyle(0xffffff, 0.45);
        g.fillCircle(-3, -3, r * 0.35);
      } else {
        g.lineStyle(3, COLORS.dim, 0.45);
        g.strokeCircle(0, 0, r - 1.5);
      }
      g.setPosition(x0 + r + i * step, 0);
      this.skipPips.add(g);
      if (used && i === n) {
        // The pip just spent bursts, then shrinks into an empty ring.
        const burst = this.add.graphics();
        burst.fillStyle(accent, 1);
        burst.fillCircle(0, 0, r);
        burst.setPosition(g.x, 0);
        this.skipPips.add(burst);
        this.tweens.add({
          targets: burst,
          scale: 2.6,
          alpha: 0,
          duration: 420,
          ease: 'Quad.easeOut',
          onComplete: () => burst.destroy(),
        });
        g.setScale(0.2);
        this.tweens.add({ targets: g, scale: 1, duration: 320, delay: 120, ease: 'Back.easeOut' });
      } else if (!first && !used && on) {
        g.setScale(0.3);
        this.tweens.add({ targets: g, scale: 1, duration: 300, ease: 'Back.easeOut' });
      }
    }
    if (!first) {
      this.skipInfo.setScale(1.35);
      this.tweens.add({ targets: this.skipInfo, scale: 1, duration: 360, ease: 'Back.easeOut' });
    }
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

  /** Instruction banner at the top of the play area (boss: "BOSS · NIV. 7" tag). */
  private drawBanner(text: string, round: RoundInfo): void {
    const { vw, safeTop } = this.layout;
    const boss = round.isBoss;
    const color = boss ? COLORS.magenta : this.bannerColor;
    const y = safeTop + HUD_H - 4;
    const bh = BANNER_H - 8;
    const g = this.banner;
    g.clear();
    g.fillStyle(0x000000, 0.25);
    g.fillRoundedRect(20, y + 4, vw - 40, bh, 26);
    g.fillStyle(mix(color, COLORS.panel, 0.78), 1);
    g.fillRoundedRect(20, y, vw - 40, bh, 26);
    g.lineStyle(3, color, 0.9);
    g.strokeRoundedRect(20, y, vw - 40, bh, 26);
    this.bannerTag.setText(boss ? t('game.bossTag', { n: round.playLevel }) : '');
    let textX = vw / 2;
    let tagW = 0;
    if (boss) {
      tagW = this.bannerTag.width + 30;
      const tx = 30;
      const th = bh - 18;
      g.fillStyle(COLORS.magenta, 1);
      g.fillRoundedRect(tx, y + 9, tagW, th, th / 2);
      g.fillStyle(0xffffff, 0.25);
      g.fillRoundedRect(tx + 8, y + 12, tagW - 16, th * 0.36, th * 0.18);
      this.bannerTag.setPosition(tx + tagW / 2, y + bh / 2);
      textX = (tx + tagW + vw - 30) / 2;
    }
    this.bannerText.setText(text).setScale(1).setX(textX);
    this.bannerText.setY(y + bh / 2);
    const maxW = vw - 80 - (boss ? tagW + 20 : 0);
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
    const ly = safeTop + 120;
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

    this.drawTier(this.session.round);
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

    this.updateSkip();
  }

  /** Floating text next to the chrono ("+4s", "−6s"); `dy` shifts it down. */
  private floatText(text: string, color: number, size: number, dy = 0): void {
    const { vw, safeTop } = this.layout;
    const f = label(this, Math.min(vw - 120, vw / 2 + 170), safeTop + 86 + dy, text, size, color);
    f.setShadow(0, 3, 'rgba(0,0,0,0.5)', 4, false, true);
    this.root.add(f);
    this.tweens.add({
      targets: f,
      y: f.y - 70,
      alpha: 0,
      duration: 900,
      ease: 'Quad.easeOut',
      onComplete: () => f.destroy(),
    });
  }

  private floatDelta(delta: number): void {
    if (Math.abs(delta) < 0.05) return;
    const txt = (delta > 0 ? '+' : '−') + Math.abs(delta).toFixed(delta % 1 === 0 ? 0 : 1) + 's';
    this.floatText(txt, delta > 0 ? COLORS.green : COLORS.red, 56);
    this.tweens.add({ targets: this.chronoText, scale: 1.18, duration: 90, yoyo: true });
    if (delta < 0) this.cameras.main.shake(160, 0.006);
  }

  // --- Round flow ----------------------------------------------------------

  private onSessionEvent(e: SessionEvent): void {
    switch (e.type) {
      case 'round':
        this.clearAnnounce();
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
      case 'time': {
        this.floatDelta(e.delta);
        const cur = this.session.round;
        if (e.reason === 'success') {
          if (cur?.isBoss) this.victoryGain = e.delta;
          if (cur?.long && e.delta > 0) {
            // Long mini-games pay a little extra: say it, subtly.
            const bonus = this.session.cfg.gain.longBonus * this.session.perks.gainMultiplier;
            this.time.delayedCall(160, () =>
              this.floatText(
                t('game.longBonus', { s: Math.round(bonus * 10) / 10 }),
                COLORS.cyan,
                24,
                44,
              ),
            );
          }
          this.flashArea(COLORS.green, 0.18);
          this.hero.cheer();
        }
        if (e.reason === 'skip') this.skipsTaken++;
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
      }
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
      success: (perfect) => {
        this.track(round, true, perfect);
        this.session.reportSuccess(perfect);
      },
      fail: () => {
        this.track(round, false, false);
        this.session.reportFail();
      },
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
    this.introSub.setText(
      retry
        ? t('game.again')
        : round.isBoss
          ? `★ ${t('game.bossTag', { n: round.playLevel })} ★`
          : '',
    );
    this.drawIntroCard(this.bannerColor, first);
    this.drawBanner(def.instruction[lang], round);

    // Announcements (boss cleared, level up, new boss) before the intro card.
    const queue: Announcement[] = [];
    if (this.victoryGain !== null) {
      queue.push({ kind: 'victory', duration: VICTORY_DURATION, gain: this.victoryGain });
      this.victoryGain = null;
    }
    if (this.hudLevel === 0) this.setHudLevel(round.level, false);
    else if (round.level > this.hudLevel)
      queue.push({ kind: 'levelUp', duration: LEVEL_UP_DURATION, level: round.level });
    if (round.isBoss && round.tier !== this.bossAnnounced) {
      this.bossAnnounced = round.tier;
      queue.push({
        kind: 'boss',
        duration: BOSS_DURATION,
        level: round.playLevel,
        tier: round.tier,
      });
    } else if (round.isBoss && !retry) {
      services.audio.play('boss');
      services.haptics.impact('medium');
      this.cameras.main.flash(200, 255, 60, 172);
    }

    this.introLayer.setVisible(true).setAlpha(1);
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
    if (queue.length > 0) {
      this.introLayer.setAlpha(0);
      this.announceQueue = queue;
      this.nextAnnounce();
    } else this.popIntroTitle();
  }

  private popIntroTitle(): void {
    this.introTitle.setScale(0.6);
    this.tweens.add({ targets: this.introTitle, scale: 1, duration: 220, ease: 'Back.easeOut' });
  }

  // --- Announcements ------------------------------------------------------------

  /** Plays the next queued announcement, or reveals the intro card. */
  private nextAnnounce(): void {
    this.destroyAnnounceLayer();
    const a = this.announceQueue.shift();
    if (!a) {
      if (!this.overlay) this.session.resume();
      this.tweens.add({ targets: this.introLayer, alpha: 1, duration: 140 });
      this.popIntroTitle();
      return;
    }
    this.session.pause();
    this.announceLeft = a.duration;
    this.announceElapsed = 0;
    const cy = (this.areaTop + this.areaBottom) / 2;
    const layer = this.add.container(0, cy);
    this.root.add(layer);
    this.announceLayer = layer;
    if (a.kind === 'levelUp') this.buildLevelUp(layer, a.level);
    else if (a.kind === 'boss') this.buildBoss(layer, a.level, a.tier);
    else this.buildVictory(layer, a.gain);
    // Fade out at the end.
    this.tweens.add({
      targets: layer,
      alpha: 0,
      delay: Math.max(0, a.duration * 1000 - 220),
      duration: 200,
    });
  }

  private destroyAnnounceLayer(): void {
    const layer = this.announceLayer;
    if (!layer) return;
    this.tweens.killTweensOf(layer);
    this.tweens.killTweensOf(layer.list);
    layer.destroy();
    this.announceLayer = null;
  }

  /** Drops every pending announcement (new round, time up, debug solve). */
  private clearAnnounce(): void {
    this.announceQueue = [];
    if (!this.announceLayer) return;
    this.destroyAnnounceLayer();
    if (!this.overlay) this.session.resume();
  }

  /** Dark veil over the play area, behind an announcement. */
  private veil(layer: Phaser.GameObjects.Container, color: number, alpha: number): void {
    const cy = layer.y;
    const g = this.add.graphics();
    g.fillStyle(color, alpha);
    g.fillRect(0, this.areaTop - cy, this.layout.vw, this.areaBottom - this.areaTop);
    layer.add(g);
    g.setAlpha(0);
    this.tweens.add({ targets: g, alpha: 1, duration: 160 });
  }

  /** "Ça chauffe ! NIVEAU 4" band (the catchphrase varies), colored by the new level. */
  private buildLevelUp(layer: Phaser.GameObjects.Container, level: number): void {
    const { vw } = this.layout;
    const levels = this.session.cfg.difficulty.levels;
    const color = levelColor(level, levels);
    this.veil(layer, COLORS.bg, 0.7);
    layer.add(glow(this, vw / 2, 0, 330, color, 0.45));

    const band = this.add.graphics();
    const bh = 300;
    band.fillStyle(mix(color, COLORS.bg, 0.72), 0.96);
    band.fillRect(0, -bh / 2, vw, bh);
    band.fillStyle(color, 1);
    band.fillRect(0, -bh / 2, vw, 7);
    band.fillRect(0, bh / 2 - 7, vw, 7);
    layer.add(band);
    band.setScale(1, 0);
    this.tweens.add({ targets: band, scaleY: 1, duration: 220, ease: 'Back.easeOut' });

    const title = label(
      this,
      vw / 2,
      -86,
      tVariant('game.levelUp', Math.random()),
      46,
      COLORS.white,
    );
    title.setShadow(0, 3, 'rgba(0,0,0,0.5)', 4, false, true);
    const big = label(this, vw / 2, 6, t('game.levelUpSub', { n: level }), 104, color);
    big.setStroke(css(INK), 12).setShadow(0, 6, 'rgba(0,0,0,0.5)', 6, true, true);
    big.setScale(Math.min(1, (vw - 60) / Math.max(1, big.width)));
    const bigScale = big.scale;
    layer.add([title, big]);
    title.setX(vw / 2 - 260).setAlpha(0);
    this.tweens.add({ targets: title, x: vw / 2, alpha: 1, duration: 260, ease: 'Cubic.easeOut' });
    big.setScale(bigScale * 0.2).setAlpha(0);
    this.tweens.add({
      targets: big,
      scale: bigScale,
      alpha: 1,
      delay: 120,
      duration: 340,
      ease: 'Back.easeOut',
    });
    this.tweens.add({
      targets: big,
      angle: { from: -3, to: 3 },
      delay: 460,
      duration: 260,
      yoyo: true,
      repeat: 2,
      ease: 'Sine.easeInOut',
    });

    // 10-segment gauge, the new segment lights up.
    const sw = 40;
    const gap = 8;
    const gw = levels * sw + (levels - 1) * gap;
    const gx = vw / 2 - gw / 2;
    const gy = 96;
    const gauge = this.add.graphics();
    for (let i = 1; i <= levels; i++) {
      const x = gx + (i - 1) * (sw + gap);
      gauge.fillStyle(i < level ? levelColor(i, levels) : 0x000000, i < level ? 1 : 0.4);
      gauge.fillRoundedRect(x, gy, sw, 22, 8);
    }
    const seg = this.add.graphics();
    seg.fillStyle(color, 1);
    seg.fillRoundedRect(-sw / 2, -11, sw, 22, 8);
    seg.fillStyle(0xffffff, 0.5);
    seg.fillRoundedRect(-sw / 2 + 4, -8, sw - 8, 6, 3);
    seg.setPosition(gx + (level - 1) * (sw + gap) + sw / 2, gy + 11).setScale(0);
    layer.add([gauge, seg]);
    this.tweens.add({
      targets: seg,
      scale: 1,
      delay: 380,
      duration: 360,
      ease: 'Back.easeOut',
      onStart: () => {
        this.setHudLevel(level, true);
        services.audio.play('pop');
      },
    });

    services.audio.play('continue');
    services.haptics.impact('medium');
    const rgb = Phaser.Display.Color.IntegerToRGB(color);
    this.cameras.main.flash(180, rgb.r, rgb.g, rgb.b);
  }

  /** Big dramatic BOSS banner: hazard stripes, slam, shake, then the boss level. */
  private buildBoss(layer: Phaser.GameObjects.Container, level: number, tier: number): void {
    const { vw } = this.layout;
    this.veil(layer, 0x14040e, 0.85);
    layer.add(glow(this, vw / 2, 0, 420, COLORS.magenta, 0.55));
    layer.add(glow(this, vw / 2, 0, 240, COLORS.red, 0.4));

    const bh = 400;
    const band = this.add.graphics();
    band.fillStyle(0x2a0820, 0.97);
    band.fillRect(0, -bh / 2, vw, bh);
    band.fillStyle(COLORS.magenta, 0.14);
    band.fillRect(0, -bh / 2 + 40, vw, bh - 80);
    layer.add(band);
    band.setScale(1, 0);
    this.tweens.add({ targets: band, scaleY: 1, duration: 200, ease: 'Cubic.easeOut' });

    // Scrolling hazard stripes along both edges.
    for (const side of [-1, 1]) {
      const stripes = this.add.graphics();
      const sh = 30;
      const y = side < 0 ? -bh / 2 : bh / 2 - sh;
      stripes.fillStyle(COLORS.red, 1);
      stripes.fillRect(-120, y, vw + 240, sh);
      stripes.fillStyle(INK, 1);
      for (let x = -120; x < vw + 120; x += 60) {
        stripes.fillPoints(
          [
            new Phaser.Geom.Point(x, y + sh),
            new Phaser.Geom.Point(x + 30, y),
            new Phaser.Geom.Point(x + 60, y),
            new Phaser.Geom.Point(x + 30, y + sh),
          ],
          true,
        );
      }
      layer.add(stripes);
      this.tweens.add({
        targets: stripes,
        x: side * 60,
        duration: 600,
        repeat: -1,
      });
    }

    const tierTxt = label(this, vw / 2, -142, t('game.stage', { n: tier + 1 }), 28, COLORS.yellow);
    tierTxt.setAlpha(0);
    const big = label(this, vw / 2, -50, t('game.boss'), 176, COLORS.white);
    big.setStroke(css(COLORS.magenta), 14).setShadow(0, 8, 'rgba(0,0,0,0.6)', 8, true, true);
    // "NIVEAU 7 !" pill colored by the boss level, then "3 niveaux au-dessus !".
    const levels = this.session.cfg.difficulty.levels;
    const lc = levelColor(Math.min(level, levels), levels);
    const sub = this.add.container(vw / 2, 64);
    const subTxt = label(this, 0, -2, t('game.bossSub', { n: level }), 50, INK);
    const pw = subTxt.width + 64;
    const pill = this.add.graphics();
    pill.fillStyle(0x000000, 0.4);
    pill.fillRoundedRect(-pw / 2, -32 + 6, pw, 64, 32);
    pill.fillStyle(lc, 1);
    pill.fillRoundedRect(-pw / 2, -32, pw, 64, 32);
    pill.fillStyle(0xffffff, 0.3);
    pill.fillRoundedRect(-pw / 2 + 12, -27, pw - 24, 20, 10);
    sub.add([pill, subTxt]);
    const subScale = Math.min(1, (vw - 80) / pw);
    sub.setAlpha(0);
    const above = label(
      this,
      vw / 2,
      124,
      tVariant('game.bossLine', Math.random()),
      30,
      COLORS.yellow,
    );
    above.setShadow(0, 3, 'rgba(0,0,0,0.5)', 4, false, true).setAlpha(0);
    layer.add([tierTxt, big, sub, above]);
    this.tweens.add({ targets: above, alpha: 1, delay: 820, duration: 240 });

    big.setScale(2.6).setAlpha(0);
    this.tweens.add({
      targets: big,
      scale: 1,
      alpha: 1,
      delay: 120,
      duration: 280,
      ease: 'Cubic.easeIn',
      onComplete: () => {
        this.cameras.main.shake(380, 0.014);
        services.haptics.impact('heavy');
        this.tweens.add({
          targets: big,
          scale: 1.06,
          duration: 380,
          yoyo: true,
          repeat: -1,
          ease: 'Sine.easeInOut',
        });
      },
    });
    this.tweens.add({ targets: tierTxt, alpha: 1, delay: 420, duration: 200 });
    sub.setScale(subScale * 0.6);
    this.tweens.add({
      targets: sub,
      alpha: 1,
      scale: subScale,
      delay: 520,
      duration: 280,
      ease: 'Back.easeOut',
    });

    services.audio.play('boss');
    this.time.delayedCall(400, () => services.audio.play('boss'));
    services.haptics.warning();
    this.cameras.main.flash(320, 255, 40, 120);
  }

  /** "BOSS VAINCU ! +25 s" celebration. */
  private buildVictory(layer: Phaser.GameObjects.Container, gain: number): void {
    const { vw, vh } = this.layout;
    this.veil(layer, COLORS.bg, 0.65);
    layer.add(glow(this, vw / 2, 0, 360, COLORS.yellow, 0.4));
    const band = this.add.graphics();
    const bh = 280;
    band.fillStyle(mix(COLORS.yellow, COLORS.bg, 0.78), 0.96);
    band.fillRect(0, -bh / 2, vw, bh);
    band.fillStyle(COLORS.yellow, 1);
    band.fillRect(0, -bh / 2, vw, 7);
    band.fillRect(0, bh / 2 - 7, vw, 7);
    layer.add(band);
    band.setScale(1, 0);
    this.tweens.add({ targets: band, scaleY: 1, duration: 220, ease: 'Back.easeOut' });

    const title = label(
      this,
      vw / 2,
      -44,
      tVariant('game.bossCleared', Math.random()),
      78,
      COLORS.yellow,
    );
    title.setStroke(css(INK), 10).setShadow(0, 5, 'rgba(0,0,0,0.5)', 6, true, true);
    title.setScale(Math.min(1, (vw - 60) / Math.max(1, title.width)));
    const ts = title.scale;
    const secs = Math.round(gain * 10) / 10;
    const g = label(this, vw / 2, 62, `+${secs}s`, 84, COLORS.green);
    g.setStroke(css(INK), 10);
    layer.add([title, g]);
    title.setScale(ts * 0.3);
    this.tweens.add({ targets: title, scale: ts, duration: 320, ease: 'Back.easeOut' });
    g.setScale(0).setAlpha(0);
    this.tweens.add({
      targets: g,
      scale: 1,
      alpha: 1,
      delay: 220,
      duration: 300,
      ease: 'Back.easeOut',
    });
    confetti(this, this.root, vw, vh);
    services.audio.play('continue');
    services.haptics.impact('heavy');
    this.hero.cheer();
  }

  /** Remembers a mini-game result (only while the run really counts it). */
  private track(round: RoundInfo, won: boolean, perfect: boolean): void {
    if (this.session.phase !== 'playing') return;
    this.runGames.push({
      id: round.gameId,
      category: round.category,
      won,
      perfect: won && perfect,
      boss: round.isBoss,
    });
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
        if (this.announceLayer) {
          this.announceLeft -= dt;
          this.announceElapsed += dt;
          if (this.announceLeft <= 0) this.nextAnnounce();
          break;
        }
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
    const inArea = p.y / this.layout.s > this.areaTop;
    if (kind === 'down' && this.phase === 'intro' && !this.overlay && inArea) {
      // Tap to dismiss an announcement, then to start the intro right away.
      if (this.announceLayer) {
        if (this.announceElapsed > ANNOUNCE_GUARD)
          this.announceLeft = Math.min(this.announceLeft, 0.05);
      } else if (this.introElapsed > 0.45) this.phaseLeft = Math.min(this.phaseLeft, 0.05);
    }
    this.host.inputEnabled = this.phase === 'play' && !this.overlay;
    this.host.pointer(kind, p.x / this.layout.s, p.y / this.layout.s);
  }

  private trySkip(): void {
    if (this.phase !== 'play' && this.phase !== 'intro') return;
    if (this.announceLayer) return;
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
    ambientShapes(this, c, vw, vh);

    // Card: hero peeking over the top, title, a short line, the run so far.
    const pw = Math.min(600, vw - 60);
    const ph = 760;
    const cy = vh * 0.5;
    const top = cy - ph / 2;
    const card = this.add.graphics();
    card.fillStyle(0x000000, 0.35);
    card.fillRoundedRect(vw / 2 - pw / 2, top + 12, pw, ph, 44);
    card.fillStyle(COLORS.panel, 1);
    card.fillRoundedRect(vw / 2 - pw / 2, top, pw, ph, 44);
    card.fillStyle(0xffffff, 0.04);
    card.fillRoundedRect(vw / 2 - pw / 2 + 10, top + 10, pw - 20, 150, 36);
    card.lineStyle(3, this.bannerColor, 0.6);
    card.strokeRoundedRect(vw / 2 - pw / 2, top, pw, ph, 44);
    c.add(glow(this, vw / 2, top + 20, 200, this.bannerColor, 0.3));
    c.add(card);
    const hero = new CharacterView(this, vw / 2, top - 10, this.heroDef, 62);
    hero.setMood('idle');
    c.add(hero);
    this.tweens.add({
      targets: hero,
      y: top - 22,
      duration: 1100,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });

    const title = label(this, vw / 2, top + 116, t('game.paused'), 84, COLORS.white);
    title.setShadow(0, 5, 'rgba(0,0,0,0.4)', 0, false, true);
    c.add(title);
    c.add(
      label(
        this,
        vw / 2,
        top + 176,
        tVariant('game.pauseLine', Math.random()),
        28,
        COLORS.dim,
        false,
      ),
    );

    // Run so far: stage + time left, in two chips.
    const chipY = top + 262;
    const chip = (x: number, value: string, caption: string, color: number) => {
      const w = pw / 2 - 50;
      const g = this.add.graphics();
      g.fillStyle(0x000000, 0.3);
      g.fillRoundedRect(x - w / 2, chipY - 52, w, 104, 26);
      c.add(g);
      c.add(label(this, x, chipY - 12, value, 44, color));
      c.add(label(this, x, chipY + 30, caption, 20, COLORS.dim, false));
    };
    chip(
      vw / 2 - pw / 4 + 8,
      String(this.session.tier + 1),
      t('game.stage', { n: '' }).trim(),
      COLORS.yellow,
    );
    chip(
      vw / 2 + pw / 4 - 8,
      `${Math.ceil(this.session.chrono.remaining)} s`,
      t('game.pauseTime'),
      COLORS.cyan,
    );

    const resume = new Button(
      this,
      vw / 2,
      top + 420,
      pw - 80,
      124,
      t('game.resume'),
      () => this.resumeFromPause(),
      { stroke: COLORS.green, fontSize: 50 },
    );
    c.add(resume);
    this.tweens.add({
      targets: resume,
      scale: 1.03,
      duration: 700,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });

    // Sound / music toggles side by side.
    const toggleY = top + 560;
    const tw = (pw - 100) / 2;
    const toggle = (x: number, key: 'sound' | 'music', caption: string) => {
      const on = () => services.settings.get()[key];
      const b = new Button(
        this,
        x,
        toggleY,
        tw,
        86,
        '',
        () => {
          void services.settings.update({ [key]: !on() }).then(() => {
            paint();
            services.audio.play('tap');
          });
        },
        { fontSize: 28 },
      );
      const paint = () => {
        b.setLabel(`${caption}  ${on() ? 'ON' : 'OFF'}`);
        b.setAlpha(on() ? 1 : 0.6);
      };
      paint();
      c.add(b);
    };
    toggle(vw / 2 - tw / 2 - 10, 'sound', t('game.pauseSound'));
    toggle(vw / 2 + tw / 2 + 10, 'music', t('game.pauseMusic'));

    c.add(
      new Button(
        this,
        vw / 2,
        top + 672,
        pw - 160,
        82,
        t('game.quit'),
        () => {
          this.closeOverlay();
          this.session.resume();
          this.session.end();
        },
        { stroke: COLORS.red, fontSize: 30 },
      ),
    );
    c.add(label(this, vw / 2, top + ph + 34, t('game.quitHint'), 22, COLORS.dim, false));

    c.setAlpha(0);
    this.tweens.add({ targets: c, alpha: 1, duration: 160 });
  }

  private resumeFromPause(): void {
    this.closeOverlay();
    // An announcement keeps the chrono frozen until it ends.
    if (!this.announceLayer) this.session.resume();
    services.audio.startMusic();
  }

  private openTimeUp(): void {
    this.clearAnnounce();
    this.introLayer.setVisible(false);
    const { vw, vh, safeTop, safeBottom } = this.layout;
    const cfg = this.session.cfg;
    const can = this.session.canContinue();
    const c = this.makeOverlay();
    // The ad button sits at 47 % of the height (the e2e smoke test taps there).
    const adY = vh * 0.47;
    const cardW = Math.min(620, vw - 60);
    const cardH = 214;
    const cardTop = adY - 100 - cardH;
    const titleY = can ? Math.max(safeTop + 80, cardTop - 170) : vh * 0.3;
    c.add(glow(this, vw / 2, titleY, 320, COLORS.red, 0.25));
    const title = label(this, vw / 2, titleY, t('timeup.title'), 80, COLORS.red);
    title.setScale(Math.min(1, (vw - 60) / Math.max(1, title.width)));
    c.add(title);
    c.add(
      label(this, vw / 2, titleY + 80, formatTime(this.session.chrono.survived), 56, COLORS.white),
    );
    let busy = false;
    const status = label(this, vw / 2, vh * 0.4, '', 26, COLORS.orange, false);
    /** Runs a monetization flow; continues the run only if it succeeded. */
    const attempt = async (kind: ContinueKind) => {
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

    let endY = vh * 0.5;
    if (can) {
      c.add(this.offerCard(cardW, cardH, cardTop, () => void attempt('purchase')));

      // "— or —" divider.
      const orY = adY - 74;
      const or = label(this, vw / 2, orY, t('timeup.or'), 24, COLORS.dim, false);
      const line = this.add.graphics();
      line.lineStyle(2, COLORS.dim, 0.35);
      line.lineBetween(vw / 2 - 150, orY, vw / 2 - or.width / 2 - 16, orY);
      line.lineBetween(vw / 2 + or.width / 2 + 16, orY, vw / 2 + 150, orY);
      c.add([line, or]);

      c.add(
        new Button(
          this,
          vw / 2,
          adY,
          Math.min(540, vw - 100),
          96,
          t('timeup.ad', { s: cfg.continue.adSeconds }),
          () => void attempt('ad'),
          { stroke: COLORS.green, fontSize: 32 },
        ),
      );
      c.add(
        label(
          this,
          vw / 2,
          adY + 90,
          t('timeup.left', { n: this.session.continuesLeft }),
          24,
          COLORS.dim,
          false,
        ),
      );
      status.setY(adY + 130);
      endY = adY + 220;
    }
    c.add(status);
    c.add(
      new Button(
        this,
        vw / 2,
        endY,
        420,
        86,
        t('timeup.end'),
        () => {
          this.closeOverlay();
          this.session.end();
        },
        { stroke: COLORS.red, fontSize: 30 },
      ),
    );
    // The hero waits for the decision, worried (only if there is room).
    const room = vh - safeBottom - (endY + 60);
    if (room > 230) {
      const size = Math.min(80, room / 3.2);
      const hero = new CharacterView(this, vw / 2, endY + 60 + room * 0.45, this.heroDef, size);
      hero.setMood('sad');
      c.add(hero);
    }
  }

  /** Highlighted "+45 s for 0,99 €" card of the time-up screen. */
  private offerCard(
    w: number,
    h: number,
    top: number,
    buy: () => void,
  ): Phaser.GameObjects.Container {
    const { vw } = this.layout;
    const cfg = this.session.cfg;
    const card = this.add.container(vw / 2, top + h / 2);
    const halo = glow(this, 0, 0, w * 0.62, COLORS.yellow, 0.22);
    this.tweens.add({
      targets: halo,
      alpha: 0.4,
      duration: 900,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
    const g = this.add.graphics();
    g.fillStyle(0x000000, 0.35);
    g.fillRoundedRect(-w / 2, -h / 2 + 10, w, h, 36);
    g.fillStyle(COLORS.panel, 1);
    g.fillRoundedRect(-w / 2, -h / 2, w, h, 36);
    g.fillStyle(COLORS.yellow, 0.1);
    g.fillRoundedRect(-w / 2, -h / 2, w, h, 36);
    g.fillStyle(0xffffff, 0.05);
    g.fillRoundedRect(-w / 2 + 14, -h / 2 + 12, w - 28, h * 0.36, 26);
    g.lineStyle(4, COLORS.yellow, 1);
    g.strokeRoundedRect(-w / 2, -h / 2, w, h, 36);
    g.setInteractive(
      new Phaser.Geom.Rectangle(-w / 2, -h / 2, w, h),
      Phaser.Geom.Rectangle.Contains,
    );
    g.on('pointerdown', buy);

    // Ribbon tag on the top edge.
    const tag = label(this, 0, -h / 2, t('timeup.offerTag'), 22, INK);
    const tw = tag.width + 40;
    const rg = this.add.graphics();
    rg.fillStyle(mix(COLORS.yellow, 0x000000, 0.3), 1);
    rg.fillRoundedRect(-tw / 2, -h / 2 - 19 + 4, tw, 38, 19);
    rg.fillStyle(COLORS.yellow, 1);
    rg.fillRoundedRect(-tw / 2, -h / 2 - 19, tw, 38, 19);

    // Left: "+45 s" + caption. Right: the price button.
    const colX = -w / 2 + (w - 250) / 2 + 4;
    const secs = label(
      this,
      colX,
      -18,
      t('timeup.offerSeconds', { s: cfg.continue.purchaseSeconds }),
      100,
      COLORS.yellow,
    );
    secs.setStroke(css(INK), 8).setShadow(0, 5, 'rgba(0,0,0,0.45)', 4, true, true);
    const colW = w - 270;
    secs.setScale(Math.min(1, colW / Math.max(1, secs.width)));
    const capt = label(this, colX, 60, t('timeup.offerText'), 27, COLORS.white);
    capt.setScale(Math.min(1, colW / Math.max(1, capt.width)));
    const price = new Button(this, w / 2 - 125, 6, 206, 104, t('timeup.priceFallback'), buy, {
      stroke: COLORS.yellow,
      fontSize: 40,
      radius: 30,
    });
    this.tweens.add({
      targets: price,
      scale: 1.06,
      duration: 650,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
    void services.monetization.getProduct(PRODUCTS.continue).then((p) => {
      if (p?.price && price.active) {
        price.setLabel(p.price);
        price.label.setScale(Math.min(1, 180 / Math.max(1, price.label.width)));
      }
    });
    card.add([halo, g, rg, tag, secs, capt, price]);
    card.setScale(0.85).setAlpha(0);
    this.tweens.add({ targets: card, scale: 1, alpha: 1, duration: 320, ease: 'Back.easeOut' });
    return card;
  }

  private finish(stats: RunStats): void {
    this.destroyGame();
    void services.profile.rememberGames(this.session.playedGames);
    void services.stats.recordRun({
      tier: stats.tier,
      survived: stats.survived,
      hero: this.heroDef.id,
      games: this.runGames,
      skips: this.skipsTaken,
      continues: stats.continuesUsed,
      revives: stats.revivesUsed,
    });
    this.time.delayedCall(250, () =>
      this.scene.start('GameOver', { stats, hero: this.heroDef.id }),
    );
  }

  // --- Debug hooks (dev builds only), used by Playwright -----------------------

  private exposeDebug(): void {
    const w = window as unknown as Record<string, unknown>;
    w.__session = this.session;
    w.__chrono = {
      scene: this,
      phase: () => this.phase,
      currentGame: () => this.host.def?.id,
      stats: () => this.session.stats,
      remaining: () => this.session.chrono.remaining,
      /** Solves the current mini-game through its real inputs. */
      solve: () => {
        if (this.phase === 'intro') {
          this.clearAnnounce();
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
  return text.replace(/ ([!?:;])/g, ' $1');
}
