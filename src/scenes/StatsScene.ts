import Phaser from 'phaser';
import { characterById, localDay } from '../core/characters';
import { getLang, t } from '../core/i18n';
import {
  averageTier,
  bestWorst,
  categoryRows,
  currentStreak,
  favoriteHero,
  topPlayed,
  winRate,
  type GameRow,
  type PlayerStats,
} from '../core/stats';
import { mix } from '../minigames/sdk/palette';
import { MiniGameRegistry } from '../minigames/registry';
import { services } from '../services';
import { CharacterView, RARITY_COLORS } from '../ui/CharacterView';
import { coinIcon, percent } from '../ui/economy';
import { makeScreen } from '../ui/screen';
import { CATEGORY_COLORS, COLORS } from '../ui/theme';
import { glow, label } from '../ui/widgets';

/** Content column width (virtual units). */
const COL_W = 660;
const GAP = 16;
const INK = 0x1b1d33;

type StatIcon =
  | 'play'
  | 'clock'
  | 'flag'
  | 'chart'
  | 'crown'
  | 'star'
  | 'flame'
  | 'skip'
  | 'heart'
  | 'target'
  | 'grid'
  | 'heroes'
  | 'up'
  | 'down';

/**
 * Lifetime statistics: favorite hero, win-rate ring, stat tiles, last runs
 * chart, per-category win rates and mini-game rankings. Vertical drag scrolls
 * the content (masked under the header).
 */
export class StatsScene extends Phaser.Scene {
  private content!: Phaser.GameObjects.Container;
  private scrollMin = 0;
  private scrollTop = 0;
  private velocity = 0;
  private dragging = false;
  private lastY = 0;
  private lastT = 0;
  private bar!: Phaser.GameObjects.Graphics;
  private viewH = 0;
  private contentH = 0;
  private barX = 0;

  constructor() {
    super('Stats');
  }

