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
import type { SavedRun } from '../services/RunSaveService';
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
import {
  characterById,
  levelOf,
  perksFor,
  SANDBOX_UNLOCK_LEVEL,
  type CharacterDef,
} from '../core/characters';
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

  create(data?: { resume?: SavedRun }): void {
    const saved = data?.resume ?? null;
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
    this.heroDef = characterById(saved?.hero ?? profile.selected);
    this.known = new Set(profile.knownGames);
    this.buildHud();
    this.buildIntro();

    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => this.forwardPointer('down', p));
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => this.forwardPointer('move', p));
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => this.forwardPointer('up', p));

    const restored = saved
      ? GameSession.restore(defaultBalance, MiniGameRegistry.selectorEntries(), saved.session)
      : null;
    if (saved && !restored) void services.runSave.clear();
    if (restored && saved) {
      this.runGames = [...saved.games];
      this.skipsTaken = saved.skips;
    }
    this.session =
      restored ??
      new GameSession(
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
    if (!restored) {
      services.analytics.track('run_start', { seed: this.session.seed, hero: this.heroDef.id });
    }
    this.events.once('shutdown', () => {
      off();
      offPause();
      offBack();
      services.audio.stopMusic();
      this.host.destroy();
    });
    if (restored) {
      // Back where the player left: same round (replayed), paused.
      this.beginRound(this.session.round);
      this.time.delayedCall(50, () => this.openPause());
    } else {
      services.audio.startMusic();
      const first = this.session.start();
      this.beginRound(first);
      this.saveRun();
    }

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
        // Deferred: the session finishes its bookkeeping first.
        this.time.delayedCall(0, () => this.saveRun());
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
        void services.runSave.clear();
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
        if (round.playLevel >= SANDBOX_UNLOCK_LEVEL)
          void services.profile.unlockSandbox(round.gameId);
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

  /**
   * Level up: a flat cartoon sticker (ink outline, hard shadow) drops in,
   * the level number flips from the old one to the new one, the hero cheers
   * on its corner and the 10 level pips fill up.
   */
  private buildLevelUp(layer: Phaser.GameObjects.Container, level: number): void {
    const { vw } = this.layout;
    const levels = this.session.cfg.difficulty.levels;
    const color = levelColor(level, levels);
    this.veil(layer, COLORS.bg, 0.78);

    const card = this.add.container(vw / 2, 0);
    const w = Math.min(520, vw - 100);
    const h = 400;
    const g = this.add.graphics();
    stickerRect(g, -w / 2, -h / 2, w, h, 48, color);
    // Halftone dots in the top corner: a printed, hand-made touch.
    g.fillStyle(0xffffff, 0.22);
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c <= r; c++) {
        g.fillCircle(w / 2 - 44 - c * 26, -h / 2 + 40 + (r - c) * 26, 7 - r * 1.2);
      }
    }
    card.add(g);
    const word = label(this, 0, -h / 2 + 64, t('game.levelWord'), 44, INK);
    card.add(word);

    // Number disc: the old level flips into the new one.
    const disc = this.add.graphics();
    disc.fillStyle(INK, 1);
    disc.fillCircle(0, 14 + 8, 112);
    disc.fillCircle(0, 14, 112);
    disc.fillStyle(0xffffff, 1);
    disc.fillCircle(0, 14, 102);
    card.add(disc);
    const oldN = label(this, 0, 14, String(Math.max(1, level - 1)), 140, INK);
    const newN = label(this, 0, 14, String(level), 140, INK).setScale(1, 0);
    card.add([oldN, newN]);
    this.tweens.add({
      targets: oldN,
      scaleY: 0,
      delay: 520,
      duration: 120,
      ease: 'Quad.easeIn',
      onComplete: () => {
        this.tweens.add({ targets: newN, scaleY: 1, duration: 200, ease: 'Back.easeOut' });
        services.audio.play('pop');
        this.setHudLevel(level, true);
      },
    });

    // Level pips under the disc.
    const pip = 26;
    const gap = 10;
    const gw = levels * pip + (levels - 1) * gap;
    const pips = this.add.graphics();
    const drawPips = (lit: number) => {
      pips.clear();
      for (let i = 1; i <= levels; i++) {
        const x = -gw / 2 + (i - 1) * (pip + gap) + pip / 2;
        pips.fillStyle(INK, 1);
        pips.fillCircle(x, h / 2 - 34, pip / 2 + 3);
        pips.fillStyle(i <= lit ? 0xffffff : mix(color, INK, 0.45), 1);
        pips.fillCircle(x, h / 2 - 34, pip / 2 - 1);
      }
    };
    drawPips(level - 1);
    this.time.delayedCall(700, () => pips.active && drawPips(level));
    card.add(pips);

    // The hero cheers on the sticker's corner.
    const hero = new CharacterView(this, -w / 2 + 40, -h / 2 + 6, this.heroDef, 46);
    hero.setMood('happy');
    card.add(hero);

    layer.add(card);
    card.setY(-700).setAngle(-12);
    this.tweens.add({ targets: card, y: 0, duration: 420, ease: 'Back.easeOut' });
    this.tweens.add({ targets: card, angle: -3, duration: 520, ease: 'Back.easeOut' });
    this.time.delayedCall(420, () => {
      if (!hero.active) return;
      hero.cheer();
      services.haptics.impact('medium');
    });

    // A few flat stars popping around.
    const spots = [
      [-w / 2 - 10, h / 2 - 20, 26, COLORS.yellow],
      [w / 2 + 6, -h / 2 + 120, 20, 0xffffff],
      [w / 2 - 20, h / 2 + 10, 30, color],
    ] as const;
    spots.forEach(([x, y, r, c], i) => {
      const st = this.add.graphics();
      drawStar(st, 0, 0, r, c);
      st.setPosition(vw / 2 + x, y).setScale(0);
      layer.add(st);
      this.tweens.add({
        targets: st,
        scale: 1,
        angle: 40,
        delay: 480 + i * 90,
        duration: 260,
        ease: 'Back.easeOut',
      });
    });
    services.audio.play('continue');
  }

  /**
   * BOSS: a comic panel slashes across the screen, a yellow burst slams
   * "BOSS" in, the hero looks worried on one side, the level tag on the other.
   */
  private buildBoss(layer: Phaser.GameObjects.Container, level: number, tier: number): void {
    const { vw } = this.layout;
    this.veil(layer, 0x0d0612, 0.93);

    // Slanted red panel (ink outline + hard shadow).
    const panel = this.add.graphics();
    const ph = 330;
    const slant = 70;
    const quad = (dy: number, grow: number) => [
      new Phaser.Geom.Point(-40, -ph / 2 + slant + dy - grow),
      new Phaser.Geom.Point(vw + 40, -ph / 2 + dy - grow),
      new Phaser.Geom.Point(vw + 40, ph / 2 - slant + dy + grow),
      new Phaser.Geom.Point(-40, ph / 2 + dy + grow),
    ];
    panel.fillStyle(0x000000, 0.45);
    panel.fillPoints(quad(18, 0), true);
    panel.fillStyle(INK, 1);
    panel.fillPoints(quad(0, 8), true);
    panel.fillStyle(COLORS.red, 1);
    panel.fillPoints(quad(0, 0), true);
    // Speed lines inside the panel.
    panel.fillStyle(0xffffff, 0.12);
    for (let i = 0; i < 6; i++) {
      const y = -ph / 2 + 70 + i * 42;
      panel.fillRect(-40, y - (i * slant) / 8, vw + 80, 6);
    }
    layer.add(panel);
    panel.setX(-vw - 80);
    this.tweens.add({ targets: panel, x: 0, duration: 260, ease: 'Cubic.easeOut' });

    // Burst + BOSS.
    const burst = this.add.graphics();
    drawBurst(burst, 0, 0, 230, 150, 14, COLORS.yellow);
    const word = label(this, 0, -4, t('game.boss'), 132, INK);
    const slam = this.add.container(vw / 2 + 40, -16, [burst, word]);
    slam.setAngle(-6);
    layer.add(slam);
    slam.setScale(2.4).setAlpha(0);
    this.tweens.add({
      targets: slam,
      scale: 1,
      alpha: 1,
      delay: 200,
      duration: 240,
      ease: 'Cubic.easeIn',
      onComplete: () => {
        this.cameras.main.shake(300, 0.012);
        services.haptics.impact('heavy');
        this.tweens.add({
          targets: burst,
          angle: 8,
          duration: 900,
          yoyo: true,
          repeat: -1,
          ease: 'Sine.easeInOut',
        });
      },
    });

    // The hero, worried, bottom left of the panel.
    const hero = new CharacterView(this, 110, 96, this.heroDef, 58);
    hero.setMood('scared');
    layer.add(hero);
    hero.setX(-120);
    this.tweens.add({ targets: hero, x: 110, delay: 300, duration: 300, ease: 'Back.easeOut' });

    // Level tag (ink label) + stage, bottom right.
    const levels = this.session.cfg.difficulty.levels;
    const lc = levelColor(Math.min(level, levels), levels);
    const tagTxt = label(this, 0, -2, t('game.levelUpSub', { n: level }), 40, COLORS.white);
    const tw = tagTxt.width + 50;
    const tag = this.add.graphics();
    tag.fillStyle(0x000000, 0.4);
    tag.fillRoundedRect(-tw / 2, -30 + 8, tw, 60, 14);
    tag.fillStyle(INK, 1);
    tag.fillRoundedRect(-tw / 2, -30, tw, 60, 14);
    tag.fillStyle(lc, 1);
    tag.fillRoundedRect(-tw / 2, 18, tw, 12, { tl: 0, tr: 0, bl: 14, br: 14 });
    const stage = label(this, 0, 56, t('game.stage', { n: tier + 1 }), 24, COLORS.white);
    const tagC = this.add.container(vw - 40 - tw / 2, 160, [tag, tagTxt, stage]);
    tagC.setAngle(4).setScale(0);
    layer.add(tagC);
    this.tweens.add({ targets: tagC, scale: 1, delay: 560, duration: 260, ease: 'Back.easeOut' });

    services.audio.play('boss');
    this.time.delayedCall(400, () => services.audio.play('boss'));
    services.haptics.warning();
  }

  /** "BOSS VAINCU ! +25 s" celebration. */
  private buildVictory(layer: Phaser.GameObjects.Container, gain: number): void {
    const { vw, vh } = this.layout;
    this.veil(layer, COLORS.bg, 0.72);
    const sw = Math.min(560, vw - 90);
    const band = this.add.graphics();
    stickerRect(band, -sw / 2, -130, sw, 260, 44, COLORS.yellow);
    const bandC = this.add.container(vw / 2, 0, [band]);
    layer.add(bandC);
    bandC.setScale(0.2);
    this.tweens.add({ targets: bandC, scale: 1, duration: 300, ease: 'Back.easeOut' });

    const title = label(this, vw / 2, -44, tVariant('game.bossCleared', Math.random()), 70, INK);
    title.setScale(Math.min(1, (sw - 60) / Math.max(1, title.width)));
    const ts = title.scale;
    const secs = Math.round(gain * 10) / 10;
    const g = label(this, vw / 2, 56, `+${secs}s`, 84, COLORS.white);
    g.setStroke(css(INK), 12);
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

  /** Saves the run in progress (pause, background, each new round). */
  private saveRun(): void {
    const snap = this.session.snapshot();
    if (!snap) return;
    void services.runSave.save({
      session: snap,
      hero: this.heroDef.id,
      games: [...this.runGames],
      skips: this.skipsTaken,
      at: Date.now(),
    });
  }

  openPause(): void {
    if (this.phase === 'timeUp' || this.phase === 'over' || this.overlay) return;
    this.session.pause();
    this.saveRun();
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

  /**
   * Time-up screen, flat cartoon style: a tilted title sticker, the time held,
   * the "+45 s" offer card, the rewarded-ad button, the continues left as
   * pips and a discreet way out.
   */
  private openTimeUp(): void {
    this.clearAnnounce();
    this.introLayer.setVisible(false);
    const { vw, vh, safeTop, safeBottom } = this.layout;
    const cfg = this.session.cfg;
    const can = this.session.canContinue();
    const c = this.makeOverlay();
    // The ad button sits at 47 % of the height (the e2e smoke test taps there).
    const adY = vh * 0.47;
    const cardW = Math.min(600, vw - 80);
    const cardH = 200;
    const cardTop = adY - 96 - cardH;
    const titleY = can ? Math.max(safeTop + 90, cardTop - 190) : vh * 0.3;

    // Title sticker + alarm clock.
    const title = label(this, 0, -4, t('timeup.title'), 58, COLORS.white);
    const tw = Math.min(vw - 120, title.width + 150);
    title.setScale(Math.min(1, (tw - 150) / Math.max(1, title.width)));
    const tg = this.add.graphics();
    stickerRect(tg, -tw / 2, -54, tw, 108, 30, COLORS.red);
    const clock = this.add.graphics();
    clock.fillStyle(INK, 1);
    clock.fillCircle(0, 0, 46);
    clock.fillStyle(0xffffff, 1);
    clock.fillCircle(0, 0, 37);
    clock.fillStyle(INK, 1);
    clock.fillRoundedRect(-3, -28, 6, 30, 3);
    clock.fillRoundedRect(-3, -3, 22, 6, 3);
    clock.fillCircle(0, 0, 6);
    clock.fillCircle(-30, -38, 12);
    clock.fillCircle(30, -38, 12);
    clock.setPosition(-tw / 2 + 50, -4);
    title.setX(32);
    const head = this.add.container(vw / 2, titleY, [tg, title, clock]).setAngle(-3);
    c.add(head);
    head.setScale(0.3);
    this.tweens.add({ targets: head, scale: 1, duration: 300, ease: 'Back.easeOut' });
    this.tweens.add({
      targets: clock,
      angle: { from: -12, to: 12 },
      duration: 70,
      yoyo: true,
      repeat: 5,
    });
    // Time held, in an ink chip.
    const held = label(this, 0, 0, formatTime(this.session.chrono.survived), 40, COLORS.white);
    const hw = held.width + 50;
    const hg = this.add.graphics();
    hg.fillStyle(INK, 0.9);
    hg.fillRoundedRect(-hw / 2, -30, hw, 60, 30);
    c.add(this.add.container(vw / 2, titleY + 104, [hg, held]));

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

      // Rewarded ad: green sticker button with a play icon.
      const bw = Math.min(520, vw - 120);
      const ring = this.add.graphics();
      ring.fillStyle(INK, 1);
      ring.fillRoundedRect(-bw / 2 - 8, -48 - 8, bw + 16, 96 + 16, 34);
      const ad = new Button(
        this,
        0,
        0,
        bw,
        96,
        '      ' + t('timeup.ad', { s: cfg.continue.adSeconds }),
        () => void attempt('ad'),
        { stroke: COLORS.green, fontSize: 32, radius: 28 },
      );
      const icon = this.add.graphics();
      icon.fillStyle(INK, 1);
      icon.fillCircle(0, 0, 24);
      icon.fillStyle(0xffffff, 1);
      icon.fillTriangle(-7, -12, -7, 12, 13, 0);
      icon.setPosition(-ad.label.width / 2 - 6, -4);
      ad.add(icon);
      c.add(this.add.container(vw / 2, adY, [ring, ad]));

      // Continues left: one pip each.
      const max = cfg.continue.maxPerRun;
      const left = this.session.continuesLeft;
      const pips = this.add.graphics();
      for (let i = 0; i < max; i++) {
        const x = vw / 2 + (i - (max - 1) / 2) * 34;
        pips.fillStyle(INK, 1);
        pips.fillCircle(x, adY + 92, 12);
        pips.fillStyle(i < left ? COLORS.green : COLORS.panelLight, 1);
        pips.fillCircle(x, adY + 92, 8);
      }
      c.add(pips);
      c.add(label(this, vw / 2, adY + 128, t('timeup.left', { n: left }), 22, COLORS.dim, false));
      status.setY(adY + 166);
      endY = adY + 240;
    }
    c.add(status);
    c.add(
      new Button(
        this,
        vw / 2,
        endY,
        360,
        76,
        t('timeup.end'),
        () => {
          this.closeOverlay();
          this.session.end();
        },
        { stroke: COLORS.panelLight, fontSize: 28 },
      ),
    );
    // The hero waits for the decision, worried (only if there is room).
    const room = vh - safeBottom - (endY + 50);
    if (room > 200) {
      const size = Math.min(76, room / 3.2);
      const hero = new CharacterView(this, vw / 2, endY + 50 + room * 0.45, this.heroDef, size);
      hero.setMood('sad');
      c.add(hero);
    }
  }

  /** "+45 s" offer: cream sticker card, ribbon tag, price button. */
  private offerCard(
    w: number,
    h: number,
    top: number,
    buy: () => void,
  ): Phaser.GameObjects.Container {
    const { vw } = this.layout;
    const cfg = this.session.cfg;
    const card = this.add.container(vw / 2, top + h / 2);
    const g = this.add.graphics();
    stickerRect(g, -w / 2, -h / 2, w, h, 36, 0xfff3d6);
    // Diagonal soft stripes on the left half.
    g.fillStyle(COLORS.yellow, 0.28);
    g.fillRoundedRect(-w / 2 + 16, -h / 2 + 16, w - 260, h - 32, 26);
    g.setInteractive(
      new Phaser.Geom.Rectangle(-w / 2, -h / 2, w, h),
      Phaser.Geom.Rectangle.Contains,
    );
    g.on('pointerdown', buy);

    // Tilted ribbon tag on the top-left corner.
    const tag = label(this, 0, 0, t('timeup.offerTag'), 22, INK);
    const tw = tag.width + 40;
    const rg = this.add.graphics();
    rg.fillStyle(INK, 1);
    rg.fillRoundedRect(-tw / 2 - 5, -22, tw + 10, 44, 12);
    rg.fillStyle(COLORS.yellow, 1);
    rg.fillRoundedRect(-tw / 2, -17, tw, 34, 9);
    const ribbon = this.add.container(-w / 2 + tw / 2 + 10, -h / 2 - 4, [rg, tag]).setAngle(-5);

    // Left: "+45 s" + caption. Right: the price button.
    const colW = w - 290;
    const colX = -w / 2 + 16 + colW / 2 + 8;
    const secs = label(
      this,
      colX,
      -14,
      t('timeup.offerSeconds', { s: cfg.continue.purchaseSeconds }),
      92,
      INK,
    );
    secs.setScale(Math.min(1, (colW - 20) / Math.max(1, secs.width)));
    const capt = label(this, colX, 58, t('timeup.offerText'), 24, mix(INK, COLORS.white, 0.25));
    capt.setScale(Math.min(1, (colW - 20) / Math.max(1, capt.width)));
    const pring = this.add.graphics();
    pring.fillStyle(INK, 1);
    pring.fillRoundedRect(w / 2 - 125 - 103 - 7, 6 - 52 - 7, 206 + 14, 104 + 14, 36);
    const price = new Button(this, w / 2 - 125, 6, 206, 104, t('timeup.priceFallback'), buy, {
      stroke: COLORS.orange,
      fontSize: 40,
      radius: 30,
    });
    void services.monetization.getProduct(PRODUCTS.continue).then((p) => {
      if (p?.price && price.active) {
        price.setLabel(p.price);
        price.label.setScale(Math.min(1, 180 / Math.max(1, price.label.width)));
      }
    });
    card.add([g, secs, capt, pring, price, ribbon]);
    card.setScale(0.85).setAlpha(0);
    this.tweens.add({ targets: card, scale: 1, alpha: 1, duration: 320, ease: 'Back.easeOut' });
    return card;
  }

  private finish(stats: RunStats): void {
    this.destroyGame();
    void services.runSave.clear();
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

/** Flat cartoon sticker: hard offset shadow, thick ink outline, color face, top shine. */
function stickerRect(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  color: number,
): void {
  g.fillStyle(0x000000, 0.35);
  g.fillRoundedRect(x + 6, y + 16, w, h, r);
  g.fillStyle(INK, 1);
  g.fillRoundedRect(x - 8, y - 8, w + 16, h + 16, r + 8);
  g.fillStyle(color, 1);
  g.fillRoundedRect(x, y, w, h, r);
  g.fillStyle(0xffffff, 0.18);
  g.fillRoundedRect(x + 18, y + 14, w - 36, 22, 11);
}

/** Five-point star with an ink outline. */
function drawStar(g: Phaser.GameObjects.Graphics, x: number, y: number, r: number, c: number) {
  const pts = (rr: number) => {
    const out: Phaser.Geom.Point[] = [];
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const k = i % 2 === 0 ? rr : rr * 0.48;
      out.push(new Phaser.Geom.Point(x + Math.cos(a) * k, y + Math.sin(a) * k));
    }
    return out;
  };
  g.fillStyle(INK, 1);
  g.fillPoints(pts(r + 6), true);
  g.fillStyle(c, 1);
  g.fillPoints(pts(r), true);
}

/** Comic "impact" burst: spiky polygon, ink outline. */
function drawBurst(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  rx: number,
  ry: number,
  spikes: number,
  c: number,
) {
  const pts = (grow: number) => {
    const out: Phaser.Geom.Point[] = [];
    for (let i = 0; i < spikes * 2; i++) {
      const a = (i * Math.PI) / spikes;
      const k = i % 2 === 0 ? 1 : 0.72 + 0.08 * Math.sin(i * 2.3);
      out.push(
        new Phaser.Geom.Point(x + Math.cos(a) * (rx * k + grow), y + Math.sin(a) * (ry * k + grow)),
      );
    }
    return out;
  };
  g.fillStyle(0x000000, 0.4);
  g.fillPoints(
    pts(0).map((p) => new Phaser.Geom.Point(p.x + 8, p.y + 14)),
    true,
  );
  g.fillStyle(INK, 1);
  g.fillPoints(pts(10), true);
  g.fillStyle(c, 1);
  g.fillPoints(pts(0), true);
}
