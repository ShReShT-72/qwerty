import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { FRANCHISES } from '../src/data/franchises.ts';
import { getCatalogPlayersForMode, PLAYER_BY_ID, PLAYER_PROFILES, SEASON_ELIGIBILITY_TABLE } from '../src/data/players.ts';
import { VENUE_BY_ID } from '../src/data/venues.ts';
import {
  accelerateAuctionWithAI,
  createInitialAuctionState
} from '../src/engine/auctionEngine.ts';
import {
  initializeFixturePreparation,
  selectAIPlayingXI,
  validateAIPlayingXIComposition,
  validateTeamMatchSelection
} from '../src/engine/matchPrepEngine.ts';
import { canFranchiseBid, getDefaultAuctionConfig } from '../src/engine/rules.ts';
import {
  buildSeasonSnapshotFromAuction,
  configureMatchControlForSeason,
  ensureSeasonSchedule,
  evaluateSeasonCompliance,
  getDefaultTournamentConfig
} from '../src/engine/seasonManager.ts';
import {
  AI_XI_REQUIREMENTS,
  classifyBowlingOption,
  ELIGIBLE_AI_WK_SETS,
  evaluatePlayingXIComposition,
  getSpinStyleCategory,
  getSquadAdvancedComposition,
  getSquadRoleCounts,
  isEligibleAIWicketkeeper,
  isEligibleAIWicketkeeperSet,
  isGenuinePaceOption,
  isGenuineSpinOption,
  isLeftHandedBatter,
  isMarqueeSet1Wicketkeeper,
  MIN_GENUINE_AR_BOWLING_RATING,
  resolvePlayerAuctionSet,
  scoreLeadershipPairComplementarity,
  selectComplementaryLeadershipPair
} from '../src/engine/squadOptimizer.ts';
import {
  computeFairMarketValueLakhs,
  computeFranchiseWillingness,
  computePlayerSalaryCapLakhs,
  computePlayerUrgentSalaryCapLakhs,
  getGenuineBowlingAllRounderStyleKey,
  isStrategicCaptaincyCandidateName,
  isStrategicViceCaptaincyCandidateName
} from '../src/engine/valuation.ts';
import type {
  AcquiredPlayer,
  AuctionPlayer,
  FranchiseCode,
  SeasonFranchiseSnapshot,
  TournamentPlayerRecord
} from '../src/shared/types.ts';

function toAuctionPlayer(id: string): AuctionPlayer {
  const p = PLAYER_BY_ID[id];
  const e = SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[id];
  assert.ok(p && e, `Player ${id} missing from catalog`);
  return {
    ...p,
    eligibility: e,
    salaryCapLakhs: 1700,
    urgentSalaryCapLakhs: 1700,
    fairMarketValueLakhs: 1200
  };
}

function toAcquired(p: AuctionPlayer, priceLakhs: number): AcquiredPlayer {
  return {
    playerId: p.id,
    name: p.name,
    nationality: p.nationality,
    isOverseas: p.isOverseas,
    role: p.role,
    tacticalTags: p.tacticalTags,
    cappedStatus: p.eligibility.cappedStatus,
    dataOrigin: p.dataOrigin,
    basePriceLakhs: p.eligibility.basePriceLakhs,
    purchasePriceLakhs: priceLakhs,
    fairMarketValueLakhs: p.fairMarketValueLakhs,
    acquiredAtLot: 1,
    auctionSet: p.eligibility.auctionSet
  };
}

function toTournamentRecord(id: string): TournamentPlayerRecord {
  const p = PLAYER_BY_ID[id];
  const e = SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[id];
  assert.ok(p && e, `Missing player ${id}`);
  return {
    playerId: p.id,
    name: p.name,
    nationality: p.nationality,
    isOverseas: p.isOverseas,
    role: p.role,
    tacticalTags: p.tacticalTags,
    cappedStatus: e.cappedStatus,
    dataOrigin: p.dataOrigin,
    basePriceLakhs: e.basePriceLakhs,
    purchasePriceLakhs: e.basePriceLakhs,
    fairMarketValueLakhs: e.basePriceLakhs,
    acquiredAtLot: 1,
    auctionSet: e.auctionSet,
    battingStyle: p.battingStyle,
    bowlingStyle: p.bowlingStyle,
    dateOfBirth: p.dateOfBirth,
    age: p.age,
    iplFranchiseHistory: p.iplFranchiseHistory,
    iplFranchiseStints: p.iplFranchiseStints,
    attributes: p.attributes,
    careerStats: p.stats,
    formatStats: p.formatStats,
    profileAuditStatus: p.profileAuditStatus,
    seasonStats: {
      matches: 0,
      inningsBatted: 0,
      runs: 0,
      ballsFaced: 0,
      notOuts: 0,
      highestScore: 0,
      fours: 0,
      sixes: 0,
      fifties: 0,
      hundreds: 0,
      inningsBowled: 0,
      oversBowledBalls: 0,
      runsConceded: 0,
      wickets: 0,
      maidens: 0,
      bestBowlingWickets: 0,
      bestBowlingRuns: 0,
      catches: 0,
      runOuts: 0,
      stumpings: 0,
      playerOfTheMatchAwards: 0
    },
    isAvailable: true
  };
}

function listClientFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listClientFiles(full));
    else if (/\.(ts|tsx|html|css)$/.test(entry.name)) out.push(full);
  }
  return out;
}

