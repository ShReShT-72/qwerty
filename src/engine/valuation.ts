import type {
  AuctionConfig,
  AuctionPlayer,
  FranchiseCode,
  FranchiseState,
  PlayerProfile,
  SeasonEligibility,
  SimulatedMatchConditions,
  VenueProfile
} from '../shared/types.ts';
import { FRANCHISE_BY_CODE } from '../data/franchises.ts';
import { VENUE_BY_ID } from '../data/venues.ts';
import { canFranchiseBid, getMaxAllowedBidForFranchise } from './rules.ts';
import { getSquadCompositionRequirements, getSquadRoleCounts } from './squadOptimizer.ts';

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function deterministicUnitNoise(seed: number, key: string): number {
  let hash = seed >>> 0;
  for (let i = 0; i < key.length; i++) {
    hash = Math.imul(hash ^ key.charCodeAt(i), 2654435761);
  }
  hash = (hash ^ (hash >>> 16)) >>> 0;
  return (hash % 10000) / 10000;
}

function normalizePlayerKey(name: string): string {
  return name.toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ').trim();
}

const SET_3_HIGH_TIER_NAMES = new Set([
  'ashutosh sharma',
  'ayush mhatre',
  'prabhsimran singh',
  'priyansh arya',
  'shashank singh'
]);

const SET_3_LOW_LIMIT_NAMES = new Set([
  'jaydev unadkat',
  'mukesh kumar',
  'nitish rana',
  'rahul tewatia'
]);

const STRATEGIC_CAPTAINCY_PLAYER_NAMES = new Set([
  'axar patel',
  'hardik pandya',
  'ishan kishan',
  'jasprit bumrah',
  'kl rahul',
  'pat cummins',
  'sanju samson',
  'shreyas iyer',
  'shubman gill',
  'suryakumar yadav',
  'tilak varma',
  'rajat patidar'
]);

export function isStrategicCaptaincyCandidateName(name: string): boolean {
  return STRATEGIC_CAPTAINCY_PLAYER_NAMES.has(normalizePlayerKey(name));
}

function getStrategicCaptaincyCount(franchise: FranchiseState): number {
  let count = 0;
  for (const p of franchise.squad) {
    if (isStrategicCaptaincyCandidateName(p.name)) count++;
  }
  return count;
}

type SetValuationPolicy =
  | { mode: 'CUSTOM_RANGE'; minLakhs: number; maxLakhs: number; urgentMaxLakhs: number }
  | { mode: 'SET_RANGE'; minLakhs: number; maxLakhs: number; urgentMaxLakhs: number }
  | {
      mode: 'SET_LIMIT';
      fmvMinLakhs: number;
      fmvMaxLakhs: number;
      maxLakhs: number;
      urgentMaxLakhs: number;
    }
  | {
      mode: 'SET_5_BASE';
      fmvMinLakhs: number;
      fmvMaxLakhs: number;
      maxLakhs: number;
      urgentMaxLakhs: number;
    }
  | {
      mode: 'POST_SET_5';
      maxLakhs: number;
      urgentMaxLakhs: number;
    };

function getSetValuationPolicy(
  player: PlayerProfile,
  eligibility: SeasonEligibility
): SetValuationPolicy | null {
  if (
    player.customFairPriceMinLakhs !== null &&
    player.customFairPriceMinLakhs !== undefined &&
    player.customFairPriceMaxLakhs !== null &&
    player.customFairPriceMaxLakhs !== undefined
  ) {
    return {
      mode: 'CUSTOM_RANGE',
      minLakhs: player.customFairPriceMinLakhs,
      maxLakhs: player.customFairPriceMaxLakhs,
      urgentMaxLakhs: player.customFairPriceMaxLakhs
    };
  }

  const norm = normalizePlayerKey(player.name);
  const set = eligibility.auctionSet;

  if (set === 'Set 1') {
    if (norm === 'rajat patidar') {
      return { mode: 'SET_RANGE', minLakhs: 1200, maxLakhs: 1500, urgentMaxLakhs: 1500 };
    }
    if (norm === 'nitish kumar reddy') {
      return { mode: 'SET_RANGE', minLakhs: 1000, maxLakhs: 1300, urgentMaxLakhs: 1350 };
    }
    if (norm === 'sai sudharsan') {
      return { mode: 'SET_RANGE', minLakhs: 1000, maxLakhs: 1200, urgentMaxLakhs: 1250 };
    }
    if (player.isOverseas) {
      return { mode: 'SET_RANGE', minLakhs: 450, maxLakhs: 700, urgentMaxLakhs: 750 };
    }
    return { mode: 'SET_RANGE', minLakhs: 500, maxLakhs: 800, urgentMaxLakhs: 850 };
  }

  if (set === 'Set 2') {
    if (norm === 'gurnoor brar') {
      return { mode: 'SET_RANGE', minLakhs: 250, maxLakhs: 400, urgentMaxLakhs: 450 };
    }
    if (norm === 'ravi bishnoi' || norm === 'akash deep') {
      return { mode: 'SET_RANGE', minLakhs: 500, maxLakhs: 800, urgentMaxLakhs: 850 };
    }
    if (player.isOverseas) {
      return { mode: 'SET_RANGE', minLakhs: 450, maxLakhs: 700, urgentMaxLakhs: 750 };
    }
    if (norm === 't natarajan' || norm === 'manav suthar') {
      return { mode: 'SET_RANGE', minLakhs: 450, maxLakhs: 700, urgentMaxLakhs: 750 };
    }
    if (norm === 'vaibhav suryavanshi') {
      return { mode: 'SET_RANGE', minLakhs: 1000, maxLakhs: 1500, urgentMaxLakhs: 1550 };
    }
    return { mode: 'SET_RANGE', minLakhs: 1000, maxLakhs: 1300, urgentMaxLakhs: 1350 };
  }

  if (set === 'Set 3') {
    if (SET_3_HIGH_TIER_NAMES.has(norm)) {
      return { mode: 'SET_RANGE', minLakhs: 1000, maxLakhs: 1300, urgentMaxLakhs: 1350 };
    }
    if (norm === 'rasikh salam') {
      return null;
    }
    if (SET_3_LOW_LIMIT_NAMES.has(norm)) {
      return {
        mode: 'SET_LIMIT',
        fmvMinLakhs: 75,
        fmvMaxLakhs: 280,
        maxLakhs: 300,
        urgentMaxLakhs: 350
      };
    }
    return {
      mode: 'SET_LIMIT',
      fmvMinLakhs: 75,
      fmvMaxLakhs: 460,
      maxLakhs: 500,
      urgentMaxLakhs: 550
    };
  }

  if (set === 'Set 4') {
    if (player.isOverseas) {
      return {
        mode: 'SET_LIMIT',
        fmvMinLakhs: 150,
        fmvMaxLakhs: 630,
        maxLakhs: 700,
        urgentMaxLakhs: 750
      };
    }
    return {
      mode: 'SET_LIMIT',
      fmvMinLakhs: 50,
      fmvMaxLakhs: 460,
      maxLakhs: 500,
      urgentMaxLakhs: 550
    };
  }

  if (set === 'Set 5') {
    return {
      mode: 'SET_5_BASE',
      fmvMinLakhs: 30,
      fmvMaxLakhs: 55,
      maxLakhs: 500,
      urgentMaxLakhs: 550
    };
  }

  if (norm === 'venkatesh iyer') {
    return { mode: 'SET_RANGE', minLakhs: 600, maxLakhs: 1000, urgentMaxLakhs: 1050 };
  }

  if (set !== 'Marquee Set 1') {
    return {
      mode: 'POST_SET_5',
      maxLakhs: 500,
      urgentMaxLakhs: 550
    };
  }

  return null;
}

/**
 * Computes a player's dynamic auction salary cap (max AI valuation ceiling)
 * factoring in set policies, Tier-1 status, ICC T20I rankings, and last-year form.
 */
