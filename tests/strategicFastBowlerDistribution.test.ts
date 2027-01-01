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
import { getDefaultAuctionConfig, getNextBidAmountLakhs } from '../src/engine/rules.ts';
import { analyzeSquad } from '../src/engine/squadOptimizer.ts';
import {
  computeFairMarketValueLakhs,
  computeFranchiseWillingness,
  computePlayerSalaryCapLakhs,
  computePlayerUrgentSalaryCapLakhs,
  isStrategicCaptaincyCandidateName,
  isStrategicPrimaryFastBowlerName,
  isStrategicSecondaryFastBowlerName,
  isStrategicViceCaptaincyCandidateName
} from '../src/engine/valuation.ts';
import type { AcquiredPlayer, AuctionPlayer, FranchiseCode, FranchiseState } from '../src/shared/types.ts';

const EXPECTED_PRIMARY = [
  'Jasprit Bumrah',
  'Josh Hazlewood',
  'Mitchell Starc',
  'Jofra Archer',
  'Bhuvneshwar Kumar',
  'Arshdeep Singh',
  'Kagiso Rabada',
  'Mohammad Siraj',
  'Pat Cummins',
  'Trent Boult'
];

const EXPECTED_SECONDARY = [
  'Harshit Rana',
  'Deepak Chahar',
  'Khaleel Ahmed',
  'Auqib Nabi',
  'Prasidh Krishna',
  'Mayank Yadav',
  'Akash Deep',
  'Anshul Kamboj'
];

function makeAuctionPlayerByName(name: string): AuctionPlayer {
  const profile = PLAYER_PROFILES.find((p) => p.name.toLowerCase() === name.toLowerCase());
  assert.ok(profile, `Player not found in catalog: ${name}`);
  const eligibility = SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[profile.id];
  assert.ok(eligibility, `Eligibility not found for player: ${name}`);
  const fmv = computeFairMarketValueLakhs(profile, eligibility);
  return {
    ...profile,
    eligibility,
    fairMarketValueLakhs: fmv,
    salaryCapLakhs: computePlayerSalaryCapLakhs(profile, eligibility),
    urgentSalaryCapLakhs: computePlayerUrgentSalaryCapLakhs(profile, eligibility),
    isPremiumMarqueeTier: eligibility.auctionSet === 'Marquee Set 1'
  };
}

