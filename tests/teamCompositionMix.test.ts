import assert from 'node:assert';
import { FRANCHISES } from '../src/data/franchises.ts';
import { PLAYER_BY_ID } from '../src/data/players.ts';
import { createInitialAuctionState, accelerateAuctionWithAI } from '../src/engine/auctionEngine.ts';
import { canFranchiseBid, getDefaultAuctionConfig, getMaxAllowedBidForFranchise } from '../src/engine/rules.ts';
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
  assert.ok(
    counts.wicketkeepers >= reqs.minWicketkeepers,
    `${label} ${code}: expected >= ${reqs.minWicketkeepers} wicketkeepers, got ${counts.wicketkeepers}`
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
      true,
      'Human franchise with 3 wicketkeepers and open squad slots must be allowed to bid on a 4th wicketkeeper'
    );

    const fourthWkRes = computeFranchiseWillingness(
      csk,
      wkCandidate,
      st.franchises,
      [wkCandidate, makeDummySquadPlayer('pool_wk_extra1', 'Wicketkeeper Batter') as unknown as AuctionPlayer],
      cfg,
      9191
    );
    // Note: when all teams have 3 WKs (0 league need) and squad composition allows, AI is not capped at 3 WKs
    const all3WkFranchises = Object.fromEntries(
      Object.entries(st.franchises).map(([k, f]) => [
        k,
        k === 'CSK'
          ? f
          : {
              ...f,
              squad: [
                makeDummySquadPlayer(`${k}_wk1`, 'Wicketkeeper Batter'),
                makeDummySquadPlayer(`${k}_wk2`, 'Wicketkeeper Batter'),
                makeDummySquadPlayer(`${k}_wk3`, 'Wicketkeeper Batter')
              ]
            }
      ])
    ) as typeof st.franchises;
    const fourthWkAllowedRes = computeFranchiseWillingness(
      csk,
      wkCandidate,
      all3WkFranchises,
      [wkCandidate],
      cfg,
      9191
    );
    assert.ok(
      fourthWkAllowedRes.willingnessLakhs >= 30,
      `AI team with 3 WKs and open composition slots must not be blocked from bidding on a 4th WK (got ${fourthWkAllowedRes.willingnessLakhs})`
    );
    void fourthWkRes;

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
    const aiSlotLockCheck = canFranchiseBid(mi, 30, extraBatterCandidate, cfg, null);
    assert.strictEqual(
      aiSlotLockCheck.allowed,
      false,
      'AI franchise at 23/25 needing 2 WKs must reserve its last 2 max slots for WKs'
    );
    const manualNoSlotLockCheck = canFranchiseBid(
      { ...mi, isHuman: true },
      30,
      extraBatterCandidate,
      cfg,
      null
    );
    assert.strictEqual(
      manualNoSlotLockCheck.allowed,
      true,
      'Manual human franchise at 23/25 must not be restricted by Slot Lock'
    );
    const aiNeededWkCheck = canFranchiseBid(mi, 30, wkCandidate, cfg, null);
    assert.strictEqual(
      aiNeededWkCheck.allowed,
      true,
      'AI franchise at 23/25 needing 2 WKs must be allowed to bid on a WK'
    );

    // Safe bid reserve lock: AI bidders must reserve 30L per remaining min-squad slot,
    // while manual human players are free to bid up to their full remaining purse.
    const lowPurseAi = { ...mi, isHuman: false, squad: mi.squad.slice(0, 20), purseRemainingLakhs: 150 };
    assert.strictEqual(
      getMaxAllowedBidForFranchise(lowPurseAi, cfg),
      60,
      'AI franchise at 20/24 with 150L purse must reserve 90L (max safe bid 60L)'
    );
    assert.strictEqual(
      canFranchiseBid(lowPurseAi, 100, wkCandidate, cfg, null).allowed,
      false,
      'AI bidder must be blocked by safe bid lock when bidding above maxSafeBid'
    );
    const lowPurseHuman = { ...lowPurseAi, isHuman: true };
    assert.strictEqual(
      getMaxAllowedBidForFranchise(lowPurseHuman, cfg),
      150,
      'Manual human franchise must not have safe bid reserve deducted'
    );
    assert.strictEqual(
      canFranchiseBid(lowPurseHuman, 150, wkCandidate, cfg, null).allowed,
      true,
      'Manual human bidder must be allowed to bid up to full remaining purse'
    );
    assert.strictEqual(
      canFranchiseBid(lowPurseHuman, 155, wkCandidate, cfg, null).allowed,
      false,
      'Manual human bidder must still be blocked above actual remaining purse'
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
  console.log('  [OK] Uncapped 4+ WK bidding + mandatory slot reservation rules verified');

  // 3. Full Auction Simulations across seeds: ALL 10 teams must have 3 WKs + balanced mix + strong 8-OS fill + 0 compliance issues
  for (const seed of [101, 202, 303]) {
    const rep = runAllAISimulation({
      mode: 'MEGA_AUCTION',
      seed,
      poolPreset: 'FULL'
    });
    let totalOs = 0;
    for (const summary of rep.franchiseSummaries) {
      assertSquadSatisfiesMix(
        summary.code,
        summary.squad,
        { minSquadSize: 24, maxSquadSize: 25, maxOverseas: 8 },
        `FULL seed ${seed}`
      );
      totalOs += summary.overseasCount;
    }
    assert.ok(
      totalOs >= 70,
      `FULL seed ${seed}: expected league-wide overseas utilization >= 70/80 when maxOverseas=8 (got ${totalOs})`
    );
  }
  console.log('  [OK] Full Auction simulations (3 seeds x 10 teams = 30 squads) all hit 3+ WKs, balanced mix, & 8-OS target');

  // 4. STARTERS and COMPACT preset simulations: all 10 teams still hit 3+ WKs + full role mix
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
  console.log('  [OK] STARTERS & COMPACT preset simulations ensure 3+ WKs + balanced mix across all 10 teams');

  // 5. Season compliance evaluation, blocking schedule guard, supplementary signing guard, & autoResolve
  {
    const auc = createInitialAuctionState(
      { ...getDefaultAuctionConfig('MEGA_AUCTION', 'CSK'), speed: 'FAST', poolPreset: 'FULL' },
      { seed: 4040 }
    );
    accelerateAuctionWithAI(auc, true);
    const season = buildSeasonSnapshotFromAuction(auc, 'Compliance Check Season');

    // Remove enough WKs from CSK to drop below 3 WKs and put them back in unsoldPoolIds to verify blocking compliance & autoResolve
    const csk = season.franchises.CSK;
    const allCskWks = csk.squad.filter((p) => p.role === 'Wicketkeeper Batter');
    const removedWKs = allCskWks.slice(0, Math.max(2, allCskWks.length - 2));
    assert.ok(removedWKs.length >= 2 && allCskWks.length - removedWKs.length < 3);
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

    // Ensure supplementary signing allows a 4th+ WK on an already-3+-WK franchise when squad composition & purse have room
    const extraWkTeam = Object.values(season.franchises).find(
      (f) =>
        f.code !== 'CSK' &&
        f.squad.length < season.auctionConfig.maxSquadSize &&
        f.purseRemainingLakhs >= 30 &&
        season.unsoldPoolIds.some((pid) => {
          const p = PLAYER_BY_ID[pid];
          return (
            p?.role === 'Wicketkeeper Batter' &&
            (!p.isOverseas || f.analysis.overseasCount < season.auctionConfig.maxOverseas)
          );
        })
    );
    if (extraWkTeam) {
      const unsoldWkId = season.unsoldPoolIds.find((pid) => {
        const p = PLAYER_BY_ID[pid];
        return (
          p?.role === 'Wicketkeeper Batter' &&
          (!p.isOverseas || extraWkTeam.analysis.overseasCount < season.auctionConfig.maxOverseas)
        );
      })!;
      const wkBefore = extraWkTeam.analysis.wicketkeepers;
      signUnsoldPlayerToSeasonFranchise(season, extraWkTeam.code, unsoldWkId);
      assert.strictEqual(
        season.franchises[extraWkTeam.code].analysis.wicketkeepers,
        wkBefore + 1,
        'Supplementary signing must allow acquiring 4+ WKs when squad composition has room'
      );
    }

    autoResolveSeasonCompliance(season, 'CSK');
    assert.ok(
      season.franchises.CSK.analysis.wicketkeepers >= 3,
      `autoResolveSeasonCompliance must restore CSK to at least 3 wicketkeepers (got ${season.franchises.CSK.analysis.wicketkeepers})`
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