export function computePlayerSalaryCapLakhs(
  player: PlayerProfile,
  eligibility: SeasonEligibility
): number {
  const policy = getSetValuationPolicy(player, eligibility);
  if (policy) {
    return Math.max(eligibility.basePriceLakhs, policy.maxLakhs);
  }

  const rank = player.iccT20Rank;
  const lastYearForm = player.lastYearForm;
  const blendedForm = lastYearForm * 0.6 + player.attributes.recentForm * 0.4;

  const isTier1Eligible =
    player.isPremiumMarqueeTier || (rank !== null && rank <= 3 && lastYearForm >= 93);

  if (isTier1Eligible) {
    let cap = 2200; // Base ₹22.00 Cr for Tier-1
    if (rank !== null) {
      if (rank === 1) cap += 175;
      else if (rank <= 3) cap += 130;
      else if (rank <= 6) cap += 90;
      else if (rank <= 10) cap += 55;
      else if (rank <= 20) cap += 25;
    } else if (player.nationalTeamStatus === 'Full IPL Specialist (T20I Retired)') {
      // Proven T20I-retired IPL legends (Virat, Klaasen, Pooran, Narine) retain elite form credit
      cap += 100;
    }

    // Last-year form adjustment
    cap += (blendedForm - 86) * 20;
    const snapped = Math.round(cap / 25) * 25;
    return clamp(snapped, 2150, 2500);
  }

  // Standard pool: dynamically scaled up to max ₹15.00 Cr based on ICC T20 ranking + last-year form
  let stdCap =
    player.dataOrigin === 'VERIFIED_PROFILE'
      ? 950
      : eligibility.basePriceLakhs >= 200
        ? 950
        : eligibility.basePriceLakhs >= 100
          ? 700
          : eligibility.basePriceLakhs >= 50
            ? 500
            : 350;

  if (rank !== null) {
    if (rank <= 5) stdCap += 300;
    else if (rank <= 10) stdCap += 200;
    else if (rank <= 20) stdCap += 110;
  }

  stdCap += (blendedForm - 75) * 18;
  const minFloor = Math.max(eligibility.basePriceLakhs * 2, 300);
  const snapped = Math.round(stdCap / 25) * 25;
  return clamp(snapped, minFloor, 1500);
}

/**
 * Computes the stretched ceiling permitted only when a franchise urgently needs the player.
 */
export function computePlayerUrgentSalaryCapLakhs(
  player: PlayerProfile,
  eligibility: SeasonEligibility
): number {
  const policy = getSetValuationPolicy(player, eligibility);
  if (policy) {
    return Math.max(eligibility.basePriceLakhs, policy.urgentMaxLakhs);
  }
  return computePlayerSalaryCapLakhs(player, eligibility);
}

export function computeFairMarketValueLakhs(
  player: PlayerProfile,
  eligibility: SeasonEligibility,
  venue?: VenueProfile,
  conditions?: SimulatedMatchConditions
): number {
  const attr = player.attributes;
  const blendedForm = player.lastYearForm * 0.55 + attr.recentForm * 0.45;

  // Role-weighted skill score (0-100)
  let roleSkill = 55;
  switch (player.role) {
    case 'Batter':
      roleSkill =
        attr.powerHitting * 0.3 +
        attr.anchoring * 0.22 +
        attr.finishing * 0.16 +
        attr.consistency * 0.14 +
        blendedForm * 0.18;
      break;
    case 'Wicketkeeper Batter':
      roleSkill =
        attr.powerHitting * 0.26 +
        attr.anchoring * 0.2 +
        attr.finishing * 0.16 +
        attr.fielding * 0.14 +
        attr.consistency * 0.12 +
        blendedForm * 0.12;
      break;
    case 'Batting All-rounder':
      roleSkill =
        attr.powerHitting * 0.26 +
        attr.finishing * 0.2 +
        Math.max(attr.paceBowling, attr.spinBowling) * 0.24 +
        blendedForm * 0.2 +
        attr.fielding * 0.1;
      break;
    case 'Bowling All-rounder':
      roleSkill =
        Math.max(attr.paceBowling, attr.spinBowling) * 0.34 +
        attr.deathBowling * 0.14 +
        attr.powerHitting * 0.2 +
        attr.consistency * 0.14 +
        blendedForm * 0.18;
      break;
    case 'Fast Bowler':
      roleSkill =
        attr.paceBowling * 0.38 +
        attr.deathBowling * 0.26 +
        attr.consistency * 0.16 +
        blendedForm * 0.2;
      break;
    case 'Spin Bowler':
      roleSkill =
        attr.spinBowling * 0.42 +
        attr.deathBowling * 0.14 +
        attr.consistency * 0.2 +
        blendedForm * 0.24;
      break;
  }

  // Verified statistical bonus when career IPL stats exist
  let statBonus = 0;
  if (player.stats.matches !== null && player.stats.matches >= 15) {
    if (player.stats.runs !== null && player.stats.strikeRate !== null) {
      if (player.stats.strikeRate >= 152) statBonus += 5;
      else if (player.stats.strikeRate >= 142) statBonus += 3;
      if ((player.stats.battingAvg ?? 0) >= 32) statBonus += 2.5;
    }
    if (player.stats.wickets !== null && player.stats.economy !== null) {
      if (player.stats.economy <= 7.8) statBonus += 4;
      if (player.stats.wickets >= 75) statBonus += 3;
    }
  }

  // Blended recent + last-year form factor (0.86x up to 1.13x)
  const formFactor = 0.86 + clamp((blendedForm - 60) / 40, 0, 1) * 0.27;

  // ICC T20I Ranking multiplier
  let iccRankingFactor = 1.0;
  if (player.iccT20Rank !== null) {
    if (player.iccT20Rank === 1) iccRankingFactor = 1.12;
    else if (player.iccT20Rank <= 3) iccRankingFactor = 1.09;
    else if (player.iccT20Rank <= 5) iccRankingFactor = 1.06;
    else if (player.iccT20Rank <= 10) iccRankingFactor = 1.03;
    else if (player.iccT20Rank <= 20) iccRankingFactor = 1.01;
  }

  // National team availability factor
  const availabilityFactor = clamp(player.nationalAvailabilityScore, 0.85, 1.12);

  // Scarcity & Indian core premium
  let scarcityFactor = 1.0;
  if (!player.isOverseas && eligibility.cappedStatus === 'Capped') {
    scarcityFactor += 0.12;
  }
  if (player.role === 'Wicketkeeper Batter') scarcityFactor += 0.08;
  if (player.tacticalTags.includes('Death Bowler')) scarcityFactor += 0.1;
  if (player.tacticalTags.includes('Finisher')) scarcityFactor += 0.06;
  if (player.tacticalTags.includes('Captaincy')) scarcityFactor += 0.06;
  if (player.role === 'Batting All-rounder' || player.role === 'Bowling All-rounder') {
    scarcityFactor += 0.07;
  }

  // Age curve adjustment where verified age is available
  let ageFactor = 1.0;
  if (player.age !== null) {
    if (player.age >= 22 && player.age <= 31) ageFactor = 1.05;
    else if (player.age >= 36) ageFactor = 0.9;
  }

  // Venue + simulated conditions modifier
  let venueMultiplier = 1.0;
  if (venue) {
    if (
      (player.role === 'Spin Bowler' ||
        player.tacticalTags.includes('Finger Spin') ||
        player.tacticalTags.includes('Wrist Spin')) &&
      venue.spinAssistance >= 75
    ) {
      venueMultiplier += 0.07;
    }
    if (
      (player.role === 'Fast Bowler' || player.tacticalTags.includes('Express Pace')) &&
      venue.paceAssistance >= 74
    ) {
      venueMultiplier += 0.06;
    }
    if (venue.battingFriendliness >= 85 && player.tacticalTags.includes('Death Bowler')) {
      venueMultiplier += 0.06;
    }
  }
  if (conditions?.enabled) {
    if (conditions.dewFactor === 'Heavy' && player.role === 'Spin Bowler') {
      venueMultiplier -= 0.06;
    }
    if (
      conditions.dewFactor === 'Heavy' &&
      (player.tacticalTags.includes('Finisher') || player.tacticalTags.includes('Opener'))
    ) {
      venueMultiplier += 0.05;
    }
    if (conditions.cloudCoverPct >= 60 && player.tacticalTags.includes('Swing Bowler')) {
      venueMultiplier += 0.06;
    }
  }

  const composite = clamp(roleSkill + statBonus * 0.75 + attr.experience * 0.05, 42, 104);
  const salaryCap = computePlayerSalaryCapLakhs(player, eligibility);
  const policy = getSetValuationPolicy(player, eligibility);

  if (policy?.mode === 'CUSTOM_RANGE') {
    const minL = Math.max(eligibility.basePriceLakhs, policy.minLakhs);
    const maxL = Math.max(minL, policy.maxLakhs);
    const mid = (minL + maxL) / 2;
    const halfSpan = (maxL - minL) / 2;
    const adjusted = mid + (venueMultiplier - 1.0) * halfSpan * 4;
    const snapped = Math.round(adjusted / 5) * 5;
    return clamp(snapped, minL, maxL);
  }

  if (policy?.mode === 'SET_RANGE') {
    const minL = Math.max(eligibility.basePriceLakhs, policy.minLakhs);
    const maxL = Math.max(minL, policy.maxLakhs);
    const perfScore =
      clamp((composite - 64) / 30, 0, 1) * 0.65 +
      clamp((blendedForm - 70) / 26, 0, 1) * 0.2 +
      clamp((scarcityFactor - 1.0) / 0.25, 0, 1) * 0.15;
    const ratio = clamp(perfScore + (venueMultiplier - 1.0) * 1.4, 0.12, 0.96);
    const snapped = Math.round((minL + ratio * (maxL - minL)) / 5) * 5;
    return clamp(snapped, minL, maxL);
  }

  if (policy?.mode === 'SET_5_BASE') {
    const minL = Math.max(eligibility.basePriceLakhs, policy.fmvMinLakhs);
    const maxL = Math.max(minL, policy.fmvMaxLakhs);
    const ratio = clamp((composite - 58) / 28, 0, 1);
    const snapped = Math.round((minL + ratio * (maxL - minL)) / 5) * 5;
    return clamp(snapped, minL, maxL);
  }

  if (policy?.mode === 'POST_SET_5') {
    const minL = eligibility.basePriceLakhs;
    const spread = minL >= 150 ? 60 : minL >= 75 ? 40 : 25;
    const maxL = Math.min(policy.maxLakhs, Math.max(minL, minL + spread));
    const ratio = clamp((composite - 58) / 30, 0, 1);
    const snapped = Math.round((minL + ratio * (maxL - minL)) / 5) * 5;
    return clamp(snapped, minL, maxL);
  }

  const isTier1Eligible =
    player.isPremiumMarqueeTier ||
    (player.iccT20Rank !== null && player.iccT20Rank <= 3 && player.lastYearForm >= 93);

  if (isTier1Eligible) {
    const basePremium = 1460 + Math.max(0, composite - 82) * 24;
    const rawPremium =
      basePremium *
      formFactor *
      iccRankingFactor *
      availabilityFactor *
      (0.96 + (scarcityFactor - 1.0) * 0.28) *
      ageFactor *
      venueMultiplier;
    const snapped = Math.round(rawPremium / 5) * 5;
    const upperBound = Math.min(2250, Math.round(salaryCap * 0.92));
    return clamp(snapped, Math.max(1650, eligibility.basePriceLakhs), upperBound);
  }

  let rawStandardLakhs: number;
  if (player.dataOrigin === 'CATALOG_ENTRY' || player.dataOrigin === 'DEMO_PROSPECT') {
    if (eligibility.basePriceLakhs >= 200) {
      rawStandardLakhs = 340 + Math.max(0, composite - 72) * 26;
    } else if (eligibility.basePriceLakhs >= 100) {
      rawStandardLakhs = 175 + Math.max(0, composite - 68) * 18;
    } else if (eligibility.basePriceLakhs >= 50) {
      rawStandardLakhs = 80 + Math.max(0, composite - 64) * 12;
    } else {
      const formBump = Math.max(0, blendedForm - 75) * 16;
      rawStandardLakhs = eligibility.basePriceLakhs + Math.max(0, composite - 64) * 8 + formBump;
    }
  } else {
    if (composite >= 88) {
      rawStandardLakhs = 800 + (composite - 88) * 26;
    } else if (composite >= 80) {
      rawStandardLakhs = 490 + (composite - 80) * 37;
    } else if (composite >= 72) {
      rawStandardLakhs = 220 + (composite - 72) * 34;
    } else {
      rawStandardLakhs = Math.max(eligibility.basePriceLakhs, 55 + (composite - 58) * 10);
    }
  }

  const finalStandard =
    rawStandardLakhs *
    scarcityFactor *
    ageFactor *
    formFactor *
    iccRankingFactor *
    availabilityFactor *
    venueMultiplier;

  const snappedStandard = Math.round(Math.max(eligibility.basePriceLakhs, finalStandard) / 5) * 5;
  if (policy?.mode === 'SET_LIMIT') {
    const minL = Math.max(eligibility.basePriceLakhs, policy.fmvMinLakhs);
    const maxL = Math.max(minL, policy.fmvMaxLakhs);
    return clamp(snappedStandard, minL, maxL);
  }
  const standardFmvCap = Math.floor(Math.min(1225, salaryCap * 0.88) / 5) * 5;
  return clamp(snappedStandard, eligibility.basePriceLakhs, Math.max(eligibility.basePriceLakhs, standardFmvCap));
}