  create(): void {
    const { root, layout, top } = makeScreen(this, t('stats.title'));
    const { vw, vh, s, safeBottom } = layout;
    const x0 = (vw - COL_W) / 2;
    const viewTop = top - 6;
    this.viewH = vh - safeBottom - viewTop;
    this.scrollTop = viewTop;
    this.velocity = 0;
    this.dragging = false;

    this.content = this.add.container(0, viewTop);
    root.add(this.content);
    const mask = this.make.graphics({}, false);
    mask.fillStyle(0xffffff, 1);
    mask.fillRect(0, viewTop * s, vw * s, this.viewH * s);
    this.content.setMask(mask.createGeometryMask());
    this.events.once('shutdown', () => mask.destroy());

    const st = services.stats.current;
    let y = 14;
    if (st.runs === 0) {
      y = this.emptyState(x0, y);
    } else {
      y = this.heroCard(st, x0, y);
      y = this.overview(st, x0, y + GAP);
      y = this.tiles(st, x0, y + GAP);
      y = this.recentChart(st, x0, y + 34);
      y = this.categories(st, x0, y + 34);
      y = this.topGames(st, x0, y + 34);
      y = this.bestWorst(st, x0, y + 34);
    }
    this.contentH = y + 40;
    this.scrollMin = Math.min(0, this.viewH - this.contentH);

    // Scroll indicator.
    this.barX = Math.min(vw - 10, x0 + COL_W + 14);
    this.bar = this.add.graphics();
    root.add(this.bar);
    this.drawBar();

    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      this.dragging = true;
      this.velocity = 0;
      this.lastY = p.y / s;
      this.lastT = p.event?.timeStamp ?? this.time.now;
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (!this.dragging || !p.isDown) return;
      const py = p.y / s;
      const now = p.event?.timeStamp ?? this.time.now;
      const dy = py - this.lastY;
      const dt = Math.max(1, now - this.lastT);
      this.velocity = (dy / dt) * 1000 * 0.8 + this.velocity * 0.2;
      this.lastY = py;
      this.lastT = now;
      this.scrollBy(dy, true);
    });
    const release = () => (this.dragging = false);
    this.input.on('pointerup', release);
    this.input.on('pointerupoutside', release);
    this.input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) => {
      this.velocity = 0;
      this.scrollBy(-dy / s, false);
    });

    if (import.meta.env.DEV) {
      (window as unknown as Record<string, unknown>).__stats = {
        scrollTo: (k: number) => {
          this.content.y = this.scrollTop + this.scrollMin * Math.max(0, Math.min(1, k));
          this.drawBar();
        },
        height: () => this.contentH,
      };
    }
  }

  override update(_time: number, deltaMs: number): void {
    const dt = Math.min(0.05, deltaMs / 1000);
    const y = this.content.y - this.scrollTop;
    if (!this.dragging) {
      if (Math.abs(this.velocity) > 5) {
        this.scrollBy(this.velocity * dt, false);
        this.velocity *= Math.pow(0.04, dt);
      } else this.velocity = 0;
      // Elastic return when pulled past the ends.
      const clamped = Math.max(this.scrollMin, Math.min(0, y));
      if (clamped !== y) {
        this.content.y = this.scrollTop + y + (clamped - y) * Math.min(1, dt * 14);
        if (Math.abs(clamped - y) < 0.5) this.content.y = this.scrollTop + clamped;
        this.drawBar();
      }
    }
  }

  private scrollBy(dy: number, elastic: boolean): void {
    const cur = this.content.y - this.scrollTop;
    let y = cur + dy;
    if (elastic) {
      // Rubber band: past the ends, the content follows the finger at 40 %.
      if ((y > 0 && dy > 0) || (y < this.scrollMin && dy < 0)) y = cur + dy * 0.4;
    } else {
      y = Math.max(this.scrollMin, Math.min(0, y));
      if (y === this.scrollMin || y === 0) this.velocity = 0;
    }
    y = Math.max(this.scrollMin - 140, Math.min(140, y));
    this.content.y = this.scrollTop + y;
    this.drawBar();
  }

  private drawBar(): void {
    const g = this.bar;
    g.clear();
    if (this.scrollMin >= 0) return;
    const k = Math.max(0, Math.min(1, (this.content.y - this.scrollTop) / this.scrollMin));
    const h = Math.max(60, (this.viewH * this.viewH) / this.contentH);
    const y = this.scrollTop + 8 + (this.viewH - 16 - h) * k;
    g.fillStyle(0xffffff, 0.18);
    g.fillRoundedRect(this.barX - 3, y, 6, h, 3);
  }

  // --- building blocks -----------------------------------------------------------

  /** Rounded panel with shadow and gloss; `accent` adds a colored rim. */
  private card(x: number, y: number, w: number, h: number, accent?: number, tint = 0.08) {
    const g = this.add.graphics();
    g.fillStyle(0x000000, 0.28);
    g.fillRoundedRect(x, y + 7, w, h, 30);
    g.fillStyle(COLORS.panel, 0.96);
    g.fillRoundedRect(x, y, w, h, 30);
    if (accent !== undefined) {
      g.fillStyle(accent, tint);
      g.fillRoundedRect(x, y, w, h, 30);
    }
    if (accent !== undefined) g.lineStyle(3, accent, 0.55);
    else g.lineStyle(2, 0xffffff, 0.07);
    g.strokeRoundedRect(x, y, w, h, 30);
    this.content.add(g);
    return g;
  }

  /** Section heading with an icon bubble; returns the y under it. */
  private heading(x: number, y: number, text: string, icon: StatIcon, color: number): number {
    this.content.add(this.iconBubble(x + 22, y, 22, icon, color));
    const tx = label(this, x + 56, y, text, 30, COLORS.white).setOrigin(0, 0.5);
    this.content.add(tx);
    const line = this.add.graphics();
    line.fillStyle(color, 0.35);
    line.fillRoundedRect(x + 56 + tx.width + 16, y - 2, Math.max(0, COL_W - tx.width - 72), 4, 2);
    this.content.add(line);
    return y + 38;
  }

  /** Colored round bubble with a white vector icon. */
  private iconBubble(x: number, y: number, r: number, icon: StatIcon, color: number) {
    const c = this.add.container(x, y);
    const g = this.add.graphics();
    g.fillStyle(mix(color, 0x000000, 0.4), 1);
    g.fillCircle(0, 3, r);
    g.fillStyle(color, 1);
    g.fillCircle(0, 0, r);
    g.fillStyle(0xffffff, 0.25);
    g.fillEllipse(-r * 0.25, -r * 0.45, r * 1.1, r * 0.55);
    const ig = this.add.graphics();
    drawStatIcon(ig, icon, r * 0.52, color);
    c.add([g, ig]);
    return c;
  }

  /** Animated progress ring (0..1) with round caps. */
  private ring(
    x: number,
    y: number,
    r: number,
    width: number,
    k: number,
    color: number,
    delay = 0,
  ) {
    const bg = this.add.graphics();
    bg.lineStyle(width, 0x000000, 0.35);
    bg.strokeCircle(x, y, r);
    const fg = this.add.graphics();
    this.content.add([bg, fg]);
    const draw = (v: number) => {
      fg.clear();
      if (v <= 0.001) return;
      const a0 = -Math.PI / 2;
      const a1 = a0 + Math.PI * 2 * Math.min(0.9999, v);
      fg.lineStyle(width, color, 1);
      fg.beginPath();
      fg.arc(x, y, r, a0, a1, false);
      fg.strokePath();
      fg.fillStyle(color, 1);
      fg.fillCircle(x + Math.cos(a0) * r, y + Math.sin(a0) * r, width / 2);
      fg.fillCircle(x + Math.cos(a1) * r, y + Math.sin(a1) * r, width / 2);
      fg.fillStyle(0xffffff, 0.35);
      fg.fillCircle(x + Math.cos(a1) * r, y + Math.sin(a1) * r, width / 5);
    };
    const anim = { v: 0 };
    draw(0);
    this.tweens.add({
      targets: anim,
      v: k,
      duration: 900,
      delay,
      ease: 'Cubic.easeOut',
      onUpdate: () => draw(anim.v),
    });
  }

  /** Fades + slides a group of objects in. */
  private reveal(objs: Phaser.GameObjects.GameObject[], delay: number): void {
    for (const o of objs) {
      const go = o as unknown as Phaser.GameObjects.Components.Transform &
        Phaser.GameObjects.Components.Alpha;
      const y0 = go.y;
      go.y = y0 + 24;
      go.alpha = 0;
      this.tweens.add({
        targets: go,
        y: y0,
        alpha: 1,
        duration: 320,
        delay,
        ease: 'Cubic.easeOut',
      });
    }
  }

  private gameName(id: string): string {
    const def = MiniGameRegistry.all.find((d) => d.id === id);
    return def ? def.name[getLang()] : id;
  }

  private gameColor(id: string): number {
    const def = MiniGameRegistry.all.find((d) => d.id === id);
    return (def && CATEGORY_COLORS[def.category]) ?? COLORS.cyan;
  }

  // --- sections ------------------------------------------------------------------

  private emptyState(x0: number, y: number): number {
    const def = characterById(services.profile.current.selected);
    const h = 520;
    const before = this.content.length;
    this.card(x0, y, COL_W, h, COLORS.cyan);
    this.content.add(glow(this, x0 + COL_W / 2, y + 170, 160, RARITY_COLORS[def.rarity], 0.45));
    const hero = new CharacterView(this, x0 + COL_W / 2, y + 170, def, 80);
    hero.setMood('happy');
    this.content.add(hero);
    this.content.add(
      label(this, x0 + COL_W / 2, y + 320, t('stats.emptyTitle'), 40, COLORS.yellow),
    );
    const sub = label(this, x0 + COL_W / 2, y + 400, t('stats.empty'), 28, COLORS.dim, false);
    sub.setWordWrapWidth(COL_W - 100);
    this.content.add(sub);
    this.reveal(this.content.list.slice(before), 0);
    return y + h;
  }

  /** Favorite hero on a podium + runs played with it. */
  private heroCard(st: PlayerStats, x0: number, y: number): number {
    const fav = favoriteHero(st);
    const def = characterById(fav?.id ?? services.profile.current.selected);
    const rc = RARITY_COLORS[def.rarity];
    const h = 236;
    const before = this.content.length;
    this.card(x0, y, COL_W, h, rc, 0.1);
    const hx = x0 + 130;
    const hy = y + h / 2 - 6;
    this.content.add(glow(this, hx, hy, 130, rc, 0.5));
    const pod = this.add.graphics();
    pod.fillStyle(0x000000, 0.3);
    pod.fillEllipse(hx, hy + 76, 170, 36);
    pod.fillStyle(mix(rc, COLORS.panel, 0.55), 1);
    pod.fillEllipse(hx, hy + 70, 156, 30);
    pod.fillStyle(0xffffff, 0.16);
    pod.fillEllipse(hx, hy + 65, 110, 14);
    this.content.add(pod);
    const hero = new CharacterView(this, hx, hy, def, 62, { aura: false });
    this.content.add(hero);
    const zone = this.add.zone(hx, hy, 160, 160).setInteractive();
    zone.on('pointerup', () => {
      if (Math.abs(this.velocity) < 40) hero.cheer();
    });
    this.content.add(zone);

    const tx = x0 + 262;
    this.content.add(
      label(this, tx, y + 54, t('stats.favorite').toUpperCase(), 22, COLORS.dim).setOrigin(0, 0.5),
    );
    const name = label(this, tx, y + 104, def.name[getLang()], 48, COLORS.white).setOrigin(0, 0.5);
    name.setScale(Math.min(1, (COL_W - 290) / Math.max(1, name.width)));
    name.setShadow(0, 3, 'rgba(0,0,0,0.4)', 0, false, true);
    this.content.add(name);
    const rarity = label(this, tx, y + 146, t(`rarity.${def.rarity}`).toUpperCase(), 22, rc);
    this.content.add(rarity.setOrigin(0, 0.5));
    const runs = fav?.runs ?? 0;
    const chip = label(
      this,
      0,
      0,
      t(runs === 1 ? 'stats.heroRunsOne' : 'stats.heroRuns', { n: runs }),
      24,
      INK,
    );
    const cw = chip.width + 36;
    const cg = this.add.graphics();
    cg.fillStyle(mix(rc, 0x000000, 0.35), 1);
    cg.fillRoundedRect(tx, y + 172 + 4, cw, 40, 20);
    cg.fillStyle(rc, 1);
    cg.fillRoundedRect(tx, y + 172, cw, 40, 20);
    cg.fillStyle(0xffffff, 0.3);
    cg.fillRoundedRect(tx + 8, y + 175, cw - 16, 12, 6);
    chip.setPosition(tx + cw / 2, y + 191);
    this.content.add([cg, chip]);
    const share = st.runs > 0 ? runs / st.runs : 0;
    if (share > 0) {
      const pct = label(
        this,
        tx + cw + 14,
        y + 192,
        t('stats.heroShare', { p: percent(share, getLang()) }),
        22,
        COLORS.dim,
        false,
      );
      this.content.add(pct.setOrigin(0, 0.5));
    }
    this.reveal(this.content.list.slice(before), 0);
    return y + h;
  }

  /** Win-rate ring (left) + best tier and best time (right). */
  private overview(st: PlayerStats, x0: number, y: number): number {
    const cw = (COL_W - GAP) / 2;
    const h = 320;
    const before = this.content.length;
    this.card(x0, y, cw, h, COLORS.green, 0.05);
    const rate = winRate(st);
    const cx = x0 + cw / 2;
    const cy = y + 140;
    this.content.add(glow(this, cx, cy, 110, COLORS.green, 0.08));
    this.ring(cx, cy, 92, 26, rate, COLORS.green, 200);
    const pct = label(this, cx, cy - 8, percent(rate, getLang()), 54, COLORS.white);
    pct.setShadow(0, 3, 'rgba(0,0,0,0.4)', 0, false, true);
    this.content.add(pct);
    this.content.add(label(this, cx, cy + 36, t('stats.winRate'), 20, COLORS.dim, false));
    const wl = label(
      this,
      cx,
      y + h - 42,
      `${t('stats.won', { n: st.won })}   ·   ${t('stats.lost', { n: st.lost })}`,
      22,
      COLORS.white,
      false,
    );
    wl.setScale(Math.min(1, (cw - 30) / Math.max(1, wl.width)));
    this.content.add(wl);

    const rx = x0 + cw + GAP;
    const bh = (h - GAP) / 2;
    this.bigStat(rx, y, cw, bh, 'flag', COLORS.yellow, String(st.bestTier), t('stats.bestTier'));
    this.bigStat(
      rx,
      y + bh + GAP,
      cw,
      bh,
      'clock',
      COLORS.cyan,
      formatDuration(st.bestTime),
      t('stats.bestTime'),
    );
    this.reveal(this.content.list.slice(before), 80);
    return y + h;
  }

  private bigStat(
    x: number,
    y: number,
    w: number,
    h: number,
    icon: StatIcon,
    color: number,
    value: string,
    caption: string,
  ): void {
    this.card(x, y, w, h, color, 0.07);
    this.content.add(this.iconBubble(x + 52, y + h / 2, 32, icon, color));
    const v = label(this, x + 100, y + h / 2 - 16, value, 58, color).setOrigin(0, 0.5);
    v.setScale(Math.min(1, (w - 120) / Math.max(1, v.width)));
    v.setShadow(0, 3, 'rgba(0,0,0,0.4)', 0, false, true);
    const c = label(this, x + 100, y + h / 2 + 32, caption, 21, COLORS.dim, false);
    c.setOrigin(0, 0.5).setScale(Math.min(1, (w - 116) / Math.max(1, c.width)));
    this.content.add([v, c]);
  }

  /** 3 x 3 grid of small stat tiles. */
  private tiles(st: PlayerStats, x0: number, y: number): number {
    const lang = getLang();
    const avg = averageTier(st);
    const streak = currentStreak(st, localDay());
    const items: Array<[StatIcon, number, string, string, string?]> = [
      ['play', COLORS.purple, String(st.runs), t('stats.runs')],
      ['clock', COLORS.cyan, formatDuration(st.playTime), t('stats.playTime')],
      [
        'chart',
        COLORS.blue,
        lang === 'fr' ? avg.toFixed(1).replace('.', ',') : avg.toFixed(1),
        t('stats.avgTier'),
      ],
      ['crown', COLORS.magenta, String(st.bosses), t('stats.bosses')],
      ['star', COLORS.yellow, String(st.perfects), t('stats.perfects')],
      [
        'flame',
        COLORS.orange,
        t('stats.days', { n: streak }),
        t('stats.streak'),
        t('stats.bestStreak', { n: st.bestStreak }),
      ],
      ['skip', COLORS.orange, String(st.skips), t('stats.skips')],
      ['heart', COLORS.red, String(st.continues + st.revives), t('stats.revives')],
      ['target', COLORS.yellow, String(st.coins), t('stats.coins')],
    ];
    const cols = 3;
    const tw = (COL_W - GAP * (cols - 1)) / cols;
    const th = 172;
    items.forEach(([icon, color, value, caption, extra], i) => {
      const before = this.content.length;
      const tx = x0 + (i % cols) * (tw + GAP);
      const ty = y + Math.floor(i / cols) * (th + GAP);
      this.card(tx, ty, tw, th);
      const g = this.add.graphics();
      g.fillStyle(color, 1);
      g.fillRoundedRect(tx + 22, ty + th - 12, tw - 44, 5, 2.5);
      this.content.add(g);
      if (icon === 'target') this.content.add(coinIcon(this, tx + 40, ty + 40, 20));
      else this.content.add(this.iconBubble(tx + 40, ty + 40, 22, icon, color));
      const v = label(this, tx + tw / 2, ty + 92, value, 44, COLORS.white);
      v.setScale(Math.min(1, (tw - 24) / Math.max(1, v.width)));
      v.setShadow(0, 3, 'rgba(0,0,0,0.4)', 0, false, true);
      const c = label(this, tx + tw / 2, ty + 134, caption, 19, COLORS.dim, false);
      c.setScale(Math.min(1, (tw - 20) / Math.max(1, c.width)));
      this.content.add([v, c]);
      if (extra) {
        const e = label(this, tx + tw - 20, ty + 40, extra, 18, color).setOrigin(1, 0.5);
        e.setScale(Math.min(1, (tw - 80) / Math.max(1, e.width)));
        this.content.add(e);
      }
      this.reveal(this.content.list.slice(before), 140 + i * 40);
    });
    return y + Math.ceil(items.length / cols) * (th + GAP) - GAP;
  }

  /** Bar chart of the last runs (tiers), each with its hero underneath. */
  private recentChart(st: PlayerStats, x0: number, y: number): number {
    y = this.heading(x0, y, t('stats.recent'), 'chart', COLORS.cyan);
    const h = 330;
    const before = this.content.length;
    this.card(x0, y, COL_W, h);
    const runs = st.recent;
    const n = 10;
    const max = Math.max(1, ...runs.map((r) => r.tier));
    const best = Math.max(...runs.map((r) => r.tier));
    const left = x0 + 30;
    const right = x0 + COL_W - 30;
    const slot = (right - left) / n;
    const bw = Math.min(40, slot - 18);
    const baseY = y + h - 82;
    const topY = y + 58;
    const avg = runs.reduce((s, r) => s + r.tier, 0) / Math.max(1, runs.length);

    // Grid lines.
    const grid = this.add.graphics();
    grid.lineStyle(2, 0xffffff, 0.06);
    for (let k = 0; k <= 3; k++) {
      const gy = baseY - ((baseY - topY) * k) / 3;
      grid.lineBetween(left, gy, right, gy);
    }
    this.content.add(grid);

    runs.forEach((r, i) => {
      const cx = left + slot * (i + (n - runs.length)) + slot / 2;
      const isBest = r.tier === best && best > 0;
      const last = i === runs.length - 1;
      const color = isBest ? COLORS.yellow : last ? COLORS.magenta : COLORS.cyan;
      const fullH = Math.max(8, ((baseY - topY) * r.tier) / max);
      const bar = this.add.graphics();
      const draw = (k: number) => {
        const bh = Math.max(8, fullH * k);
        bar.clear();
        bar.fillStyle(mix(color, 0x000000, 0.45), 1);
        bar.fillRoundedRect(cx - bw / 2, baseY - bh + 4, bw, bh, Math.min(12, bh / 2));
        bar.fillStyle(color, 1);
        bar.fillRoundedRect(cx - bw / 2, baseY - bh, bw, bh, Math.min(12, bh / 2));
        bar.fillStyle(0xffffff, 0.3);
        bar.fillRoundedRect(cx - bw / 2 + 6, baseY - bh + 4, 7, Math.max(2, bh - 12), 3);
      };
      draw(0);
      const v = label(this, cx, baseY - fullH - 20, String(r.tier), 22, color);
      v.setAlpha(0);
      this.content.add([bar, v]);
      const anim = { k: 0 };
      this.tweens.add({
        targets: anim,
        k: 1,
        duration: 600,
        delay: 300 + i * 60,
        ease: 'Back.easeOut',
        onUpdate: () => draw(anim.k),
      });
      this.tweens.add({ targets: v, alpha: 1, duration: 200, delay: 700 + i * 60 });
      const hero = new CharacterView(this, cx, baseY + 40, characterById(r.hero), 17, {
        animate: false,
      });
      this.content.add(hero);
    });
    // Average line.
    if (runs.length > 1) {
      const ay = baseY - ((baseY - topY) * avg) / max;
      const dash = this.add.graphics();
      dash.lineStyle(3, COLORS.white, 0.5);
      for (let x = left; x < right; x += 18) dash.lineBetween(x, ay, Math.min(x + 9, right), ay);
      // Legend "- - moy. 31" in the card header.
      const al = label(
        this,
        right,
        y + 30,
        t('stats.avgShort', { n: Math.round(avg) }),
        19,
        COLORS.white,
      );
      al.setOrigin(1, 0.5);
      for (let x = right - al.width - 44; x < right - al.width - 10; x += 14)
        dash.lineBetween(x, y + 30, x + 7, y + 30);
      this.content.add([dash, al]);
    }
    this.content.add(
      label(this, x0 + 30, y + 30, t('stats.recentSub'), 19, COLORS.dim, false).setOrigin(0, 0.5),
    );
    this.reveal(this.content.list.slice(before), 200);
    return y + h;
  }

  /** Win rate per category, as colored horizontal bars. */
  private categories(st: PlayerStats, x0: number, y: number): number {
    y = this.heading(x0, y, t('stats.categories'), 'grid', COLORS.purple);
    const rows = categoryRows(st);
    const rowH = 64;
    const h = Math.max(1, rows.length) * rowH + 30;
    const before = this.content.length;
    this.card(x0, y, COL_W, h);
    const barX = x0 + 230;
    const barW = COL_W - 230 - 140;
    rows.forEach((r, i) => {
      const color = CATEGORY_COLORS[r.id] ?? COLORS.cyan;
      const cy = y + 15 + rowH * i + rowH / 2;
      const dot = this.add.graphics();
      dot.fillStyle(mix(color, 0x000000, 0.4), 1);
      dot.fillRoundedRect(x0 + 26, cy - 14 + 3, 28, 28, 9);
      dot.fillStyle(color, 1);
      dot.fillRoundedRect(x0 + 26, cy - 14, 28, 28, 9);
      dot.fillStyle(0xffffff, 0.35);
      dot.fillRoundedRect(x0 + 31, cy - 10, 18, 7, 3.5);
      const name = label(this, x0 + 68, cy, t(`cat.${r.id}`), 24, COLORS.white).setOrigin(0, 0.5);
      name.setScale(Math.min(1, (barX - x0 - 80) / Math.max(1, name.width)));
      const track = this.add.graphics();
      track.fillStyle(0x000000, 0.35);
      track.fillRoundedRect(barX, cy - 11, barW, 22, 11);
      const fill = this.add.graphics();
      const draw = (k: number) => {
        fill.clear();
        const w = Math.max(22, barW * r.rate * k);
        fill.fillStyle(color, 1);
        fill.fillRoundedRect(barX, cy - 11, w, 22, 11);
        fill.fillStyle(0xffffff, 0.3);
        fill.fillRoundedRect(barX + 6, cy - 8, Math.max(8, w - 12), 6, 3);
      };
      draw(0);
      const anim = { k: 0 };
      this.tweens.add({
        targets: anim,
        k: 1,
        duration: 700,
        delay: 250 + i * 50,
        ease: 'Cubic.easeOut',
        onUpdate: () => draw(anim.k),
      });
      const pct = label(this, x0 + COL_W - 76, cy - 2, percent(r.rate, getLang()), 26, color);
      const cnt = label(this, x0 + COL_W - 28, cy, `${r.played}`, 18, COLORS.dim, false);
      cnt.setOrigin(1, 0.5);
      pct.setX(x0 + COL_W - 90);
      this.content.add([dot, name, track, fill, pct, cnt]);
    });
    this.reveal(this.content.list.slice(before), 200);
    return y + h;
  }

  /** Top 5 most played mini-games. */
  private topGames(st: PlayerStats, x0: number, y: number): number {
    y = this.heading(x0, y, t('stats.topGames'), 'heroes', COLORS.magenta);
    const rows = topPlayed(st, 5);
    const rowH = 78;
    const h = rows.length * rowH + 24;
    const before = this.content.length;
    this.card(x0, y, COL_W, h);
    const most = Math.max(1, ...rows.map((r) => r.played));
    const medals = [0xffc84a, 0xc9d3e6, 0xe08a4a];
    rows.forEach((r, i) => {
      const cy = y + 12 + rowH * i + rowH / 2;
      const color = this.gameColor(r.id);
      const m = this.add.graphics();
      const mc = medals[i] ?? COLORS.panelLight;
      m.fillStyle(mix(mc, 0x000000, 0.4), 1);
      m.fillCircle(x0 + 46, cy + 3, 22);
      m.fillStyle(mc, 1);
      m.fillCircle(x0 + 46, cy, 22);
      if (i < 3) {
        m.fillStyle(0xffffff, 0.3);
        m.fillEllipse(x0 + 41, cy - 9, 22, 9);
      }
      const num = label(this, x0 + 46, cy, String(i + 1), 24, i < 3 ? INK : COLORS.white);
      const name = label(this, x0 + 86, cy - 14, this.gameName(r.id), 26, COLORS.white);
      name.setOrigin(0, 0.5);
      name.setScale(Math.min(1, (COL_W - 290) / Math.max(1, name.width)));
      const bw = (COL_W - 290) * (r.played / most);
      const bar = this.add.graphics();
      bar.fillStyle(0x000000, 0.3);
      bar.fillRoundedRect(x0 + 86, cy + 12, COL_W - 290, 12, 6);
      bar.fillStyle(color, 1);
      bar.fillRoundedRect(x0 + 86, cy + 12, Math.max(12, bw), 12, 6);
      const plays = label(
        this,
        x0 + COL_W - 186,
        cy,
        t('stats.played', { n: r.played }),
        20,
        COLORS.dim,
        false,
      ).setOrigin(0, 0.5);
      plays.setScale(Math.min(1, 84 / Math.max(1, plays.width)));
      this.content.add([m, num, name, bar, plays, ...this.ratePill(x0 + COL_W - 56, cy, r)]);
      if (i < rows.length - 1) {
        const sep = this.add.graphics();
        sep.fillStyle(0xffffff, 0.05);
        sep.fillRect(x0 + 24, cy + rowH / 2, COL_W - 48, 2);
        this.content.add(sep);
      }
    });
    this.reveal(this.content.list.slice(before), 200);
    return y + h;
  }

  /** Small win-rate pill (green -> red). */
  private ratePill(x: number, y: number, r: GameRow): Phaser.GameObjects.GameObject[] {
    const color = rateColor(r.rate);
    const txt = label(this, x, y, percent(r.rate, getLang()), 22, INK);
    const w = Math.max(76, txt.width + 22);
    const g = this.add.graphics();
    g.fillStyle(mix(color, 0x000000, 0.4), 1);
    g.fillRoundedRect(x - w / 2, y - 18 + 3, w, 36, 18);
    g.fillStyle(color, 1);
    g.fillRoundedRect(x - w / 2, y - 18, w, 36, 18);
    return [g, txt];
  }

  /** Best and worst win rates (games played at least 3 times). */
  private bestWorst(st: PlayerStats, x0: number, y: number): number {
    const bw = bestWorst(st, 3);
    if (!bw) return y - 34;
    y = this.heading(x0, y, t('stats.bestWorst'), 'target', COLORS.green);
    const cw = (COL_W - GAP) / 2;
    const h = 250;
    const before = this.content.length;
    const cards: Array<[GameRow, StatIcon, number, string]> = [
      [bw.best, 'up', COLORS.green, t('stats.bestGame')],
      [bw.worst, 'down', COLORS.red, t('stats.worstGame')],
    ];
    cards.forEach(([r, icon, color, caption], i) => {
      const x = x0 + i * (cw + GAP);
      this.card(x, y, cw, h, color, 0.07);
      this.content.add(this.iconBubble(x + 44, y + 44, 24, icon, color));
      this.content.add(
        label(this, x + 80, y + 44, caption.toUpperCase(), 20, color).setOrigin(0, 0.5),
      );
      const cx = x + cw / 2;
      this.ring(cx, y + 134, 50, 14, r.rate, color, 400 + i * 120);
      this.content.add(label(this, cx, y + 134, percent(r.rate, getLang()), 28, COLORS.white));
      const name = label(this, cx, y + 210, this.gameName(r.id), 24, COLORS.white);
      name.setScale(Math.min(1, (cw - 30) / Math.max(1, name.width)));
      const sub = label(this, cx, y + 236, t('stats.played', { n: r.played }), 18, COLORS.dim);
      sub.setVisible(false);
      this.content.add([name, sub]);
    });
    this.reveal(this.content.list.slice(before), 240);
    return y + h;
  }
}

