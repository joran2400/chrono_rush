import Phaser from 'phaser';
import { COLORS, css } from './theme';
import { label } from './widgets';

const INK = 0x1b1d33;

/**
 * CHRONO RUSH logo, flat cartoon style (ink outlines, hard shadows): a tilted
 * stopwatch with speed lines, "CHRONO" in chunky outlined letters and "RUSH"
 * on a slanted yellow sticker. Centered on (x, y); about 560 x 420 units.
 */
export function logo(scene: Phaser.Scene, x: number, y: number): Phaser.GameObjects.Container {
  const c = scene.add.container(x, y);

  // --- stopwatch -----------------------------------------------------------
  const r = 62;
  const watch = scene.add.container(0, -118);
  const g = scene.add.graphics();
  // speed lines on the left (it's rushing to the right)
  for (const [dy, len] of [
    [-30, 70],
    [0, 100],
    [30, 60],
  ] as const) {
    g.fillStyle(INK, 1);
    g.fillRoundedRect(-r - 40 - len, dy - 9, len, 18, 9);
    g.fillStyle(COLORS.cyan, 1);
    g.fillRoundedRect(-r - 36 - len, dy - 5, len - 8, 10, 5);
  }
  // hard shadow
  g.fillStyle(0x000000, 0.35);
  g.fillCircle(8, 14, r + 14);
  // crown + side buttons
  g.fillStyle(INK, 1);
  g.fillRoundedRect(-22, -r - 40, 44, 34, 10);
  g.fillRoundedRect(-36, -r - 54, 72, 24, 12);
  g.fillStyle(COLORS.yellow, 1);
  g.fillRoundedRect(-15, -r - 34, 30, 24, 6);
  g.fillRoundedRect(-29, -r - 48, 58, 14, 7);
  // side pusher (top right)
  g.fillStyle(INK, 1);
  g.fillCircle(Math.cos(-0.8) * (r + 16), Math.sin(-0.8) * (r + 16), 17);
  g.fillStyle(COLORS.yellow, 1);
  g.fillCircle(Math.cos(-0.8) * (r + 16), Math.sin(-0.8) * (r + 16), 10);
  // case: ink, orange ring, cream face
  g.fillStyle(INK, 1);
  g.fillCircle(0, 0, r + 14);
  g.fillStyle(COLORS.orange, 1);
  g.fillCircle(0, 0, r + 6);
  g.fillStyle(INK, 1);
  g.fillCircle(0, 0, r - 2);
  g.fillStyle(0xfff6e0, 1);
  g.fillCircle(0, 0, r - 7);
  // elapsed wedge
  g.fillStyle(COLORS.magenta, 0.9);
  g.slice(0, 0, r - 14, -Math.PI / 2, -Math.PI / 2 + 1.9, false);
  g.fillPath();
  // ticks
  g.fillStyle(INK, 1);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const big = i % 3 === 0;
    g.fillCircle(Math.cos(a) * (r - 16), Math.sin(a) * (r - 16), big ? 4.5 : 2.5);
  }
  // shine
  g.fillStyle(0xffffff, 0.7);
  g.fillEllipse(-r * 0.36, -r * 0.46, r * 0.5, r * 0.22);
  const hand = scene.add.graphics();
  hand.fillStyle(INK, 1);
  hand.fillRoundedRect(-4, -r + 16, 8, r - 14, 4);
  hand.fillCircle(0, 0, 9);
  hand.fillStyle(COLORS.red, 1);
  hand.fillCircle(0, 0, 4);
  watch.add([g, hand]);
  watch.setAngle(-8);
  c.add(watch);
  scene.tweens.add({ targets: hand, angle: 360, duration: 3000, repeat: -1 });
  scene.tweens.add({
    targets: watch,
    angle: 4,
    duration: 900,
    yoyo: true,
    repeat: -1,
    ease: 'Sine.easeInOut',
  });

  // --- CHRONO --------------------------------------------------------------
  const chrono = label(scene, 0, 44, 'CHRONO', 112, COLORS.white);
  chrono.setStroke(css(INK), 18);
  chrono.setShadow(0, 10, css(INK), 0, true, true);
  c.add(chrono);

  // --- RUSH sticker ----------------------------------------------------------
  const rush = scene.add.container(18, 158);
  const rw = 330;
  const rh = 112;
  const sk = 26;
  const quad = (dx: number, dy: number, grow: number) => [
    new Phaser.Geom.Point(-rw / 2 + sk + dx - grow, -rh / 2 + dy - grow),
    new Phaser.Geom.Point(rw / 2 + sk + dx + grow, -rh / 2 + dy - grow),
    new Phaser.Geom.Point(rw / 2 - sk + dx + grow, rh / 2 + dy + grow),
    new Phaser.Geom.Point(-rw / 2 - sk + dx - grow, rh / 2 + dy + grow),
  ];
  const rg = scene.add.graphics();
  rg.fillStyle(0x000000, 0.35);
  rg.fillPoints(quad(8, 14, 9), true);
  rg.fillStyle(INK, 1);
  rg.fillPoints(quad(0, 0, 9), true);
  rg.fillStyle(COLORS.yellow, 1);
  rg.fillPoints(quad(0, 0, 0), true);
  rg.fillStyle(0xffffff, 0.35);
  rg.fillPoints(
    [
      new Phaser.Geom.Point(-rw / 2 + sk + 14, -rh / 2 + 10),
      new Phaser.Geom.Point(rw / 2 + sk - 18, -rh / 2 + 10),
      new Phaser.Geom.Point(rw / 2 + sk - 22, -rh / 2 + 22),
      new Phaser.Geom.Point(-rw / 2 + sk + 10, -rh / 2 + 22),
    ],
    true,
  );
  const rt = label(scene, 0, -2, 'RUSH', 100, INK);
  rt.setScale(Math.min(1, (rw - 40) / Math.max(1, rt.width)));
  rush.add([rg, rt]);
  rush.setAngle(-5);
  c.add(rush);
  scene.tweens.add({
    targets: rush,
    scale: 1.05,
    duration: 700,
    yoyo: true,
    repeat: -1,
    ease: 'Sine.easeInOut',
  });
  return c;
}