async function main(): Promise<void> {
  console.log('=== Advanced AI Squad Building & Playing XI Composition Test Suite ===\n');

  // 1. Unit tests for classification accuracy
  console.log('1. Verifying role, bowling discipline, handedness & Marquee Set 1 WK classification...');

  // Catalog sanity: count actual eligible WKs across Marquee Set 1 + Set 1
  const allMarqueeSet1Wks = PLAYER_PROFILES.filter((p) => isMarqueeSet1Wicketkeeper(p));
  const allSet1Wks = PLAYER_PROFILES.filter(
    (p) =>
      p.role === 'Wicketkeeper Batter' &&
      resolvePlayerAuctionSet(p) === 'Set 1'
  );
  const allEligibleWks = PLAYER_PROFILES.filter((p) => isEligibleAIWicketkeeper(p));
  assert.strictEqual(ELIGIBLE_AI_WK_SETS.length, 2);
  assert.strictEqual(isEligibleAIWicketkeeperSet('Marquee Set 1'), true);
  assert.strictEqual(isEligibleAIWicketkeeperSet('Set 1'), true);
  assert.strictEqual(isEligibleAIWicketkeeperSet('Set 2'), false);
  assert.strictEqual(allMarqueeSet1Wks.length, 7, 'Expected 7 Marquee Set 1 WKs in 525p catalog');
  assert.strictEqual(allSet1Wks.length, 4, 'Expected 4 Set 1 WKs in 525p catalog');
  assert.strictEqual(allEligibleWks.length, 11, 'Expected 11 total eligible WKs across Marquee Set 1 + Set 1');
  console.log(
    `   Catalog eligible WKs (${allEligibleWks.length} total = ${allMarqueeSet1Wks.length} Marquee Set 1 + ${allSet1Wks.length} Set 1):`
  );
  console.log(`     Marquee Set 1: ${allMarqueeSet1Wks.map((p) => p.name).join(', ')}`);
  console.log(`     Set 1:         ${allSet1Wks.map((p) => p.name).join(', ')}`);

  // Non-WK players in Marquee Set 1 and Set 1 must NOT qualify
  assert.strictEqual(isEligibleAIWicketkeeper(PLAYER_BY_ID['p_kohli']), false);
  assert.strictEqual(isEligibleAIWicketkeeper(PLAYER_BY_ID['p_hardik']), false);
  const set1NonWk = PLAYER_PROFILES.find(
    (p) => resolvePlayerAuctionSet(p) === 'Set 1' && p.role !== 'Wicketkeeper Batter'
  )!;
  assert.ok(set1NonWk, 'Expected non-WK player in Set 1');
  assert.strictEqual(isEligibleAIWicketkeeper(set1NonWk), false, `Set 1 non-WK (${set1NonWk.name}) must not qualify`);

  // Marquee Set 1 WKs AND Set 1 WKs MUST qualify
  assert.strictEqual(isEligibleAIWicketkeeper(PLAYER_BY_ID['p_klrahul']), true);
  assert.strictEqual(isEligibleAIWicketkeeper(PLAYER_BY_ID['p_kishan']), true);
  assert.strictEqual(isEligibleAIWicketkeeper(PLAYER_BY_ID['p_klaasen']), true);
  assert.strictEqual(isEligibleAIWicketkeeper(PLAYER_BY_ID['p_pooran']), true, 'Pooran (Set 1 WK) must qualify');
  assert.strictEqual(isEligibleAIWicketkeeper(PLAYER_BY_ID['p_jitesh']), true, 'Jitesh (Set 1 WK) must qualify');

  // Later-set WKs (Set 2+) must NOT qualify for the mandatory Playing XI requirement
  const qdk = PLAYER_PROFILES.find((p) => p.name === 'Quinton De Kock')!;
  assert.strictEqual(resolvePlayerAuctionSet(qdk), 'Set 2');
  assert.strictEqual(isEligibleAIWicketkeeper(qdk), false, 'Set 2 WK (Quinton De Kock) must not satisfy mandatory requirement');
  const rickelton = PLAYER_PROFILES.find((p) => p.name === 'Ryan Rickelton')!;
  assert.strictEqual(isEligibleAIWicketkeeper(rickelton), false, 'Set 2 WK (Ryan Rickelton) must not satisfy mandatory requirement');

  // Handedness MUST come from battingStyle, never bowlingStyle
  const boult = PLAYER_BY_ID['p_boult']; // Right-hand bat, Left-arm fast-medium
  assert.strictEqual(isLeftHandedBatter(boult), false, 'Trent Boult bats right-handed despite left-arm bowling');
  const hazlewood = PLAYER_BY_ID['p_hazlewood']; // Left-hand bat, Right-arm fast-medium
  assert.strictEqual(isLeftHandedBatter(hazlewood), true, 'Josh Hazlewood bats left-handed despite right-arm bowling');
  const stokes = PLAYER_BY_ID['p_ben_stokes'];
  assert.strictEqual(isLeftHandedBatter(stokes), true);
  assert.strictEqual(classifyBowlingOption(stokes), 'PACE_ALL_ROUNDER');
  assert.strictEqual(isGenuinePaceOption(stokes), true);
  assert.strictEqual(isGenuineSpinOption(stokes), false);

  // Occasional part-time all-rounders MUST NOT count as genuine pace/spin options
  const parag = PLAYER_PROFILES.find((p) => p.name === 'Riyan Parag')!;
  assert.strictEqual(isGenuineSpinOption(parag), false, 'Riyan Parag (spin 48) must not count as genuine spin option');
  const dube = PLAYER_PROFILES.find((p) => p.name === 'Shivam Dube')!;
  assert.strictEqual(isGenuinePaceOption(dube), false, 'Shivam Dube (pace 46) must not count as genuine pace option');

  // Genuine spin all-rounders & specialists MUST count with accurate spin style
  assert.strictEqual(classifyBowlingOption(PLAYER_BY_ID['p_axar']), 'SPIN_ALL_ROUNDER');
  assert.strictEqual(getSpinStyleCategory(PLAYER_BY_ID['p_axar']), 'SLA');
  assert.strictEqual(classifyBowlingOption(PLAYER_BY_ID['p_rashid']), 'SPIN_ALL_ROUNDER');
  assert.strictEqual(getSpinStyleCategory(PLAYER_BY_ID['p_rashid']), 'LEG');
  assert.strictEqual(classifyBowlingOption(PLAYER_BY_ID['cat_017']), 'SPECIALIST_SPIN');
  assert.strictEqual(getSpinStyleCategory(PLAYER_BY_ID['cat_017']), 'LWS');
  assert.strictEqual(classifyBowlingOption(PLAYER_BY_ID['p_chris_green']), 'SPIN_ALL_ROUNDER');
  assert.strictEqual(getSpinStyleCategory(PLAYER_BY_ID['p_chris_green']), 'OFF');

  // Pure batters & WKs with part-time bowling styles MUST NOT count as genuine pace/spin options
  assert.strictEqual(isGenuineSpinOption(PLAYER_BY_ID['p_kohli']), false);
  assert.strictEqual(isGenuinePaceOption(PLAYER_BY_ID['p_kohli']), false);
  assert.strictEqual(isGenuineSpinOption(PLAYER_BY_ID['p_klaasen']), false);

  // Specialist fast vs fast-medium distinction
  assert.strictEqual(classifyBowlingOption(PLAYER_BY_ID['p_bumrah']), 'SPECIALIST_FAST');
  assert.strictEqual(classifyBowlingOption(PLAYER_BY_ID['p_bhuvneshwar']), 'SPECIALIST_FAST_MEDIUM');
  console.log('   [OK] All classification rules verified accurately.\n');

  // 2. Age-neutral cricketing complementarity Captain & Vice-Captain tests
  console.log('2. Verifying age-neutral cricketing complementarity for Captain & Vice-Captain...');
  const stokesParag = scoreLeadershipPairComplementarity(stokes, parag);
  assert.strictEqual(stokesParag.differentBattingHand, true, 'Stokes (LHB) + Parag (RHB) must differ in hand');
  assert.strictEqual(stokesParag.differentBowlingDiscipline, true, 'Stokes (pace) + Parag (spin) must differ in bowling discipline');
  assert.ok(
    !stokesParag.reasons.some((r) => /age|succession/i.test(r)),
    `Complementarity reasons must not mention age or succession: ${stokesParag.reasons.join(', ')}`
  );

  // Test 2a: Age MUST have zero effect on complementarity score or pair selection
  const youngCap = { ...stokes, age: 19 };
  const oldCap = { ...stokes, age: 42 };
  const nullAgeCap = { ...stokes, age: null };
  const youngVc = { ...parag, age: 18 };
  const oldVc = { ...parag, age: 41 };
  const evalA = scoreLeadershipPairComplementarity(youngCap, oldVc);
  const evalB = scoreLeadershipPairComplementarity(oldCap, youngVc);
  const evalC = scoreLeadershipPairComplementarity(nullAgeCap, { ...parag, age: null });
  assert.strictEqual(evalA.complementarityScore, stokesParag.complementarityScore, 'Age must not affect complementarityScore');
  assert.strictEqual(evalB.complementarityScore, stokesParag.complementarityScore, 'Reversed age gap must not affect complementarityScore');
  assert.strictEqual(evalC.complementarityScore, stokesParag.complementarityScore, 'Null age must not affect complementarityScore');
  assert.deepStrictEqual(evalA.reasons, evalB.reasons, 'Reasons must be identical regardless of age');

  const ageFlipPair1 = selectComplementaryLeadershipPair(
    [
      { ...PLAYER_BY_ID['p_klrahul'], age: 20 },
      { ...PLAYER_BY_ID['p_axar'], age: 40 },
      { ...PLAYER_BY_ID['p_samson'], age: 38 }
    ],
    { isStrategicCap: isStrategicCaptaincyCandidateName, isStrategicVc: isStrategicViceCaptaincyCandidateName }
  );
  const ageFlipPair2 = selectComplementaryLeadershipPair(
    [
      { ...PLAYER_BY_ID['p_klrahul'], age: 40 },
      { ...PLAYER_BY_ID['p_axar'], age: 20 },
      { ...PLAYER_BY_ID['p_samson'], age: 21 }
    ],
    { isStrategicCap: isStrategicCaptaincyCandidateName, isStrategicVc: isStrategicViceCaptaincyCandidateName }
  );
  assert.strictEqual(ageFlipPair1.captain.id, ageFlipPair2.captain.id, 'Captain selection must be invariant to age');
  assert.strictEqual(ageFlipPair1.viceCaptain.id, ageFlipPair2.viceCaptain.id, 'Vice-Captain selection must be invariant to age');
  assert.strictEqual(ageFlipPair1.evaluation.totalScore, ageFlipPair2.evaluation.totalScore, 'Total score must be invariant to age');

  // Test 2b: WK+WK, Batter+Batter, Fast+Fast penalized vs complementary roles
  const wkWk = scoreLeadershipPairComplementarity(PLAYER_BY_ID['p_klrahul'], PLAYER_BY_ID['p_samson']);
  const batBat = scoreLeadershipPairComplementarity(PLAYER_BY_ID['p_kohli'], PLAYER_BY_ID['p_gill']);
  const fastFast = scoreLeadershipPairComplementarity(PLAYER_BY_ID['p_bumrah'], PLAYER_BY_ID['p_shami']);
  const wkBowlAr = scoreLeadershipPairComplementarity(PLAYER_BY_ID['p_klrahul'], PLAYER_BY_ID['p_axar']);
  const batBowlAr = scoreLeadershipPairComplementarity(PLAYER_BY_ID['p_shreyas'], PLAYER_BY_ID['p_jadeja']);
  const fastSpinAr = scoreLeadershipPairComplementarity(PLAYER_BY_ID['p_bumrah'], PLAYER_BY_ID['p_jadeja']);

  assert.ok(wkWk.complementarityScore < 0, `WK+WK should be penalized, got ${wkWk.complementarityScore}`);
  assert.ok(batBat.complementarityScore < 0, `Batter+Batter should be penalized, got ${batBat.complementarityScore}`);
  assert.ok(fastFast.complementarityScore < 0, `Fast+Fast should be penalized, got ${fastFast.complementarityScore}`);
  assert.ok(stokesParag.complementarityScore > wkWk.complementarityScore, 'Stokes+Parag must outscore WK+WK');
  assert.ok(wkBowlAr.complementarityScore > wkWk.complementarityScore, 'WK+Bowling AR must outscore WK+WK');
  assert.ok(batBowlAr.complementarityScore > batBat.complementarityScore, 'Batter+Bowling AR must outscore Batter+Batter');
  assert.ok(fastSpinAr.complementarityScore > fastFast.complementarityScore, 'Pace+Spin AR must outscore Fast+Fast');

  // Test 2c: selectComplementaryLeadershipPair avoids WK+WK when a suitable complementary alternative exists
  const avoidWkWk = selectComplementaryLeadershipPair(
    [PLAYER_BY_ID['p_klrahul'], PLAYER_BY_ID['p_samson'], PLAYER_BY_ID['p_axar']],
    { isStrategicCap: isStrategicCaptaincyCandidateName, isStrategicVc: isStrategicViceCaptaincyCandidateName }
  );
  assert.ok(
    !(avoidWkWk.captain.role === 'Wicketkeeper Batter' && avoidWkWk.viceCaptain.role === 'Wicketkeeper Batter'),
    `Expected solver to avoid WK+WK, got ${avoidWkWk.captain.name} / ${avoidWkWk.viceCaptain.name}`
  );
  // Test 2d: Handedness preference (LHB+RHB > RHB+RHB for identical role/bowling profile)
  const lhbRhbComp = scoreLeadershipPairComplementarity(
    { ...PLAYER_BY_ID['p_klrahul'], battingStyle: 'Left-hand bat' },
    { ...PLAYER_BY_ID['p_axar'], battingStyle: 'Right-hand bat' }
  );
  const rhbRhbComp = scoreLeadershipPairComplementarity(
    { ...PLAYER_BY_ID['p_klrahul'], battingStyle: 'Right-hand bat' },
    { ...PLAYER_BY_ID['p_axar'], battingStyle: 'Right-hand bat' }
  );
  assert.ok(lhbRhbComp.complementarityScore > rhbRhbComp.complementarityScore, 'LHB+RHB must outscore RHB+RHB');

  console.log(
    `   [OK] Age-invariant! Stokes+Parag=${stokesParag.complementarityScore} (${stokesParag.reasons.join(', ')}), Fast+SpinAR=${fastSpinAr.complementarityScore}, WK+BowlAR=${wkBowlAr.complementarityScore}, WK+WK=${wkWk.complementarityScore}, Bat+Bat=${batBat.complementarityScore}, Fast+Fast=${fastFast.complementarityScore}\n`
  );

  // 3. Cross-set anti-hoarding test for eligible Wicketkeepers (Marquee Set 1 + Set 1)
  console.log('3. Verifying cross-set eligible WK anti-hoarding & strict Playing XI assignment...');
  {
    const cfg = getDefaultAuctionConfig('MEGA_AUCTION', 'CSK');
    const st = createInitialAuctionState(cfg, { seed: 42, allAI: false });
    const kl = toAuctionPlayer('p_klrahul'); // Marquee Set 1 WK
    const pooran = toAuctionPlayer('p_pooran'); // Set 1 WK
    const klaasen = toAuctionPlayer('p_klaasen'); // Marquee Set 1 WK

    // Team with Marquee Set 1 WK (KL) must yield on both Marquee Set 1 WK (Klaasen) AND Set 1 WK (Pooran)
    st.franchises.MI.squad.push(toAcquired(kl, 1600));
    st.franchises.MI.purseRemainingLakhs -= 1600;
    const miSecondMarqueeWk = computeFranchiseWillingness(st.franchises.MI, klaasen, st.franchises, [klaasen, pooran], cfg, 42);
    const miCrossSetWk = computeFranchiseWillingness(st.franchises.MI, pooran, st.franchises, [pooran], cfg, 42);
    const rcbFirstMarqueeWk = computeFranchiseWillingness(st.franchises.RCB, klaasen, st.franchises, [klaasen, pooran], cfg, 42);
    const rcbFirstSet1Wk = computeFranchiseWillingness(st.franchises.RCB, pooran, st.franchises, [pooran], cfg, 42);
    assert.strictEqual(miSecondMarqueeWk.willingnessLakhs, 0, 'AI with Marquee Set 1 WK must yield on 2nd Marquee Set 1 WK while others have 0');
    assert.strictEqual(miCrossSetWk.willingnessLakhs, 0, 'AI with Marquee Set 1 WK must yield on Set 1 WK while others have 0');
    assert.ok(rcbFirstMarqueeWk.willingnessLakhs > 0, 'AI with 0 eligible WK must bid for Marquee Set 1 WK');
    assert.ok(rcbFirstSet1Wk.willingnessLakhs > 0, 'AI with 0 eligible WK must bid for Set 1 WK');

    // Reverse cross-set check: team with Set 1 WK (Pooran) must yield on Marquee Set 1 WK (Klaasen)
    st.franchises.RR.squad.push(toAcquired(pooran, 1500));
    st.franchises.RR.purseRemainingLakhs -= 1500;
    const rrCrossSetWk = computeFranchiseWillingness(st.franchises.RR, klaasen, st.franchises, [klaasen], cfg, 42);
    assert.strictEqual(rrCrossSetWk.willingnessLakhs, 0, 'AI with Set 1 WK must yield on Marquee Set 1 WK while others have 0');

    // Human purchase reduces available eligible WKs count
    st.franchises.CSK.squad.push(toAcquired(kl, 1400), toAcquired(pooran, 1400));
    const humanEligibleCount = st.franchises.CSK.squad.filter((p) => isEligibleAIWicketkeeper(p)).length;
    assert.strictEqual(humanEligibleCount, 2);
    assert.strictEqual(allEligibleWks.length - humanEligibleCount, 9, 'Human taking 2 leaves exactly 9 eligible WKs for 9 AI teams');

    // Verify Set 2 WK (Quinton De Kock) cannot displace an eligible Set 1 WK (Pooran) or Marquee Set 1 WK (KL Rahul)
    const syntheticSquad = [
      'p_klrahul', // Marquee Set 1 WK (RHB)
      qdk.id, // Set 2 WK (LHB) — NOT eligible for mandatory requirement!
      'p_bumrah', // Fast (RHB)
      'p_starc', // Fast (LHB)
      'p_hardik', // Pace AR (RHB)
      'p_ben_stokes', // Pace AR (LHB)
      'p_axar', // Spin AR (LHB, SLA)
      'p_chahal', // Spec Spin (RHB, LEG)
      'p_kohli', // Batter (RHB)
      'p_surya', // Batter (RHB)
      'p_rohit', // Batter (RHB)
      'p_shreyas', // Batter (RHB)
      'p_bhuvneshwar' // Fast-med (RHB)
    ].map((id) => toTournamentRecord(id));
    const fakeTeam: SeasonFranchiseSnapshot = {
      code: 'MI',
      name: 'Mumbai Indians',
      shortName: 'MI',
      city: 'Mumbai',
      homeVenueId: 'wankhede',
      primaryColor: '#004BA0',
      secondaryColor: '#D1AB3E',
      titles: 5,
      isHuman: false,
      strategy: FRANCHISES.find((f) => f.code === 'MI')!.strategy,
      initialPurseLakhs: 12000,
      purseRemainingLakhs: 1000,
      totalSpentLakhs: 11000,
      squad: syntheticSquad,
      analysis: {
        totalPlayers: syntheticSquad.length,
        indianCount: 9,
        overseasCount: 4,
        openers: 2,
        middleOrder: 4,
        finishers: 2,
        wicketkeepers: 2,
        paceBowlers: 4,
        spinBowlers: 2,
        allRounders: 3,
        deathBowlers: 2,
        balanceScore: 90,
        strengths: [],
        weaknesses: []
      }
    };
    const tCfg = getDefaultTournamentConfig('Test');
    const venue = VENUE_BY_ID['wankhede'];
    const sel = selectAIPlayingXI(fakeTeam, fakeTeam, venue, tCfg, 42, true);
    const report = validateAIPlayingXIComposition(sel, fakeTeam, tCfg);
    assert.strictEqual(report.valid, true, `Expected valid XI, got violations: ${report.violations.join('; ')}`);
    assert.strictEqual(sel.wicketkeeperId, 'p_klrahul', 'Marquee Set 1 WK (KL Rahul) must be assigned as wicketkeeper');
    assert.ok(sel.playingXIIds.includes('p_klrahul'), 'KL Rahul must be in Playing XI');
    assert.ok(report.paceOptions.length >= 4);
    assert.ok(report.spinOptions.length >= 2);
    assert.ok(report.leftHandBatters.length >= 3 && report.leftHandBatters.length <= 4);
    assert.strictEqual(report.distinctSpinStyleCount, 2, 'Should pair SLA + LEG spin styles');

    const pair = selectComplementaryLeadershipPair(
      syntheticSquad.filter((p) => sel.playingXIIds.includes(p.playerId)),
      { isStrategicCap: isStrategicCaptaincyCandidateName, isStrategicVc: isStrategicViceCaptaincyCandidateName }
    );
    assert.notStrictEqual(pair.captain.playerId, pair.viceCaptain.playerId);

    // Verify Set 1 WK alone satisfies mandatory Playing XI validation
    const set1OnlySquad = syntheticSquad.map((p) =>
      p.playerId === 'p_klrahul' ? toTournamentRecord('p_jitesh') : p
    );
    const set1Team: SeasonFranchiseSnapshot = { ...fakeTeam, squad: set1OnlySquad };
    const set1Sel = selectAIPlayingXI(set1Team, set1Team, venue, tCfg, 42, true);
    const set1Report = validateAIPlayingXIComposition(set1Sel, set1Team, tCfg);
    assert.strictEqual(set1Report.valid, true, `Set 1 WK (Jitesh Sharma) must satisfy mandatory XI requirement: ${set1Report.violations.join('; ')}`);
    assert.strictEqual(set1Sel.wicketkeeperId, 'p_jitesh', 'Set 1 WK must be assigned as wicketkeeper');

    // Verify Set 2 WK alone does NOT satisfy mandatory Playing XI validation
    const set2OnlySquad = syntheticSquad.filter((p) => p.playerId !== 'p_klrahul');
    const set2Team: SeasonFranchiseSnapshot = { ...fakeTeam, squad: set2OnlySquad };
    const set2Sel = selectAIPlayingXI(set2Team, set2Team, venue, tCfg, 42, true);
    const set2Report = validateAIPlayingXIComposition(set2Sel, set2Team, tCfg);
    assert.strictEqual(set2Report.valid, false, 'Set 2 WK alone must NOT satisfy mandatory AI Playing XI requirement');
    assert.ok(set2Report.violations.some((v) => /Marquee Set 1 or Set 1/i.test(v)));
  }
  console.log('   [OK] Cross-set eligible WK anti-hoarding & strict XI assignment verified.\n');

  // 3b. Phase 3C: Spin-style diversity inventory & duplicate-style auction valuation checks
  console.log('3b. Verifying Phase 3C spin-style diversity inventory & auction valuation...');
  {
    assert.strictEqual(
      MIN_GENUINE_AR_BOWLING_RATING,
      55,
      'MIN_GENUINE_AR_BOWLING_RATING threshold must remain 55'
    );

    const cfg = {
      ...getDefaultAuctionConfig('MEGA_AUCTION', 'CSK'),
      poolPreset: 'FULL' as const
    };
    const fullPool: AuctionPlayer[] = getCatalogPlayersForMode('MEGA_AUCTION').map((p) => ({
      ...p,
      salaryCapLakhs: computePlayerSalaryCapLakhs(p, p.eligibility),
      urgentSalaryCapLakhs: computePlayerUrgentSalaryCapLakhs(p, p.eligibility),
      fairMarketValueLakhs: computeFairMarketValueLakhs(p, p.eligibility)
    }));
    const byId = new Map<string, AuctionPlayer>(fullPool.map((p) => [p.id, p]));
    const getReal = (id: string): AuctionPlayer => {
      const p = byId.get(id);
      assert.ok(p, `Expected ${id} in full auction pool`);
      return p;
    };

    const jadeja = getReal('p_jadeja');
    const axar = getReal('p_axar');
    const chahal = getReal('p_chahal');
    const sundar = getReal('p_sundar');
    const santner = getReal('p_santner');
    const rashid = getReal('p_rashid');
    const bishnoi = getReal('p_bishnoi');

    // Verify extended getSquadAdvancedComposition spin-style inventory fields
    const slaDupComp = getSquadAdvancedComposition([jadeja, axar]);
    assert.strictEqual(slaDupComp.genuineSpinCount, 2);
    assert.strictEqual(slaDupComp.specialistSpinCount, 0);
    assert.strictEqual(slaDupComp.spinAllRounderCount, 2);
    assert.strictEqual(slaDupComp.spinStyleCounts.SLA, 2);
    assert.strictEqual(slaDupComp.spinAllRounderStyleCounts.SLA, 2);
    assert.strictEqual(slaDupComp.specialistSpinStyleCounts.SLA, 0);
    assert.strictEqual(slaDupComp.mostDuplicatedSpinStyle, 'SLA');
    assert.strictEqual(slaDupComp.maxSpinStyleCount, 2);
    assert.strictEqual(slaDupComp.hasPreferredSpinCombo, false);
    assert.strictEqual(slaDupComp.hasComplementarySpinPair, false);

    const idealComp = getSquadAdvancedComposition([jadeja, chahal]);
    assert.strictEqual(idealComp.genuineSpinCount, 2);
    assert.strictEqual(idealComp.specialistSpinCount, 1);
    assert.strictEqual(idealComp.spinAllRounderCount, 1);
    assert.strictEqual(idealComp.spinAllRounderStyleCounts.SLA, 1);
    assert.strictEqual(idealComp.specialistSpinStyleCounts.LEG, 1);
    assert.strictEqual(idealComp.maxSpinStyleCount, 1);
    assert.strictEqual(idealComp.hasPreferredSpinCombo, true);
    assert.strictEqual(idealComp.hasComplementarySpinPair, true);

    const remainingPool = (excludeIds: string[]) =>
      fullPool.filter((p) => !excludeIds.includes(p.id));

    // Scenario A: GT holds Jadeja (SLA AR) + Axar (SLA AR) -> LEG specialist (Chahal) & OFF AR (Sundar) must outscore 3rd SLA AR (Santner)
    const stA = createInitialAuctionState(cfg, { seed: 42, allAI: false });
    stA.franchises.GT.squad.push(toAcquired(jadeja, 1100), toAcquired(axar, 1200));
    stA.franchises.GT.purseRemainingLakhs -= 2300;
    const remA = remainingPool(['p_jadeja', 'p_axar']);
    const evalChahalA = computeFranchiseWillingness(stA.franchises.GT, chahal, stA.franchises, remA, cfg, 42);
    const evalSundarA = computeFranchiseWillingness(stA.franchises.GT, sundar, stA.franchises, remA, cfg, 42);
    const evalSantnerA = computeFranchiseWillingness(stA.franchises.GT, santner, stA.franchises, remA, cfg, 42);
    assert.ok(
      evalChahalA.urgencyScore > evalSantnerA.urgencyScore,
      `Scenario A: Chahal (LEG spec) urgency ${evalChahalA.urgencyScore} must exceed Santner (3rd SLA AR) ${evalSantnerA.urgencyScore}`
    );
    assert.ok(
      evalSundarA.urgencyScore > evalSantnerA.urgencyScore,
      `Scenario A: Sundar (OFF AR) urgency ${evalSundarA.urgencyScore} must exceed Santner (3rd SLA AR) ${evalSantnerA.urgencyScore}`
    );
    assert.ok(
      evalChahalA.willingnessLakhs / Math.max(1, chahal.fairMarketValueLakhs) >
        evalSantnerA.willingnessLakhs / Math.max(1, santner.fairMarketValueLakhs),
      `Scenario A: Chahal FMV ratio must exceed Santner (3rd SLA AR) FMV ratio`
    );

    // Scenario B: GT already holds ideal complementary pair Jadeja (SLA AR) + Chahal (LEG spec) -> duplicate styles discounted below FMV while fresh style (Sundar) retains higher valuation ratio
    const stB = createInitialAuctionState(cfg, { seed: 42, allAI: false });
    stB.franchises.GT.squad.push(toAcquired(jadeja, 1100), toAcquired(chahal, 1200));
    stB.franchises.GT.purseRemainingLakhs -= 2300;
    const remB = remainingPool(['p_jadeja', 'p_chahal']);
    const evalSundarB = computeFranchiseWillingness(stB.franchises.GT, sundar, stB.franchises, remB, cfg, 42);
    const evalSantnerB = computeFranchiseWillingness(stB.franchises.GT, santner, stB.franchises, remB, cfg, 42);
    const evalBishnoiB = computeFranchiseWillingness(stB.franchises.GT, bishnoi, stB.franchises, remB, cfg, 42);
    assert.ok(
      evalSantnerB.willingnessLakhs < santner.fairMarketValueLakhs &&
        evalBishnoiB.willingnessLakhs < bishnoi.fairMarketValueLakhs,
      `Scenario B: Once ideal SLA+LEG pair owned, duplicate-style spinners should be discounted below FMV (Santner=${evalSantnerB.willingnessLakhs}/${santner.fairMarketValueLakhs}, Bishnoi=${evalBishnoiB.willingnessLakhs}/${bishnoi.fairMarketValueLakhs})`
    );
    assert.ok(
      evalSundarB.willingnessLakhs / Math.max(1, sundar.fairMarketValueLakhs) >
        evalSantnerB.willingnessLakhs / Math.max(1, santner.fairMarketValueLakhs),
      `Scenario B: Distinct OFF style (Sundar) must hold higher FMV ratio than duplicate SLA (Santner)`
    );

    // Scenario C: GT holds Rashid (LEG AR) + Chahal (LEG spec) -> non-LEG spin options (Sundar/Axar) outscore 3rd LEG (Bishnoi)
    const stC = createInitialAuctionState(cfg, { seed: 42, allAI: false });
    stC.franchises.GT.squad.push(toAcquired(rashid, 1500), toAcquired(chahal, 1200));
    stC.franchises.GT.purseRemainingLakhs -= 2700;
    const remC = remainingPool(['p_rashid', 'p_chahal']);
    const evalSundarC = computeFranchiseWillingness(stC.franchises.GT, sundar, stC.franchises, remC, cfg, 42);
    const evalBishnoiC = computeFranchiseWillingness(stC.franchises.GT, bishnoi, stC.franchises, remC, cfg, 42);
    assert.ok(
      evalSundarC.urgencyScore > evalBishnoiC.urgencyScore,
      `Scenario C: Sundar (OFF AR) urgency ${evalSundarC.urgencyScore} must exceed Bishnoi (3rd LEG) ${evalBishnoiC.urgencyScore}`
    );
    assert.ok(
      evalSundarC.willingnessLakhs / Math.max(1, sundar.fairMarketValueLakhs) >
        evalBishnoiC.willingnessLakhs / Math.max(1, bishnoi.fairMarketValueLakhs),
      `Scenario C: Sundar (OFF AR) FMV ratio must exceed Bishnoi (3rd LEG) FMV ratio`
    );

    // Scenario D (Phase 3D): Unmet AI franchise (RCB, 0 spinners) outbids already-fulfilled AI (GT, Jadeja+Chahal) on a quality spinner (Bishnoi);
    // once all AI franchises hold a specialist spinner, GT is no longer throttled by distribution ceilings.
    const stD = createInitialAuctionState(cfg, { seed: 42, allAI: false });
    stD.franchises.GT.squad.push(toAcquired(jadeja, 1100), toAcquired(chahal, 1200));
    stD.franchises.GT.purseRemainingLakhs -= 2300;
    const remD = remainingPool(['p_jadeja', 'p_chahal']);
    const evalRcbUnmet = computeFranchiseWillingness(stD.franchises.RCB, bishnoi, stD.franchises, remD, cfg, 42);
    const evalGtFulfilledWhileUnmet = computeFranchiseWillingness(stD.franchises.GT, bishnoi, stD.franchises, remD, cfg, 42);
    assert.ok(
      evalRcbUnmet.willingnessLakhs > evalGtFulfilledWhileUnmet.willingnessLakhs &&
        evalRcbUnmet.urgencyScore > evalGtFulfilledWhileUnmet.urgencyScore,
      `Scenario D: Unmet RCB (${evalRcbUnmet.willingnessLakhs}L, u=${evalRcbUnmet.urgencyScore}) must outbid fulfilled GT (${evalGtFulfilledWhileUnmet.willingnessLakhs}L, u=${evalGtFulfilledWhileUnmet.urgencyScore}) on Bishnoi`
    );

    const noor = getReal('p_noor');
    const stD2 = createInitialAuctionState(cfg, { seed: 42, allAI: false });
    stD2.franchises.GT.squad.push(toAcquired(jadeja, 1100), toAcquired(chahal, 1200));
    stD2.franchises.GT.purseRemainingLakhs -= 2300;
    // Give every other AI team 1 specialist spinner so no AI team lacks specialist spin
    for (const fCode of Object.keys(stD2.franchises) as FranchiseCode[]) {
      if (fCode === 'GT' || stD2.franchises[fCode].isHuman) continue;
      stD2.franchises[fCode].squad.push(toAcquired(chahal, 1000));
      stD2.franchises[fCode].purseRemainingLakhs -= 1000;
    }
    const evalGtWhenLeagueSatisfied = computeFranchiseWillingness(stD2.franchises.GT, noor, stD2.franchises, remD, cfg, 42);
    assert.ok(
      evalGtWhenLeagueSatisfied.willingnessLakhs >= noor.eligibility.basePriceLakhs,
      `Scenario D2: Once AI league has specialist coverage, fulfilled GT must still be permitted to bid for 3rd fresh-style spinner Noor (${evalGtWhenLeagueSatisfied.willingnessLakhs}L)`
    );

    console.log(
      `   [OK] Scenario A (Jadeja+Axar): Chahal=${evalChahalA.willingnessLakhs}L(u=${evalChahalA.urgencyScore}) > Sundar=${evalSundarA.willingnessLakhs}L(u=${evalSundarA.urgencyScore}) > Santner=${evalSantnerA.willingnessLakhs}L(u=${evalSantnerA.urgencyScore})`
    );
    console.log(
      `   [OK] Scenario B (Jadeja+Chahal): Santner=${evalSantnerB.willingnessLakhs}L(u=${evalSantnerB.urgencyScore}), Bishnoi=${evalBishnoiB.willingnessLakhs}L(u=${evalBishnoiB.urgencyScore})`
    );
    console.log(
      `   [OK] Scenario C (Rashid+Chahal): Sundar=${evalSundarC.willingnessLakhs}L(u=${evalSundarC.urgencyScore}) > Bishnoi=${evalBishnoiC.willingnessLakhs}L(u=${evalBishnoiC.urgencyScore})`
    );
    console.log(
      `   [OK] Scenario D (3D Dist): Unmet RCB=${evalRcbUnmet.willingnessLakhs}L(u=${evalRcbUnmet.urgencyScore}) > Fulfilled GT=${evalGtFulfilledWhileUnmet.willingnessLakhs}L(u=${evalGtFulfilledWhileUnmet.urgencyScore}); Satisfied-league GT on Noor=${evalGtWhenLeagueSatisfied.willingnessLakhs}L\n`
    );

    // 3c. Bowling All-Rounder Composition Diversity (genuine ability classification + duplicate-style discouragement + complementary combos)
    console.log('3c. Verifying Bowling All-Rounder Composition Diversity...');
    const hardik = getReal('p_hardik');
    const stokesAr = getReal('p_ben_stokes');
    const curran = getReal('p_curran');
    const omarzai = getReal('p_omarzai');
    const shepherd = getReal('p_romario');
    const tewatia = getReal('p_tewatia');
    const parag = getReal('p_parag');
    const dube = getReal('p_dube');
    const ashutosh = getReal('p_ashutosh');
    const shashank = getReal('p_shashank');
    const ferreira = getReal('cat_107');
    const samad = getReal('p_samad');

    assert.strictEqual(getGenuineBowlingAllRounderStyleKey(axar), 'SPIN:SLA');
    assert.strictEqual(getGenuineBowlingAllRounderStyleKey(rashid), 'SPIN:LEG');
    assert.strictEqual(getGenuineBowlingAllRounderStyleKey(sundar), 'SPIN:OFF');
    assert.strictEqual(getGenuineBowlingAllRounderStyleKey(hardik), 'PACE:RIGHT_FAST_MEDIUM');
    assert.strictEqual(getGenuineBowlingAllRounderStyleKey(curran), 'PACE:LEFT_FAST_MEDIUM');
    for (const partTimer of [parag, dube, ashutosh, shashank, ferreira, samad, getReal('p_kohli'), getReal('p_bumrah'), chahal]) {
      assert.strictEqual(
        getGenuineBowlingAllRounderStyleKey(partTimer),
        null,
        `Part-timer/non-AR ${partTimer.name} must NOT be classified as a genuine bowling all-rounder`
      );
    }

    // Owning 2 Right-arm fast-medium ARs (Hardik + Shepherd): Left-arm fast-medium (Sam Curran) & Spin AR (Sundar) outscore duplicate RFM (Omarzai)
    const stPaceArDiv = createInitialAuctionState(cfg, { seed: 42, allAI: false });
    stPaceArDiv.franchises.GT.squad.push(toAcquired(hardik, 2000), toAcquired(shepherd, 400));
    stPaceArDiv.franchises.GT.purseRemainingLakhs -= 2400;
    const remPaceDiv = remainingPool(['p_hardik', 'p_romario']);
    const evalCurranDiv = computeFranchiseWillingness(stPaceArDiv.franchises.GT, curran, stPaceArDiv.franchises, remPaceDiv, cfg, 42);
    const evalSundarPaceDiv = computeFranchiseWillingness(stPaceArDiv.franchises.GT, sundar, stPaceArDiv.franchises, remPaceDiv, cfg, 42);
    const evalOmarzaiDup = computeFranchiseWillingness(stPaceArDiv.franchises.GT, omarzai, stPaceArDiv.franchises, remPaceDiv, cfg, 42);
    assert.ok(
      evalCurranDiv.willingnessLakhs / Math.max(1, curran.fairMarketValueLakhs) >
        evalOmarzaiDup.willingnessLakhs / Math.max(1, omarzai.fairMarketValueLakhs),
      `Left-arm seam AR Curran (${evalCurranDiv.willingnessLakhs}/${curran.fairMarketValueLakhs}) must outscore 3rd RFM Omarzai (${evalOmarzaiDup.willingnessLakhs}/${omarzai.fairMarketValueLakhs})`
    );
    assert.ok(
      evalSundarPaceDiv.urgencyScore > evalOmarzaiDup.urgencyScore,
      `Spin AR Sundar (u=${evalSundarPaceDiv.urgencyScore}) must out-prioritize 3rd RFM Omarzai (u=${evalOmarzaiDup.urgencyScore}) to form Pace AR + Spin AR balance`
    );

    // Owning 1 SLA AR (Axar) + 1 Spec Spin (Chahal) -> fresh OFF AR (Sundar) & Pace AR (Curran) outscore 2nd SLA AR (Santner), while duplicate stays non-zero when needed
    const stSpinArDiv = createInitialAuctionState(cfg, { seed: 42, allAI: false });
    stSpinArDiv.franchises.RR.squad.push(toAcquired(axar, 1400), toAcquired(chahal, 1200));
    stSpinArDiv.franchises.RR.purseRemainingLakhs -= 2600;
    const remSpinArDiv = remainingPool(['p_axar', 'p_chahal']);
    const evalTewatiaFresh = computeFranchiseWillingness(stSpinArDiv.franchises.RR, tewatia, stSpinArDiv.franchises, remSpinArDiv, cfg, 42);
    const evalSantnerDupSla = computeFranchiseWillingness(stSpinArDiv.franchises.RR, santner, stSpinArDiv.franchises, remSpinArDiv, cfg, 42);
    assert.ok(
      evalSantnerDupSla.willingnessLakhs < santner.fairMarketValueLakhs,
      `Duplicate SLA AR Santner (${evalSantnerDupSla.willingnessLakhs}) should be discounted below FMV (${santner.fairMarketValueLakhs})`
    );
    assert.ok(
      evalSundarB.willingnessLakhs / Math.max(1, sundar.fairMarketValueLakhs) >
        evalSantnerDupSla.willingnessLakhs / Math.max(1, santner.fairMarketValueLakhs),
      `Complementary OFF AR Sundar ratio must beat duplicate SLA AR Santner ratio (${evalSantnerDupSla.willingnessLakhs}/${santner.fairMarketValueLakhs})`
    );
    assert.ok(
      evalTewatiaFresh.willingnessLakhs >= tewatia.eligibility.basePriceLakhs || evalSantnerDupSla.willingnessLakhs > 0,
      'Duplicate-style AR valuation must not impose rigid hard ban when affordable'
    );

    // Human CSK remains unrestricted even with multiple identical-style bowling ARs
    stPaceArDiv.franchises.CSK.squad.push(toAcquired(hardik, 2000), toAcquired(shepherd, 400), toAcquired(stokesAr, 1100));
    assert.strictEqual(canFranchiseBid(stPaceArDiv.franchises.CSK, 200, omarzai, cfg, null).allowed, true);
    console.log('   [OK] Bowling All-Rounder Composition Diversity (genuine vs part-timer, duplicate penalty, Pace+Spin & Spin-style complementarity, human exemption) verified.\n');
  }

  // 4. Multi-seed full 9-AI + 1-Human auction & Playing XI audits
  const seedsArg = process.argv.find((a) => a.startsWith('--seeds='));
  const seeds = seedsArg
    ? seedsArg.replace('--seeds=', '').split(',').map((s) => Number(s.trim())).filter(Number.isFinite)
    : [42, 101, 202];
  console.log(`4. Running multi-seed full auctions (9 AI + 1 Human CSK) for seeds [${seeds.join(', ')}]...\n`);

  let totalAiTeamsChecked = 0;
  let totalPacePass = 0;
  let totalSpinPass = 0;
  let totalDiverseSpin = 0;
  let totalPreferredSpinCombo = 0;
  let totalLhbPass = 0;
  let totalEligibleWkAllocated = 0;
  let totalEligibleWkPossible = 0;
  let totalCompPairings = 0;

  for (const seed of seeds) {
    const cfg = {
      ...getDefaultAuctionConfig('MEGA_AUCTION', 'CSK'),
      poolPreset: 'FULL' as const,
      speed: 'FAST' as const
    };
    const state = createInitialAuctionState(cfg, { seed, allAI: false });
    accelerateAuctionWithAI(state, true);
    assert.strictEqual(state.phase, 'COMPLETED');

    const season = buildSeasonSnapshotFromAuction(state, `test_adv_${seed}`);
    const tCfg = season.tournamentConfig;
    const humanEligibleWks = season.franchises.CSK.squad.filter((p) =>
      isEligibleAIWicketkeeper(p)
    ).length;
    const maxPossibleAiEligibleWks: number = Math.min(9, allEligibleWks.length - humanEligibleWks);
    totalEligibleWkPossible += maxPossibleAiEligibleWks;

    console.log(`--- SEED ${seed} (Human CSK took ${humanEligibleWks} eligible WK -> available for AI: ${allEligibleWks.length - humanEligibleWks}, target: ${maxPossibleAiEligibleWks}/9) ---`);
    console.log('Team | Sz | OS | Pace(F/FM/AR) | Spin(Sp/AR/Styles)      | Eligible WK (Set)               | LHB | Cap / VC (Comp)');

    const aiCodes = (Object.keys(season.franchises) as FranchiseCode[]).filter(
      (c) => !season.franchises[c].isHuman
    );
    assert.strictEqual(aiCodes.length, 9);

    let seedEligibleWkCount = 0;
    let seedCapCount = 0;
    let seedVcCount = 0;

    for (const code of aiCodes) {
      totalAiTeamsChecked++;
      const team = season.franchises[code];
      assert.ok(team.purseRemainingLakhs >= 0, `${code} exceeded purse!`);
      assert.ok(team.squad.length >= 24 && team.squad.length <= 25, `${code} invalid squad size ${team.squad.length}`);

      const opp = season.franchises[aiCodes.find((c) => c !== code)!];
      const homeVenue = VENUE_BY_ID[team.homeVenueId];
      const sel = selectAIPlayingXI(team, opp, homeVenue, tCfg, seed, true);
      const report = validateAIPlayingXIComposition(sel, team, tCfg);
      const byId = new Map(team.squad.map((p) => [p.playerId, p]));
      const cap = byId.get(sel.captainId)!;
      const vc = byId.get(sel.viceCaptainId)!;
      const pairEval = scoreLeadershipPairComplementarity(cap, vc);

      assert.strictEqual(sel.playingXIIds.length, 11, `${code}: XI must be 11 players`);
      assert.ok(report.overseasCount <= 4, `${code}: OS exceeded 4`);
      assert.notStrictEqual(sel.captainId, sel.viceCaptainId, `${code}: C and VC must differ`);

      if (report.paceOptions.length >= AI_XI_REQUIREMENTS.minPaceOptions) totalPacePass++;
      if (report.spinOptions.length >= AI_XI_REQUIREMENTS.minSpinOptions) totalSpinPass++;
      if (report.distinctSpinStyleCount >= 2) totalDiverseSpin++;
      if (report.hasPreferredSpinCombo) totalPreferredSpinCombo++;
      if (
        report.leftHandBatters.length >= AI_XI_REQUIREMENTS.minLeftHandBatters &&
        report.leftHandBatters.length <= AI_XI_REQUIREMENTS.maxLeftHandBatters
      ) {
        totalLhbPass++;
      }
      if (report.eligibleWks.length >= 1) {
        seedEligibleWkCount++;
        totalEligibleWkAllocated++;
        assert.strictEqual(
          sel.wicketkeeperId,
          report.eligibleWks[0].playerId,
          `${code}: Eligible WK (Marquee Set 1 / Set 1) must be assigned as wicketkeeper`
        );
      }
      if (pairEval.complementarityScore >= 20) totalCompPairings++;

      if (team.squad.some((p) => isStrategicCaptaincyCandidateName(p.name))) seedCapCount++;
      if (team.squad.some((p) => isStrategicViceCaptaincyCandidateName(p.name))) seedVcCount++;

      const capCountInSquad = team.squad.filter((p) => isStrategicCaptaincyCandidateName(p.name)).length;
      const vcCountInSquad = team.squad.filter((p) => isStrategicViceCaptaincyCandidateName(p.name)).length;
      assert.ok(capCountInSquad <= 2, `Seed ${seed} ${code}: hoarded ${capCountInSquad} caps`);
      assert.ok(vcCountInSquad <= 2, `Seed ${seed} ${code}: hoarded ${vcCountInSquad} vcs`);

      const paceStr = `${report.paceOptions.length} (${report.specialistFastCount}/${report.specialistFastMediumCount}/${report.paceAllRounderCount})`;
      const spinStr = `${report.spinOptions.length} (${report.specialistSpinCount}/${report.spinAllRounderCount}/${report.spinStyles.join('+')})`;
      const eligWk = report.eligibleWks[0];
      const eligWkStr = eligWk
        ? `${eligWk.name} (${resolvePlayerAuctionSet(eligWk) === 'Marquee Set 1' ? 'M1' : 'S1'})`
        : 'NONE';
      console.log(
        `${code.padEnd(4)} | ${String(report.size).padEnd(2)} | ${String(report.overseasCount).padEnd(2)} | ${paceStr.padEnd(13)} | ${spinStr.padEnd(23)} | ${eligWkStr.padEnd(31)} | ${String(report.leftHandBatters.length).padEnd(3)} | ${cap.name} / ${vc.name} (${pairEval.complementarityScore})`
      );

      // Strict assertions on all mandatory constraints
      assert.ok(
        report.paceOptions.length >= 4,
        `Seed ${seed} ${code}: pace options ${report.paceOptions.length} < 4`
      );
      assert.ok(
        report.spinOptions.length >= 2,
        `Seed ${seed} ${code}: spin options ${report.spinOptions.length} < 2`
      );
      assert.ok(
        report.leftHandBatters.length >= 3 && report.leftHandBatters.length <= 4,
        `Seed ${seed} ${code}: LHB count ${report.leftHandBatters.length} outside [3, 4]`
      );
      // Squad role-mix check (AI teams)
      const rc = getSquadRoleCounts(team.squad);
      assert.ok(rc.wicketkeepers >= 3, `Seed ${seed} ${code}: WKs ${rc.wicketkeepers} < 3`);
    }

    assert.strictEqual(seedCapCount, 9, `Seed ${seed}: expected 9/9 AI teams with CAP candidate`);
    assert.strictEqual(seedVcCount, 9, `Seed ${seed}: expected 9/9 AI teams with VC candidate`);
    assert.strictEqual(
      seedEligibleWkCount,
      maxPossibleAiEligibleWks,
      `Seed ${seed}: expected ${maxPossibleAiEligibleWks}/9 AI teams with eligible WK (Marquee Set 1 or Set 1), got ${seedEligibleWkCount}`
    );
    console.log(
      `   Seed ${seed} totals: Cap=${seedCapCount}/9, VC=${seedVcCount}/9, EligibleWK=${seedEligibleWkCount}/${maxPossibleAiEligibleWks}\n`
    );
  }

  // 5. Verify human franchise exemption in match selection & season compliance
  console.log('5. Verifying human-controlled franchise exemption...');
  {
    const cfg = getDefaultAuctionConfig('MEGA_AUCTION', 'CSK');
    const st = createInitialAuctionState(cfg, { seed: 42, allAI: false });
    // Human buys unrestricted players (even 3 Marquee Set 1 WKs or 0 LHB!)
    const kl = toAuctionPlayer('p_klrahul');
    const pant = toAuctionPlayer('p_pant');
    const samson = toAuctionPlayer('p_samson');
    st.franchises.CSK.squad.push(toAcquired(kl, 1600), toAcquired(pant, 1400), toAcquired(samson, 1400));
    const humanCanStillBid = canFranchiseBid(st.franchises.CSK, 1400, toAuctionPlayer('p_klaasen'), cfg, null);
    assert.strictEqual(humanCanStillBid.allowed, true, 'Human franchise must remain unrestricted on bidding');

    // Human can select XI with 0 LHB, 1 pace, 0 spin, non-Marquee WK with zero validation errors
    const allRhbIds = [
      'p_jitesh', 'p_kohli', 'p_rohit', 'p_surya', 'p_shreyas',
      'p_gill', 'p_patidar', 'p_hardik', 'p_bumrah', 'p_shami', 'p_siraj'
    ];
    const rhbSquad = [...allRhbIds, 'p_axar'].map((id) => toTournamentRecord(id));
    const humanTeam: SeasonFranchiseSnapshot = {
      code: 'CSK',
      name: 'Chennai Super Kings',
      shortName: 'CSK',
      city: 'Chennai',
      homeVenueId: 'chepauk',
      primaryColor: '#FFFF3C',
      secondaryColor: '#0081E9',
      titles: 5,
      isHuman: true,
      strategy: FRANCHISES.find((f) => f.code === 'CSK')!.strategy,
      initialPurseLakhs: 12000,
      purseRemainingLakhs: 2000,
      totalSpentLakhs: 10000,
      squad: rhbSquad,
      analysis: {
        totalPlayers: 12, indianCount: 12, overseasCount: 0,
        openers: 2, middleOrder: 4, finishers: 1, wicketkeepers: 1,
        paceBowlers: 4, spinBowlers: 0, allRounders: 2, deathBowlers: 2,
        balanceScore: 60, strengths: [], weaknesses: []
      }
    };
    const tCfg = getDefaultTournamentConfig('Test');
    const humanSel = {
      franchiseCode: 'CSK' as FranchiseCode,
      isHuman: true,
      playingXIIds: allRhbIds,
      captainId: 'p_rohit',
      viceCaptainId: 'p_kohli',
      wicketkeeperId: 'p_jitesh',
      battingOrderIds: allRhbIds,
      preferredBowlerIds: ['p_bumrah', 'p_shami', 'p_siraj', 'p_hardik'],
      substituteBenchIds: ['p_axar'],
      impactPlayerCandidateIds: ['p_axar'],
      primaryImpactPlayerId: 'p_axar',
      isConfirmed: true
    };
    const humanVal = validateTeamMatchSelection(humanSel, humanTeam, tCfg);
    assert.strictEqual(humanVal.valid, true, `Human XI with 0 LHB, 0 spin & Set 1 WK must be valid: ${humanVal.errors.join('; ')}`);

    // Verify human role-mix compliance exemption still intact
    const fakeFranchises = Object.fromEntries(
      FRANCHISES.map((f) => [
        f.code,
        {
          ...humanTeam,
          code: f.code,
          isHuman: f.code === 'CSK',
          squad: f.code === 'CSK' ? rhbSquad : []
        }
      ])
    ) as Record<FranchiseCode, SeasonFranchiseSnapshot>;
    const issues = evaluateSeasonCompliance(fakeFranchises, 11, 8, 25);
    const cskRoleIssues = issues.filter((i) => i.franchiseCode === 'CSK' && i.code === 'ROLE_IMBALANCE');
    assert.strictEqual(cskRoleIssues.length, 0, 'Human CSK must remain exempt from squad role-mix shortfalls');
  }
  console.log('   [OK] Human bidding, XI selection & role-mix compliance exemptions all intact.\n');

  // 5b. Verify All-AI season snapshot & AI_SIMULATE_BOTH Playing XI composition enforcement (Phase 3E)
  console.log('5b. Verifying All-AI & AI_SIMULATE_BOTH Playing XI composition reliability...');
  {
    const allAiSeed = seeds[0] ?? 42;
    const allAiCfg = {
      ...getDefaultAuctionConfig('MEGA_AUCTION', 'CSK'),
      poolPreset: 'FULL' as const,
      speed: 'FAST' as const
    };
    const allAiState = createInitialAuctionState(allAiCfg, { seed: allAiSeed, allAI: true });
    accelerateAuctionWithAI(allAiState, true);
    const allAiSeason = buildSeasonSnapshotFromAuction(allAiState, `test_allai_${allAiSeed}`);

    for (const f of FRANCHISES) {
      assert.strictEqual(
        allAiSeason.franchises[f.code].isHuman,
        false,
        `ALL-AI season must preserve isHuman=false for ${f.code}`
      );
      const team = allAiSeason.franchises[f.code];
      const opp = allAiSeason.franchises[FRANCHISES.find((x) => x.code !== f.code)!.code];
      const homeVenue = VENUE_BY_ID[team.homeVenueId];
      const sel = selectAIPlayingXI(team, opp, homeVenue, allAiSeason.tournamentConfig, allAiSeed, true);
      const rep = validateAIPlayingXIComposition(sel, team, allAiSeason.tournamentConfig);
      assert.ok(rep.paceOptions.length >= 4, `ALL-AI ${f.code} pace=${rep.paceOptions.length} < 4`);
      assert.ok(rep.spinOptions.length >= 2, `ALL-AI ${f.code} spin=${rep.spinOptions.length} < 2`);
      assert.ok(rep.distinctSpinStyleCount >= 2, `ALL-AI ${f.code} distinct spin styles=${rep.distinctSpinStyleCount} < 2`);
      assert.ok(rep.hasPreferredSpinCombo, `ALL-AI ${f.code} missing SpecSpin+SpinAR combo`);
      assert.ok(rep.leftHandBatters.length >= 3 && rep.leftHandBatters.length <= 4, `ALL-AI ${f.code} LHB=${rep.leftHandBatters.length}`);
      assert.ok(rep.eligibleWks.length >= 1, `ALL-AI ${f.code} missing eligible WK`);
    }

    // Even in a 9-AI + 1-Human season, AI_SIMULATE_BOTH must enforce AI XI rules on userFranchise
    const humanState = createInitialAuctionState(allAiCfg, { seed: allAiSeed, allAI: false });
    accelerateAuctionWithAI(humanState, true);
    const humanSeason = buildSeasonSnapshotFromAuction(humanState, `test_simboth_${allAiSeed}`);
    assert.strictEqual(humanSeason.franchises.CSK.isHuman, true);
    ensureSeasonSchedule(humanSeason, true);
    const cskFix = humanSeason.fixtures.find((f) => f.homeFranchise === 'CSK' || f.awayFranchise === 'CSK')!;
    const cskHome = humanSeason.franchises[cskFix.homeFranchise];
    const cskAway = humanSeason.franchises[cskFix.awayFranchise];
    const cskVenue = VENUE_BY_ID[cskFix.venueId];

    const prepBoth = initializeFixturePreparation(
      cskFix,
      cskHome,
      cskAway,
      cskVenue,
      humanSeason.tournamentConfig,
      allAiSeed,
      { controlMode: 'AI_SIMULATE_BOTH' }
    );
    const cskBothSel = cskFix.homeFranchise === 'CSK' ? prepBoth.homeSelection : prepBoth.awaySelection;
    const cskBothRep = validateAIPlayingXIComposition(cskBothSel, humanSeason.franchises.CSK, humanSeason.tournamentConfig);
    assert.ok(cskBothRep.paceOptions.length >= 4, `AI_SIMULATE_BOTH CSK pace=${cskBothRep.paceOptions.length} < 4`);
    assert.ok(cskBothRep.spinOptions.length >= 2, `AI_SIMULATE_BOTH CSK spin=${cskBothRep.spinOptions.length} < 2`);
    assert.ok(
      cskBothRep.leftHandBatters.length >= 3 && cskBothRep.leftHandBatters.length <= 4,
      `AI_SIMULATE_BOTH CSK LHB=${cskBothRep.leftHandBatters.length}`
    );

    const { fixture: updatedFix } = configureMatchControlForSeason(humanSeason, cskFix.id, {
      controlMode: 'AI_SIMULATE_BOTH'
    });
    const simBothSel =
      cskFix.homeFranchise === 'CSK'
        ? updatedFix.preparation!.homeSelection
        : updatedFix.preparation!.awaySelection;
    const simBothRep = validateAIPlayingXIComposition(simBothSel, humanSeason.franchises.CSK, humanSeason.tournamentConfig);
    assert.ok(simBothRep.paceOptions.length >= 4);
    assert.ok(simBothRep.spinOptions.length >= 2);
    assert.ok(simBothRep.leftHandBatters.length >= 3 && simBothRep.leftHandBatters.length <= 4);
  }
  console.log('   [OK] All-AI & AI_SIMULATE_BOTH Playing XI composition verified.\n');

  // 6. Verify zero UI leakage of internal strategy keywords
  console.log('6. Verifying zero UI leakage...');
  const clientFiles = [...listClientFiles(path.resolve('src/client')), path.resolve('index.html')];
  for (const file of clientFiles) {
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(
      !/strategicCaptaincy|strategicViceCaptaincy|captaincy distribution|vice-captaincy distribution|leadershipSupply|Marquee Set 1 wicketkeeper quota/i.test(text),
      `UI file ${file} must not leak internal AI rules`
    );
  }
  console.log('   [OK] Client UI clean.\n');

  // Final summary stats
  console.log('=== AGGREGATE MULTI-SEED SUMMARY ===');
  console.log(`AI teams checked:         ${totalAiTeamsChecked}`);
  console.log(`Pace >= 4:                ${totalPacePass}/${totalAiTeamsChecked}`);
  console.log(`Spin >= 2:                ${totalSpinPass}/${totalAiTeamsChecked}`);
  console.log(`Distinct spin styles >=2: ${totalDiverseSpin}/${totalAiTeamsChecked}`);
  console.log(`Spin AR + Spec Spin:      ${totalPreferredSpinCombo}/${totalAiTeamsChecked}`);
  console.log(`LHB in [3, 4]:            ${totalLhbPass}/${totalAiTeamsChecked}`);
  console.log(`Eligible WK (M1/Set1):    ${totalEligibleWkAllocated}/${totalEligibleWkPossible}`);
  console.log(`Complementary C/VC (>=20): ${totalCompPairings}/${totalAiTeamsChecked}`);
  console.log('\nPASS: Advanced AI Squad Building & Playing XI Composition tests passed!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