export interface FranchiseWillingnessResult {
  willingnessLakhs: number;
  fitReasons: string[];
  urgencyScore: number;
}

const MARQUEE_SET_NAME = 'Marquee Set 1';
const MARQUEE_PURSE_CAP_RATIO = 0.66;

export function getFranchiseMarqueeSpendLakhs(franchise: FranchiseState): number {
  return franchise.squad
    .filter((p) => p.auctionSet === MARQUEE_SET_NAME)
    .reduce((sum, p) => sum + p.purchasePriceLakhs, 0);
}

export function getFranchiseMarqueeRemainingCapLakhs(franchise: FranchiseState): number {
  const maxSpendLakhs = Math.floor(franchise.initialPurseLakhs * MARQUEE_PURSE_CAP_RATIO);
  return Math.max(0, maxSpendLakhs - getFranchiseMarqueeSpendLakhs(franchise));
}

export function computeFranchiseWillingness(
  franchise: FranchiseState,
  player: AuctionPlayer,
  allFranchises: Record<FranchiseCode, FranchiseState>,
  remainingPoolPlayers: AuctionPlayer[],
  config: AuctionConfig,
  seed: number
): FranchiseWillingnessResult {
  const marqueeRemainingCapLakhs =
    player.eligibility.auctionSet === MARQUEE_SET_NAME
      ? getFranchiseMarqueeRemainingCapLakhs(franchise)
      : Infinity;

  if (marqueeRemainingCapLakhs < player.eligibility.basePriceLakhs) {
    return {
      willingnessLakhs: 0,
      fitReasons: ['Exceeds current lot budget allocation'],
      urgencyScore: 0
    };
  }

  const info = FRANCHISE_BY_CODE[franchise.code];
  const strategy = info.strategy;
  const fitReasons: string[] = [];

  let multiplier = 1.0;
  let urgencyScore = 0;

  // 1. Squad needs & role gap evaluation
  const analysis = franchise.analysis;
  const quotas = strategy.targetRoleQuotas;
  const counts = getSquadRoleCounts(franchise.squad);
  const reqs = getSquadCompositionRequirements(franchise.code, config);

  // Internal AI strategic leadership target tracking (never exposed in UI strings)
  const isPriorityLeadershipTarget = isStrategicCaptaincyCandidateName(player.name);
  const ownLeadershipPlayers = franchise.squad.filter((p) =>
    isStrategicCaptaincyCandidateName(p.name)
  );
  const ownLeadershipCount = ownLeadershipPlayers.length;
  const applyAiLeadershipStrategy = !franchise.isHuman;

  let aiFranchisesNeedingLeader = 0;
  if (applyAiLeadershipStrategy) {
    for (const f of Object.values(allFranchises)) {
      if (!f.isHuman && f.squad.length < config.maxSquadSize && getStrategicCaptaincyCount(f) === 0) {
        aiFranchisesNeedingLeader++;
      }
    }
  }

  const remainingLeadershipPool = applyAiLeadershipStrategy
    ? remainingPoolPlayers.filter((rp) => isStrategicCaptaincyCandidateName(rp.name))
    : [];
  const remainingLeadersAfterThis = remainingLeadershipPool.length;
  const remainingEligibleMarqueeLeaders =
    applyAiLeadershipStrategy && ownLeadershipCount === 0
      ? remainingLeadershipPool.filter(
          (rp) =>
            rp.eligibility.auctionSet === MARQUEE_SET_NAME &&
            (!rp.isOverseas || analysis.overseasCount < config.maxOverseas)
        )
      : [];

  let effectiveMarqueeCapLakhs = marqueeRemainingCapLakhs;
  if (
    applyAiLeadershipStrategy &&
    ownLeadershipCount === 0 &&
    !isPriorityLeadershipTarget &&
    player.eligibility.auctionSet === MARQUEE_SET_NAME &&
    remainingEligibleMarqueeLeaders.length > 0
  ) {
    const sortedCaps = remainingEligibleMarqueeLeaders
      .map((rp) => rp.salaryCapLakhs)
      .sort((a, b) => b - a);
    const tightMarqueeLeaderSupply =
      remainingEligibleMarqueeLeaders.length <= aiFranchisesNeedingLeader + 1;
    const rawReserve = tightMarqueeLeaderSupply
      ? Math.max(1500, sortedCaps[0] ?? 1700)
      : Math.min(1700, sortedCaps[0] ?? 1700);
    const scaledReserve = Math.min(rawReserve, Math.floor(franchise.initialPurseLakhs * 0.22));
    effectiveMarqueeCapLakhs = Math.max(0, marqueeRemainingCapLakhs - scaledReserve);
    if (effectiveMarqueeCapLakhs < player.eligibility.basePriceLakhs) {
      return {
        willingnessLakhs: 0,
        fitReasons: ['Reserving marquee budget for core squad targets'],
        urgencyScore: 0
      };
    }
  }

  if (
    applyAiLeadershipStrategy &&
    ownLeadershipCount >= 2 &&
    isPriorityLeadershipTarget &&
    aiFranchisesNeedingLeader > 0
  ) {
    return {
      willingnessLakhs: 0,
      fitReasons: ['Prioritizing unfilled squad role balance'],
      urgencyScore: 0
    };
  }

  const wkGap = Math.max(0, reqs.minWicketkeepers - counts.wicketkeepers);
  const batGap = Math.max(0, reqs.minBatters - counts.batters);
  const arGap = Math.max(0, reqs.minAllRounders - counts.allRounders);
  const paceGap = Math.max(0, reqs.minPaceBowlers - counts.purePaceBowlers);
  const spinGap = Math.max(0, reqs.minSpinBowlers - counts.pureSpinBowlers);
  const flexBowlerGap = Math.max(
    0,
    reqs.minSpecialistBowlers - counts.specialistBowlers - paceGap - spinGap
  );
  const bowlerGapTotal = paceGap + spinGap + flexBowlerGap;
  const totalMandatoryGaps = wkGap + batGap + arGap + bowlerGapTotal;

  const slotsLeftToMinBeforeCap = Math.max(0, config.minSquadSize - counts.totalPlayers);
  const isUrgentFillEndgame =
    slotsLeftToMinBeforeCap >= Math.max(1, remainingPoolPlayers.length - 4);

  const targetOverseas = Math.min(config.maxOverseas, config.minSquadSize);
  const osLeft = Math.max(0, targetOverseas - analysis.overseasCount);

  let totalLeagueWkNeed = 0;
  let totalLeagueBatNeed = 0;
  let totalLeagueArNeed = 0;
  let totalLeaguePaceNeed = 0;
  let totalLeagueSpinNeed = 0;
  let totalLeagueBowlerNeed = 0;
  let totalLeagueOsNeed = 0;
  for (const f of Object.values(allFranchises)) {
    if (f.squad.length >= config.maxSquadSize) continue;
    const fReqs = getSquadCompositionRequirements(f.code, config);
    const fCounts = getSquadRoleCounts(f.squad);
    totalLeagueWkNeed += Math.max(0, fReqs.minWicketkeepers - fCounts.wicketkeepers);
    totalLeagueBatNeed += Math.max(0, fReqs.minBatters - fCounts.batters);
    totalLeagueArNeed += Math.max(0, fReqs.minAllRounders - fCounts.allRounders);
    const fPace = Math.max(0, fReqs.minPaceBowlers - fCounts.purePaceBowlers);
    const fSpin = Math.max(0, fReqs.minSpinBowlers - fCounts.pureSpinBowlers);
    const fFlex = Math.max(
      0,
      fReqs.minSpecialistBowlers - fCounts.specialistBowlers - fPace - fSpin
    );
    totalLeaguePaceNeed += fPace;
    totalLeagueSpinNeed += fSpin;
    totalLeagueBowlerNeed += fPace + fSpin + fFlex;
    totalLeagueOsNeed += Math.max(0, targetOverseas - f.analysis.overseasCount);
  }

  let remainingWKs = 0;
  let remainingBatters = 0;
  let remainingARs = 0;
  let remainingPace = 0;
  let remainingSpin = 0;
  let remainingOS = 0;
  let remainingSub50OS = 0;
  let remainingSub75OS = 0;
  let remainingSub100OS = 0;
  let remainingSub150OS = 0;
  let remainingSameRoleOS = 0;
  for (const rp of remainingPoolPlayers) {
    if (rp.role === 'Wicketkeeper Batter') remainingWKs++;
    else if (rp.role === 'Batter') remainingBatters++;
    else if (rp.role === 'Batting All-rounder' || rp.role === 'Bowling All-rounder') remainingARs++;
    else if (rp.role === 'Fast Bowler') remainingPace++;
    else if (rp.role === 'Spin Bowler') remainingSpin++;
    if (rp.isOverseas) {
      remainingOS++;
      if (rp.eligibility.basePriceLakhs <= 50) remainingSub50OS++;
      if (rp.eligibility.basePriceLakhs <= 75) remainingSub75OS++;
      if (rp.eligibility.basePriceLakhs <= 100) remainingSub100OS++;
      if (rp.eligibility.basePriceLakhs <= 150) remainingSub150OS++;
      if (rp.role === player.role) remainingSameRoleOS++;
    }
  }
  const remainingBowlers = remainingPace + remainingSpin;

  const fillsMandatoryGap =
    (player.role === 'Wicketkeeper Batter' && wkGap > 0) ||
    (player.role === 'Batter' && batGap > 0) ||
    ((player.role === 'Batting All-rounder' || player.role === 'Bowling All-rounder') &&
      arGap > 0) ||
    (player.role === 'Fast Bowler' && (paceGap > 0 || flexBowlerGap > 0)) ||
    (player.role === 'Spin Bowler' && (spinGap > 0 || flexBowlerGap > 0));

  // Reserve remaining min-squad slots strictly for unfilled mandatory roles
  if (
    !fillsMandatoryGap &&
    (slotsLeftToMinBeforeCap > 0
      ? slotsLeftToMinBeforeCap - 1 < totalMandatoryGaps
      : totalMandatoryGaps > 0)
  ) {
    return {
      willingnessLakhs: 0,
      fitReasons: ['Reserving remaining squad slots for required role balance'],
      urgencyScore: 0
    };
  }

  // Reserve open squad seats for remaining overseas slots up to config.maxOverseas when supply exists
  const reservableOsSlots = Math.min(osLeft, remainingOS);
  const slotsLeftInMaxAfterThis = Math.max(0, config.maxSquadSize - (counts.totalPlayers + 1));
  if (
    !player.isOverseas &&
    reservableOsSlots > 0 &&
    slotsLeftInMaxAfterThis < reservableOsSlots &&
    !(totalMandatoryGaps === 0 && slotsLeftToMinBeforeCap >= Math.max(1, remainingPoolPlayers.length - 1)) &&
    (!fillsMandatoryGap || remainingSameRoleOS > 0)
  ) {
    return {
      willingnessLakhs: 0,
      fitReasons: ['Reserving remaining squad slots for overseas slots'],
      urgencyScore: 0
    };
  }

  // Protect scarce roles so satisfied teams don't starve other franchises of minimum role quotas
  const trueEndgameNoOtherChoice =
    totalMandatoryGaps === 0 &&
    slotsLeftToMinBeforeCap >= Math.max(1, remainingPoolPlayers.length - 1);

  if (!trueEndgameNoOtherChoice) {
    if (
      player.role === 'Wicketkeeper Batter' &&
      counts.wicketkeepers >= reqs.minWicketkeepers &&
      totalLeagueWkNeed > 0 &&
      remainingWKs <= totalLeagueWkNeed + 4
    ) {
      return {
        willingnessLakhs: 0,
        fitReasons: ['Preserving wicketkeepers for league balance'],
        urgencyScore: 0
      };
    }
    if (
      player.role === 'Batter' &&
      counts.batters >= reqs.minBatters &&
      totalLeagueBatNeed > 0 &&
      remainingBatters <=
        totalLeagueBatNeed + (counts.batters >= reqs.targetBatters ? 12 : 4)
    ) {
      return {
        willingnessLakhs: 0,
        fitReasons: ['Preserving batters for league balance'],
        urgencyScore: 0
      };
    }
    if (
      (player.role === 'Batting All-rounder' || player.role === 'Bowling All-rounder') &&
      counts.allRounders >= reqs.minAllRounders &&
      totalLeagueArNeed > 0 &&
      remainingARs <=
        totalLeagueArNeed + (counts.allRounders >= reqs.targetAllRounders ? 12 : 4)
    ) {
      return {
        willingnessLakhs: 0,
        fitReasons: ['Preserving all-rounders for league balance'],
        urgencyScore: 0
      };
    }
    if (
      player.role === 'Fast Bowler' &&
      counts.purePaceBowlers >= reqs.minPaceBowlers &&
      counts.specialistBowlers >= reqs.minSpecialistBowlers &&
      (totalLeaguePaceNeed > 0 || totalLeagueBowlerNeed > 0) &&
      remainingPace <=
        totalLeaguePaceNeed + (counts.purePaceBowlers >= reqs.targetPaceBowlers ? 10 : 4)
    ) {
      return {
        willingnessLakhs: 0,
        fitReasons: ['Preserving pace bowlers for league balance'],
        urgencyScore: 0
      };
    }
    if (
      player.role === 'Spin Bowler' &&
      counts.pureSpinBowlers >= reqs.minSpinBowlers &&
      counts.specialistBowlers >= reqs.minSpecialistBowlers &&
      (totalLeagueSpinNeed > 0 || totalLeagueBowlerNeed > 0) &&
      remainingSpin <=
        totalLeagueSpinNeed + (counts.pureSpinBowlers >= reqs.targetSpinBowlers ? 8 : 3)
    ) {
      return {
        willingnessLakhs: 0,
        fitReasons: ['Preserving spin bowlers for league balance'],
        urgencyScore: 0
      };
    }
  }

  // Enforce role ceilings during auction so teams preserve proper mix of batters, all-rounders, and bowlers
  const bypassCeilingForOs =
    player.isOverseas &&
    osLeft > 0 &&
    totalMandatoryGaps === 0 &&
    counts.totalPlayers >= Math.max(14, config.minSquadSize - 10) &&
    (slotsLeftToMinBeforeCap <= osLeft + 2 || remainingOS <= totalLeagueOsNeed + 14);

  if ((!isUrgentFillEndgame || totalMandatoryGaps > 0) && !bypassCeilingForOs) {
    if (player.role === 'Batter' && counts.batters >= reqs.maxPreferredBatters) {
      return {
        willingnessLakhs: 0,
        fitReasons: ['Specialist batting quota filled'],
        urgencyScore: 0
      };
    }
    if (
      (player.role === 'Batting All-rounder' || player.role === 'Bowling All-rounder') &&
      counts.allRounders >= reqs.maxPreferredAllRounders
    ) {
      return {
        willingnessLakhs: 0,
        fitReasons: ['All-rounder quota filled'],
        urgencyScore: 0
      };
    }
    if (
      player.role === 'Fast Bowler' &&
      counts.purePaceBowlers >= reqs.maxPreferredPaceBowlers &&
      counts.specialistBowlers >= reqs.minSpecialistBowlers
    ) {
      return {
        willingnessLakhs: 0,
        fitReasons: ['Pace bowling quota filled'],
        urgencyScore: 0
      };
    }
    if (
      player.role === 'Spin Bowler' &&
      counts.pureSpinBowlers >= reqs.maxPreferredSpinBowlers &&
      counts.specialistBowlers >= reqs.minSpecialistBowlers
    ) {
      return {
        willingnessLakhs: 0,
        fitReasons: ['Spin bowling quota filled'],
        urgencyScore: 0
      };
    }
    if (
      (player.role === 'Fast Bowler' || player.role === 'Spin Bowler') &&
      counts.specialistBowlers >= reqs.maxPreferredSpecialistBowlers
    ) {
      return {
        willingnessLakhs: 0,
        fitReasons: ['Specialist bowling quota filled'],
        urgencyScore: 0
      };
    }
  }

  if (player.role === 'Wicketkeeper Batter') {
    if (counts.wicketkeepers === 0) {
      multiplier += 0.3;
      urgencyScore += 3;
      fitReasons.push('Needs primary wicketkeeper');
    } else if (counts.wicketkeepers === 1) {
      multiplier += 0.22;
      urgencyScore += 2;
      fitReasons.push('Building 3-wicketkeeper squad depth');
    } else if (counts.wicketkeepers < reqs.minWicketkeepers) {
      multiplier += 0.2;
      urgencyScore += 2;
      fitReasons.push('Completing 3-wicketkeeper requirement');
    }
    if (wkGap > 0 && remainingWKs <= totalLeagueWkNeed + 6) {
      multiplier += 0.16;
      urgencyScore += 2;
    } else if (counts.wicketkeepers >= reqs.minWicketkeepers) {
      // Teams already holding 3+ WKs evaluate additional WKs normally as batting/role depth without hard cap
      multiplier -= counts.wicketkeepers === reqs.minWicketkeepers ? 0.06 : 0.2;
    }
  }

  if (player.role === 'Batter') {
    if (counts.batters < reqs.minBatters) {
      multiplier += 0.2;
      urgencyScore += counts.batters < 3 ? 2 : 1;
      fitReasons.push('Strengthening specialist batting core');
    } else if (counts.batters >= reqs.targetBatters + 1) {
      multiplier -= 0.22;
    }
  }

  if (player.tacticalTags.includes('Opener')) {
    if (analysis.openers < 2) {
      multiplier += 0.18;
      urgencyScore += 2;
      fitReasons.push('Targeting top-order opener');
    } else if (analysis.openers >= quotas.openers) {
      multiplier -= 0.22;
    }
  }

  if (player.tacticalTags.includes('Finisher')) {
    if (analysis.finishers < 2) {
      multiplier += 0.18;
      urgencyScore += 2;
      fitReasons.push('Filling death-overs finisher slot');
    } else if (analysis.finishers >= quotas.finishers) {
      multiplier -= 0.16;
    }
  }

  if (player.tacticalTags.includes('Death Bowler')) {
    if (analysis.deathBowlers < 2) {
      multiplier += 0.22;
      urgencyScore += 2;
      fitReasons.push('Addressing death-overs bowling gap');
    }
  }

  if (player.role === 'Fast Bowler') {
    if (
      counts.purePaceBowlers < reqs.minPaceBowlers ||
      counts.specialistBowlers < reqs.minSpecialistBowlers
    ) {
      multiplier += 0.18;
      urgencyScore += counts.purePaceBowlers < 3 ? 2 : 1;
      if (counts.purePaceBowlers < reqs.minPaceBowlers) {
        fitReasons.push('Building pace bowling core');
      }
    } else if (counts.purePaceBowlers >= quotas.paceBowlers) {
      multiplier -= 0.25;
    }
  }

  if (player.role === 'Spin Bowler') {
    if (
      counts.pureSpinBowlers < reqs.minSpinBowlers ||
      counts.specialistBowlers < reqs.minSpecialistBowlers
    ) {
      multiplier += 0.18;
      urgencyScore += counts.pureSpinBowlers < 2 ? 2 : 1;
      if (counts.pureSpinBowlers < reqs.minSpinBowlers) {
        fitReasons.push('Addressing spin bowling depth');
      }
    } else if (counts.pureSpinBowlers >= quotas.spinBowlers) {
      multiplier -= 0.28;
    }
  }

  if (player.role === 'Batting All-rounder' || player.role === 'Bowling All-rounder') {
    if (counts.allRounders < reqs.minAllRounders) {
      multiplier += 0.18 * strategy.allRounderPriority;
      urgencyScore += counts.allRounders < 3 ? 2 : 1;
      fitReasons.push('Building multi-role all-rounder balance');
      if (
        (player.role === 'Batting All-rounder' && counts.battingAllRounders === 0) ||
        (player.role === 'Bowling All-rounder' && counts.bowlingAllRounders < 2)
      ) {
        multiplier += 0.08;
      }
    } else if (counts.allRounders < reqs.targetAllRounders) {
      multiplier += 0.08 * strategy.allRounderPriority;
    } else {
      multiplier -= 0.2;
    }
  }

  // 2. Franchise philosophy alignment
  if (
    player.role === 'Spin Bowler' ||
    player.tacticalTags.includes('Mystery Spin') ||
    player.tacticalTags.includes('Wrist Spin')
  ) {
    multiplier *= 0.88 + strategy.spinPriority * 0.12;
  }
  if (player.role === 'Fast Bowler' || player.tacticalTags.includes('Express Pace')) {
    multiplier *= 0.88 + strategy.pacePriority * 0.12;
  }
  if (player.attributes.powerHitting >= 88) {
    multiplier *= 0.9 + strategy.powerHittingPriority * 0.1;
    if (strategy.powerHittingPriority >= 1.25) {
      fitReasons.push('Matches aggressive boundary-hitting profile');
    }
  }
  if (!player.isOverseas) {
    multiplier *= 0.92 + strategy.indianCorePriority * 0.08;
  }

  // Experience vs youth alignment
  if (player.age !== null) {
    if (strategy.experienceBias > 0.3 && player.age >= 29) {
      multiplier += 0.08;
      fitReasons.push('Fits veteran core preference');
    } else if (strategy.experienceBias < -0.3 && player.age <= 26) {
      multiplier += 0.1;
      fitReasons.push('Matches young talent scouting profile');
    }
  }

  // ICC T20 Ranking + Last-Year / Recent Form check
  if (player.iccT20Rank !== null && player.iccT20Rank <= 5) {
    multiplier += 0.07;
    fitReasons.push(`ICC Top-5 T20I ${player.iccT20Category ?? ''} (#${player.iccT20Rank})`.trim());
  }
  const blendedForm = player.lastYearForm * 0.55 + player.attributes.recentForm * 0.45;
  if (blendedForm >= 90) {
    multiplier += 0.06;
    fitReasons.push('Elite recent & last-year T20 form');
  } else if (blendedForm <= 74) {
    multiplier -= 0.06;
  }

  if (
    player.nationalTeamStatus === 'Active National Regular' ||
    player.nationalTeamStatus === 'Full IPL Specialist (T20I Retired)'
  ) {
    multiplier *= 1.03;
    fitReasons.push('Reliable national / full-season availability');
  } else if (player.nationalTeamStatus === 'Partial Availability Risk') {
    multiplier *= 0.88;
    fitReasons.push('Discounted for partial availability risk');
  }

  // 3. Home venue & active match conditions alignment
  if (config.venueImpactEnabled) {
    const homeVenue = VENUE_BY_ID[info.homeVenueId];
    const activeVenue = VENUE_BY_ID[config.activeVenueId];
    const refVenue = activeVenue ?? homeVenue;
    if (refVenue) {
      if (
        refVenue.spinAssistance >= 75 &&
        (player.role === 'Spin Bowler' ||
          player.tacticalTags.includes('Finger Spin') ||
          player.tacticalTags.includes('Wrist Spin'))
      ) {
        multiplier += 0.09;
        fitReasons.push(`Suits spin-friendly ${refVenue.city} conditions`);
      }
      if (refVenue.battingFriendliness >= 85 && player.tacticalTags.includes('Death Bowler')) {
        multiplier += 0.08;
        fitReasons.push(`High-value death option for ${refVenue.city}`);
      }
    }
  }

  // 4. Scarcity check in remaining pool
  const remainingSameRole = remainingPoolPlayers.filter((p) => p.role === player.role).length;
  if (remainingSameRole <= 4 && urgencyScore >= 2) {
    multiplier += 0.12;
    fitReasons.push(`Low remaining ${player.role.toLowerCase()} supply`);
  }

  // 5. Overseas slot headroom & target check
  if (player.isOverseas) {
    if (analysis.overseasCount >= config.maxOverseas) {
      return { willingnessLakhs: 0, fitReasons: ['Overseas quota full'], urgencyScore: 0 };
    }
    if (osLeft > 0) {
      const tightOsSupply = remainingOS + 1 <= totalLeagueOsNeed + 18;
      const highOsNeedRatio = osLeft >= Math.max(2, Math.ceil(slotsLeftToMinBeforeCap * 0.45));
      if (tightOsSupply || highOsNeedRatio) {
        multiplier += osLeft >= 3 ? 0.16 : 0.12;
        urgencyScore += 2;
        fitReasons.push('Targeting overseas squad depth');
      } else {
        multiplier += 0.06;
      }
    }
  }

  // 6. Purse elasticity & dynamic pacing
  const slotsLeftToMin = Math.max(1, config.minSquadSize - analysis.totalPlayers);
  const avgPursePerMinSlot = franchise.purseRemainingLakhs / slotsLeftToMin;
  const leagueAvgPurse =
    Object.values(allFranchises).reduce((s, f) => s + f.purseRemainingLakhs, 0) / 10;

  const purseStrength = clamp(franchise.purseRemainingLakhs / Math.max(1, leagueAvgPurse), 0.55, 1.45);
  multiplier *= 0.82 + purseStrength * 0.2;

  const captainCount = franchise.squad.filter((p) => p.tacticalTags.includes('Captaincy')).length;
  if (player.tacticalTags.includes('Captaincy') && !(applyAiLeadershipStrategy && isPriorityLeadershipTarget && ownLeadershipCount >= 1)) {
    if (captainCount === 0) {
      multiplier += 0.14;
      urgencyScore += 1;
      fitReasons.push('Adds captaincy & leadership option');
    } else if (captainCount >= 2) {
      multiplier -= 0.14;
    }
  }

  // Strategic leadership distribution & post-acquisition complementary team-building (AI only)
  const leadershipSupplySurplus = remainingLeadersAfterThis - aiFranchisesNeedingLeader;
  const tightLeadershipSupply =
    applyAiLeadershipStrategy &&
    isPriorityLeadershipTarget &&
    ownLeadershipCount === 0 &&
    leadershipSupplySurplus <= 2;

  let highestNeedingAiCeilingLakhs = 0;
  if (applyAiLeadershipStrategy && isPriorityLeadershipTarget) {
    if (ownLeadershipCount === 0) {
      multiplier += tightLeadershipSupply ? 0.36 : 0.24;
      urgencyScore += tightLeadershipSupply ? 3 : 2;
      // Preserve franchise differentiation when supply is still comfortable
      if (!tightLeadershipSupply) {
        if (player.role === 'Wicketkeeper Batter' && counts.wicketkeepers >= 2) {
          multiplier -= 0.14;
        }
        if (player.tacticalTags.includes('Opener') && analysis.openers >= quotas.openers) {
          multiplier -= 0.1;
        }
        if (player.role === 'Batter' && counts.batters >= 3) {
          multiplier -= 0.12;
        }
      }
    } else {
      // Compute highest feasible ceiling among OTHER AI franchises still lacking a priority leader
      if (aiFranchisesNeedingLeader > 0) {
        for (const other of Object.values(allFranchises)) {
          if (
            other.isHuman ||
            other.code === franchise.code ||
            other.withdrawnCurrentLot ||
            getStrategicCaptaincyCount(other) > 0
          ) {
            continue;
          }
          if (
            !canFranchiseBid(other, player.eligibility.basePriceLakhs, player, config, null).allowed
          ) {
            continue;
          }
          const oReqs = getSquadCompositionRequirements(other.code, config);
          const oCounts = getSquadRoleCounts(other.squad);
          if (
            (player.role === 'Batter' && oCounts.batters >= oReqs.maxPreferredBatters) ||
            ((player.role === 'Batting All-rounder' || player.role === 'Bowling All-rounder') &&
              oCounts.allRounders >= oReqs.maxPreferredAllRounders) ||
            (player.role === 'Fast Bowler' &&
              oCounts.purePaceBowlers >= oReqs.maxPreferredPaceBowlers &&
              oCounts.specialistBowlers >= oReqs.minSpecialistBowlers) ||
            (player.role === 'Spin Bowler' &&
              oCounts.pureSpinBowlers >= oReqs.maxPreferredSpinBowlers &&
              oCounts.specialistBowlers >= oReqs.minSpecialistBowlers)
          ) {
            continue;
          }
          const oMaxSafe = getMaxAllowedBidForFranchise(other, config);
          const oMarquee =
            player.eligibility.auctionSet === MARQUEE_SET_NAME
              ? getFranchiseMarqueeRemainingCapLakhs(other)
              : Infinity;
          const oSlotsLeft = Math.max(1, config.minSquadSize - other.squad.length);
          const oShare =
            oSlotsLeft > 5
              ? Math.max(player.eligibility.basePriceLakhs, oMaxSafe * 0.72)
              : oMaxSafe;
          const oCeil = Math.min(
            oMaxSafe,
            oMarquee,
            oShare,
            player.urgentSalaryCapLakhs ?? player.salaryCapLakhs
          );
          if (oCeil > highestNeedingAiCeilingLakhs) {
            highestNeedingAiCeilingLakhs = oCeil;
          }
        }
      } else {
        // Every AI team has at least one option; discount secondary acquisition if squad still has notable role gaps
        if (totalMandatoryGaps >= 7) {
          multiplier *= normalizePlayerKey(player.name) === 'rajat patidar' ? 0.96 : 0.82;
        }
        if (ownLeadershipCount >= 2) {
          multiplier *= 0.74;
        }
      }
    }
  } else if (applyAiLeadershipStrategy && ownLeadershipCount >= 1) {
    // Complementary team-building around acquired primary leadership player
    const primaryLeader = ownLeadershipPlayers[0];
    const leaderIsOpener = primaryLeader.tacticalTags.includes('Opener');
    const leaderIsMiddleBat = primaryLeader.role === 'Batter' && !leaderIsOpener;
    const leaderIsPaceAllRounder =
      primaryLeader.role === 'Batting All-rounder' ||
      (primaryLeader.role === 'Bowling All-rounder' &&
        !primaryLeader.tacticalTags.includes('Finger Spin') &&
        !primaryLeader.tacticalTags.includes('Wrist Spin'));
    const leaderIsSpinAllRounder =
      primaryLeader.role === 'Bowling All-rounder' &&
      (primaryLeader.tacticalTags.includes('Finger Spin') ||
        primaryLeader.tacticalTags.includes('Wrist Spin'));
    const leaderIsFastBowler = primaryLeader.role === 'Fast Bowler';

    if (leaderIsOpener) {
      if (
        (player.tacticalTags.includes('Middle Order') || player.tacticalTags.includes('Finisher')) &&
        (analysis.middleOrder < quotas.middleOrder || analysis.finishers < quotas.finishers)
      ) {
        multiplier += 0.08;
      }
      if (player.tacticalTags.includes('Opener') && analysis.openers >= 2) {
        multiplier -= 0.08;
      }
      if (
        (player.tacticalTags.includes('Death Bowler') || player.role === 'Spin Bowler') &&
        counts.specialistBowlers < reqs.minSpecialistBowlers
      ) {
        multiplier += 0.06;
      }
    } else if (leaderIsMiddleBat) {
      if (player.tacticalTags.includes('Opener') && analysis.openers < quotas.openers) {
        multiplier += 0.09;
      }
      if (player.role === 'Wicketkeeper Batter' && counts.wicketkeepers === 0) {
        multiplier += 0.08;
      }
      if (
        (player.role === 'Fast Bowler' || player.role === 'Spin Bowler') &&
        counts.specialistBowlers < reqs.minSpecialistBowlers
      ) {
        multiplier += 0.06;
      }
    } else if (leaderIsPaceAllRounder) {
      if (
        (player.tacticalTags.includes('Opener') && analysis.openers < 2) ||
        (player.role === 'Spin Bowler' && counts.pureSpinBowlers < reqs.minSpinBowlers) ||
        (player.tacticalTags.includes('Death Bowler') && analysis.deathBowlers < 2)
      ) {
        multiplier += 0.07;
      }
    } else if (leaderIsSpinAllRounder) {
      if (
        ((player.role === 'Batter' || player.role === 'Wicketkeeper Batter') &&
          counts.batters < reqs.minBatters) ||
        (player.role === 'Fast Bowler' && counts.purePaceBowlers < reqs.minPaceBowlers)
      ) {
        multiplier += 0.07;
      }
    } else if (leaderIsFastBowler) {
      if (
        ((player.role === 'Batter' || player.role === 'Wicketkeeper Batter') &&
          (counts.batters < reqs.minBatters || counts.wicketkeepers < 2)) ||
        (player.role === 'Spin Bowler' && counts.pureSpinBowlers < reqs.minSpinBowlers) ||
        (player.role === 'Batting All-rounder' && counts.battingAllRounders < 2)
      ) {
        multiplier += 0.08;
      }
      if (
        primaryLeader.isOverseas &&
        player.isOverseas &&
        player.role === 'Fast Bowler' &&
        counts.purePaceBowlers >= 2 &&
        analysis.overseasCount >= 3
      ) {
        multiplier -= 0.08;
      }
    }
  }

  const highMarqueeCount = franchise.squad.filter((p) => p.purchasePriceLakhs >= 1800).length;
  if (player.isPremiumMarqueeTier) {
    multiplier *= 0.92 + strategy.starChasing * 0.16;
    if (highMarqueeCount >= 2) {
      multiplier *= 0.72;
    } else if (highMarqueeCount === 1) {
      multiplier *= 0.97;
    } else if (franchise.purseRemainingLakhs >= config.startingPurseLakhs * 0.75) {
      multiplier *= 1.1;
      fitReasons.push('Seeking headline Tier-1 franchise icon');
    }
  } else if (player.fairMarketValueLakhs >= 750) {
    multiplier *= 0.85 + strategy.starChasing * 0.14;
  }

  // Late-auction urgent fill floor
  if (slotsLeftToMin >= remainingPoolPlayers.length - 4 && player.eligibility.basePriceLakhs <= avgPursePerMinSlot) {
    multiplier = Math.max(multiplier, 1.15);
    fitReasons.push('Urgent squad minimum completion');
  }

  // Deterministic per-(seed, franchise, player) valuation variance (+/- 9%)
  const unit = deterministicUnitNoise(seed, `${franchise.code}:${player.id}`);
  const variance = 0.91 + unit * 0.18;

  const roleTightAgainstLeagueNeed =
    (player.role === 'Batter' && batGap > 0 && remainingBatters <= totalLeagueBatNeed + 8) ||
    ((player.role === 'Batting All-rounder' || player.role === 'Bowling All-rounder') &&
      arGap > 0 &&
      remainingARs <= totalLeagueArNeed + 8) ||
    (player.role === 'Fast Bowler' &&
      (paceGap > 0 || flexBowlerGap > 0) &&
      (remainingPace <= totalLeaguePaceNeed + 8 || remainingBowlers <= totalLeagueBowlerNeed + 8)) ||
    (player.role === 'Spin Bowler' &&
      (spinGap > 0 || flexBowlerGap > 0) &&
      (remainingSpin <= totalLeagueSpinNeed + 6 || remainingBowlers <= totalLeagueBowlerNeed + 8));

  // Determine whether this franchise genuinely *really* needs this player right now
  const reallyNeedsPlayer =
    (applyAiLeadershipStrategy &&
      isPriorityLeadershipTarget &&
      ownLeadershipCount === 0 &&
      (tightLeadershipSupply ||
        player.eligibility.auctionSet === 'Set 1' ||
        multiplier >= 1.24)) ||
    urgencyScore >= 4 ||
    (urgencyScore >= 3 && multiplier >= 1.28) ||
    (urgencyScore >= 2 && remainingSameRole <= 6) ||
    (wkGap > 0 &&
      player.role === 'Wicketkeeper Batter' &&
      (counts.wicketkeepers === 0 ||
        remainingWKs <= totalLeagueWkNeed + 8 ||
        slotsLeftToMin <= 12 ||
        remainingSameRole <= 6)) ||
    roleTightAgainstLeagueNeed ||
    (fillsMandatoryGap && (slotsLeftToMin <= totalMandatoryGaps + 5 || remainingSameRole <= 6)) ||
    slotsLeftToMin >= remainingPoolPlayers.length - 5;

  let rawWillingness =
    player.fairMarketValueLakhs * multiplier * variance * (0.94 + strategy.aggression * 0.06);

  // Hard reserve cap so no team fails minimum squad size, plus overseas budget reserve when OS slots remain
  const slotsNeededAfterThis = Math.max(0, config.minSquadSize - (analysis.totalPlayers + 1));
  const hardMinReserve = slotsNeededAfterThis * 30;
  const futureOsNeeded = player.isOverseas ? Math.max(0, osLeft - 1) : osLeft;
  const futureOsCapacityInMax = Math.max(0, config.maxSquadSize - (analysis.totalPlayers + 1));
  const futureOsSlotsToReserve = Math.min(futureOsNeeded, futureOsCapacityInMax, remainingOS);

  let osFloorPerSlot = 30;
  if (futureOsSlotsToReserve > 0) {
    if (totalLeagueOsNeed > remainingSub150OS && config.startingPurseLakhs >= 8000) {
      osFloorPerSlot = remainingSub150OS <= Math.floor(totalLeagueOsNeed * 0.55) ? 185 : 165;
    } else if (totalLeagueOsNeed > remainingSub100OS && config.startingPurseLakhs >= 8000) {
      osFloorPerSlot = 135;
    } else if (totalLeagueOsNeed > remainingSub75OS && config.startingPurseLakhs >= 7000) {
      osFloorPerSlot = 120;
    } else if (totalLeagueOsNeed > remainingSub50OS) {
      osFloorPerSlot = config.startingPurseLakhs >= 8000 ? 115 : 85;
    } else {
      osFloorPerSlot = 55;
    }
    if (config.startingPurseLakhs < 8000) {
      osFloorPerSlot = Math.min(osFloorPerSlot, 80);
    }
  }

  // Slots beyond minSquadSize (e.g., 25th slot reserved for final OS) need full osFloorPerSlot since hardMinReserve doesn't count them
  const osSlotsCoveredByHardMin = Math.min(futureOsSlotsToReserve, slotsNeededAfterThis);
  const osSlotsBeyondMin = Math.max(0, futureOsSlotsToReserve - osSlotsCoveredByHardMin);
  const desiredExtraOsReserve =
    osSlotsCoveredByHardMin * Math.max(0, osFloorPerSlot - 30) + osSlotsBeyondMin * osFloorPerSlot;

  const hardSafePurse = Math.max(0, franchise.purseRemainingLakhs - hardMinReserve);
  const effectiveExtraOsReserve = isUrgentFillEndgame
    ? 0
    : player.isOverseas && hardSafePurse >= player.eligibility.basePriceLakhs
      ? Math.min(
          desiredExtraOsReserve,
          Math.max(0, hardSafePurse - player.eligibility.basePriceLakhs)
        )
      : desiredExtraOsReserve;
  const rawSafePurseAfterOs = Math.max(0, hardSafePurse - effectiveExtraOsReserve);
  const allowReservePriceIndianRoleFill =
    !player.isOverseas &&
    player.eligibility.basePriceLakhs <= 30 &&
    hardSafePurse >= 30 &&
    slotsLeftInMaxAfterThis >= reservableOsSlots &&
    (fillsMandatoryGap || analysis.totalPlayers + reservableOsSlots < config.minSquadSize);
  const maxSafePurse = allowReservePriceIndianRoleFill
    ? Math.max(30, rawSafePurseAfterOs)
    : rawSafePurseAfterOs;

  const normalCeilingLakhs = player.salaryCapLakhs;
  const urgentCeilingLakhs = player.urgentSalaryCapLakhs ?? player.salaryCapLakhs;
  let tierCeilingLakhs = reallyNeedsPlayer ? urgentCeilingLakhs : normalCeilingLakhs;

  if (
    applyAiLeadershipStrategy &&
    isPriorityLeadershipTarget &&
    ownLeadershipCount === 0 &&
    !tightLeadershipSupply &&
    ((player.role === 'Wicketkeeper Batter' && counts.wicketkeepers >= 2) ||
      (player.tacticalTags.includes('Opener') && analysis.openers >= quotas.openers) ||
      (player.role === 'Batter' && counts.batters >= 3))
  ) {
    tierCeilingLakhs = Math.min(tierCeilingLakhs, Math.round((normalCeilingLakhs * 0.88) / 5) * 5);
  }

  if (
    applyAiLeadershipStrategy &&
    isPriorityLeadershipTarget &&
    ownLeadershipCount >= 1
  ) {
    if (aiFranchisesNeedingLeader > 0 && highestNeedingAiCeilingLakhs >= player.eligibility.basePriceLakhs) {
      const isPatidar = normalizePlayerKey(player.name) === 'rajat patidar';
      const ratio =
        isPatidar
          ? 0.85
          : leadershipSupplySurplus <= 0
            ? 0.78
            : leadershipSupplySurplus === 1
              ? 0.82
              : 0.86;
      const safeBelowNeeding = Math.max(
        0,
        Math.round((highestNeedingAiCeilingLakhs * 0.88) / 5) * 5 - 50
      );
      const cappedForDistribution = Math.min(
        Math.round((normalCeilingLakhs * ratio) / 5) * 5,
        safeBelowNeeding
      );
      tierCeilingLakhs = Math.min(tierCeilingLakhs, cappedForDistribution);
    } else if (aiFranchisesNeedingLeader === 0 && totalMandatoryGaps >= 7) {
      const secRatio = normalizePlayerKey(player.name) === 'rajat patidar' ? 0.96 : 0.88;
      tierCeilingLakhs = Math.min(tierCeilingLakhs, Math.round((normalCeilingLakhs * secRatio) / 5) * 5);
    }
  }

  const hasElevatedRangeCap = normalCeilingLakhs > 550;
  const isSet5OrLater =
    !hasElevatedRangeCap &&
    (player.eligibility.auctionSet === 'Set 5' ||
      !['Marquee Set 1', 'Set 1', 'Set 2', 'Set 3', 'Set 4'].includes(
        player.eligibility.auctionSet
      ));

  // Set 5 and all later sets normally clear around base price, stretching up to ₹5.0–5.5 Cr only when a team really needs that player
  const needsOverseasTarget =
    player.isOverseas &&
    osLeft > 0 &&
    (remainingOS + 1 <= totalLeagueOsNeed + 20 ||
      slotsLeftToMinBeforeCap <= osLeft + 5 ||
      osLeft >= 3);

  if (isSet5OrLater) {
    const emergencyRoleHole =
      (player.role === 'Wicketkeeper Batter' &&
        wkGap > 0 &&
        (counts.wicketkeepers === 0 ||
          remainingWKs <= totalLeagueWkNeed + 8 ||
          slotsLeftToMin <= 14)) ||
      roleTightAgainstLeagueNeed ||
      (fillsMandatoryGap &&
        (slotsLeftToMin <= totalMandatoryGaps + 5 || remainingSameRole <= 6)) ||
      slotsLeftToMin >= remainingPoolPlayers.length - 5 ||
      (urgencyScore >= 2 &&
        multiplier >= 1.15 &&
        deterministicUnitNoise(seed, `s5need:${franchise.code}:${player.id}`) < 0.14);

    if (emergencyRoleHole) {
      const stretchCap = reallyNeedsPlayer ? urgentCeilingLakhs : normalCeilingLakhs;
      const baseStretch = Math.max(
        240 + urgencyScore * 85,
        player.eligibility.basePriceLakhs + 150
      );
      let stretchTarget = Math.min(stretchCap, baseStretch) * variance;
      if (
        slotsLeftToMin > 3 &&
        avgPursePerMinSlot < 250 &&
        !(player.role === 'Wicketkeeper Batter' && remainingWKs <= totalLeagueWkNeed + 2)
      ) {
        stretchTarget = Math.min(
          stretchTarget,
          Math.max(player.eligibility.basePriceLakhs + 30, avgPursePerMinSlot * 1.8)
        );
      }
      rawWillingness = Math.max(rawWillingness, stretchTarget);
    } else if (needsOverseasTarget) {
      const stretchCap = Math.min(
        normalCeilingLakhs,
        Math.max(
          player.eligibility.basePriceLakhs + 80,
          Math.round((player.fairMarketValueLakhs * 1.1) / 5) * 5
        )
      );
      const osStretch = Math.max(
        player.eligibility.basePriceLakhs,
        Math.min(stretchCap, rawWillingness)
      );
      rawWillingness = osStretch;
    } else {
      // Keep non-urgent Set 5+ valuations anchored around base price
      const pad = player.eligibility.basePriceLakhs >= 100 ? 20 : 10;
      const baseAnchored = Math.min(
        normalCeilingLakhs,
        player.eligibility.basePriceLakhs + (urgencyScore >= 2 ? pad : 0) + (unit > 0.78 ? 5 : 0)
      );
      rawWillingness = Math.min(rawWillingness, baseAnchored);
    }
  } else if (player.eligibility.auctionSet === 'Marquee Set 1' && reallyNeedsPlayer) {
    rawWillingness += 50;
    fitReasons.push('High priority marquee requirement (+0.5 Cr push)');
  } else if (reallyNeedsPlayer && urgentCeilingLakhs > normalCeilingLakhs) {
    rawWillingness *= 1.08;
    fitReasons.push('Urgent squad role priority');
  }

  let shareRatio =
    player.salaryCapLakhs >= 1000 ? 0.55 : player.isPremiumMarqueeTier ? 0.42 : 0.34;
  if (applyAiLeadershipStrategy && isPriorityLeadershipTarget && ownLeadershipCount === 0) {
    shareRatio = Math.max(shareRatio, 0.72);
  }
  const singlePlayerShareCap =
    slotsLeftToMin > 5
      ? Math.max(player.eligibility.basePriceLakhs, hardSafePurse * shareRatio)
      : maxSafePurse;

  if (tightLeadershipSupply && applyAiLeadershipStrategy && isPriorityLeadershipTarget && ownLeadershipCount === 0) {
    const feasibleCap = Math.min(
      tierCeilingLakhs,
      maxSafePurse,
      singlePlayerShareCap,
      effectiveMarqueeCapLakhs
    );
    rawWillingness = Math.max(rawWillingness, feasibleCap * (0.94 + unit * 0.06));
  }

  rawWillingness = Math.min(
    rawWillingness,
    maxSafePurse,
    singlePlayerShareCap,
    tierCeilingLakhs,
    effectiveMarqueeCapLakhs
  );

  const rounded = Math.round(rawWillingness / 5) * 5;
  const cappedSnapped = Math.min(tierCeilingLakhs, effectiveMarqueeCapLakhs, rounded);
  const snapped =
    rawWillingness < player.eligibility.basePriceLakhs ||
    cappedSnapped < player.eligibility.basePriceLakhs
      ? 0
      : cappedSnapped;

  if (fitReasons.length === 0) {
    fitReasons.push(snapped > 0 ? 'Fits squad budget & depth projection' : 'Exceeds target role valuation');
  }

  return {
    willingnessLakhs: snapped,
    fitReasons,
    urgencyScore
  };
}
