import Phaser from 'phaser';
import { getLang, t } from '../core/i18n';
import { randomSeed } from '../core/rng';
import { MiniGameRegistry } from '../minigames/registry';
import { levelIndex } from '../minigames/sdk/params';
import type { MiniGameDefinition } from '../minigames/sdk/types';
import { MiniGameHost } from '../ui/MiniGameHost';
import { makeScreen } from '../ui/screen';
import { COLORS, css, textResolution } from '../ui/theme';
import { Button, label } from '../ui/widgets';
import { fx } from '../services/fx';

interface SandboxData {
  id?: string;
  difficulty?: number;
  page?: number;
  /** Test hook: start the game frozen (advanced manually). */
  frozen?: boolean;
}

const PER_PAGE = 12;
let lastDifficulty = 0.5;

/**
 * Sandbox: play any mini-game alone with a difficulty slider. The chrono and
 * the score are not involved at all. "AUTO" plays it with its test driver.
 */
export class SandboxScene extends Phaser.Scene {
  private host: MiniGameHost | null = null;
  private running = false;
  private timeBar?: Phaser.GameObjects.Graphics;
  private hostWidth = 720;

  constructor() {
    super('Sandbox');
  }

  create(data: SandboxData): void {
    this.host = null;
    this.running = false;
    if (data.difficulty !== undefined) lastDifficulty = data.difficulty;
    if (data.id) this.buildPlay(MiniGameRegistry.get(data.id), data.frozen === true);
    else this.buildList(data.page ?? 0);
  }

  // --- List mode ---------------------------------------------------------------

  private buildList(page: number): void {
    const { root, layout, top } = makeScreen(this, t('sandbox.title'));
    const { vw, vh } = layout;
    this.difficultySlider(root, vw, top + 50);

    const all = MiniGameRegistry.all;
    const pages = Math.max(1, Math.ceil(all.length / PER_PAGE));
    const items = all.slice(page * PER_PAGE, (page + 1) * PER_PAGE);
    const lang = getLang();
    const colW = (vw - 90) / 2;
    items.forEach((def, i) => {
      const x = 45 + colW / 2 + (i % 2) * (colW + 0);
      const y = top + 200 + Math.floor(i / 2) * 118;
      const b = new Button(
        this,
        x,
        y,
        colW - 16,
        100,
        def.name[lang],
        () => this.scene.restart({ id: def.id }),
        {
          fontSize: 30,
          stroke: COLORS.panelLight,
        },
      );
      b.label.setY(-12);
      b.add(label(this, 0, 26, t(`cat.${def.category}`), 22, COLORS.cyan, false));
      root.add(b);
    });
    if (pages > 1) {
      const y = vh - layout.safeBottom - 80;
      root.add(
        new Button(
          this,
          120,
          y,
          140,
          80,
          '◀',
          () => this.scene.restart({ page: (page + pages - 1) % pages }),
          { fontSize: 36 },
        ),
      );
      root.add(
        label(this, vw / 2, y, t('sandbox.page', { p: page + 1, n: pages }), 30, COLORS.dim, false),
      );
      root.add(
        new Button(
          this,
          vw - 120,
          y,
          140,
          80,
          '▶',
          () => this.scene.restart({ page: (page + 1) % pages }),
          { fontSize: 36 },
        ),
      );
    }
  }

  /** -/+ buttons and a draggable bar; value kept between visits. */
  private difficultySlider(root: Phaser.GameObjects.Container, vw: number, y: number): void {
    const txt = label(this, vw / 2, y, '', 32, COLORS.yellow);
    const barW = vw - 300;
    const bar = this.add.graphics();
    const draw = () => {
      txt.setText(
        `${t('sandbox.difficulty', { d: lastDifficulty.toFixed(2) })}  (${t('sandbox.level', { n: levelIndex(lastDifficulty) + 1 })})`,
      );
      bar.clear();
      bar.fillStyle(COLORS.panelLight, 1);
      bar.fillRoundedRect(vw / 2 - barW / 2, y + 40, barW, 22, 11);
      bar.fillStyle(COLORS.yellow, 1);
      bar.fillRoundedRect(vw / 2 - barW / 2, y + 40, Math.max(22, barW * lastDifficulty), 22, 11);
    };
    const set = (v: number) => {
      lastDifficulty = Math.round(Math.min(1, Math.max(0, v)) * 20) / 20;
      draw();
    };
    const zone = this.add.zone(vw / 2, y + 51, barW + 40, 70).setInteractive();
    const fromPointer = (p: Phaser.Input.Pointer) => {
      const vx = p.x / root.scale;
      set((vx - (vw / 2 - barW / 2)) / barW);
    };
    zone.on('pointerdown', fromPointer);
    zone.on('pointermove', (p: Phaser.Input.Pointer) => p.isDown && fromPointer(p));
    root.add([txt, bar, zone]);
    root.add(
      new Button(this, 75, y + 51, 90, 70, '−', () => set(lastDifficulty - 0.05), { fontSize: 40 }),
    );
    root.add(
      new Button(this, vw - 75, y + 51, 90, 70, '+', () => set(lastDifficulty + 0.05), {
        fontSize: 40,
      }),
    );
    draw();
  }

