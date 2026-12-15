import { Capacitor } from '@capacitor/core';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar } from '@capacitor/status-bar';
import Phaser from 'phaser';
import { MiniGameRegistry } from './minigames/registry';
import { BootScene } from './scenes/BootScene';
import { GameOverScene } from './scenes/GameOverScene';
import { GameScene } from './scenes/GameScene';
import { CHARACTERS, CHESTS } from './core/characters';
import { HeroesScene } from './scenes/HeroesScene';
import { LeaderboardScene } from './scenes/LeaderboardScene';
import { MenuScene } from './scenes/MenuScene';
import { SandboxScene } from './scenes/SandboxScene';
import { SettingsScene } from './scenes/SettingsScene';
import { ShopScene } from './scenes/ShopScene';
import { StatsScene } from './scenes/StatsScene';
import { lifecycle } from './services/lifecycle';
import { CharacterView } from './ui/CharacterView';
import { COLORS, MAX_DPR } from './ui/theme';
import './style.css';

lifecycle.install();

// Native immersion: hide the status bar, the splash goes away once booted.
if (Capacitor.isNativePlatform()) {
  StatusBar.hide().catch(() => {});
  StatusBar.setOverlaysWebView({ overlay: true }).catch(() => {});
  setTimeout(() => SplashScreen.hide().catch(() => {}), 300);
}

// Render at the device resolution, capped at 2x: 3x screens look the same to
// the eye but cost 2.25x the pixels to fill every frame (the main cause of
// dropped frames on phones).
const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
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
  scene: [
    BootScene,
    MenuScene,
    HeroesScene,
    GameScene,
    GameOverScene,
    LeaderboardScene,
    SettingsScene,
    ShopScene,
    StatsScene,
    SandboxScene,
  ],
});

window.addEventListener('resize', () => {
  const s = size();
  game.scale.resize(s.w, s.h);
  game.scale.setZoom(1 / dpr);
  // The phone keyboard opening (name entry) resizes the window: keep the scene.
  const el = document.activeElement;
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return;
  // Menus re-layout on resize; the running game keeps its layout.
  for (const scene of game.scene.getScenes(true)) {
    if (scene.scene.key !== 'Game' && scene.scene.key !== 'Boot') scene.scene.restart();
  }
});

if (import.meta.env.DEV) {
  // Debug hooks for Playwright (dev builds only).
  const w = window as unknown as Record<string, unknown>;
  w.__game = game;
  w.__miniGameIds = MiniGameRegistry.all.map((d) => d.id);
  w.__chests = CHESTS;
  // Character gallery (tools / visual checks of the vector heroes).
  w.__characters = CHARACTERS;
  w.__CharacterView = CharacterView;
}