function toAcquired(player: AuctionPlayer, priceLakhs: number, lotNumber = 1): AcquiredPlayer {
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
    acquiredAtLot: lotNumber,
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

function buildFranchises(
  cfg: ReturnType<typeof getDefaultAuctionConfig>,
  overrides: Partial<Record<FranchiseCode, { isHuman?: boolean; squad?: AcquiredPlayer[]; purse?: number }>> = {}
): Record<FranchiseCode, FranchiseState> {
  const out = {} as Record<FranchiseCode, FranchiseState>;
  for (const info of FRANCHISES) {
    const ov = overrides[info.code];
    const squad = ov?.squad ?? [];
    out[info.code] = {
      code: info.code,
      name: info.name,
      isHuman: ov?.isHuman ?? false,
      purseRemainingLakhs: ov?.purse ?? cfg.startingPurseLakhs,
      initialPurseLakhs: cfg.startingPurseLakhs,
      squad,
      withdrawnCurrentLot: false,
      passedCurrentLot: false,
      dynamicMode: 'BALANCED',
      lastDecision: null,
      analysis: analyzeSquad(squad, info.code, cfg)
    };
  }
  return out;
}

async function main() {
  console.log('1. Checking primary (10) and secondary (8) fast-bowler pool membership & aliases...');
  for (const n of EXPECTED_PRIMARY) {
    assert.strictEqual(isStrategicPrimaryFastBowlerName(n), true, `Expected primary: ${n}`);
    assert.strictEqual(isStrategicSecondaryFastBowlerName(n), false, `Must not be secondary: ${n}`);
    makeAuctionPlayerByName(n);
  }
  for (const n of EXPECTED_SECONDARY) {
    assert.strictEqual(isStrategicSecondaryFastBowlerName(n), true, `Expected secondary: ${n}`);
    assert.strictEqual(isStrategicPrimaryFastBowlerName(n), false, `Must not be primary: ${n}`);
    makeAuctionPlayerByName(n);
  }
  assert.strictEqual(isStrategicPrimaryFastBowlerName('Mohammed Siraj'), true);
  assert.strictEqual(isStrategicSecondaryFastBowlerName('Auqib Dar'), true);
  assert.strictEqual(isStrategicSecondaryFastBowlerName('Auqib Nabi'), true);

  console.log('2. Checking primary priority boost, yield reduction, leadership preservation, and human exemption...');
  const cfg = getDefaultAuctionConfig('MEGA_AUCTION', 'CSK');
  const starc = makeAuctionPlayerByName('Mitchell Starc');
  const rabada = makeAuctionPlayerByName('Kagiso Rabada');
  const archer = makeAuctionPlayerByName('Jofra Archer');
  const cummins = makeAuctionPlayerByName('Pat Cummins');
  const bhuv = makeAuctionPlayerByName('Bhuvneshwar Kumar');
  const siraj = makeAuctionPlayerByName('Mohammad Siraj');
  const gill = makeAuctionPlayerByName('Shubman Gill');
  const pant = makeAuctionPlayerByName('Rishabh Pant');
  const harshit = makeAuctionPlayerByName('Harshit Rana');
  const prasidh = makeAuctionPlayerByName('Prasidh Krishna');
  const khaleel = makeAuctionPlayerByName('Khaleel Ahmed');
  const mayank = makeAuctionPlayerByName('Mayank Yadav');
  const deepak = makeAuctionPlayerByName('Deepak Chahar');
  const auqib = makeAuctionPlayerByName('Auqib Nabi');

  const primFranchises = buildFranchises(cfg, {
    CSK: { isHuman: true, squad: [toAcquired(starc, 1500), toAcquired(archer, 1500)] },
    GT: { squad: [toAcquired(siraj, 1600)] },
    RR: { squad: [toAcquired(siraj, 1500, 1), toAcquired(archer, 1500, 2)] }
  });
  const fillerPlayers = PLAYER_PROFILES
    .filter((p) => !EXPECTED_PRIMARY.includes(p.name) && !EXPECTED_SECONDARY.includes(p.name) && !isStrategicCaptaincyCandidateName(p.name) && !isStrategicViceCaptaincyCandidateName(p.name))
    .slice(0, 40)
    .map((p) => makeAuctionPlayerByName(p.name));

  const remPrimPool = [rabada, cummins, bhuv, ...fillerPlayers];
  const unmetEval = computeFranchiseWillingness(primFranchises.MI, rabada, primFranchises, remPrimPool, cfg, 42);
  const onePrimEval = computeFranchiseWillingness(primFranchises.GT, rabada, primFranchises, remPrimPool, cfg, 42);
  const twoPrimEval = computeFranchiseWillingness(primFranchises.RR, rabada, primFranchises, remPrimPool, cfg, 42);
  assert.ok(
    unmetEval.willingnessLakhs > onePrimEval.willingnessLakhs,
    `Unmet MI (${unmetEval.willingnessLakhs}) should out-prioritize 1-primary GT (${onePrimEval.willingnessLakhs})`
  );
  assert.ok(
    onePrimEval.willingnessLakhs >= twoPrimEval.willingnessLakhs,
    `1-primary GT (${onePrimEval.willingnessLakhs}) should not be below 2-primary RR (${twoPrimEval.willingnessLakhs})`
  );

  const leadFranchises = buildFranchises(cfg, {
    GT: { squad: [toAcquired(siraj, 1500)] },
    DC: { squad: [toAcquired(siraj, 1500), toAcquired(gill, 1500)] }
  });
  const leadPool = [cummins, ...fillerPlayers];
  const gtCumminsEval = computeFranchiseWillingness(leadFranchises.GT, cummins, leadFranchises, leadPool, cfg, 42);
  const dcCumminsEval = computeFranchiseWillingness(leadFranchises.DC, cummins, leadFranchises, leadPool, cfg, 42);
  assert.ok(
    gtCumminsEval.willingnessLakhs > dcCumminsEval.willingnessLakhs,
    `GT (0 CAP) should preserve CAP priority on Cummins (${gtCumminsEval.willingnessLakhs}) over DC (1 CAP, ${dcCumminsEval.willingnessLakhs})`
  );

  const secFranchises = buildFranchises(cfg, {
    CSK: { isHuman: true, squad: [toAcquired(khaleel, 600), toAcquired(deepak, 350)] },
    KKR: { squad: [toAcquired(starc, 1500), toAcquired(gill, 1400), toAcquired(pant, 1400)] },
    RR: { squad: [toAcquired(prasidh, 700), toAcquired(mayank, 700), toAcquired(gill, 1400), toAcquired(pant, 1400)] },
    MI: { squad: [toAcquired(gill, 1400), toAcquired(pant, 1400)] }
  });
  const remSecPool = [harshit, auqib, ...fillerPlayers];
  const miSecEval = computeFranchiseWillingness(secFranchises.MI, harshit, secFranchises, remSecPool, cfg, 42);
  const kkrSecEval = computeFranchiseWillingness(secFranchises.KKR, harshit, secFranchises, remSecPool, cfg, 42);
  const rrSecEval = computeFranchiseWillingness(secFranchises.RR, harshit, secFranchises, remSecPool, cfg, 42);
  assert.ok(
    miSecEval.willingnessLakhs > kkrSecEval.willingnessLakhs,
    `Fallback-needing MI (${miSecEval.willingnessLakhs}) should out-prioritize primary-fulfilled KKR (${kkrSecEval.willingnessLakhs})`
  );
  assert.ok(
    miSecEval.willingnessLakhs > rrSecEval.willingnessLakhs,
    `Fallback-needing MI (${miSecEval.willingnessLakhs}) should out-prioritize fallback-fulfilled RR (${rrSecEval.willingnessLakhs})`
  );

  console.log('3. Checking real auction with active human CSK acquiring 2 primary pacers (Bumrah + Starc)...');
  const humanTargets = new Set(['Jasprit Bumrah', 'Mitchell Starc']);
  const auctionCfg = {
    ...getDefaultAuctionConfig('MEGA_AUCTION', 'CSK'),
    poolPreset: 'FULL' as const,
    speed: 'FAST' as const
  };
  const state = createInitialAuctionState(auctionCfg, { seed: 42, allAI: false });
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
      if (p && humanTargets.has(p.name) && state.highestBidder !== 'CSK') {
        const nextBid = getNextBidAmountLakhs(
          state.currentBidLakhs,
          p.eligibility.basePriceLakhs,
          state.hasActiveBid
        );
        if (nextBid <= 2600) {
          applyFranchiseBid(state, 'CSK', true, undefined, { bidAmountLakhs: nextBid });
        }
      }
      tickAuctionState(state);
    }
    if (state.phase === 'SOLD' || state.phase === 'UNSOLD') {
      advanceToNextLot(state);
    }
  }

  const seen = new Set<string>();
  for (const f of Object.values(state.franchises)) {
    for (const p of f.squad) {
      assert.ok(!seen.has(p.playerId), `Duplicate player ownership detected: ${p.name}`);
      seen.add(p.playerId);
    }
  }

  const cskPrim = state.franchises.CSK.squad.filter((p) => isStrategicPrimaryFastBowlerName(p.name));
  assert.strictEqual(cskPrim.length, 2, `Human CSK should have won 2 primary pacers, got ${cskPrim.length}`);

  const aiTeams = Object.values(state.franchises).filter((f) => !f.isHuman);
  const aiWithPrim = aiTeams.filter((f) => f.squad.some((p) => isStrategicPrimaryFastBowlerName(p.name)));
  const aiZeroPrim = aiTeams.filter((f) => !f.squad.some((p) => isStrategicPrimaryFastBowlerName(p.name)));
  const aiZeroWith2Sec = aiZeroPrim.filter(
    (f) => f.squad.filter((p) => isStrategicSecondaryFastBowlerName(p.name)).length >= 2
  );
  const aiMultiPrim = aiTeams.filter(
    (f) => f.squad.filter((p) => isStrategicPrimaryFastBowlerName(p.name)).length >= 2
  );
  const aiWithCap = aiTeams.filter((f) => f.squad.some((p) => isStrategicCaptaincyCandidateName(p.name))).length;
  const aiWithVc = aiTeams.filter((f) => f.squad.some((p) => isStrategicViceCaptaincyCandidateName(p.name))).length;
  console.log(
    `  [OK] Active Human CSK(2P) Seed 42: AI distinctPrim=${aiWithPrim.length}/9, AI zeroPrim=${aiZeroPrim.length}, AI multiPrim=${aiMultiPrim.length}, zeroPrimWith2Sec=${aiZeroWith2Sec.length}/${aiZeroPrim.length}, CAP=${aiWithCap}/9, VC=${aiWithVc}/9`
  );
  for (const mp of aiMultiPrim) {
    const owned = mp.squad.filter((p) => isStrategicPrimaryFastBowlerName(p.name));
    console.log(
      `    Exception: ${mp.code} -> ${owned.map((p) => `${p.name}(${isStrategicCaptaincyCandidateName(p.name) ? 'CAP' : ''}${isStrategicViceCaptaincyCandidateName(p.name) ? 'VC' : ''})`).join(', ')}`
    );
  }
  assert.ok(aiWithPrim.length >= 6, `Expected strong distribution of remaining 7 primaries across AI teams, got ${aiWithPrim.length}`);
  assert.strictEqual(
    aiZeroWith2Sec.length,
    aiZeroPrim.length,
    `Expected every zero-primary AI team to acquire 2 secondary fallback players (${aiZeroWith2Sec.length}/${aiZeroPrim.length})`
  );

  console.log('4. Checking client UI exposes zero internal fast-bowler distribution hints...');
  const clientFiles = [...listClientSourceFiles(path.resolve('src/client')), path.resolve('index.html')];
  for (const file of clientFiles) {
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(
      !/primaryPacer|secondaryPacer|SecondaryPacerFallback|primary fast-bowler distribution|secondary fast-bowler fallback/i.test(
        text
      ),
      `UI file ${file} must not expose internal fast-bowler distribution logic`
    );
  }
  assert.ok(PLAYER_BY_ID['p_siraj']?.name === 'Mohammad Siraj');
  assert.ok(PLAYER_BY_ID['cat_045']?.name === 'Auqib Nabi');

  console.log('PASS: All Phase 4A strategic fast-bowler distribution tests passed!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
