import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runBatchBalanceLabS11 } from '../packages/balance-lab/src/seat-swap-audit.js';

function main() {
  const matches = Number(process.argv[2] ?? '2000');
  const pairs = Number(process.argv[3] ?? '200');
  const seed = Number(process.argv[4] ?? '20261223');

  const started = Date.now();
  const report = runBatchBalanceLabS11(matches, seed, pairs);
  const elapsedMs = Date.now() - started;

  const outDir = resolve(process.cwd(), 'reports');
  mkdirSync(outDir, { recursive: true });
  const outPath = resolve(outDir, `balance-s1.1-${matches}.json`);
  writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf-8');

  console.log(`=== Agent Arena Ruleset s1.1 Balance Audit (${elapsedMs}ms) ===`);
  console.log(`Matches: ${report.totalMatches} | P1: ${report.p1Wins} | P2: ${report.p2Wins} | Draws: ${report.draws} (${report.drawRatePct}%)`);
  console.log(`Turns: avg=${report.avgTurns}, median=${report.medianTurns}, p90=${report.p90Turns}, max=${report.maxTurns}`);
  console.log(`Overdrive rate: ${report.overdriveRatePct}% | Replay hash mismatches: ${report.replayHashMismatches}`);
  console.log(
    `Seat-Swap (${report.seatSwapAudit.pairs} pairs): P1=${report.seatSwapAudit.seatP1WinRatePct}% vs P2=${report.seatSwapAudit.seatP2WinRatePct}% | Mirror Mismatches=${report.seatSwapAudit.exactMirrorMismatches}`
  );
  console.log(`All Gates Passed: ${report.passedAllGates}`);
  console.log(`Report written directly to: ${outPath}`);
}

main();
