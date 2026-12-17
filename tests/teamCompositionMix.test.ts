import assert from 'node:assert';
import { FRANCHISES } from '../src/data/franchises.ts';
import { PLAYER_BY_ID } from '../src/data/players.ts';
import { createInitialAuctionState, accelerateAuctionWithAI } from '../src/engine/auctionEngine.ts';
import { canFranchiseBid, getDefaultAuctionConfig } from '../src/engine/rules.ts';
import {
  autoResolveSeasonCompliance,
  buildSeasonSnapshotFromAuction,
  ensureSeasonSchedule,
  evaluateSeasonCompliance,
  signUnsoldPlayerToSeasonFranchise
} from '../src/engine/seasonManager.ts';
import { runAllAISimulation } from '../src/engine/simulator.ts';
import {
  analyzeSquad,
  getSquadCompositionRequirements,
  getSquadRoleCounts
} from '../src/engine/squadOptimizer.ts';
import { computeFranchiseWillingness } from '../src/engine/valuation.ts';
import type { AcquiredPlayer, AuctionPlayer } from '../src/shared/types.ts';

function makeDummySquadPlayer(
  id: string,
  role: AcquiredPlayer['role'],
  isOverseas = false
): AcquiredPlayer {
  return {
    playerId: id,
    name: `Player ${id}`,
    nationality: isOverseas ? 'Australia' : 'India',
    isOverseas,
    role,
    tacticalTags:
      role === 'Wicketkeeper Batter'
        ? ['Top Order']
        : role === 'Batter'
          ? ['Middle Order']
          : role === 'Fast Bowler'
            ? ['Powerplay Bowler', 'Death Bowler']
            : role === 'Spin Bowler'
              ? ['Wrist Spin']
              : ['Finisher'],
    cappedStatus: 'Capped',
    dataOrigin: 'VERIFIED_PROFILE',
    basePriceLakhs: 50,
    purchasePriceLakhs: 50,
    fairMarketValueLakhs: 100,
    acquiredAtLot: 1,
    auctionSet: 'Set 5'
  };
}

function assertSquadSatisfiesMix(
  code: keyof typeof import('../src/data/franchises.ts').FRANCHISE_BY_CODE,
  squad: AcquiredPlayer[],
  config: { minSquadSize: number; maxSquadSize: number; maxOverseas: number },
  label: string
): void {
  const reqs = getSquadCompositionRequirements(code, config);
  const counts = getSquadRoleCounts(squad);
  assert.ok(
    squad.length >= config.minSquadSize && squad.length <= config.maxSquadSize,
    `${label} ${code}: expected ${config.minSquadSize}-${config.maxSquadSize} players, got ${squad.length}`
  );
  assert.strictEqual(
    counts.wicketkeepers,
    reqs.targetWicketkeepers,
    `${label} ${code}: expected ${reqs.targetWicketkeepers} wicketkeepers, got ${counts.wicketkeepers}`
  );
  assert.ok(
    counts.batters >= reqs.minBatters,
    `${label} ${code}: expected >= ${reqs.minBatters} batters, got ${counts.batters}`
  );
  assert.ok(
    counts.allRounders >= reqs.minAllRounders,
    `${label} ${code}: expected >= ${reqs.minAllRounders} all-rounders, got ${counts.allRounders}`
  );
  assert.ok(
    counts.specialistBowlers >= reqs.minSpecialistBowlers,
    `${label} ${code}: expected >= ${reqs.minSpecialistBowlers} specialist bowlers, got ${counts.specialistBowlers}`
  );
  assert.ok(
    counts.purePaceBowlers >= reqs.minPaceBowlers,
    `${label} ${code}: expected >= ${reqs.minPaceBowlers} pace bowlers, got ${counts.purePaceBowlers}`
  );
  assert.ok(
    counts.pureSpinBowlers >= reqs.minSpinBowlers,
    `${label} ${code}: expected >= ${reqs.minSpinBowlers} spin bowlers, got ${counts.pureSpinBowlers}`
  );
  assert.ok(
    counts.overseasCount <= config.maxOverseas,
    `${label} ${code}: overseas ${counts.overseasCount} exceeds ${config.maxOverseas}`
  );
}

