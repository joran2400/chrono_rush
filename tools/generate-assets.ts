/**
 * Generates the source images for app icons and splash screens, drawn in
 * code (no external asset): `npm run assets` then the native sizes are
 * produced by @capacitor/assets.
 */
import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';

const drawIcon = `
function drawIcon(ctx, size, withBg) {
  const s = size / 1024;
  if (withBg) { ctx.fillStyle = '#0b0b1a'; ctx.fillRect(0, 0, size, size); }
  ctx.save();
  ctx.translate(size / 2, size / 2 + 30 * s);
  ctx.lineCap = 'round';
  // Glowing stopwatch ring
  ctx.shadowColor = '#22e4ff'; ctx.shadowBlur = 60 * s;
  ctx.strokeStyle = '#22e4ff'; ctx.lineWidth = 56 * s;
  ctx.beginPath(); ctx.arc(0, 0, 300 * s, 0, Math.PI * 2); ctx.stroke();
  // Top button
  ctx.fillStyle = '#22e4ff';
  ctx.fillRect(-60 * s, -420 * s, 120 * s, 70 * s);
  ctx.fillRect(-25 * s, -360 * s, 50 * s, 40 * s);
  // Progress arc (magenta)
  ctx.shadowColor = '#ff3cac'; ctx.strokeStyle = '#ff3cac'; ctx.lineWidth = 56 * s;
  ctx.beginPath(); ctx.arc(0, 0, 190 * s, -Math.PI / 2, Math.PI * 0.85); ctx.stroke();
  // Lightning bolt (yellow)
  ctx.shadowColor = '#ffe23c'; ctx.fillStyle = '#ffe23c';
  ctx.beginPath();
  const p = [[40,-170],[-90,30],[0,30],[-40,170],[100,-40],[10,-40],[60,-170]];
  p.forEach(([x, y], i) => (i ? ctx.lineTo(x * s, y * s) : ctx.moveTo(x * s, y * s)));
  ctx.closePath(); ctx.fill();
  ctx.restore();
}`;

async function render(width: number, height: number, body: string): Promise<Buffer> {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width, height } });
  await page.setContent(
    `<html><body style="margin:0;background:transparent"><canvas id="c" width="${width}" height="${height}"></canvas><script>${drawIcon}
     const ctx = document.getElementById('c').getContext('2d'); ${body}</script></body></html>`,
  );
  const data = await page.evaluate(() =>
    (document.getElementById('c') as HTMLCanvasElement).toDataURL('image/png'),
  );
  await browser.close();
  return Buffer.from(data.split(',')[1], 'base64');
}

const splashBody = (size: number) => `
  ctx.fillStyle = '#0b0b1a'; ctx.fillRect(0, 0, ${size}, ${size});
  ctx.save(); ctx.translate(${size / 2 - 300}, ${size / 2 - 420}); drawIcon(ctx, 600, false); ctx.restore();
  ctx.fillStyle = '#22e4ff'; ctx.shadowColor = '#22e4ff'; ctx.shadowBlur = 30;
  ctx.font = 'bold 150px Segoe UI, Roboto, Arial'; ctx.textAlign = 'center';
  ctx.fillText('CHRONO RUSH', ${size / 2}, ${size / 2 + 360});`;

writeFileSync('assets/icon-only.png', await render(1024, 1024, 'drawIcon(ctx, 1024, true);'));
writeFileSync(
  'assets/icon-background.png',
  await render(1024, 1024, "ctx.fillStyle='#0b0b1a';ctx.fillRect(0,0,1024,1024);"),
);
// Adaptive icon foreground: keep the drawing inside the 66 % safe zone.
writeFileSync(
  'assets/icon-foreground.png',
  await render(
    1024,
    1024,
    'ctx.save(); ctx.translate(174,174); drawIcon(ctx, 676, false); ctx.restore();',
  ),
);
writeFileSync('assets/splash.png', await render(2732, 2732, splashBody(2732)));
writeFileSync('assets/splash-dark.png', await render(2732, 2732, splashBody(2732)));
console.log('assets/*.png generated');
