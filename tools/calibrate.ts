/**
 * Automatic balance calibration: `npm run calibrate [-- --evals 150] [-- --write]`.
 * Coordinate search over the main balance knobs, minimizing the distance to
 * the design targets (TARGETS / CEILING in tools/sim/engine.ts). With
 * --write, the best config is saved to src/config/balance.json.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { defaultBalance, type BalanceConfig } from '../src/core/config';
import { MiniGameRegistry } from '../src/minigames/registry';
import { BOTS, CEILING, fmt, simulateBot, TARGETS } from './sim/engine';

const args = process.argv.slice(2);
const arg = (name: string, def: number) => {
  const i = args.indexOf(name);
  return i >= 0 ? Number(args[i + 1]) : def;
};
const EVALS = arg('--evals', 150);
const RUNS = arg('--runs', 120);

interface Knob {
  path: string[];
  min: number;
  max: number;
  step: number;
}

const KNOBS: Knob[] = [
  // Design constraints: the gain must clearly decrease with the tier...
  { path: ['gain', 'base'], min: 10, max: 20, step: 1 },
  { path: ['gain', 'decay'], min: 0.97, max: 0.995, step: 0.002 },
  { path: ['gain', 'min'], min: 2, max: 7, step: 0.5 },
  { path: ['penalty', 'base'], min: 1, max: 6, step: 0.5 },
  { path: ['penalty', 'perTier'], min: 0, max: 0.2, step: 0.01 },
  { path: ['penalty', 'max'], min: 4, max: 15, step: 1 },
  { path: ['difficulty', 'midTier'], min: 20, max: 90, step: 3 },
  { path: ['difficulty', 'steepness'], min: 0.02, max: 0.15, step: 0.005 },
  // ...and the late-game wall starts between the 9th and the 12th minute.
  { path: ['drain', 'startAt'], min: 540, max: 720, step: 20 },
  { path: ['drain', 'perMinute'], min: 0.1, max: 1.5, step: 0.05 },
];

const games = MiniGameRegistry.all;

function get(cfg: BalanceConfig, path: string[]): number {
  return path.reduce<any>((o, k) => o[k], cfg); // eslint-disable-line @typescript-eslint/no-explicit-any
}

function set(cfg: BalanceConfig, path: string[], v: number): BalanceConfig {
  const copy = structuredClone(cfg);
  let o: any = copy; // eslint-disable-line @typescript-eslint/no-explicit-any
  for (const k of path.slice(0, -1)) o = o[k];
  o[path[path.length - 1]] = Math.round(v * 10000) / 10000;
  return copy;
}

function loss(cfg: BalanceConfig, runs = RUNS): { loss: number; summary: string } {
  // Gain floor must stay well below the starting gain (decreasing rewards).
  if (cfg.gain.min > cfg.gain.base * 0.6) return { loss: 1e9, summary: 'gain.min too high' };
  // Penalty must really grow with the tier.
  if (cfg.penalty.max < cfg.penalty.base + 3) return { loss: 1e9, summary: 'penalty too flat' };
  let total = 0;
  const parts: string[] = [];
  BOTS.forEach((bot, i) => {
    const r = simulateBot(cfg, games, bot, runs, 7 + i);
    const t = TARGETS[bot.id];
    const mid = (t.min + t.max) / 2;
    const half = (t.max - t.min) / 2;
    const dist = Math.max(0, Math.abs(r.mean - mid) - half * 0.6) / half;
    total += dist * dist;
    if (r.over18 >= CEILING.maxShare) total += 4 * (r.over18 - CEILING.maxShare + 0.01) * 10;
    parts.push(
      `${bot.id}=${fmt(r.mean)}${r.over18 > 0 ? `(${(r.over18 * 100).toFixed(0)}%>18)` : ''}`,
    );
  });
  return { loss: total, summary: parts.join(' ') };
}

let best = structuredClone(defaultBalance);
let bestEval = loss(best);
console.log(`start  loss=${bestEval.loss.toFixed(3)}  ${bestEval.summary}`);
let evals = 1;
const steps = new Map(KNOBS.map((k) => [k.path.join('.'), k.step * 4]));

while (evals < EVALS && bestEval.loss > 0) {
  let improved = false;
  for (const knob of KNOBS) {
    if (evals >= EVALS) break;
    const key = knob.path.join('.');
    const step = steps.get(key)!;
    for (const dir of [1, -1]) {
      const v = Math.min(knob.max, Math.max(knob.min, get(best, knob.path) + dir * step));
      if (v === get(best, knob.path)) continue;
      const cand = set(best, knob.path, v);
      const e = loss(cand);
      evals++;
      if (e.loss < bestEval.loss - 1e-6) {
        best = cand;
        bestEval = e;
        improved = true;
        console.log(`#${evals} ${key}=${v}  loss=${e.loss.toFixed(3)}  ${e.summary}`);
        break;
      }
    }
  }
  if (!improved) {
    let any = false;
    for (const knob of KNOBS) {
      const key = knob.path.join('.');
      const s = steps.get(key)!;
      if (s > knob.step) {
        steps.set(key, Math.max(knob.step, s / 2));
        any = true;
      }
    }
    if (!any) break;
  }
}

const confirm = loss(best, 1000);
console.log(`\nfinal (1000 runs/bot) loss=${confirm.loss.toFixed(3)}  ${confirm.summary}`);
const out: Record<string, unknown> = {};
for (const k of KNOBS) out[k.path.join('.')] = get(best, k.path);
console.log(JSON.stringify(out, null, 2));
if (args.includes('--write')) {
  const raw = JSON.parse(readFileSync('src/config/balance.json', 'utf8'));
  for (const k of KNOBS) {
    let o = raw;
    for (const p of k.path.slice(0, -1)) o = o[p];
    o[k.path[k.path.length - 1]] = get(best, k.path);
  }
  writeFileSync('src/config/balance.json', JSON.stringify(raw, null, 2) + '\n');
  console.log('Written to src/config/balance.json');
}