/** Seconds -> "45 s", "12 min", "2 h 05". */
export function formatDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s} s`;
  if (s < 3600) {
    const m = Math.floor(s / 60);
    const r = s % 60;
    return m < 10 && r > 0 ? `${m} min ${String(r).padStart(2, '0')}` : `${m} min`;
  }
  const h = Math.floor(s / 3600);
  return `${h} h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}`;
}

/** Red (0 %) -> orange -> yellow -> green (100 %). */
function rateColor(k: number): number {
  const stops = [COLORS.red, COLORS.orange, COLORS.yellow, COLORS.green];
  const x = Math.max(0, Math.min(1, k)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  return mix(stops[i], stops[i + 1], x - i);
}

/** White vector icons drawn in code, centered on 0,0, about 2*s wide. */
function drawStatIcon(g: Phaser.GameObjects.Graphics, kind: StatIcon, s: number, bg: number): void {
  const ink = mix(bg, 0x000000, 0.45);
  g.fillStyle(0xffffff, 1);
  switch (kind) {
    case 'play':
      g.fillTriangle(-s * 0.6, -s, -s * 0.6, s, s, 0);
      break;
    case 'clock':
      g.fillCircle(0, 0, s);
      g.lineStyle(s * 0.22, ink, 1);
      g.lineBetween(0, 0, 0, -s * 0.62);
      g.lineBetween(0, 0, s * 0.45, s * 0.2);
      g.fillStyle(ink, 1);
      g.fillCircle(0, 0, s * 0.16);
      break;
    case 'flag':
      g.fillRoundedRect(-s * 0.8, -s, s * 0.22, s * 2, s * 0.1);
      g.fillTriangle(-s * 0.6, -s, s, -s * 0.5, -s * 0.6, 0);
      break;
    case 'chart':
      g.fillRoundedRect(-s, s * 0.1, s * 0.5, s * 0.9, 3);
      g.fillRoundedRect(-s * 0.25, -s * 0.5, s * 0.5, s * 1.5, 3);
      g.fillRoundedRect(s * 0.5, -s, s * 0.5, s * 2, 3);
      break;
    case 'crown':
      g.fillPoints(
        [
          new Phaser.Geom.Point(-s, s * 0.6),
          new Phaser.Geom.Point(-s, -s * 0.7),
          new Phaser.Geom.Point(-s * 0.45, -s * 0.1),
          new Phaser.Geom.Point(0, -s * 0.9),
          new Phaser.Geom.Point(s * 0.45, -s * 0.1),
          new Phaser.Geom.Point(s, -s * 0.7),
          new Phaser.Geom.Point(s, s * 0.6),
        ],
        true,
      );
      g.fillStyle(ink, 1);
      g.fillRect(-s, s * 0.3, s * 2, s * 0.14);
      break;
    case 'star': {
      const pts: Phaser.Geom.Point[] = [];
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const r = i % 2 === 0 ? s * 1.1 : s * 0.48;
        pts.push(new Phaser.Geom.Point(Math.cos(a) * r, Math.sin(a) * r + s * 0.08));
      }
      g.fillPoints(pts, true);
      break;
    }
    case 'flame': {
      const pts = (xy: number[][]) => xy.map(([x, y]) => new Phaser.Geom.Point(x * s, y * s));
      g.fillPoints(
        pts([
          [0.05, -1.15],
          [0.35, -0.6],
          [0.6, -0.9],
          [0.85, -0.25],
          [0.85, 0.35],
          [0.55, 0.85],
          [0, 1.02],
          [-0.55, 0.85],
          [-0.85, 0.35],
          [-0.8, -0.2],
          [-0.5, -0.55],
          [-0.35, -0.2],
        ]),
        true,
      );
      g.fillStyle(ink, 1);
      g.fillPoints(
        pts([
          [0, -0.15],
          [0.38, 0.35],
          [0.32, 0.72],
          [0, 0.85],
          [-0.32, 0.72],
          [-0.38, 0.38],
        ]),
        true,
      );
      break;
    }
    case 'skip':
      g.fillTriangle(-s, -s * 0.8, -s, s * 0.8, 0, 0);
      g.fillTriangle(-s * 0.1, -s * 0.8, -s * 0.1, s * 0.8, s * 0.9, 0);
      g.fillRect(s * 0.75, -s * 0.8, s * 0.25, s * 1.6);
      break;
    case 'heart':
      g.fillCircle(-s * 0.45, -s * 0.25, s * 0.52);
      g.fillCircle(s * 0.45, -s * 0.25, s * 0.52);
      g.fillTriangle(-s * 0.95, -s * 0.05, s * 0.95, -s * 0.05, 0, s * 0.95);
      break;
    case 'target':
      g.fillCircle(0, 0, s);
      g.fillStyle(ink, 1);
      g.fillCircle(0, 0, s * 0.66);
      g.fillStyle(0xffffff, 1);
      g.fillCircle(0, 0, s * 0.34);
      break;
    case 'grid':
      for (let i = 0; i < 4; i++) {
        g.fillRoundedRect(
          (i % 2 === 0 ? -s : s * 0.1) * 1,
          i < 2 ? -s : s * 0.1,
          s * 0.9,
          s * 0.9,
          s * 0.22,
        );
      }
      break;
    case 'heroes':
      g.fillRoundedRect(-s, -s * 0.6, s * 2, s * 1.3, s * 0.45);
      g.fillStyle(ink, 1);
      g.fillRect(-s * 0.7, -s * 0.12, s * 0.5, s * 0.16);
      g.fillRect(-s * 0.53, -s * 0.29, s * 0.16, s * 0.5);
      g.fillCircle(s * 0.4, -s * 0.15, s * 0.13);
      g.fillCircle(s * 0.65, s * 0.1, s * 0.13);
      break;
    case 'up':
    case 'down': {
      const d = kind === 'up' ? -1 : 1;
      g.fillTriangle(-s, -d * s * 0.05, s, -d * s * 0.05, 0, d * s);
      g.fillRoundedRect(-s * 0.32, d < 0 ? -s * 0.1 : -s, s * 0.64, s * 1.1, 3);
      break;
    }
  }
}
