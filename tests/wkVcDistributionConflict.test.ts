import assert from 'node:assert';
import { FRANCHISES } from '../src/data/franchises.ts';
import { PLAYER_PROFILES, SEASON_ELIGIBILITY_TABLE } from '../src/data/players.ts';
import { getDefaultAuctionConfig } from '../src/engine/rules.ts';
import { analyzeSquad, isEligibleAIWicketkeeper } from '../src/engine/squadOptimizer.ts';
import {
  computeFairMarketValueLakhs,
  computeFranchiseWillingness,
  computePlayerSalaryCapLakhs,
  computePlayerUrgentSalaryCapLakhs,
  isStrategicCaptaincyCandidateName,
  isStrategicViceCaptaincyCandidateName
} from '../src/engine/valuation.ts';
import type { AcquiredPlayer, AuctionPlayer, FranchiseCode, FranchiseState } from '../src/shared/types.ts';

function makePlayer(name: string): AuctionPlayer {
  const profile = PLAYER_PROFILES.find((p) => p.name.toLowerCase() === name.toLowerCase());
  assert.ok(profile, `Missing player: ${name}`);
  const eligibility = SEASON_ELIGIBILITY_TABLE.MEGA_AUCTION[profile.id];
  assert.ok(eligibility, `Missing eligibility: ${name}`);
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

function toAcq(p: AuctionPlayer, priceLakhs: number, lot = 1): AcquiredPlayer {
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
    acquiredAtLot: lot,
    auctionSet: p.eligibility.auctionSet
  };
}

