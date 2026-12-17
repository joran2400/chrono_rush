/**
 * Generates the source images for app icons and splash screens, drawn in
 * code (no external asset): `npm run assets` then the native sizes are
 * produced by @capacitor/assets. The drawing is a canvas port of the in-game
 * logo (`src/ui/logo.ts`): keep both in step.
 */
import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';

const BG = '#0f1226';

/** Canvas 2D port of `logo()`: centered on (cx, cy), `k` = scale (logo is ~600 x 500 units). */
const drawLogo = `
function drawLogo(ctx, cx, cy, k) {
  const INK = '#1b1d33', CYAN = '#3fd4f4', YEL = '#ffc84a', ORG = '#ff9452';
  const MAG = '#ff5fa2', RED = '#ff5a6b', WHITE = '#f6f7fc';
  const rr = (x, y, w, h, r) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill(); };
  const circ = (x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); };
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(k, k);
  // --- stopwatch
  const r = 62;
  ctx.save();
  ctx.translate(0, -118);
  ctx.rotate((-6 * Math.PI) / 180);
  for (const [dy, len] of [[-30, 70], [0, 100], [30, 60]]) {
    ctx.fillStyle = INK; rr(-r - 40 - len, dy - 9, len, 18, 9);
    ctx.fillStyle = CYAN; rr(-r - 36 - len, dy - 5, len - 8, 10, 5);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.35)'; circ(8, 14, r + 14);
  ctx.fillStyle = INK; rr(-22, -r - 40, 44, 34, 10); rr(-36, -r - 54, 72, 24, 12);
  ctx.fillStyle = YEL; rr(-15, -r - 34, 30, 24, 6); rr(-29, -r - 48, 58, 14, 7);
  const px = Math.cos(-0.8) * (r + 16), py = Math.sin(-0.8) * (r + 16);
  ctx.fillStyle = INK; circ(px, py, 17);
  ctx.fillStyle = YEL; circ(px, py, 10);
  ctx.fillStyle = INK; circ(0, 0, r + 14);
  ctx.fillStyle = ORG; circ(0, 0, r + 6);
  ctx.fillStyle = INK; circ(0, 0, r - 2);
  ctx.fillStyle = '#fff6e0'; circ(0, 0, r - 7);
  ctx.globalAlpha = 0.9; ctx.fillStyle = MAG;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, r - 14, -Math.PI / 2, -Math.PI / 2 + 1.9);
  ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1;
  ctx.fillStyle = INK;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    circ(Math.cos(a) * (r - 16), Math.sin(a) * (r - 16), i % 3 === 0 ? 4.5 : 2.5);
  }
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.beginPath(); ctx.ellipse(-r * 0.36, -r * 0.46, r * 0.25, r * 0.11, 0, 0, Math.PI * 2); ctx.fill();
  ctx.save(); ctx.rotate(1.9); ctx.fillStyle = INK; rr(-4, -r + 16, 8, r - 14, 4); ctx.restore();
  ctx.fillStyle = INK; circ(0, 0, 9);
  ctx.fillStyle = RED; circ(0, 0, 4);
  ctx.restore();
  // --- CHRONO: ink outline + hard shadow
  ctx.font = 'bold 112px system-ui, "Segoe UI", Roboto, Arial, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  ctx.lineWidth = 18; ctx.strokeStyle = INK; ctx.fillStyle = INK;
  ctx.strokeText('CHRONO', 0, 54); ctx.fillText('CHRONO', 0, 54);
  ctx.strokeText('CHRONO', 0, 44);
  ctx.fillStyle = WHITE; ctx.fillText('CHRONO', 0, 44);
  // --- RUSH sticker
  const rw = 330, rh = 112, sk = 26;
  const quad = (dx, dy, g) => {
    ctx.beginPath();
    ctx.moveTo(-rw / 2 + sk + dx - g, -rh / 2 + dy - g);
    ctx.lineTo(rw / 2 + sk + dx + g, -rh / 2 + dy - g);
    ctx.lineTo(rw / 2 - sk + dx + g, rh / 2 + dy + g);
    ctx.lineTo(-rw / 2 - sk + dx - g, rh / 2 + dy + g);
    ctx.closePath(); ctx.fill();
  };
  ctx.save();
  ctx.translate(18, 158);
  ctx.rotate((-5 * Math.PI) / 180);
  ctx.scale(1.03, 1.03);
  ctx.fillStyle = 'rgba(0,0,0,0.35)'; quad(8, 14, 9);
  ctx.fillStyle = INK; quad(0, 0, 9);
  ctx.fillStyle = YEL; quad(0, 0, 0);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.moveTo(-rw / 2 + sk + 14, -rh / 2 + 10); ctx.lineTo(rw / 2 + sk - 18, -rh / 2 + 10);
  ctx.lineTo(rw / 2 + sk - 22, -rh / 2 + 22); ctx.lineTo(-rw / 2 + sk + 10, -rh / 2 + 22);
  ctx.closePath(); ctx.fill();
  ctx.font = 'bold 100px system-ui, "Segoe UI", Roboto, Arial, sans-serif';
  const tw = ctx.measureText('RUSH').width;
  const ts = Math.min(1, (rw - 40) / tw);
  ctx.scale(ts, ts);
  ctx.fillStyle = INK; ctx.fillText('RUSH', 0, 2);
  ctx.restore();
  ctx.restore();
}
/** Background with a soft light behind the logo. */
function drawBg(ctx, w, h) {
  ctx.fillStyle = '${BG}'; ctx.fillRect(0, 0, w, h);
  const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.min(w, h) * 0.5);
  g.addColorStop(0, 'rgba(143,124,255,0.35)'); g.addColorStop(1, 'rgba(143,124,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
}`;

async function render(width: number, height: number, body: string): Promise<Buffer> {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width, height } });
  await page.setContent(
    `<html><body style="margin:0;background:transparent"><canvas id="c" width="${width}" height="${height}"></canvas><script>${drawLogo}
     const ctx = document.getElementById('c').getContext('2d'); ${body}</script></body></html>`,
  );
  const data = await page.evaluate(() =>
    (document.getElementById('c') as HTMLCanvasElement).toDataURL('image/png'),
  );
  await browser.close();
  return Buffer.from(data.split(',')[1], 'base64');
}

// Logo bounding box is about x -300..300, y -265..230 (logo units): centered at y = -18.
const logoAt = (size: number, width: number) =>
  `drawLogo(ctx, ${size / 2}, ${size / 2} + ${(18 * width) / 600}, ${width / 600});`;

writeFileSync(
  'assets/icon-only.png',
  await render(1024, 1024, `drawBg(ctx, 1024, 1024); ${logoAt(1024, 880)}`),
);
writeFileSync('assets/icon-background.png', await render(1024, 1024, 'drawBg(ctx, 1024, 1024);'));
// Adaptive icon foreground: keep the drawing inside the 66 % safe zone.
writeFileSync('assets/icon-foreground.png', await render(1024, 1024, logoAt(1024, 640)));
const splash = `ctx.fillStyle = '${BG}'; ctx.fillRect(0, 0, 2732, 2732); ${logoAt(2732, 1300)}`;
writeFileSync('assets/splash.png', await render(2732, 2732, splash));
writeFileSync('assets/splash-dark.png', await render(2732, 2732, splash));
console.log('assets/*.png generated');