  // --- Play mode ----------------------------------------------------------------

  private buildPlay(def: MiniGameDefinition, frozen = false): void {
    const back = () => this.scene.restart({});
    const { root, layout, top } = makeScreen(this, def.name[getLang()], back);
    const { vw, vh, safeBottom } = layout;
    root.add(
      label(
        this,
        vw / 2,
        top - 10,
        `${t('sandbox.difficulty', { d: lastDifficulty.toFixed(2) })}`,
        26,
        COLORS.yellow,
        false,
      ),
    );
    const areaTop = top + 40;
    const areaBottom = vh - safeBottom - 140;
    this.hostWidth = vw;
    this.timeBar = this.add.graphics();
    root.add(this.timeBar);
    const host = new MiniGameHost(
      this,
      root,
      areaTop,
      vw,
      areaBottom - areaTop,
      textResolution(layout.s),
      fx,
    );
    this.host = host;

    const result = label(
      this,
      vw / 2,
      areaTop + (areaBottom - areaTop) / 2,
      '',
      72,
      COLORS.green,
    ).setVisible(false);
    root.add(result);
    const start = () => {
      result.setVisible(false);
      this.running = true;
      host.start(def, lastDifficulty, randomSeed(), {
        success: (perfect) => {
          this.running = false;
          result
            .setText(t('sandbox.win', { perfect: perfect ? t('sandbox.perfect') : '' }))
            .setColor(css(COLORS.green))
            .setVisible(true);
        },
        fail: () => {
          this.running = false;
          result.setText(t('sandbox.lose')).setColor(css(COLORS.red)).setVisible(true);
        },
      });
    };
    const by = vh - safeBottom - 70;
    root.add(
      new Button(this, vw / 2 - 230, by, 200, 90, t('sandbox.replay'), start, {
        fontSize: 30,
        stroke: COLORS.green,
      }),
    );
    root.add(
      new Button(this, vw / 2, by, 200, 90, t('sandbox.auto'), () => host.autoSolve(), {
        fontSize: 30,
        stroke: COLORS.yellow,
      }),
    );
    root.add(
      new Button(this, vw / 2 + 230, by, 200, 90, t('sandbox.list'), back, {
        fontSize: 30,
        stroke: COLORS.purple,
      }),
    );

    const toVirtual = (p: Phaser.Input.Pointer) => [p.x / layout.s, p.y / layout.s] as const;
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) =>
      host.pointer('down', ...toVirtual(p)),
    );
    this.input.on('pointermove', (p: Phaser.Input.Pointer) =>
      host.pointer('move', ...toVirtual(p)),
    );
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => host.pointer('up', ...toVirtual(p)));
    this.events.once('shutdown', () => {
      host.destroy();
      this.input.removeAllListeners();
    });
    start();
    if (frozen) this.running = false;

    if (import.meta.env.DEV) {
      (window as unknown as Record<string, unknown>).__sandbox = {
        host,
        running: () => this.running,
        start,
        /** Freezes the game logic (used before screenshots). */
        freeze: () => (this.running = false),
      };
    }
  }

  override update(_t: number, deltaMs: number): void {
    if (!this.host) return;
    const dt = Math.min(deltaMs / 1000, 0.1);
    this.host.tick(dt, this.running);
    this.host.render(dt);
    const g = this.host.game;
    if (this.timeBar && g) {
      const ratio = g.timeLeftRatio;
      this.timeBar.clear();
      this.timeBar.fillStyle(ratio < 0.25 ? COLORS.red : COLORS.cyan, 1);
      this.timeBar.fillRect(0, this.host.top - 12, this.hostWidth * ratio, 8);
    }
  }
}