function buildFranchises(
  cfg: ReturnType<typeof getDefaultAuctionConfig>,
  overrides: Partial<Record<FranchiseCode, { isHuman?: boolean; squad?: AcquiredPlayer[] }>> = {}
): Record<FranchiseCode, FranchiseState> {
  const out = {} as Record<FranchiseCode, FranchiseState>;
  for (const info of FRANCHISES) {
    const ov = overrides[info.code];
    const squad = ov?.squad ?? [];
    out[info.code] = {
      code: info.code,
      name: info.name,
      isHuman: ov?.isHuman ?? false,
      purseRemainingLakhs: cfg.startingPurseLakhs,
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
  const cfg = getDefaultAuctionConfig('MEGA_AUCTION', 'CSK');
  const klRahul = makePlayer('KL Rahul'); // WK + CAP
  const philSalt = makePlayer('Phil Salt'); // WK only
  const pant = makePlayer('Rishabh Pant'); // WK + VC
  const jitesh = makePlayer('Jitesh Sharma'); // WK + VC
  const pooran = makePlayer('Nicholas Pooran'); // WK + VC
  const buttler = makePlayer('Jos Buttler'); // WK + VC
  const jurel = makePlayer('Dhruv Jurel'); // WK only
  const hope = makePlayer('Shai Hope'); // WK only
  const gill = makePlayer('Shubman Gill'); // CAP only
  const rashid = makePlayer('Rashid Khan'); // VC only
  const krunal = makePlayer('Krunal Pandya'); // VC only

  const filler = PLAYER_PROFILES
    .filter(
      (p) =>
        p.role !== 'Wicketkeeper Batter' &&
        !isStrategicCaptaincyCandidateName(p.name) &&
        !isStrategicViceCaptaincyCandidateName(p.name)
    )
    .slice(0, 40)
    .map((p) => makePlayer(p.name));

  // Verify dual-role player satisfies both predicates
  for (const dual of [pant, jitesh, pooran, buttler]) {
    assert.strictEqual(isEligibleAIWicketkeeper(dual), true, `${dual.name} must be eligible AI WK`);
    assert.strictEqual(isStrategicViceCaptaincyCandidateName(dual.name), true, `${dual.name} must be strategic VC`);
  }

  console.log('Scenario A: 0 WK + 0 VC prioritizes dual-role WK/VC strongly...');
  {
    const franchises = buildFranchises(cfg, {
      MI: { squad: [toAcq(gill, 1500)] } // 0 WK, 0 VC
    });
    const evA = computeFranchiseWillingness(
      franchises.MI,
      pant,
      franchises,
      [jitesh, pooran, jurel, hope, krunal, ...filler],
      cfg,
      42
    );
    assert.ok(evA.willingnessLakhs >= 1200, `Scenario A expected strong bid on Pant, got ${evA.willingnessLakhs}`);
    assert.ok(evA.urgencyScore >= 4, `Scenario A expected combined WK+VC urgency >= 4, got ${evA.urgencyScore}`);
  }

  console.log('Scenario B: 1 eligible WK + 0 VC can competitively bid on dual-role WK/VC when WK supply covers unmet AI teams...');
  {
    // 8 AI teams need WK (CSK is human, MI already has KL Rahul); 9 eligible WKs remain (>= 8)
    const franchises = buildFranchises(cfg, {
      CSK: { isHuman: true, squad: [toAcq(philSalt, 1200)] },
      MI: { squad: [toAcq(klRahul, 1600)] }
    });
    const plentyPool = [jitesh, pooran, buttler, jurel, hope, makePlayer('Heinrich Klaasen'), makePlayer('Sanju Samson'), makePlayer('Ishan Kishan'), krunal, ...filler];
    const evB = computeFranchiseWillingness(franchises.MI, pant, franchises, plentyPool, cfg, 42);
    assert.ok(evB.willingnessLakhs >= 1000, `Scenario B expected competitive VC bid on Pant despite holding KL Rahul, got ${evB.willingnessLakhs}`);

    // When no non-WK VC alternatives remain (and WK surplus still covers unmet AI teams), MI competes at full strength
    const noNonWkPool = plentyPool.filter((p) => p.name !== 'Krunal Pandya');
    const evBNoNonWk = computeFranchiseWillingness(franchises.MI, pant, franchises, noNonWkPool, cfg, 42);
    assert.ok(
      evBNoNonWk.willingnessLakhs >= 1200,
      `Scenario B with zero remaining non-WK VCs expected full-strength bid on Pant, got ${evBNoNonWk.willingnessLakhs}`
    );

    // On a non-WK VC (Krunal), WK-holding MI (0 VC) out-prioritizes both-needing RCB (0 WK, 0 VC) while dual-role WK/VCs remain
    const nonWkPool = [pant, jitesh, jurel, hope, ...filler];
    const miOnNonWk = computeFranchiseWillingness(franchises.MI, krunal, franchises, nonWkPool, cfg, 42);
    const rcbOnNonWk = computeFranchiseWillingness(franchises.RCB, krunal, franchises, nonWkPool, cfg, 42);
    assert.ok(
      miOnNonWk.willingnessLakhs > rcbOnNonWk.willingnessLakhs,
      `WK-holder MI (${miOnNonWk.willingnessLakhs}) should out-prioritize both-needing RCB (${rcbOnNonWk.willingnessLakhs}) on non-WK VC Krunal`
    );

    // If remaining eligible WK supply is strictly BELOW unmet AI teams (e.g. only 2 left for 8 needing teams), WK protection still guards scarcity
    const scarcePool = [jitesh, jurel, ...filler];
    const evBScarce = computeFranchiseWillingness(franchises.MI, pant, franchises, scarcePool, cfg, 42);
    assert.strictEqual(evBScarce.willingnessLakhs, 0, 'Must still protect eligible WK supply when remaining WKs < unmet AI teams');
  }

  console.log('Scenario C: 1 VC + 0 eligible WK retains WK bidding priority on dual-role WK/VC...');
  {
    const franchises = buildFranchises(cfg, {
      CSK: { isHuman: true },
      RR: { squad: [toAcq(rashid, 1300), toAcq(gill, 1500)] } // 1 VC, 0 WK
    });
    const pool = [jitesh, jurel, krunal, ...filler];
    const evC = computeFranchiseWillingness(franchises.RR, pant, franchises, pool, cfg, 42);
    assert.ok(evC.willingnessLakhs > 0, `Scenario C expected RR (0 WK, 1 VC) to stay eligible to bid on Pant, got ${evC.willingnessLakhs}`);
  }

  console.log('Scenario D: 1 eligible WK + 1 VC does not get artificial urgency / respects WK sharing...');
  {
    const franchises = buildFranchises(cfg, {
      CSK: { isHuman: true },
      RCB: { squad: [toAcq(philSalt, 1200), toAcq(rashid, 1300)] }
    });
    const pool = [jitesh, pooran, buttler, jurel, hope, krunal, ...filler];
    const evD = computeFranchiseWillingness(franchises.RCB, pant, franchises, pool, cfg, 42);
    assert.strictEqual(evD.willingnessLakhs, 0, `Scenario D expected RCB (1 WK + 1 VC) to defer while other AI teams need WK, got ${evD.willingnessLakhs}`);

    // Even when every AI team already has an eligible WK, a team holding both WK+VC gets strictly lower willingness/urgency than a 0-WK/0-VC team
    const allHaveWk = buildFranchises(cfg, {
      CSK: { isHuman: true },
      MI: { squad: [toAcq(philSalt, 1200), toAcq(rashid, 1300)] },
      RCB: { squad: [toAcq(jurel, 800)] },
      KKR: { squad: [toAcq(hope, 700)] },
      DC: { squad: [toAcq(klRahul, 1600)] },
      RR: { squad: [toAcq(makePlayer('Sanju Samson'), 1400)] },
      SRH: { squad: [toAcq(makePlayer('Ishan Kishan'), 1400)] },
      PBKS: { squad: [toAcq(makePlayer('Heinrich Klaasen'), 1400)] },
      GT: { squad: [toAcq(buttler, 1300)] },
      LSG: { squad: [toAcq(pooran, 1000)] }
    });
    const fulfilledEval = computeFranchiseWillingness(allHaveWk.MI, pant, allHaveWk, [jitesh, krunal, ...filler], cfg, 42);
    const unmetVcEval = computeFranchiseWillingness(allHaveWk.RCB, pant, allHaveWk, [jitesh, krunal, ...filler], cfg, 42);
    assert.ok(
      unmetVcEval.willingnessLakhs > fulfilledEval.willingnessLakhs,
      `0-VC RCB (${unmetVcEval.willingnessLakhs}) should out-prioritize fulfilled MI (${fulfilledEval.willingnessLakhs})`
    );
  }

  console.log('Scenario E & Human exemption: dual-role player counts for both categories; human franchise stays unrestricted...');
  {
    const humanSquad = [toAcq(pant, 1300), toAcq(buttler, 1300), toAcq(jitesh, 800)];
    const franchises = buildFranchises(cfg, {
      CSK: { isHuman: true, squad: humanSquad }
    });
    const humanEval = computeFranchiseWillingness(franchises.CSK, pooran, franchises, [jurel, ...filler], cfg, 42);
    assert.ok(humanEval.willingnessLakhs >= 0);
    // AI teams still see 0 AI coverage regardless of human holding 3 WK/VCs
    const aiEval = computeFranchiseWillingness(franchises.MI, pooran, franchises, [jurel, ...filler], cfg, 42);
    assert.ok(aiEval.urgencyScore >= 4, `Human purchases must not suppress AI WK+VC urgency, got ${aiEval.urgencyScore}`);
  }

  console.log('PASS: All Phase 4B WK/VC distribution conflict tests passed!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
