import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { FRANCHISES } from '../src/data/franchises.ts';
import { PLAYER_BY_ID, PLAYER_PROFILES, SEASON_ELIGIBILITY_TABLE } from '../src/data/players.ts';
import {
  advanceToNextLot,
  applyFranchiseBid,
  confirmSetTransition,
  createInitialAuctionState,
  startBiddingForCurrentLot,
  tickAuctionState
} from '../src/engine/auctionEngine.ts';
import { canFranchiseBid, getDefaultAuctionConfig, getNextBidAmountLakhs } from '../src/engine/rules.ts';
import { runAllAISimulation } from '../src/engine/simulator.ts';
import { getSquadCompositionRequirements, getSquadRoleCounts } from '../src/engine/squadOptimizer.ts';
import {
  computeFairMarketValueLakhs,
  computeFranchiseWillingness,
  computePlayerSalaryCapLakhs,
  computePlayerUrgentSalaryCapLakhs,
  hasComplementaryCaptaincyPair,
  isComplementaryPrimaryCaptainName,
  isComplementarySecondaryCaptainName,
  isStrategicCaptaincyCandidateName,
  isStrategicViceCaptaincyCandidateName,
  isTier1CaptaincyCandidateName,
  isTier1CaptaincyPreferringFranchise
} from '../src/engine/valuation.ts';
import type { AcquiredPlayer, AuctionPlayer, FranchiseCode } from '../src/shared/types.ts';

const EXPECTED_13_CAPTAINCY_PLAYERS = [
  'Axar Patel',
  'Ben Stokes',
  'Hardik Pandya',
  'Ishan Kishan',
  'Jasprit Bumrah',
  'KL Rahul',
  'Pat Cummins',
  'Sanju Samson',
  'Shreyas Iyer',
  'Shubman Gill',
  'Suryakumar Yadav',
  'Tilak Varma',
  'Rajat Patidar'
];

const EXPECTED_12_VICE_CAPTAINCY_PLAYERS = [
  'Devdutt Padikkal',
  'Rishabh Pant',
  'Ruturaj Gaikwad',
  'Rashid Khan',
  'Nicholas Pooran',
  'Jitesh Sharma',
  'Riyan Parag',
  'Yashasvi Jaiswal',
  'Jos Buttler',
  'Abhishek Sharma',
  'Bhuvneshwar Kumar',
  'Krunal Pandya'
];

function toAcquired(player: AuctionPlayer, priceLakhs: number): AcquiredPlayer {
  return {
    playerId: player.id,
    name: player.name,
    nationality: player.nationality,
    isOverseas: player.isOverseas,
    role: player.role,
    tacticalTags: player.tacticalTags,
    cappedStatus: player.eligibility.cappedStatus,
    dataOrigin: player.dataOrigin,
    basePriceLakhs: player.eligibility.basePriceLakhs,
    purchasePriceLakhs: priceLakhs,
    fairMarketValueLakhs: player.fairMarketValueLakhs,
    acquiredAtLot: 1,
    auctionSet: player.eligibility.auctionSet
  };
}

function listClientSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listClientSourceFiles(full));
    } else if (/\.(ts|tsx|html|css)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function runHumanVsNineAISim(
  seed: number,
  userCode: FranchiseCode,
  humanTargetNames: Set<string>
) {
  const cfg = {
    ...getDefaultAuctionConfig('MEGA_AUCTION', userCode),
    poolPreset: 'FULL' as const,
    speed: 'FAST' as const
  };
  const state = createInitialAuctionState(cfg, { seed, allAI: false });
  while (state.phase !== 'COMPLETED') {
    if (state.phase === 'SET_TRANSITION') {
      confirmSetTransition(state);
      continue;
    }
    if (state.phase === 'INTRO') {
      startBiddingForCurrentLot(state);
    }
    while (
      state.phase === 'BIDDING' ||
      state.phase === 'GOING_ONCE' ||
      state.phase === 'GOING_TWICE'
    ) {
      const p = state.currentPlayer;
      if (p && humanTargetNames.has(p.name) && state.highestBidder !== userCode) {
        const nextBid = getNextBidAmountLakhs(
          state.currentBidLakhs,
          p.eligibility.basePriceLakhs,
          state.hasActiveBid
        );
        if (nextBid <= 2600) {
          applyFranchiseBid(state, userCode, true);
        }
      }
      tickAuctionState(state);
    }
    const postLotPhase = state.phase as string;
    if (postLotPhase === 'SOLD' || postLotPhase === 'UNSOLD') {
      advanceToNextLot(state);
    } else if (postLotPhase === 'SET_TRANSITION') {
      confirmSetTransition(state);
    } else {
      break;
    }
  }
  return state;
}

function assertBalancedSquad(code: FranchiseCode, squad: AcquiredPlayer[], minSquadSize = 24): void {
  const reqs = getSquadCompositionRequirements(code, { minSquadSize, maxSquadSize: 25 });
  const counts = getSquadRoleCounts(squad);
  assert.ok(squad.length >= minSquadSize && squad.length <= 25, `${code}: invalid squad size ${squad.length}`);
  assert.ok(counts.wicketkeepers >= reqs.minWicketkeepers, `${code}: must have at least 3 WKs (got ${counts.wicketkeepers})`);
  assert.ok(counts.batters >= reqs.minBatters, `${code}: batters ${counts.batters} < ${reqs.minBatters}`);
  assert.ok(counts.allRounders >= reqs.minAllRounders, `${code}: ARs ${counts.allRounders} < ${reqs.minAllRounders}`);
  assert.ok(
    counts.specialistBowlers >= reqs.minSpecialistBowlers,
    `${code}: bowlers ${counts.specialistBowlers} < ${reqs.minSpecialistBowlers}`
  );
  assert.ok(counts.overseasCount <= 8, `${code}: overseas ${counts.overseasCount} > 8`);
}

async function main(): Promise<void> {
  console.log('Running Strategic Captaincy Distribution Tests...');

  // 1. Verify all 13 candidates & Rajat Patidar ₹12-15 Cr strategic valuation (other 11 unchanged)
  for (const name of EXPECTED_13_CAPTAINCY_PLAYERS) {
    assert.ok(isStrategicCaptaincyCandidateName(name), `${name} must be recognized as a priority option`);
    const found = PLAYER_PROFILES.find((p) => p.name === name);
    assert.ok(found, `${name} must exist in PLAYER_PROFILES`);
  }
  const patidar = PLAYER_BY_ID['p_patidar'];
  const patidarElig = SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_patidar'];
  const patidarFmv = computeFairMarketValueLakhs(patidar, patidarElig);
  const patidarCap = computePlayerSalaryCapLakhs(patidar, patidarElig);
  const patidarUrgent = computePlayerUrgentSalaryCapLakhs(patidar, patidarElig);
  assert.ok(patidarFmv >= 1200 && patidarFmv <= 1500, `Patidar FMV (${patidarFmv}) must be ₹12-15 Cr`);
  assert.strictEqual(patidarCap, 1500, 'Patidar salary cap must be 1500L (₹15.00 Cr)');
  assert.strictEqual(patidarUrgent, 1500, 'Patidar urgent cap must be 1500L (₹15.00 Cr)');

  // Verify the other 11 retained their exact original custom ranges
  const expectedOtherCaps: Record<string, [number, number]> = {
    p_axar: [1300, 1500],
    p_hardik: [2000, 2500],
    p_kishan: [1500, 1700],
    p_bumrah: [2000, 2500],
    p_klrahul: [1500, 1700],
    p_cummins: [1500, 1700],
    p_samson: [1300, 1500],
    p_shreyas: [1500, 1700],
    p_gill: [1500, 1700],
    p_surya: [1000, 1300],
    p_tilak: [1300, 1500]
  };
  for (const [id, [minL, maxL]] of Object.entries(expectedOtherCaps)) {
    const p = PLAYER_BY_ID[id];
    const e = SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[id];
    const fmv = computeFairMarketValueLakhs(p, e);
    const cap = computePlayerSalaryCapLakhs(p, e);
    assert.ok(fmv >= minL && fmv <= maxL, `${p.name} FMV (${fmv}) shifted outside ${minL}-${maxL}`);
    assert.strictEqual(cap, maxL, `${p.name} cap shifted from ${maxL}`);
  }
  for (const name of EXPECTED_12_VICE_CAPTAINCY_PLAYERS) {
    assert.ok(isStrategicViceCaptaincyCandidateName(name), `${name} must be recognized as a VC priority option`);
    assert.ok(!isStrategicCaptaincyCandidateName(name), `${name} must not overlap captaincy list`);
    const found = PLAYER_PROFILES.find((p) => p.name === name);
    assert.ok(found, `${name} must exist in PLAYER_PROFILES`);
  }
  assert.strictEqual(EXPECTED_13_CAPTAINCY_PLAYERS.length, 13);
  assert.strictEqual(EXPECTED_12_VICE_CAPTAINCY_PLAYERS.length, 12);
  // Confirm Ben Stokes retains his own valuation (not Rajat Patidar's ₹12-15 Cr range)
  const stokes = PLAYER_BY_ID['p_ben_stokes'];
  const stokesElig = SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_ben_stokes'];
  const stokesFmv = computeFairMarketValueLakhs(stokes, stokesElig);
  const stokesCap = computePlayerSalaryCapLakhs(stokes, stokesElig);
  const stokesUrgent = computePlayerUrgentSalaryCapLakhs(stokes, stokesElig);
  assert.ok(stokesFmv >= 1000 && stokesFmv <= 1200, `Ben Stokes FMV (${stokesFmv}) must remain ₹10-12 Cr`);
  assert.strictEqual(stokesCap, 1200, 'Ben Stokes salary cap must remain 1200L (₹12.00 Cr)');
  assert.strictEqual(stokesUrgent, 1250, 'Ben Stokes urgent cap must remain 1250L (₹12.50 Cr)');
  // Confirm Shai Hope salary cap reduced to ₹4.0 Cr (₹4.5 Cr urgent)
  const hopeProfile = PLAYER_PROFILES.find((p) => p.name === 'Shai Hope');
  assert.ok(hopeProfile, 'Shai Hope must exist in PLAYER_PROFILES');
  const hopeElig = SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[hopeProfile.id];
  const hopeFmv = computeFairMarketValueLakhs(hopeProfile, hopeElig);
  const hopeCap = computePlayerSalaryCapLakhs(hopeProfile, hopeElig);
  const hopeUrgent = computePlayerUrgentSalaryCapLakhs(hopeProfile, hopeElig);
  assert.ok(hopeFmv >= 250 && hopeFmv <= 400, `Shai Hope FMV (${hopeFmv}) must be ₹2.5-4.0 Cr`);
  assert.strictEqual(hopeCap, 400, 'Shai Hope salary cap must be 400L (₹4.00 Cr)');
  assert.strictEqual(hopeUrgent, 450, 'Shai Hope urgent cap must be 450L (₹4.50 Cr)');

  const EXPECTED_7_TIER_1_CAP_PLAYERS = [
    'Hardik Pandya',
    'Jasprit Bumrah',
    'KL Rahul',
    'Pat Cummins',
    'Shreyas Iyer',
    'Rajat Patidar',
    'Sanju Samson'
  ];
  const EXPECTED_6_TIER_2_CAP_PLAYERS = [
    'Axar Patel',
    'Ben Stokes',
    'Ishan Kishan',
    'Shubman Gill',
    'Suryakumar Yadav',
    'Tilak Varma'
  ];
  for (const nm of EXPECTED_7_TIER_1_CAP_PLAYERS) {
    assert.strictEqual(isTier1CaptaincyCandidateName(nm), true, `${nm} must belong to Tier-1 CAP pool`);
  }
  for (const nm of EXPECTED_6_TIER_2_CAP_PLAYERS) {
    assert.strictEqual(isTier1CaptaincyCandidateName(nm), false, `${nm} must not belong to Tier-1 CAP pool`);
  }
  for (const code of ['CSK', 'RCB', 'MI', 'GT'] as FranchiseCode[]) {
    assert.strictEqual(isTier1CaptaincyPreferringFranchise(code), true, `${code} must hold unofficial Tier-1 CAP preference`);
  }
  for (const code of ['KKR', 'DC', 'RR', 'SRH', 'PBKS', 'LSG'] as FranchiseCode[]) {
    assert.strictEqual(isTier1CaptaincyPreferringFranchise(code), false, `${code} must not be marked Tier-1 preferring`);
  }
  console.log('  [OK] 13-player Captaincy & 12-player Vice-Captaincy lists (25 distinct players), 7 Tier-1 CAPs, Patidar ₹12-15 Cr, Stokes ₹10-12 Cr & Shai Hope ₹4.0/4.5 Cr verified');

  // 2. Unit test: AI franchise without a captaincy player outbids/prioritizes over one that already has one;
  // human franchise remains completely unrestricted.
  {
    const cfg = getDefaultAuctionConfig('MEGA_AUCTION', 'CSK');
    const st = createInitialAuctionState(cfg, { seed: 42, allAI: false });
    const shreyas: AuctionPlayer = {
      ...PLAYER_BY_ID['p_shreyas'],
      eligibility: SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_shreyas'],
      salaryCapLakhs: 1700,
      urgentSalaryCapLakhs: 1700,
      fairMarketValueLakhs: 1600
    };
    const klRahul: AuctionPlayer = {
      ...PLAYER_BY_ID['p_klrahul'],
      eligibility: SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_klrahul'],
      salaryCapLakhs: 1700,
      urgentSalaryCapLakhs: 1700,
      fairMarketValueLakhs: 1600
    };

    // Give MI 1 captaincy player (KL Rahul), leave RCB with 0
    st.franchises.MI.squad.push(toAcquired(klRahul, 1700));
    st.franchises.MI.purseRemainingLakhs -= 1700;

    const rcbNeedEval = computeFranchiseWillingness(
      st.franchises.RCB,
      shreyas,
      st.franchises,
      [shreyas],
      cfg,
      42
    );
    const miHasOneEval = computeFranchiseWillingness(
      st.franchises.MI,
      shreyas,
      st.franchises,
      [shreyas],
      cfg,
      42
    );

    assert.ok(
      rcbNeedEval.willingnessLakhs > miHasOneEval.willingnessLakhs,
      `Needing AI team RCB (${rcbNeedEval.willingnessLakhs}) must bid higher than 1-captain MI (${miHasOneEval.willingnessLakhs})`
    );
    assert.ok(
      miHasOneEval.willingnessLakhs >= 1000,
      `1-captain MI should still bid competitively (${miHasOneEval.willingnessLakhs}), not zero out when supply allows`
    );

    // Give MI a 2nd captaincy player -> MI must withdraw while other AI teams still need one
    st.franchises.MI.squad.push(
      toAcquired(
        {
          ...PLAYER_BY_ID['p_gill'],
          eligibility: SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_gill'],
          salaryCapLakhs: 1700,
          urgentSalaryCapLakhs: 1700,
          fairMarketValueLakhs: 1600
        },
        1700
      )
    );
    const miHasTwoEval = computeFranchiseWillingness(
      st.franchises.MI,
      shreyas,
      st.franchises,
      [shreyas],
      cfg,
      42
    );
    assert.strictEqual(
      miHasTwoEval.willingnessLakhs,
      0,
      'AI franchise with 2 captaincy options must not bid for a 3rd while other AI teams still have 0'
    );

    // Verify human franchise CSK can freely bid even if it already has 2 captaincy options
    st.franchises.CSK.squad.push(toAcquired(klRahul, 1700), toAcquired(shreyas, 1700));
    const humanCheck = canFranchiseBid(st.franchises.CSK, 1700, {
      ...PLAYER_BY_ID['p_gill'],
      eligibility: SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_gill'],
      salaryCapLakhs: 1700,
      urgentSalaryCapLakhs: 1700,
      fairMarketValueLakhs: 1600
    }, cfg, null);
    assert.strictEqual(humanCheck.allowed, true, 'Human franchise must remain unrestricted');

    // Verify independent cross-category priority:
    // (a) A team with a Captain (KL Rahul) and NO Vice-Captain still prioritizes a VC candidate (Yashasvi Jaiswal)
    //     over a team that already has a VC candidate (Rashid Khan).
    const jaiswal: AuctionPlayer = {
      ...PLAYER_BY_ID['p_jaiswal'],
      eligibility: SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_jaiswal'],
      salaryCapLakhs: 1300,
      urgentSalaryCapLakhs: 1300,
      fairMarketValueLakhs: 1200
    };
    const rashid: AuctionPlayer = {
      ...PLAYER_BY_ID['p_rashid'],
      eligibility: SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_rashid'],
      salaryCapLakhs: 1350,
      urgentSalaryCapLakhs: 1350,
      fairMarketValueLakhs: 1250
    };
    const pant: AuctionPlayer = {
      ...PLAYER_BY_ID['p_pant'],
      eligibility: SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_pant'],
      salaryCapLakhs: 1300,
      urgentSalaryCapLakhs: 1300,
      fairMarketValueLakhs: 1200
    };
    const stVc = createInitialAuctionState(cfg, { seed: 77, allAI: false });
    stVc.franchises.SRH.squad.push(toAcquired(klRahul, 1600)); // has CAP, needs VC
    stVc.franchises.SRH.purseRemainingLakhs -= 1600;
    stVc.franchises.KKR.squad.push(toAcquired(rashid, 1300)); // has VC, needs CAP
    stVc.franchises.KKR.purseRemainingLakhs -= 1300;

    const srhOnVc = computeFranchiseWillingness(stVc.franchises.SRH, jaiswal, stVc.franchises, [jaiswal], cfg, 77);
    const kkrOnVc = computeFranchiseWillingness(stVc.franchises.KKR, jaiswal, stVc.franchises, [jaiswal], cfg, 77);
    assert.ok(
      srhOnVc.willingnessLakhs > kkrOnVc.willingnessLakhs,
      `Team with CAP but 0 VC (SRH=${srhOnVc.willingnessLakhs}) must prioritize VC over team with 1 VC (KKR=${kkrOnVc.willingnessLakhs})`
    );

    // (b) Reverse: team with VC (Rashid) and NO Captain still prioritizes a CAP candidate (Shreyas)
    //     over a team that already has a Captain (KL Rahul).
    const kkrOnCap = computeFranchiseWillingness(stVc.franchises.KKR, shreyas, stVc.franchises, [shreyas], cfg, 77);
    const srhOnCap = computeFranchiseWillingness(stVc.franchises.SRH, shreyas, stVc.franchises, [shreyas], cfg, 77);
    assert.ok(
      kkrOnCap.willingnessLakhs > srhOnCap.willingnessLakhs,
      `Team with VC but 0 CAP (KKR=${kkrOnCap.willingnessLakhs}) must prioritize CAP over team with 1 CAP (SRH=${srhOnCap.willingnessLakhs})`
    );

    // (c) Anti-hoarding for VC: AI team with 2 VC candidates withdraws while other AI teams still need one
    stVc.franchises.KKR.squad.push(toAcquired(jaiswal, 1250));
    const kkrThirdVc = computeFranchiseWillingness(stVc.franchises.KKR, {
      ...PLAYER_BY_ID['p_gaikwad'],
      eligibility: SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION['p_gaikwad'],
      salaryCapLakhs: 1300,
      urgentSalaryCapLakhs: 1300,
      fairMarketValueLakhs: 1200
    }, stVc.franchises, [], cfg, 77);
    assert.strictEqual(
      kkrThirdVc.willingnessLakhs,
      0,
      'AI franchise with 2 VC options must not bid for a 3rd while other AI teams still have 0'
    );

    // (d) Low-purse resilience: team that cannot afford remaining VC still returns 0 cleanly without error
    const stPoor = createInitialAuctionState(cfg, { seed: 88, allAI: false });
    stPoor.franchises.DC.purseRemainingLakhs = 100; // below 200L base price of Pant
    const dcPoorOnVc = computeFranchiseWillingness(stPoor.franchises.DC, pant, stPoor.franchises, [pant], cfg, 88);
    assert.strictEqual(dcPoorOnVc.willingnessLakhs, 0, 'Unaffordable VC candidate must yield 0 willingness cleanly');
  }
  console.log('  [OK] Independent Cap/VC priority switching, anti-hoarding, low-purse resilience & human freedom verified');

  // 2b. Complementary captaincy pairing unit tests (Axar/SKY <-> Rajat/Stokes)
  {
    const cfg = getDefaultAuctionConfig('MEGA_AUCTION', 'CSK');
    const makeAuctionP = (id: string, capL: number, urgentL: number, fmvL: number): AuctionPlayer => ({
      ...PLAYER_BY_ID[id],
      eligibility: SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[id],
      salaryCapLakhs: capL,
      urgentSalaryCapLakhs: urgentL,
      fairMarketValueLakhs: fmvL
    });
    const axar = makeAuctionP('p_axar', 1500, 1500, 1400);
    const sky = makeAuctionP('p_surya', 1300, 1300, 1150);
    const patidarP = makeAuctionP('p_patidar', 1500, 1500, 1465);
    const stokesP = makeAuctionP('p_ben_stokes', 1200, 1250, 1100);
    const shreyasP = makeAuctionP('p_shreyas', 1700, 1700, 1600);
    const gillP = makeAuctionP('p_gill', 1700, 1700, 1600);
    const klP = makeAuctionP('p_klrahul', 1700, 1700, 1600);
    const hardikP = makeAuctionP('p_hardik', 2500, 2500, 2250);
    const bumrahP = makeAuctionP('p_bumrah', 2500, 2500, 2250);
    const samsonP = makeAuctionP('p_samson', 1500, 1500, 1400);
    const tilakP = makeAuctionP('p_tilak', 1500, 1500, 1400);
    const kishanP = makeAuctionP('p_kishan', 1700, 1700, 1600);
    const cumminsP = makeAuctionP('p_cummins', 1700, 1700, 1600);

    // Build a state where all 9 AI teams already hold 1 CAP (0-CAP AI teams = 0) so pairing priority is isolated cleanly
    const buildSatisfiedCapState = (seed: number) => {
      const s = createInitialAuctionState(cfg, { seed, allAI: false });
      s.franchises.MI.squad.push(toAcquired(sky, 1150));
      s.franchises.MI.purseRemainingLakhs -= 1150;
      s.franchises.RR.squad.push(toAcquired(axar, 1400));
      s.franchises.RR.purseRemainingLakhs -= 1400;
      s.franchises.RCB.squad.push(toAcquired(shreyasP, 1500));
      s.franchises.RCB.purseRemainingLakhs -= 1500;
      s.franchises.KKR.squad.push(toAcquired(gillP, 1500));
      s.franchises.KKR.purseRemainingLakhs -= 1500;
      s.franchises.DC.squad.push(toAcquired(klP, 1500));
      s.franchises.DC.purseRemainingLakhs -= 1500;
      s.franchises.SRH.squad.push(toAcquired(hardikP, 2100));
      s.franchises.SRH.purseRemainingLakhs -= 2100;
      s.franchises.PBKS.squad.push(toAcquired(bumrahP, 2100));
      s.franchises.PBKS.purseRemainingLakhs -= 2100;
      s.franchises.GT.squad.push(toAcquired(samsonP, 1350));
      s.franchises.GT.purseRemainingLakhs -= 1350;
      s.franchises.LSG.squad.push(toAcquired(tilakP, 1350));
      s.franchises.LSG.purseRemainingLakhs -= 1350;
      return s;
    };

    // 4 & 5: AI owning Suryakumar (MI) or Axar (RR) prioritizes Rajat Patidar & Ben Stokes over non-pairing 1-CAP teams (DC)
    const stPair = buildSatisfiedCapState(123);
    const miOnPatidar = computeFranchiseWillingness(stPair.franchises.MI, patidarP, stPair.franchises, [stokesP], cfg, 123);
    const rrOnPatidar = computeFranchiseWillingness(stPair.franchises.RR, patidarP, stPair.franchises, [stokesP], cfg, 123);
    const dcOnPatidar = computeFranchiseWillingness(stPair.franchises.DC, patidarP, stPair.franchises, [stokesP], cfg, 123);
    assert.ok(miOnPatidar.willingnessLakhs > dcOnPatidar.willingnessLakhs, `SKY holder MI (${miOnPatidar.willingnessLakhs}) must out-prioritize non-pairing DC (${dcOnPatidar.willingnessLakhs}) for Rajat Patidar`);
    assert.ok(rrOnPatidar.willingnessLakhs > dcOnPatidar.willingnessLakhs, `Axar holder RR (${rrOnPatidar.willingnessLakhs}) must out-prioritize non-pairing DC (${dcOnPatidar.willingnessLakhs}) for Rajat Patidar`);

    const miOnStokes = computeFranchiseWillingness(stPair.franchises.MI, stokesP, stPair.franchises, [patidarP], cfg, 123);
    const rrOnStokes = computeFranchiseWillingness(stPair.franchises.RR, stokesP, stPair.franchises, [patidarP], cfg, 123);
    const dcOnStokes = computeFranchiseWillingness(stPair.franchises.DC, stokesP, stPair.franchises, [patidarP], cfg, 123);
    assert.ok(miOnStokes.willingnessLakhs > dcOnStokes.willingnessLakhs, `SKY holder MI (${miOnStokes.willingnessLakhs}) must out-prioritize non-pairing DC (${dcOnStokes.willingnessLakhs}) for Ben Stokes`);
    assert.ok(rrOnStokes.willingnessLakhs > dcOnStokes.willingnessLakhs, `Axar holder RR (${rrOnStokes.willingnessLakhs}) must out-prioritize non-pairing DC (${dcOnStokes.willingnessLakhs}) for Ben Stokes`);

    // 6: Rajat acquired BEFORE Axar/SKY is recognized as a valid complementary option & boosts willingness for Axar/SKY
    const stRajatFirst = createInitialAuctionState(cfg, { seed: 321, allAI: false });
    stRajatFirst.franchises.MI.squad.push(toAcquired(patidarP, 1400));
    stRajatFirst.franchises.MI.purseRemainingLakhs -= 1400;
    stRajatFirst.franchises.RR.squad.push(toAcquired(shreyasP, 1500));
    stRajatFirst.franchises.RR.purseRemainingLakhs -= 1500;
    const miRajatOnAxar = computeFranchiseWillingness(stRajatFirst.franchises.MI, axar, stRajatFirst.franchises, [sky, gillP, klP, hardikP, bumrahP, samsonP, tilakP, kishanP, cumminsP, stokesP], cfg, 321);
    const rrShreyasOnAxar = computeFranchiseWillingness(stRajatFirst.franchises.RR, axar, stRajatFirst.franchises, [sky, gillP, klP, hardikP, bumrahP, samsonP, tilakP, kishanP, cumminsP, stokesP], cfg, 321);
    assert.ok(miRajatOnAxar.willingnessLakhs > rrShreyasOnAxar.willingnessLakhs, `Rajat-first MI (${miRajatOnAxar.willingnessLakhs}) must prioritize Axar over Shreyas-holder RR (${rrShreyasOnAxar.willingnessLakhs})`);
    assert.strictEqual(hasComplementaryCaptaincyPair([toAcquired(patidarP, 1400), toAcquired(axar, 1450)]), true);
    assert.strictEqual(hasComplementaryCaptaincyPair([toAcquired(patidarP, 1400), toAcquired(sky, 1250)]), true);

    // 7: Stokes acquired BEFORE Axar/SKY is recognized as a valid complementary option & boosts willingness for SKY
    const stStokesFirst = createInitialAuctionState(cfg, { seed: 654, allAI: false });
    stStokesFirst.franchises.PBKS.squad.push(toAcquired(stokesP, 1150));
    stStokesFirst.franchises.PBKS.purseRemainingLakhs -= 1150;
    stStokesFirst.franchises.KKR.squad.push(toAcquired(gillP, 1500));
    stStokesFirst.franchises.KKR.purseRemainingLakhs -= 1500;
    const pbksStokesOnSky = computeFranchiseWillingness(stStokesFirst.franchises.PBKS, sky, stStokesFirst.franchises, [axar, shreyasP, klP, hardikP, bumrahP, samsonP, tilakP, kishanP, cumminsP, patidarP], cfg, 654);
    const kkrGillOnSky = computeFranchiseWillingness(stStokesFirst.franchises.KKR, sky, stStokesFirst.franchises, [axar, shreyasP, klP, hardikP, bumrahP, samsonP, tilakP, kishanP, cumminsP, patidarP], cfg, 654);
    assert.ok(pbksStokesOnSky.willingnessLakhs > kkrGillOnSky.willingnessLakhs, `Stokes-first PBKS (${pbksStokesOnSky.willingnessLakhs}) must prioritize SKY over Gill-holder KKR (${kkrGillOnSky.willingnessLakhs})`);
    assert.strictEqual(hasComplementaryCaptaincyPair([toAcquired(stokesP, 1150), toAcquired(sky, 1250)]), true);
    assert.strictEqual(hasComplementaryCaptaincyPair([toAcquired(stokesP, 1150), toAcquired(axar, 1450)]), true);

    // 8: Once a complementary option is acquired, duplicate-pair urgency decreases
    const stDup = buildSatisfiedCapState(987);
    // Give DC Rajat Patidar (already holds 1 complementary option), leave MI with SKY (needs 1 complementary option)
    stDup.franchises.DC.squad = [toAcquired(patidarP, 1400)];
    stDup.franchises.DC.purseRemainingLakhs = cfg.startingPurseLakhs - 1400;
    const miNeedsStokes = computeFranchiseWillingness(stDup.franchises.MI, stokesP, stDup.franchises, [], cfg, 987);
    const dcDupStokes = computeFranchiseWillingness(stDup.franchises.DC, stokesP, stDup.franchises, [], cfg, 987);
    assert.ok(dcDupStokes.willingnessLakhs < miNeedsStokes.willingnessLakhs, `Duplicate-complementary DC (${dcDupStokes.willingnessLakhs}) must have lower urgency for Stokes than unpaired SKY-holder MI (${miNeedsStokes.willingnessLakhs})`);
    // Once MI completes Axar/SKY + Patidar (2 CAPs), it refuses a 3rd CAP (Stokes)
    stDup.franchises.MI.squad.push(toAcquired(patidarP, 1400));
    const miPairedThirdCap = computeFranchiseWillingness(stDup.franchises.MI, stokesP, stDup.franchises, [], cfg, 987);
    assert.strictEqual(miPairedThirdCap.willingnessLakhs, 0, 'Paired team holding 2 CAPs must not bid on a 3rd complementary option');

    // 10: Human franchise remains unrestricted for complementary pairing candidates
    stDup.franchises.CSK.squad.push(toAcquired(sky, 1200), toAcquired(axar, 1400), toAcquired(patidarP, 1450));
    const humanStokesOk = canFranchiseBid(stDup.franchises.CSK, 1200, stokesP, cfg, null);
    assert.strictEqual(humanStokesOk.allowed, true, 'Human franchise must remain unrestricted on Ben Stokes');
  }
  console.log('  [OK] Complementary captaincy pairing (Axar/SKY <-> Rajat/Stokes, both orders, duplicate reduction & human exemption) verified');

  // 2c. Tier-1 Captaincy Acquisition Priority unit tests (unofficial preference, non-starvation, human freedom)
  {
    const cfg = getDefaultAuctionConfig('MEGA_AUCTION', 'KKR'); // Make KKR human? Wait: keep PBKS or KKR human so CSK/RCB/MI/GT are all AI
    const mkP = (id: string, capL: number, urgentL: number, fmvL: number): AuctionPlayer => ({
      ...PLAYER_BY_ID[id],
      eligibility: SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[id],
      salaryCapLakhs: capL,
      urgentSalaryCapLakhs: urgentL,
      fairMarketValueLakhs: fmvL
    });
    const fullCapPool: AuctionPlayer[] = [
      mkP('p_hardik', 2500, 2500, 2250),
      mkP('p_bumrah', 2500, 2500, 2250),
      mkP('p_klrahul', 1700, 1700, 1600),
      mkP('p_cummins', 1700, 1700, 1600),
      mkP('p_shreyas', 1700, 1700, 1600),
      mkP('p_patidar', 1500, 1500, 1465),
      mkP('p_samson', 1500, 1500, 1400),
      mkP('p_axar', 1500, 1500, 1400),
      mkP('p_surya', 1300, 1300, 1150),
      mkP('p_tilak', 1500, 1500, 1400),
      mkP('p_gill', 1700, 1700, 1600),
      mkP('p_kishan', 1700, 1700, 1600),
      mkP('p_ben_stokes', 1200, 1250, 1100)
    ];
    const stTier1 = createInitialAuctionState(cfg, { seed: 42, allAI: false });
    const shreyas = fullCapPool[4];
    const patidar = fullCapPool[5];
    const axar = fullCapPool[7];
    const gill = fullCapPool[10];

    // All teams start at 0 CAP (surplus = 13 - 9 = 4). Tier-1-preferring AI (CSK, RCB, MI, GT) out-prioritize non-preferring AI (DC) on Tier-1 CAP,
    // while non-preferring AI still competes actively (>= 90% of ceiling — NOT restricted).
    const cskShreyas = computeFranchiseWillingness(stTier1.franchises.CSK, shreyas, stTier1.franchises, fullCapPool, cfg, 42);
    const rcbShreyas = computeFranchiseWillingness(stTier1.franchises.RCB, shreyas, stTier1.franchises, fullCapPool, cfg, 42);
    const dcShreyas = computeFranchiseWillingness(stTier1.franchises.DC, shreyas, stTier1.franchises, fullCapPool, cfg, 42);
    assert.ok(
      cskShreyas.willingnessLakhs > dcShreyas.willingnessLakhs &&
        rcbShreyas.willingnessLakhs > dcShreyas.willingnessLakhs,
      `Tier-1 pref AI (CSK=${cskShreyas.willingnessLakhs}, RCB=${rcbShreyas.willingnessLakhs}) must exceed non-pref DC (${dcShreyas.willingnessLakhs}) on Tier-1 CAP`
    );
    assert.ok(
      dcShreyas.willingnessLakhs >= 1500,
      `Non-pref AI DC (${dcShreyas.willingnessLakhs}) must still compete strongly on Tier-1 CAP (>= ₹15.00 Cr)`
    );

    // CSK/MI with 0 CAP value Tier-1 CAP (Shreyas=1700L) higher than Tier-2 CAP of identical 1700L ceiling (Gill) while surplus exists
    const cskGill = computeFranchiseWillingness(stTier1.franchises.CSK, gill, stTier1.franchises, fullCapPool, cfg, 42);
    const dcGill = computeFranchiseWillingness(stTier1.franchises.DC, gill, stTier1.franchises, fullCapPool, cfg, 42);
    assert.ok(
      cskShreyas.willingnessLakhs > cskGill.willingnessLakhs,
      `CSK must prioritize Tier-1 Shreyas (${cskShreyas.willingnessLakhs}) over Tier-2 Gill (${cskGill.willingnessLakhs})`
    );
    assert.ok(
      dcGill.willingnessLakhs > cskGill.willingnessLakhs,
      `While Tier-1 CAPs remain, non-pref DC (${dcGill.willingnessLakhs}) bids higher than CSK (${cskGill.willingnessLakhs}) on Tier-2 Gill`
    );

    // Rajat Patidar ceiling stays strictly ₹12-15 Cr even for Tier-1-preferring RCB/CSK
    const rcbPatidar = computeFranchiseWillingness(stTier1.franchises.RCB, patidar, stTier1.franchises, fullCapPool, cfg, 42);
    assert.ok(rcbPatidar.willingnessLakhs >= 1200 && rcbPatidar.willingnessLakhs <= 1500, `RCB Patidar willingness (${rcbPatidar.willingnessLakhs}) must stay within ₹12-15 Cr`);

    // 1-CAP Tier-1-preferring franchise (CSK holding Hardik) STILL yields to 0-CAP AI team (DC) on another Tier-1 CAP (Shreyas)
    stTier1.franchises.CSK.squad.push(toAcquired(fullCapPool[0], 2200));
    stTier1.franchises.CSK.purseRemainingLakhs -= 2200;
    const cskSecondCap = computeFranchiseWillingness(stTier1.franchises.CSK, shreyas, stTier1.franchises, fullCapPool, cfg, 42);
    const dcZeroCap = computeFranchiseWillingness(stTier1.franchises.DC, shreyas, stTier1.franchises, fullCapPool, cfg, 42);
    assert.ok(
      dcZeroCap.willingnessLakhs > cskSecondCap.willingnessLakhs,
      `0-CAP AI DC (${dcZeroCap.willingnessLakhs}) must still outbid 1-CAP Tier-1-preferring CSK (${cskSecondCap.willingnessLakhs})`
    );

    // Tight leadership supply (surplus <= 0): CSK (0 CAP) still bids full urgency even on Tier-2 CAP (Axar) -> never starved
    const stTight = createInitialAuctionState(cfg, { seed: 42, allAI: false });
    const tinyRemaining = [axar]; // Only 1 CAP left for 9 AI teams!
    const miTightAxar = computeFranchiseWillingness(stTight.franchises.MI, axar, stTight.franchises, tinyRemaining, cfg, 42);
    assert.strictEqual(miTightAxar.willingnessLakhs, 1500, 'When CAP supply tightens, Tier-1-preferring AI must still bid full urgent ceiling on remaining Tier-2 CAP');

    // Human KKR remains unrestricted across Tier-1 CAPs even with 2 CAPs already owned
    stTight.franchises.KKR.squad.push(toAcquired(fullCapPool[0], 2200), toAcquired(fullCapPool[1], 2200));
    assert.strictEqual(canFranchiseBid(stTight.franchises.KKR, 1700, shreyas, cfg, null).allowed, true);
  }
  console.log('  [OK] Tier-1 CAP acquisition priority (CSK/RCB/MI/GT initial preference, 0-CAP non-starvation, Patidar ₹12-15 Cr cap, human exemption) verified');

  // 3. Multi-seed ALL-AI verification (10 AI teams across 4 seeds)
  for (const seed of [1, 42, 101, 202]) {
    const rep = runAllAISimulation({ mode: 'MEGA_AUCTION', seed, poolPreset: 'FULL' });
    let teamsWithCap = 0;
    let teamsWithVc = 0;
    let teamsWithBoth = 0;
    let patidarPrice: number | null = null;
    const pairLabels: string[] = [];
    const capDupTeams: string[] = [];
    const unsoldComp: string[] = [];
    const soldCompNames = new Set<string>();
    let shaiHopeLabel = 'UNSOLD';
    for (const s of rep.franchiseSummaries) {
      const caps = s.squad.filter((p) => isStrategicCaptaincyCandidateName(p.name));
      const vcs = s.squad.filter((p) => isStrategicViceCaptaincyCandidateName(p.name));
      if (caps.length >= 1) teamsWithCap++;
      if (vcs.length >= 1) teamsWithVc++;
      if (caps.length >= 1 && vcs.length >= 1) teamsWithBoth++;
      if (caps.length >= 2) capDupTeams.push(`${s.code}(${caps.map((c) => c.name).join('+')})`);
      if (hasComplementaryCaptaincyPair(s.squad)) {
        const pairMembers = caps
          .filter((c) => isComplementaryPrimaryCaptainName(c.name) || isComplementarySecondaryCaptainName(c.name))
          .map((c) => `${c.name}@${c.purchasePriceLakhs}`);
        pairLabels.push(`${s.code}[${pairMembers.join(' + ')}]`);
      }
      for (const c of caps) {
        if (isComplementaryPrimaryCaptainName(c.name) || isComplementarySecondaryCaptainName(c.name)) {
          soldCompNames.add(c.name);
        }
      }
      const sh = s.squad.find((p) => p.name === 'Shai Hope');
      if (sh) {
        assert.ok(sh.purchasePriceLakhs <= 450, `ALL-AI Seed ${seed}: Shai Hope exceeded ₹4.50 Cr urgent cap (${sh.purchasePriceLakhs}L)`);
        shaiHopeLabel = `${s.code}@${sh.purchasePriceLakhs}L`;
      }
      assert.ok(caps.length <= 2, `Seed ${seed}: ${s.code} hoarded ${caps.length} captaincy candidates`);
      assert.ok(vcs.length <= 2, `Seed ${seed}: ${s.code} hoarded ${vcs.length} vice-captaincy candidates`);
      assertBalancedSquad(s.code, s.squad);
      assert.ok(s.purseRemainingLakhs >= 0, `Seed ${seed}: ${s.code} negative purse`);
      const pat = caps.find((p) => p.playerId === 'p_patidar');
      if (pat) patidarPrice = pat.purchasePriceLakhs;
    }
    for (const nm of ['Axar Patel', 'Suryakumar Yadav', 'Rajat Patidar', 'Ben Stokes']) {
      if (!soldCompNames.has(nm)) unsoldComp.push(nm);
    }
    assert.strictEqual(teamsWithCap, 10, `ALL-AI Seed ${seed}: expected 10/10 teams with >=1 captaincy option, got ${teamsWithCap}`);
    assert.strictEqual(teamsWithVc, 10, `ALL-AI Seed ${seed}: expected 10/10 teams with >=1 vice-captaincy option, got ${teamsWithVc}`);
    assert.ok(
      patidarPrice !== null && patidarPrice >= 1200 && patidarPrice <= 1500,
      `ALL-AI Seed ${seed}: Patidar sold for ${patidarPrice}L (expected 1200-1500L)`
    );
    console.log(
      `  [OK] ALL-AI Seed ${seed}: Cap=${teamsWithCap}/10, VC=${teamsWithVc}/10, Both=${teamsWithBoth}/10, Pairs=${pairLabels.length} ${pairLabels.join(', ') || 'none'}, MultiCap=${capDupTeams.length}, UnsoldComp=${unsoldComp.join('/') || 'none'}, Patidar@${patidarPrice}L, ShaiHope=${shaiHopeLabel}`
    );
  }

  // 4. Multi-seed 9 AI + 1 Human verification (passive human AND active human buying multiple candidates from both categories)
  {
    for (const seed of [101, 303, 505]) {
      const st1 = runHumanVsNineAISim(seed, 'CSK', new Set());
      const ai1 = Object.values(st1.franchises).filter((f) => !f.isHuman);
      const ai1WithCap = ai1.filter((f) => f.squad.some((p) => isStrategicCaptaincyCandidateName(p.name))).length;
      const ai1WithVc = ai1.filter((f) => f.squad.some((p) => isStrategicViceCaptaincyCandidateName(p.name))).length;
      const ai1WithBoth = ai1.filter(
        (f) =>
          f.squad.some((p) => isStrategicCaptaincyCandidateName(p.name)) &&
          f.squad.some((p) => isStrategicViceCaptaincyCandidateName(p.name))
      ).length;
      const ai1Pairs = ai1
        .filter((f) => hasComplementaryCaptaincyPair(f.squad))
        .map((f) => {
          const members = f.squad
            .filter((p) => isComplementaryPrimaryCaptainName(p.name) || isComplementarySecondaryCaptainName(p.name))
            .map((p) => `${p.name}@${p.purchasePriceLakhs}`);
          return `${f.code}[${members.join(' + ')}]`;
        });
      const ai1MultiCap = ai1.filter((f) => f.squad.filter((p) => isStrategicCaptaincyCandidateName(p.name)).length >= 2).length;
      const ai1Shai = ai1.flatMap((f) => f.squad).find((p) => p.name === 'Shai Hope');
      if (ai1Shai) {
        assert.ok(ai1Shai.purchasePriceLakhs <= 450, `Human(passive) Seed ${seed}: Shai Hope exceeded ₹4.50 Cr (${ai1Shai.purchasePriceLakhs}L)`);
      }
      assert.strictEqual(ai1WithCap, 9, `Human(passive) Seed ${seed}: expected 9/9 AI teams with Cap, got ${ai1WithCap}`);
      assert.strictEqual(ai1WithVc, 9, `Human(passive) Seed ${seed}: expected 9/9 AI teams with VC, got ${ai1WithVc}`);
      for (const f of ai1) assertBalancedSquad(f.code, f.squad);
      const pat1 = ai1.flatMap((f) => f.squad).find((p) => p.playerId === 'p_patidar');
      assert.ok(pat1 && pat1.purchasePriceLakhs >= 1200 && pat1.purchasePriceLakhs <= 1500);
      console.log(
        `  [OK] 9 AI + 1 Human (passive) Seed ${seed}: Cap=${ai1WithCap}/9, VC=${ai1WithVc}/9, Both=${ai1WithBoth}/9, Pairs=${ai1Pairs.length} ${ai1Pairs.join(', ') || 'none'}, MultiCap=${ai1MultiCap}, Patidar@${pat1.purchasePriceLakhs}L, ShaiHope=${ai1Shai ? ai1Shai.purchasePriceLakhs + 'L' : 'UNSOLD'}`
      );
    }

    const st2 = runHumanVsNineAISim(202, 'MI', new Set(['Shubman Gill', 'Hardik Pandya', 'KL Rahul']));
    const human2 = st2.franchises.MI;
    const human2Caps = human2.squad.filter((p) => isStrategicCaptaincyCandidateName(p.name));
    assert.strictEqual(human2Caps.length, 3, 'Human franchise must be able to buy 3 targeted captaincy options');
    const ai2 = Object.values(st2.franchises).filter((f) => !f.isHuman);
    const ai2WithCap = ai2.filter((f) => f.squad.some((p) => isStrategicCaptaincyCandidateName(p.name))).length;
    const ai2WithVc = ai2.filter((f) => f.squad.some((p) => isStrategicViceCaptaincyCandidateName(p.name))).length;
    const ai2WithBoth = ai2.filter(
      (f) =>
        f.squad.some((p) => isStrategicCaptaincyCandidateName(p.name)) &&
        f.squad.some((p) => isStrategicViceCaptaincyCandidateName(p.name))
    ).length;
    assert.strictEqual(ai2WithCap, 9, `Human(3 caps) Seed 202: expected 9/9 AI teams with Cap, got ${ai2WithCap}`);
    assert.strictEqual(ai2WithVc, 9, `Human(3 caps) Seed 202: expected 9/9 AI teams with VC, got ${ai2WithVc}`);
    for (const f of ai2) assertBalancedSquad(f.code, f.squad);
    const pat2 = Object.values(st2.franchises).flatMap((f) => f.squad).find((p) => p.playerId === 'p_patidar');
    assert.ok(pat2 && pat2.purchasePriceLakhs >= 1200 && pat2.purchasePriceLakhs <= 1500);
    console.log(
      `  [OK] 9 AI + 1 Human (3 caps) Seed 202: Cap=${ai2WithCap}/9, VC=${ai2WithVc}/9, Both=${ai2WithBoth}/9; Patidar @ ${pat2.purchasePriceLakhs}L`
    );

    // Human buys 2 Cap + 2 VC early (leaving 10 Cap + 10 VC for 9 AI teams)
    const st3 = runHumanVsNineAISim(
      404,
      'RCB',
      new Set(['Shubman Gill', 'KL Rahul', 'Rishabh Pant', 'Rashid Khan'])
    );
    const human3 = st3.franchises.RCB;
    const h3Caps = human3.squad.filter((p) => isStrategicCaptaincyCandidateName(p.name));
    const h3Vcs = human3.squad.filter((p) => isStrategicViceCaptaincyCandidateName(p.name));
    assert.strictEqual(h3Caps.length, 2, 'Human franchise must be able to buy 2 targeted captaincy options');
    assert.strictEqual(h3Vcs.length, 2, 'Human franchise must be able to buy 2 targeted vice-captaincy options');
    const ai3 = Object.values(st3.franchises).filter((f) => !f.isHuman);
    const ai3WithCap = ai3.filter((f) => f.squad.some((p) => isStrategicCaptaincyCandidateName(p.name))).length;
    const ai3WithVc = ai3.filter((f) => f.squad.some((p) => isStrategicViceCaptaincyCandidateName(p.name))).length;
    const ai3WithBoth = ai3.filter(
      (f) =>
        f.squad.some((p) => isStrategicCaptaincyCandidateName(p.name)) &&
        f.squad.some((p) => isStrategicViceCaptaincyCandidateName(p.name))
    ).length;
    assert.strictEqual(ai3WithCap, 9, `Human(2+2) Seed 404: expected 9/9 AI teams with Cap, got ${ai3WithCap}`);
    assert.strictEqual(ai3WithVc, 9, `Human(2+2) Seed 404: expected 9/9 AI teams with VC, got ${ai3WithVc}`);
    for (const f of ai3) {
      assert.ok(f.squad.length >= 23 && f.squad.length <= 25, `${f.code}: invalid squad size ${f.squad.length}`);
      assert.ok(f.analysis.overseasCount <= 8, `${f.code}: overseas ${f.analysis.overseasCount} > 8`);
      assert.ok(f.purseRemainingLakhs >= 0, `${f.code}: negative purse`);
    }
    console.log(
      `  [OK] 9 AI + 1 Human (2 Cap + 2 VC) Seed 404: Cap=${ai3WithCap}/9, VC=${ai3WithVc}/9, Both=${ai3WithBoth}/9`
    );

    // Human buys 4 VC candidates early (leaving only 8 VC for 9 AI teams) -> AI teams must adapt smoothly & finish balanced squads
    const st4 = runHumanVsNineAISim(
      606,
      'DC',
      new Set(['Rishabh Pant', 'Jos Buttler', 'Yashasvi Jaiswal', 'Ruturaj Gaikwad'])
    );
    const human4Vcs = st4.franchises.DC.squad.filter((p) => isStrategicViceCaptaincyCandidateName(p.name));
    assert.strictEqual(human4Vcs.length, 4, 'Human franchise must be able to buy 4 targeted VC options');
    const ai4 = Object.values(st4.franchises).filter((f) => !f.isHuman);
    const ai4WithCap = ai4.filter((f) => f.squad.some((p) => isStrategicCaptaincyCandidateName(p.name))).length;
    const ai4WithVc = ai4.filter((f) => f.squad.some((p) => isStrategicViceCaptaincyCandidateName(p.name))).length;
    const ai4WithBoth = ai4.filter(
      (f) =>
        f.squad.some((p) => isStrategicCaptaincyCandidateName(p.name)) &&
        f.squad.some((p) => isStrategicViceCaptaincyCandidateName(p.name))
    ).length;
    for (const f of ai4) {
      assert.ok(f.squad.length >= 23 && f.squad.length <= 25, `${f.code}: invalid squad size ${f.squad.length}`);
      assert.ok(f.analysis.overseasCount <= 8, `${f.code}: overseas ${f.analysis.overseasCount} > 8`);
      assert.ok(f.purseRemainingLakhs >= 0, `${f.code}: negative purse`);
    }
    const ai4Pairs = ai4.filter((f) => hasComplementaryCaptaincyPair(f.squad)).length;
    const ai4TotalVcs = ai4.reduce(
      (sum, f) => sum + f.squad.filter((p) => isStrategicViceCaptaincyCandidateName(p.name)).length,
      0
    );
    assert.strictEqual(ai4WithCap, 9, `Human(4 VCs) Seed 606: expected 9/9 AI teams with Cap, got ${ai4WithCap}`);
    assert.strictEqual(ai4TotalVcs, 8, `Human(4 VCs) Seed 606: all 8 remaining VC players must be acquired by AI teams, got ${ai4TotalVcs}`);
    assert.ok(ai4WithVc >= 7 && ai4WithVc <= 8, `Human(4 VCs) Seed 606: expected 7-8 distinct AI teams with VC (protecting eligible WK scarcity), got ${ai4WithVc}`);
    console.log(
      `  [OK] 9 AI + 1 Human (4 VCs scarcity test) Seed 606: Cap=${ai4WithCap}/9, VC=${ai4WithVc}/9 (${ai4TotalVcs} distributed), Both=${ai4WithBoth}/9, Pairs=${ai4Pairs}`
    );
  }

  // 5. Verify zero UI leakage of internal captaincy / vice-captaincy distribution rule
  const clientFiles = [
    ...listClientSourceFiles(path.resolve('src/client')),
    path.resolve('index.html')
  ];
  for (const file of clientFiles) {
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(
      !/strategicCaptaincy|strategicViceCaptaincy|captaincy distribution|vice-captaincy distribution|captaincy quota|priority captaincy|leadershipSupply/i.test(text),
      `UI file ${file} must not expose internal leadership distribution rule`
    );
  }
  console.log('  [OK] Client UI verified free of internal leadership distribution labels or hints');

  console.log('\nPASS: All Strategic Captaincy & Vice-Captaincy Distribution tests passed!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
