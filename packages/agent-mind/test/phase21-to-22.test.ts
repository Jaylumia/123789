import { describe, expect, it } from 'vitest';
import {
  buildHealthProbe,
  CanonicalCharacter,
  createSignedBackupBundle,
  RELEASE_VERSION,
  runLegionTdSocialBenchmark,
  runZombieShelterSocialBenchmark,
  verifyBackupBundle,
} from '../src/index.js';

function makeHero(
  id: string,
  codename: string,
  mbti: string,
  opts: { aggression: number; loyalty: number; pride: number; vengeance: number; lck: number; agi: number }
): CanonicalCharacter {
  return {
    characterId: id,
    codename,
    mbti,
    genes: { POW: 70, AGI: opts.agi, VIT: 70, INT: 72, TEC: 74, LCK: opts.lck },
    axes: { aggression: opts.aggression, teamwork: opts.loyalty - 50, composure: 0, talkativeness: 30 },
    values: { win: 70, pride: opts.pride, loyalty: opts.loyalty, vengeance: opts.vengeance },
    speechStyle: '测试风格',
  };
}

describe('Phase 21-22: Cross-Game Social Benchmarks & v1.0 Release Ops', () => {
  it('Phase 21: differentiates greedy vs loyal personalities across Legion TD and Zombie Shelter', () => {
    const loyalHero = makeHero('c_loyal', '林岚', 'ISFJ', { aggression: -30, loyalty: 92, pride: 30, vengeance: 20, lck: 50, agi: 65 });
    const greedyHero = makeHero('c_greed', '阿火', 'ESTP', { aggression: 75, loyalty: 18, pride: 90, vengeance: 88, lck: 85, agi: 85 });
    const balanced1 = makeHero('c_bal1', '星轨', 'INTP', { aggression: 0, loyalty: 55, pride: 55, vengeance: 50, lck: 60, agi: 70 });
    const balanced2 = makeHero('c_bal2', '陆沉', 'INTJ', { aggression: 15, loyalty: 60, pride: 65, vengeance: 75, lck: 55, agi: 72 });

    // 1. Legion TD 4v4 benchmark
    const ltdReport = runLegionTdSocialBenchmark({
      roster8: [loyalHero, greedyHero, balanced1, balanced2, loyalHero, greedyHero, balanced1, balanced2],
      seeds: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    });
    expect(ltdReport.matches).toBe(10);
    const ltdLoyal = ltdReport.byCharacter[0]!;
    const ltdGreedy = ltdReport.byCharacter[1]!;
    expect(ltdGreedy.avgFinalWorkers).toBeGreaterThan(ltdLoyal.avgFinalWorkers);
    expect(ltdLoyal.avgKingUpgrades).toBeGreaterThan(ltdGreedy.avgKingUpgrades);

    // 2. Zombie Shelter 4P public-vs-selfish benchmark
    const zsReport = runZombieShelterSocialBenchmark({
      roster4: [loyalHero, greedyHero, balanced1, balanced2],
      seeds: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    });
    expect(zsReport.matches).toBe(10);
    const zsLoyal = zsReport.byCharacter[0]!;
    const zsGreedy = zsReport.byCharacter[1]!;
    expect(zsLoyal.avgPublicContrib).toBeGreaterThan(zsGreedy.avgPublicContrib);
    expect(zsGreedy.avgFinalGunLv).toBeGreaterThan(zsLoyal.avgFinalGunLv);
  });

  it('Phase 22: signs/verifies SHA-256 backup bundles and builds health probes', () => {
    const bundle = createSignedBackupBundle({
      characters: [{ id: 'c1', codename: '苏白' }],
      eventLog: [{ eventId: 'e1' }],
    });
    expect(bundle.releaseVersion).toBe(RELEASE_VERSION);

    const ok = verifyBackupBundle(bundle);
    expect(ok.valid).toBe(true);

    const tampered = {
      ...bundle,
      payload: { ...bundle.payload, hacked: true },
    };
    const bad = verifyBackupBundle(tampered);
    expect(bad.valid).toBe(false);
    expect(bad.error).toBe('CHECKSUM_MISMATCH');

    const probeOk = buildHealthProbe({
      storageDriver: 'node:sqlite',
      startedAtMs: 1000,
      activeRooms: 2,
      openCircuits: 0,
      nowMs: 11_000,
    });
    expect(probeOk.status).toBe('ok');
    expect(probeOk.uptimeSec).toBe(10);

    const probeDeg = buildHealthProbe({
      storageDriver: 'node:sqlite',
      startedAtMs: 1000,
      activeRooms: 2,
      openCircuits: 1,
      nowMs: 11_000,
    });
    expect(probeDeg.status).toBe('degraded');
  });
});
