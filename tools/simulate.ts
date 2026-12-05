/**
 * Balance simulator: `npm run simulate [-- --runs 2000] [-- --no-skips]`.
 * Prints a summary and writes reports/balance-report.md (+ .json).
 * Exits with code 1 if a design target is missed.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { defaultBalance } from '../src/core/config';
import { MiniGameRegistry } from '../src/minigames/registry';
import { BOTS, checkTargets, fmt, simulateBot, type BotReport } from './sim/engine';

const args = process.argv.slice(2);
const runsArg = args.indexOf('--runs');
const runs = runsArg >= 0 ? Number(args[runsArg + 1]) : 2000;
const useSkips = !args.includes('--no-skips');

const games = MiniGameRegistry.all;
const t0 = Date.now();
const reports: BotReport[] = BOTS.map((bot, i) =>
  simulateBot(defaultBalance, games, bot, runs, i + 1, useSkips),
);
const checks = checkTargets(reports);

const lines: string[] = [];
lines.push(`# Rapport d'équilibrage CHRONO RUSH`, '');
lines.push(
  `${runs} parties par bot, ${games.length} mini-jeux, passes ${useSkips ? 'activées' : 'désactivées'}.`,
  '',
);
lines.push('## Durées de partie', '');
lines.push(
  '| Bot | Skill | Moyenne | Médiane | P10 | P90 | Max | > 15 min | > 16 min | Réussites | Passes |',
);
lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
for (const r of reports) {
  lines.push(
    `| ${r.bot.label} | ${r.bot.skill} | ${fmt(r.mean)} | ${fmt(r.median)} | ${fmt(r.p10)} | ${fmt(r.p90)} | ${fmt(r.max)} | ${(r.over15 * 100).toFixed(1)} % | ${(r.over18 * 100).toFixed(1)} % | ${r.meanSuccesses.toFixed(1)} | ${r.meanSkips.toFixed(2)} |`,
  );
}
lines.push('', '## Courbe de survie (part des parties encore en vie au début de la minute)', '');
lines.push('| Minute | ' + reports.map((r) => r.bot.label).join(' | ') + ' |');
lines.push('| --- | ' + reports.map(() => '---').join(' | ') + ' |');
for (let m = 0; m <= 20; m += 1) {
  lines.push(
    `| ${m} | ` + reports.map((r) => `${Math.round(r.survival[m] * 100)} %`).join(' | ') + ' |',
  );
}
lines.push('', '## Taux de réussite par palier', '');
const maxRows = Math.max(...reports.map((r) => r.tierSuccessRate.length));
lines.push('| Paliers | ' + reports.map((r) => r.bot.label).join(' | ') + ' |');
lines.push('| --- | ' + reports.map(() => '---').join(' | ') + ' |');
for (let i = 0; i < maxRows; i++) {
  const label = reports.find((r) => r.tierSuccessRate[i])!.tierSuccessRate[i].tiers;
  lines.push(
    `| ${label} | ` +
      reports
        .map((r) =>
          r.tierSuccessRate[i] ? `${Math.round(r.tierSuccessRate[i].rate * 100)} %` : '–',
        )
        .join(' | ') +
      ' |',
  );
}
lines.push('', '## Taux de réussite par mini-jeu', '');
lines.push('| Mini-jeu | ' + reports.map((r) => r.bot.label).join(' | ') + ' |');
lines.push('| --- | ' + reports.map(() => '---').join(' | ') + ' |');
for (const g of games) {
  lines.push(
    `| ${g.id} | ` +
      reports.map((r) => `${Math.round((r.gameSuccessRate[g.id] ?? 0) * 100)} %`).join(' | ') +
      ' |',
  );
}
lines.push('', '## Vérification des cibles', '');
for (const c of checks) lines.push(`- ${c.ok ? '✅' : '❌'} ${c.name} : ${c.detail}`);
lines.push('', `_Généré en ${((Date.now() - t0) / 1000).toFixed(1)} s._`, '');

mkdirSync('reports', { recursive: true });
writeFileSync('reports/balance-report.md', lines.join('\n'));
writeFileSync(
  'reports/balance-report.json',
  JSON.stringify({ runs, useSkips, reports, checks }, null, 2),
);

console.log(lines.slice(0, 12 + reports.length).join('\n'));
console.log('\nCibles :');
for (const c of checks) console.log(`  ${c.ok ? 'OK ' : 'KO '} ${c.name} : ${c.detail}`);
console.log('\nRapport complet : reports/balance-report.md');
if (checks.some((c) => !c.ok)) process.exitCode = 1;