async function main(): Promise<void> {
  console.log('Running Team Composition & 3-Wicketkeeper Mix Tests...');

  // 1. All 10 franchise configs must specify 3 wicketkeepers & feasible scaled bounds
  for (const f of FRANCHISES) {
    assert.strictEqual(
      f.strategy.targetRoleQuotas.wicketkeepers,
      3,
      `${f.code} targetRoleQuotas.wicketkeepers must be 3`
    );
    for (const minSquadSize of [12, 15, 18, 20, 24, 25]) {
      const reqs = getSquadCompositionRequirements(f.code, {
        minSquadSize,
        maxSquadSize: Math.max(minSquadSize, 25)
      });
      assert.strictEqual(reqs.targetWicketkeepers, 3);
      assert.ok(
        reqs.targetWicketkeepers + reqs.minBatters + reqs.minAllRounders + reqs.minSpecialistBowlers <=
          minSquadSize,
        `${f.code} scaled minimums exceed minSquadSize=${minSquadSize}`
      );
    }
  }
  console.log('  [OK] All 10 franchise strategies target 3 wicketkeepers & scale feasibly across squad sizes');

  // 2. Human bid eligibility & AI valuation anti-hoarding / slot reservation unit checks
  {
    const cfg = getDefaultAuctionConfig('MEGA_AUCTION', 'CSK');
    const st = createInitialAuctionState(cfg, { seed: 9191, allAI: false });
    const csk = st.franchises.CSK;

    // Give CSK 3 WKs, 5 Batters, 5 All-rounders, 4 Fast Bowlers, 2 Spinners (19 players -> 0 mandatory gaps)
    const balanced19: AcquiredPlayer[] = [
      makeDummySquadPlayer('wk1', 'Wicketkeeper Batter'),
      makeDummySquadPlayer('wk2', 'Wicketkeeper Batter'),
      makeDummySquadPlayer('wk3', 'Wicketkeeper Batter'),
      makeDummySquadPlayer('bat1', 'Batter'),
      makeDummySquadPlayer('bat2', 'Batter'),
      makeDummySquadPlayer('bat3', 'Batter'),
      makeDummySquadPlayer('bat4', 'Batter'),
      makeDummySquadPlayer('bat5', 'Batter'),
      makeDummySquadPlayer('ar1', 'Batting All-rounder'),
      makeDummySquadPlayer('ar2', 'Batting All-rounder'),
      makeDummySquadPlayer('ar3', 'Bowling All-rounder'),
      makeDummySquadPlayer('ar4', 'Bowling All-rounder'),
      makeDummySquadPlayer('ar5', 'Bowling All-rounder'),
      makeDummySquadPlayer('fa1', 'Fast Bowler'),
      makeDummySquadPlayer('fa2', 'Fast Bowler'),
      makeDummySquadPlayer('fa3', 'Fast Bowler'),
      makeDummySquadPlayer('fa4', 'Fast Bowler'),
      makeDummySquadPlayer('sp1', 'Spin Bowler'),
      makeDummySquadPlayer('sp2', 'Spin Bowler')
    ];
    csk.squad = [...balanced19];
    csk.analysis = analyzeSquad(csk.squad, 'CSK', cfg);

    const wkCandidate: AuctionPlayer = {
      ...st.currentPlayer!,
      id: 'extra_wk_test',
      name: 'Extra Keeper',
      role: 'Wicketkeeper Batter',
      isOverseas: false,
      salaryCapLakhs: 400,
      urgentSalaryCapLakhs: 450,
      fairMarketValueLakhs: 200,
      eligibility: {
        ...st.currentPlayer!.eligibility,
        auctionSet: 'UWK1',
        basePriceLakhs: 30
      }
    };

    const humanFourthWkCheck = canFranchiseBid(csk, 30, wkCandidate, cfg, null);
    assert.strictEqual(
      humanFourthWkCheck.allowed,
      false,
      'Human franchise with 3 wicketkeepers must not be allowed to bid on a 4th wicketkeeper'
    );

    const fourthWkRes = computeFranchiseWillingness(
      csk,
      wkCandidate,
      st.franchises,
      [wkCandidate],
      cfg,
      9191
    );
    assert.strictEqual(
      fourthWkRes.willingnessLakhs,
      0,
      'Team with 3 wicketkeepers must not bid for a 4th wicketkeeper'
    );

    // Slot reservation test: team has 23/25 players, 1 WK (needs 2 more WKs -> totalMandatoryGaps = 2), slotsLeftInMax = 2
    const mi = st.franchises.MI;
    mi.squad = [
      makeDummySquadPlayer('mi_wk1', 'Wicketkeeper Batter'),
      makeDummySquadPlayer('mi_b1', 'Batter'),
      makeDummySquadPlayer('mi_b2', 'Batter'),
      makeDummySquadPlayer('mi_b3', 'Batter'),
      makeDummySquadPlayer('mi_b4', 'Batter'),
      makeDummySquadPlayer('mi_b5', 'Batter'),
      makeDummySquadPlayer('mi_a1', 'Batting All-rounder'),
      makeDummySquadPlayer('mi_a2', 'Batting All-rounder'),
      makeDummySquadPlayer('mi_a3', 'Bowling All-rounder'),
      makeDummySquadPlayer('mi_a4', 'Bowling All-rounder'),
      makeDummySquadPlayer('mi_a5', 'Bowling All-rounder'),
      makeDummySquadPlayer('mi_f1', 'Fast Bowler'),
      makeDummySquadPlayer('mi_f2', 'Fast Bowler'),
      makeDummySquadPlayer('mi_f3', 'Fast Bowler'),
      makeDummySquadPlayer('mi_f4', 'Fast Bowler'),
      makeDummySquadPlayer('mi_f5', 'Fast Bowler'),
      makeDummySquadPlayer('mi_s1', 'Spin Bowler'),
      makeDummySquadPlayer('mi_s2', 'Spin Bowler'),
      makeDummySquadPlayer('mi_s3', 'Spin Bowler'),
      makeDummySquadPlayer('mi_b6', 'Batter'),
      makeDummySquadPlayer('mi_a6', 'Bowling All-rounder'),
      makeDummySquadPlayer('mi_f6', 'Fast Bowler'),
      makeDummySquadPlayer('mi_b7', 'Batter')
    ];
    mi.analysis = analyzeSquad(mi.squad, 'MI', cfg);

    const extraBatterCandidate: AuctionPlayer = {
      ...wkCandidate,
      id: 'extra_bat_test',
      name: 'Extra Batter',
      role: 'Batter',
      eligibility: {
        ...wkCandidate.eligibility,
        auctionSet: 'UBA1',
        basePriceLakhs: 30
      }
    };
    const humanSlotLockCheck = canFranchiseBid(mi, 30, extraBatterCandidate, cfg, null);
    assert.strictEqual(
      humanSlotLockCheck.allowed,
      false,
      'Franchise at 23/25 needing 2 WKs must reserve its last 2 max slots for WKs'
    );
    const humanNeededWkCheck = canFranchiseBid(mi, 30, wkCandidate, cfg, null);
    assert.strictEqual(
      humanNeededWkCheck.allowed,
      true,
      'Franchise at 23/25 needing 2 WKs must be allowed to bid on a WK'
    );

    const slotReserveRes = computeFranchiseWillingness(
      mi,
      extraBatterCandidate,
      st.franchises,
      [extraBatterCandidate, wkCandidate],
      cfg,
      9191
    );
    assert.strictEqual(
      slotReserveRes.willingnessLakhs,
      0,
      'Team at 23/25 needing 2 WKs must reserve its remaining slots for WKs'
    );

    const neededWkRes = computeFranchiseWillingness(
      mi,
      wkCandidate,
      st.franchises,
      [wkCandidate],
      cfg,
      9191
    );
    assert.ok(
      neededWkRes.willingnessLakhs >= 30,
      `Team missing WKs must actively bid on affordable WK (got ${neededWkRes.willingnessLakhs})`
    );
  }
  console.log('  [OK] Human & AI WK cap + mandatory slot reservation rules verified');

  // 3. Full Auction Simulations across seeds: ALL 10 teams must have 3 WKs + balanced mix + 0 compliance issues
  for (const seed of [101, 202, 303]) {
    const rep = runAllAISimulation({
      mode: 'MEGA_AUCTION',
      seed,
      poolPreset: 'FULL'
    });
    for (const summary of rep.franchiseSummaries) {
      assertSquadSatisfiesMix(
        summary.code,
        summary.squad,
        { minSquadSize: 24, maxSquadSize: 25, maxOverseas: 8 },
        `FULL seed ${seed}`
      );
    }
  }
  console.log('  [OK] Full Auction simulations (3 seeds x 10 teams = 30 squads) all hit 3 WKs + balanced mix');

  // 4. STARTERS and COMPACT preset simulations: all 10 teams still hit 3 WKs + full role mix
  for (const preset of ['STARTERS', 'COMPACT'] as const) {
    for (const seed of [7, 101]) {
      const rep = runAllAISimulation({
        mode: 'MEGA_AUCTION',
        seed,
        poolPreset: preset
      });
      for (const summary of rep.franchiseSummaries) {
        assertSquadSatisfiesMix(
          summary.code,
          summary.squad,
          { minSquadSize: 24, maxSquadSize: 25, maxOverseas: 8 },
          `${preset} seed ${seed}`
        );
      }
    }
  }
  console.log('  [OK] STARTERS & COMPACT preset simulations ensure 3 WKs + balanced mix across all 10 teams');

  // 5. Season compliance evaluation, blocking schedule guard, supplementary signing guard, & autoResolve
  {
    const auc = createInitialAuctionState(
      { ...getDefaultAuctionConfig('MEGA_AUCTION', 'CSK'), speed: 'FAST', poolPreset: 'FULL' },
      { seed: 4040 }
    );
    accelerateAuctionWithAI(auc, true);
    const season = buildSeasonSnapshotFromAuction(auc, 'Compliance Check Season');

    // Remove 2 WKs from CSK and put them back in unsoldPoolIds to verify blocking compliance & autoResolve
    const csk = season.franchises.CSK;
    const removedWKs = csk.squad.filter((p) => p.role === 'Wicketkeeper Batter').slice(0, 2);
    assert.strictEqual(removedWKs.length, 2);
    const removedIds = new Set(removedWKs.map((p) => p.playerId));
    csk.squad = csk.squad.filter((p) => !removedIds.has(p.playerId));
    csk.purseRemainingLakhs += removedWKs.reduce((s, p) => s + p.purchasePriceLakhs, 0);
    csk.analysis = analyzeSquad(csk.squad, 'CSK', season.auctionConfig);
    season.unsoldPoolIds.push(...removedIds);

    season.complianceIssues = evaluateSeasonCompliance(
      season.franchises,
      season.auctionConfig.minSquadSize,
      season.auctionConfig.maxOverseas,
      season.auctionConfig.maxSquadSize
    );
    const wkError = season.complianceIssues.find(
      (i) => i.franchiseCode === 'CSK' && i.code === 'NO_WICKETKEEPER'
    );
    assert.ok(wkError && wkError.severity === 'ERROR', 'Missing < 3 WKs must emit ERROR compliance issue');

    assert.throws(
      () => ensureSeasonSchedule(season),
      /compliance errors/i,
      'Tournament schedule generation must block when a team lacks 3 WKs'
    );

    // Ensure supplementary signing rejects 4th WK on an already-3-WK franchise (MI)
    const unsoldWkId = season.unsoldPoolIds.find((pid) => PLAYER_BY_ID[pid]?.role === 'Wicketkeeper Batter');
    assert.ok(unsoldWkId, 'Expected an unsold WK in unsoldPoolIds');
    if (season.franchises.MI.squad.length < season.auctionConfig.maxSquadSize) {
      assert.throws(
        () => signUnsoldPlayerToSeasonFranchise(season, 'MI', unsoldWkId),
        /already has 3 wicketkeepers/i,
        'Supplementary signing must reject signing a 4th WK'
      );
    }

    autoResolveSeasonCompliance(season, 'CSK');
    assert.strictEqual(
      season.franchises.CSK.analysis.wicketkeepers,
      3,
      `autoResolveSeasonCompliance must restore CSK to 3 wicketkeepers (got ${season.franchises.CSK.analysis.wicketkeepers})`
    );
    assert.ok(
      !season.complianceIssues.some((i) => i.franchiseCode === 'CSK'),
      `CSK compliance issues must clear after autoResolve (remaining: ${JSON.stringify(season.complianceIssues)})`
    );

    const { season: scheduled } = ensureSeasonSchedule(season);
    assert.ok(scheduled.fixtures.length > 0, 'Schedule must generate cleanly once compliance passes');
  }
  console.log('  [OK] Blocking season compliance, supplementary signing guard, & auto-resolve verified');

  console.log('\nPASS: All Team Composition & 3-Wicketkeeper Mix tests passed!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
