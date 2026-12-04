import Phaser from 'phaser';
import { detectLang, setLang } from './core/i18n';
import { GameOverScene } from './scenes/GameOverScene';
import { GameScene } from './scenes/GameScene';
import { MenuScene } from './scenes/MenuScene';
import { COLORS } from './ui/theme';
import './style.css';

setLang(detectLang());

// Render at device resolution (capped at 2x for low-end phones) for crisp vectors.
const dpr = Math.min(window.devicePixelRatio || 1, 2);
const size = () => ({
  w: Math.round(window.innerWidth * dpr),
  h: Math.round(window.innerHeight * dpr),
});
const { w, h } = size();

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'app',
  backgroundColor: COLORS.bg,
  width: w,
  height: h,
  scale: { mode: Phaser.Scale.NONE, zoom: 1 / dpr },
  render: { antialias: true, powerPreference: 'high-performance' },
  fps: { target: 60 },
  input: { activePointers: 2 },
  scene: [MenuScene, GameScene, GameOverScene],
});

window.addEventListener('resize', () => {
  const s = size();
  game.scale.resize(s.w, s.h);
  game.scale.setZoom(1 / dpr);
  // Menus re-layout on resize; the running game keeps its layout.
  for (const scene of game.scene.getScenes(true)) {
    if (scene.scene.key !== 'Game') scene.scene.restart();
  }
});

if (import.meta.env.DEV) (window as unknown as { __game: Phaser.Game }).__game = game;
