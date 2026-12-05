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

/**
 * Computes a player's dynamic auction salary cap (max AI valuation ceiling)
 * factoring in Tier-1 status, ICC T20I rankings, and last-year form.
 * - Tier-1 / Top-3 ICC T20 stars with high last-year form: ₹21.50 Cr – ₹25.00 Cr
 * - Standard pool: ₹3.00 Cr – ₹15.00 Cr (strict ₹15 Cr ceiling)
 */
export function computePlayerSalaryCapLakhs(
  player: PlayerProfile,
  eligibility: SeasonEligibility
): number {
  if (
    player.customFairPriceMaxLakhs !== null &&
    player.customFairPriceMaxLakhs !== undefined
  ) {
    return Math.max(eligibility.basePriceLakhs, player.customFairPriceMaxLakhs);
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

  if (
    player.customFairPriceMinLakhs !== null &&
    player.customFairPriceMinLakhs !== undefined &&
    player.customFairPriceMaxLakhs !== null &&
    player.customFairPriceMaxLakhs !== undefined
  ) {
    const minL = Math.max(eligibility.basePriceLakhs, player.customFairPriceMinLakhs);
    const maxL = Math.max(minL, player.customFairPriceMaxLakhs);
    const mid = (minL + maxL) / 2;
    const halfSpan = (maxL - minL) / 2;
    const adjusted = mid + (venueMultiplier - 1.0) * halfSpan * 4;
    const snapped = Math.round(adjusted / 5) * 5;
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
  const standardFmvCap = Math.floor(Math.min(1225, salaryCap * 0.88) / 5) * 5;
  return clamp(snappedStandard, eligibility.basePriceLakhs, Math.max(eligibility.basePriceLakhs, standardFmvCap));
}

export interface FranchiseWillingnessResult {
  willingnessLakhs: number;
  fitReasons: string[];
  urgencyScore: number;
}

export function computeFranchiseWillingness(
  franchise: FranchiseState,
  player: AuctionPlayer,
  allFranchises: Record<FranchiseCode, FranchiseState>,
  remainingPoolPlayers: AuctionPlayer[],
  config: AuctionConfig,
  seed: number
): FranchiseWillingnessResult {
  const info = FRANCHISE_BY_CODE[franchise.code];
  const strategy = info.strategy;
  const fitReasons: string[] = [];

  let multiplier = 1.0;
  let urgencyScore = 0;

  // 1. Squad needs & role gap evaluation
  const analysis = franchise.analysis;
  const quotas = strategy.targetRoleQuotas;

  if (player.role === 'Wicketkeeper Batter') {
    if (analysis.wicketkeepers === 0) {
      multiplier += 0.24;
      urgencyScore += 3;
      fitReasons.push('Needs primary wicketkeeper');
    } else if (analysis.wicketkeepers < quotas.wicketkeepers) {
      multiplier += 0.08;
      urgencyScore += 1;
    } else {
      multiplier -= 0.35;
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
    if (analysis.paceBowlers < 3) {
      multiplier += 0.18;
      urgencyScore += 2;
    } else if (analysis.paceBowlers >= quotas.paceBowlers) {
      multiplier -= 0.25;
    }
  }

  if (player.role === 'Spin Bowler') {
    if (analysis.spinBowlers < 2) {
      multiplier += 0.16;
      urgencyScore += 2;
    } else if (analysis.spinBowlers >= quotas.spinBowlers) {
      multiplier -= 0.28;
    }
  }

  if (player.role === 'Batting All-rounder' || player.role === 'Bowling All-rounder') {
    if (analysis.allRounders < quotas.allRounders) {
      multiplier += 0.12 * strategy.allRounderPriority;
      urgencyScore += 1;
      fitReasons.push('Values multi-role balance');
    } else {
      multiplier -= 0.18;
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

  // 5. Overseas slot headroom check
  if (player.isOverseas) {
    const osLeft = config.maxOverseas - analysis.overseasCount;
    if (osLeft <= 0) {
      return { willingnessLakhs: 0, fitReasons: ['Overseas quota full'], urgencyScore: 0 };
    }
    if (osLeft <= 2 && player.fairMarketValueLakhs < 350 && analysis.totalPlayers < config.minSquadSize - 4) {
      multiplier -= 0.28;
    }
  }

  // 6. Purse elasticity & dynamic pacing
  const slotsLeftToMin = Math.max(1, config.minSquadSize - analysis.totalPlayers);
  const avgPursePerMinSlot = franchise.purseRemainingLakhs / slotsLeftToMin;
  const leagueAvgPurse =
    Object.values(allFranchises).reduce((s, f) => s + f.purseRemainingLakhs, 0) / 10;

  const purseStrength = clamp(franchise.purseRemainingLakhs / Math.max(1, leagueAvgPurse), 0.55, 1.45);
  multiplier *= 0.82 + purseStrength * 0.2;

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

  let rawWillingness =
    player.fairMarketValueLakhs * multiplier * variance * (0.94 + strategy.aggression * 0.06);

  // Hard reserve cap so no team fails minimum squad size
  const reserveAfterThis = Math.max(0, config.minSquadSize - (analysis.totalPlayers + 1)) * 30;
  const maxSafePurse = Math.max(0, franchise.purseRemainingLakhs - reserveAfterThis);

  // Dynamic salary cap computed from Tier status, ICC T20 ranking, and last-year form
  const tierCeilingLakhs = player.salaryCapLakhs;

  const singlePlayerShareCap =
    slotsLeftToMin > 6
      ? Math.max(
          player.eligibility.basePriceLakhs,
          maxSafePurse * (player.isPremiumMarqueeTier ? 0.35 : 0.24)
        )
      : maxSafePurse;

  rawWillingness = Math.min(rawWillingness, maxSafePurse, singlePlayerShareCap, tierCeilingLakhs);

  const snapped =
    rawWillingness < player.eligibility.basePriceLakhs
      ? 0
      : Math.min(tierCeilingLakhs, Math.round(rawWillingness / 5) * 5);

  if (fitReasons.length === 0) {
    fitReasons.push(snapped > 0 ? 'Fits squad budget & depth projection' : 'Exceeds target role valuation');
  }

  return {
    willingnessLakhs: snapped,
    fitReasons,
    urgencyScore
  };
}
