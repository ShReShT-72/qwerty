import type {
  AuctionConfig,
  AuctionMode,
  AuctionPlayer,
  AuctionSpeed,
  ControlSettings,
  FranchiseCode,
  FranchiseState
} from '../shared/types.ts';
import { DEFAULT_SIMULATED_CONDITIONS } from '../data/venues.ts';
import { FRANCHISE_BY_CODE } from '../data/franchises.ts';
import { getMandatoryRoleGaps } from './squadOptimizer.ts';

export const MIN_PLAYER_RESERVE_LAKHS = 30; // Minimum base price kept in reserve for mandatory unfilled slots

export function getDefaultAuctionConfig(
  _mode: AuctionMode = 'MEGA_AUCTION',
  userFranchise: FranchiseCode = 'CSK'
): AuctionConfig {
  const homeVenueId = FRANCHISE_BY_CODE[userFranchise]?.homeVenueId ?? 'wankhede';
  return {
    auctionName: 'IPL Grand Mega Auction',
    mode: 'MEGA_AUCTION',
    userFranchise,
    startingPurseLakhs: 12000, // ₹120.00 Cr
    maxSquadSize: 25,
    minSquadSize: 24,
    maxOverseas: 8,
    poolPreset: 'FULL',
    speed: 'STANDARD',
    activeVenueId: homeVenueId,
    venueImpactEnabled: true,
    simulatedConditions: { ...DEFAULT_SIMULATED_CONDITIONS }
  };
}

export const BID_EXTENSION_SECONDS = 3;

export function getCountdownSecondsForSpeed(speed: AuctionSpeed): number {
  switch (speed) {
    case 'RELAXED':
      return 12;
    case 'FAST':
      return 5;
    case 'STANDARD':
    default:
      return 8;
  }
}

export function computeExtendedCountdownSeconds(
  currentRemainingSeconds: number,
  maxSeconds: number,
  extensionSeconds: number = BID_EXTENSION_SECONDS
): number {
  const safeCurrent = Number.isFinite(currentRemainingSeconds)
    ? Math.max(0, currentRemainingSeconds)
    : 0;
  const safeMax = Number.isFinite(maxSeconds) && maxSeconds > 0 ? maxSeconds : 5;
  const extended = Math.min(safeCurrent + extensionSeconds, safeMax);
  return Math.round(extended * 1000) / 1000;
}

export function getBidIncrementLakhs(currentBidLakhs: number): number {
  if (currentBidLakhs < 100) return 5; // Under ₹1 Cr -> +5L
  if (currentBidLakhs < 200) return 10; // ₹1 Cr to ₹2 Cr -> +10L
  if (currentBidLakhs < 500) return 20; // ₹2 Cr to ₹5 Cr -> +20L
  return 25; // ₹5 Cr+ -> +25L
}

export function getNextBidAmountLakhs(
  currentBidLakhs: number,
  basePriceLakhs: number,
  hasActiveBid: boolean
): number {
  if (!hasActiveBid) {
    return basePriceLakhs;
  }
  return currentBidLakhs + getBidIncrementLakhs(currentBidLakhs);
}

export function getMaxAllowedBidForFranchise(
  franchise: FranchiseState,
  config: AuctionConfig
): number {
  const currentSize = franchise.squad.length;
  const slotsNeededAfterThis = Math.max(0, config.minSquadSize - (currentSize + 1));
  const mandatoryReserve = slotsNeededAfterThis * MIN_PLAYER_RESERVE_LAKHS;
  return Math.max(0, franchise.purseRemainingLakhs - mandatoryReserve);
}

export interface BidValidationResult {
  allowed: boolean;
  reason: string;
}

export interface BidValidationOptions {
  allowEmergencyOverflowWK?: boolean;
  skipRoleReservation?: boolean;
}

export function canFranchiseBid(
  franchise: FranchiseState,
  bidAmountLakhs: number,
  player: AuctionPlayer,
  config: AuctionConfig,
  currentHighestBidder: FranchiseCode | null,
  options?: BidValidationOptions
): BidValidationResult {
  if (franchise.withdrawnCurrentLot) {
    return { allowed: false, reason: 'Franchise already withdrew from this lot.' };
  }
  if (currentHighestBidder === franchise.code) {
    return { allowed: false, reason: 'Already holding the highest bid.' };
  }
  if (franchise.squad.length >= config.maxSquadSize) {
    return {
      allowed: false,
      reason: `Squad full (${franchise.squad.length}/${config.maxSquadSize}).`
    };
  }
  if (player.isOverseas && franchise.analysis.overseasCount >= config.maxOverseas) {
    return {
      allowed: false,
      reason: `Overseas limit reached (${franchise.analysis.overseasCount}/${config.maxOverseas}).`
    };
  }
  if (bidAmountLakhs > franchise.purseRemainingLakhs) {
    return {
      allowed: false,
      reason: `Insufficient purse (${formatLakhs(franchise.purseRemainingLakhs)} remaining).`
    };
  }
  const maxSafeBid = getMaxAllowedBidForFranchise(franchise, config);
  if (bidAmountLakhs > maxSafeBid) {
    return {
      allowed: false,
      reason: `Must reserve funds to reach ${config.minSquadSize} minimum players (max safe bid ${formatLakhs(maxSafeBid)}).`
    };
  }

  const {
    reqs,
    counts,
    totalMandatoryGaps,
    missingRoleLabels,
    doesRoleFillGap
  } = getMandatoryRoleGaps(franchise.code, franchise.squad, config);

  if (
    !options?.allowEmergencyOverflowWK &&
    player.role === 'Wicketkeeper Batter' &&
    counts.wicketkeepers >= reqs.maxPreferredWicketkeepers
  ) {
    return {
      allowed: false,
      reason: `Wicketkeeper quota complete (${counts.wicketkeepers}/${reqs.maxPreferredWicketkeepers}). Reserve remaining slots for batters, all-rounders, and bowlers.`
    };
  }

  if (!options?.skipRoleReservation && totalMandatoryGaps > 0) {
    const slotsRemainingInMaxAfter = Math.max(0, config.maxSquadSize - (counts.totalPlayers + 1));
    const gapsRemainingAfter = totalMandatoryGaps - (doesRoleFillGap(player.role) ? 1 : 0);
    if (slotsRemainingInMaxAfter < gapsRemainingAfter) {
      return {
        allowed: false,
        reason: `Must reserve remaining squad slots for required team mix (needs ${missingRoleLabels.join(', ')}).`
      };
    }
  }

  return { allowed: true, reason: 'Valid bid.' };
}

export function formatLakhs(lakhs: number): string {
  if (lakhs >= 100) {
    const crores = lakhs / 100;
    return `₹${crores.toFixed(2)} Cr`;
  }
  return `₹${lakhs} L`;
}

export function getDefaultControlSettings(): ControlSettings {
  return {
    manualControl: true,
    autoPlayingXI: false,
    autoBattingOrder: false,
    autoBowlingChanges: false,
    autoImpactPlayer: false,
    fullAutoMatch: false
  };
}
